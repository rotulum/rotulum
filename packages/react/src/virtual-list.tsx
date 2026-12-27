import { VirtualList as CoreList } from "@rotulum/core";
import type { ItemKey, ItemRange, ScrollAlign, ScrollMotion, ScrollToIndexOptions, VirtualListOptions } from "@rotulum/core";
import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, ForwardedRef, ReactElement, ReactNode, Ref } from "react";
import { createPortal, flushSync } from "react-dom";
import { syncKeys } from "./sync-keys.js";

type CoreOptions<K extends ItemKey> = Omit<VirtualListOptions<K>, "scroller" | "container" | "renderItem">;

/**
 * Props of {@link VirtualList}. Besides the ones listed here they are the
 * options of the list in `@rotulum/core`.
 *
 * Callbacks, `hasMoreBefore` and `hasMoreAfter` may change from one render to
 * the next. The other options are read once, when the list is created:
 * `estimatedItemHeight`, `overscan`, `loadThreshold`, `headroom`,
 * `containOverscroll`, `followEnd`, `scrollsWithPage`, and whether `onPull`
 * is given at all.
 */
export interface VirtualListProps<K extends ItemKey = ItemKey> extends CoreOptions<K> {
  /**
   * The keys of the items, in order. The list is brought in line with them
   * whenever they change: see `syncKeys` for what counts as an item added,
   * removed or renamed.
   */
  items: readonly K[];
  /** Returns the content of an item. Called on every render for each item that is in the document. */
  renderItem: (key: K) => ReactNode;
  /** Whether the list scrolls with the page instead of in an element of its own. */
  scrollsWithPage?: boolean;
  /** For the element the list scrolls in, which needs a height and `overflow-y: auto`, or renders into when it scrolls with the page. */
  className?: string;
  style?: CSSProperties;
}

/** What a ref to a {@link VirtualList} gives access to. */
export interface VirtualListHandle {
  scrollToIndex(index: number, options?: ScrollAlign | ScrollToIndexOptions): void;
  scrollToStart(options?: ScrollMotion): void;
  scrollToEnd(options?: ScrollMotion): void;
  /** Whether the viewport is at the end of the list. */
  readonly atEnd: boolean;
  /** The positions of the items that are in the viewport. */
  readonly visibleRange: ItemRange;
}

/**
 * `useLayoutEffect` where there is a layout. On a server no effect runs, and
 * React 18 warns about every layout effect it comes across there.
 */
const useBrowserLayoutEffect = typeof document === "undefined" ? useEffect : useLayoutEffect;

/** Whether there is more to load at each end: as the props say, or else whether there is a callback to load it. */
function hasMore<K extends ItemKey>(props: VirtualListProps<K>): { before: boolean; after: boolean } {
  return {
    before: props.hasMoreBefore ?? props.onStartReached !== undefined,
    after: props.hasMoreAfter ?? props.onEndReached !== undefined,
  };
}

function VirtualListComponent<K extends ItemKey>(
  props: VirtualListProps<K>,
  ref: ForwardedRef<VirtualListHandle>,
): ReactElement {
  const element = useRef<HTMLDivElement>(null);
  const list = useRef<CoreList<K> | undefined>(undefined);
  /** The keys the list holds. */
  const synced = useRef<readonly K[]>([]);
  // Callbacks are looked up when they are called, so the list always calls the current ones.
  const latest = useRef(props);
  latest.current = props;
  /** For each item in the document, the element its content is rendered into. */
  const [hosts] = useState(() => new Map<K, HTMLElement>());
  const [, setRevision] = useState(0);

  useBrowserLayoutEffect(() => {
    const root = element.current!;
    const initial = latest.current;
    let alive = true;
    let scheduled = false;

    // The list adds and removes item elements on its own schedule: as the
    // user scrolls, mostly. Rendering into them cannot wait for React's next
    // turn, or items would be painted empty and measured as such. A microtask
    // is late enough to be outside any render in progress, and early enough
    // to come before the browser measures and paints.
    const renderItems = (): void => {
      if (scheduled) return;
      scheduled = true;
      queueMicrotask(() => {
        scheduled = false;
        if (alive) flushSync(() => setRevision((revision) => revision + 1));
      });
    };

    const core = new CoreList<K>({
      ...(initial.scrollsWithPage ? { container: root } : { scroller: root }),
      estimatedItemHeight: initial.estimatedItemHeight,
      overscan: initial.overscan,
      loadThreshold: initial.loadThreshold,
      headroom: initial.headroom,
      containOverscroll: initial.containOverscroll,
      followEnd: initial.followEnd,
      hasMoreBefore: hasMore(initial).before,
      hasMoreAfter: hasMore(initial).after,
      onStartReached: () => latest.current.onStartReached?.(),
      onEndReached: () => latest.current.onEndReached?.(),
      onAtEndChange: (atEnd) => latest.current.onAtEndChange?.(atEnd),
      onVisibleRangeChange: (range) => latest.current.onVisibleRangeChange?.(range),
      onPull: initial.onPull && ((pull) => latest.current.onPull?.(pull)),
      renderItem(key, item) {
        // An element of our own inside the item: the list may empty the
        // item, and React must find what it rendered where it left it.
        const host = document.createElement("div");
        item.append(host);
        hosts.set(key, host);
        renderItems();
        return () => {
          hosts.delete(key);
          host.remove();
          renderItems();
        };
      },
    });
    list.current = core;
    synced.current = [];

    return () => {
      alive = false;
      core.destroy();
      list.current = undefined;
    };
  }, [hosts]);

  const { items } = props;
  useBrowserLayoutEffect(() => {
    syncKeys(list.current!, synced.current, items);
    synced.current = items;
  }, [items]);

  const more = hasMore(props);
  useBrowserLayoutEffect(() => {
    list.current!.hasMoreBefore = more.before;
  }, [more.before]);
  useBrowserLayoutEffect(() => {
    list.current!.hasMoreAfter = more.after;
  }, [more.after]);

  useImperativeHandle(
    ref,
    () => ({
      scrollToIndex: (index, options) => list.current!.scrollToIndex(index, options),
      scrollToStart: (options) => list.current!.scrollToStart(options),
      scrollToEnd: (options) => list.current!.scrollToEnd(options),
      get atEnd() {
        return list.current!.atEnd;
      },
      get visibleRange() {
        return list.current!.visibleRange;
      },
    }),
    [],
  );

  return (
    <div ref={element} className={props.className} style={props.style}>
      {Array.from(hosts, ([key, host]) => createPortal(props.renderItem(key), host, key))}
    </div>
  );
}

/**
 * A virtual list: renders `items` with `renderItem`, keeping only the ones
 * near the viewport in the document. See `@rotulum/core` for what the list
 * does; this component keeps one in line with its props.
 */
export const VirtualList = forwardRef(VirtualListComponent) as <K extends ItemKey = ItemKey>(
  props: VirtualListProps<K> & { ref?: Ref<VirtualListHandle> },
) => ReactElement;
