import { ItemIndex } from "./item-index.js";
import type { ItemKey, ItemRange, ReadonlyItemIndex } from "./item-index.js";

/** Options for {@link VirtualList}. */
export interface VirtualListOptions<K extends ItemKey = ItemKey> {
  /**
   * The element that scrolls. The list appends its own element to it; the
   * scroller's size and `overflow` are the caller's to style.
   */
  scroller: HTMLElement;
  /**
   * Fills `element` with the content of the item `key`. Called when the item
   * enters the rendered range, with `element` already in the document. May
   * return a function to call when the item leaves the rendered range.
   */
  renderItem: (key: K, element: HTMLElement) => void | (() => void);
  /** Height, in pixels, assumed for an item until it has been rendered and measured. Defaults to 40. */
  estimatedItemHeight?: number;
  /** Distance, in pixels, rendered beyond the top and the bottom of the viewport. Defaults to 200. */
  overscan?: number;
}

interface RenderedItem {
  element: HTMLElement;
  dispose: (() => void) | undefined;
}

/** An item and where it was, used to hold it still while things above it change. */
interface Anchor<K> {
  key: K;
  offset: number;
}

/**
 * Renders a long list of items into a scroll container, keeping only the items
 * near the viewport in the document.
 *
 * The list adds two elements to the scroller:
 *
 *     scroller
 *     └─ track    as tall as all items together, so the scrollbar is right
 *        └─ slice   positioned at the first rendered item
 *           ├─ item
 *           └─ item   the rendered items, in normal flow
 *
 * Items in the slice lay themselves out, so one item changing height moves the
 * ones after it without any work here. Every rendered item is measured with a
 * ResizeObserver, and the measured height replaces the estimate.
 *
 * What is on screen stays where it is when anything above it changes: items
 * are added, removed or measured at another height than was assumed. The list
 * then scrolls by the same amount, so the first visible item does not move.
 */
export class VirtualList<K extends ItemKey = ItemKey> {
  private readonly scroller: HTMLElement;
  private readonly renderItem: VirtualListOptions<K>["renderItem"];
  private readonly estimatedItemHeight: number;
  private readonly overscan: number;

  private readonly index = new ItemIndex<K>();
  private readonly track = createPart("track", "position: relative;");
  private readonly slice = createPart("slice", "position: absolute; top: 0; left: 0; right: 0;");
  private readonly rendered = new Map<K, RenderedItem>();
  private readonly keyOfElement = new WeakMap<Element, K>();
  private readonly resizeObserver: ResizeObserver;
  /** The items currently in the document. */
  private range: ItemRange = { start: 0, end: 0 };
  /** Handle of the animation frame a render is scheduled for, or 0. */
  private scheduledRender = 0;
  private readonly overflowAnchorBefore: string;

  constructor(options: VirtualListOptions<K>) {
    const { scroller, renderItem, estimatedItemHeight = 40, overscan = 200 } = options;
    if (!(estimatedItemHeight > 0) || estimatedItemHeight === Infinity) {
      throw new RangeError(
        `estimatedItemHeight must be a finite number above 0, got ${estimatedItemHeight}`,
      );
    }
    if (!(overscan >= 0) || overscan === Infinity) {
      throw new RangeError(`overscan must be a finite number of at least 0, got ${overscan}`);
    }
    this.scroller = scroller;
    this.renderItem = renderItem;
    this.estimatedItemHeight = estimatedItemHeight;
    this.overscan = overscan;

    // The browser's own scroll anchoring would also move the scroll position
    // when items above the viewport change height. That is done here instead,
    // so that every browser behaves the same.
    this.overflowAnchorBefore = scroller.style.overflowAnchor;
    scroller.style.overflowAnchor = "none";

    this.track.append(this.slice);
    scroller.append(this.track);
    scroller.addEventListener("scroll", this.render, { passive: true });
    this.resizeObserver = new ResizeObserver(this.onResize);
    this.resizeObserver.observe(scroller);
  }

  /** The items of the list: their keys, positions, heights and offsets. */
  get items(): ReadonlyItemIndex<K> {
    return this.index;
  }

  /** The positions of the items currently in the document. */
  get renderedRange(): ItemRange {
    return { ...this.range };
  }

  /**
   * Inserts items so that the first of them ends up at `index`. Use `0` to
   * prepend and `items.length` to append.
   */
  insert(index: number, keys: readonly K[]): void {
    this.keepingAnchor(() => this.index.insert(index, keys, this.estimatedItemHeight));
    this.render();
  }

  /** Removes `count` items starting at `index`. */
  remove(index: number, count = 1): void {
    const removed = { start: index, end: index + count };
    this.keepingAnchor(() => this.index.remove(index, count), removed);
    this.render();
  }

  /** Removes everything the list added to the scroller. The list cannot be used afterwards. */
  destroy(): void {
    this.cancelScheduledRender();
    this.scroller.removeEventListener("scroll", this.render);
    this.resizeObserver.disconnect();
    for (const [key, item] of this.rendered) this.unmount(key, item);
    this.track.remove();
    this.scroller.style.overflowAnchor = this.overflowAnchorBefore;
  }

  /** Brings the document in line with the scroll position and the items. */
  private readonly render = (): void => {
    this.cancelScheduledRender();
    const range = this.visibleRange();

    // Unmount what left the range or the list. Deleting from a Map while
    // iterating over it is safe.
    for (const [key, item] of this.rendered) {
      const at = this.index.indexOf(key);
      if (at < range.start || at >= range.end) this.unmount(key, item);
    }

    // Mount what is missing. Items never change their order relative to each
    // other, so a new element only has to go in front of `next`, the first
    // already mounted element that follows it in the list.
    let next = this.slice.firstElementChild;
    for (let i = range.start; i < range.end; i++) {
      const key = this.index.keyAt(i);
      const item = this.rendered.get(key);
      if (item) next = item.element.nextElementSibling;
      else this.mount(key, next);
    }

    this.range = range;
    this.placeSlice();
  };

  /**
   * Takes in new measurements. Runs after layout and before paint, so the
   * corrected positions are what gets painted.
   */
  private readonly onResize = (entries: ResizeObserverEntry[]): void => {
    this.keepingAnchor(() => {
      for (const entry of entries) {
        if (entry.target === this.scroller) continue;
        const size = entry.borderBoxSize[0]!;
        // An item without width is not laid out, for example because the
        // scroller is hidden. Its last known height is still the best guess.
        if (size.inlineSize === 0) continue;
        const key = this.keyOfElement.get(entry.target);
        const at = key === undefined ? -1 : this.index.indexOf(key);
        if (at >= 0) this.index.setHeight(at, size.blockSize);
      }
    });
    this.placeSlice();

    // Mounting items here would make the observer report them within the
    // same frame, which browsers reject as a resize loop. Do it next frame.
    if (!sameRange(this.visibleRange(), this.range)) this.scheduleRender();
  };

  /**
   * Applies a change to the items and then scrolls by however far it moved
   * the first visible item, so that item stays where it is on screen.
   *
   * `removed` names the positions the change is about to remove. If the first
   * visible item is one of them, the first item after them is held instead.
   */
  private keepingAnchor(change: () => void, removed?: ItemRange): void {
    const anchor = this.findAnchor(removed);
    change();
    // The track has to grow before the browser accepts a position further down.
    this.track.style.height = `${this.index.totalHeight}px`;
    if (!anchor) return;
    const shift = this.index.offsetOf(this.index.indexOf(anchor.key)) - anchor.offset;
    if (shift !== 0) this.scroller.scrollTop += shift;
  }

  private findAnchor(removed?: ItemRange): Anchor<K> | undefined {
    let at = this.index.indexAt(this.scroller.scrollTop);
    if (removed && at >= removed.start && at < removed.end) at = removed.end;
    if (at < 0 || at >= this.index.length) return undefined;
    return { key: this.index.keyAt(at), offset: this.index.offsetOf(at) };
  }

  /** The items that intersect the viewport, extended by the overscan. */
  private visibleRange(): ItemRange {
    const top = this.scroller.scrollTop;
    const bottom = top + this.scroller.clientHeight;
    return this.index.range(top - this.overscan, bottom + this.overscan);
  }

  /** Moves the slice to the first rendered item. */
  private placeSlice(): void {
    this.slice.style.top = `${this.index.offsetOf(this.range.start)}px`;
  }

  private mount(key: K, before: Element | null): void {
    const element = createPart("item", "display: flow-root;");
    const item: RenderedItem = { element, dispose: undefined };
    this.rendered.set(key, item);
    this.keyOfElement.set(element, key);
    this.slice.insertBefore(element, before);
    item.dispose = this.renderItem(key, element) ?? undefined;
    this.resizeObserver.observe(element);
  }

  private unmount(key: K, item: RenderedItem): void {
    this.rendered.delete(key);
    this.resizeObserver.unobserve(item.element);
    item.dispose?.();
    item.element.remove();
  }

  private scheduleRender(): void {
    this.scheduledRender ||= requestAnimationFrame(this.render);
  }

  private cancelScheduledRender(): void {
    cancelAnimationFrame(this.scheduledRender);
    this.scheduledRender = 0;
  }
}

/** Creates one of the elements the list adds, marked with `data-rotulum` for styling and debugging. */
function createPart(name: "track" | "slice" | "item", style: string): HTMLElement {
  const element = document.createElement("div");
  element.dataset.rotulum = name;
  element.style.cssText = style;
  return element;
}

function sameRange(a: ItemRange, b: ItemRange): boolean {
  return a.start === b.start && a.end === b.end;
}
