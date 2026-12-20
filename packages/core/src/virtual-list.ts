import { EdgeLoader } from "./edge-loader.js";
import type { LoadMore } from "./edge-loader.js";
import { ItemIndex } from "./item-index.js";
import type { ItemKey, ItemRange, ReadonlyItemIndex } from "./item-index.js";
import { ScrollActivity } from "./scroll-activity.js";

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
  /**
   * Height, in pixels, assumed for the items before any of them has been
   * rendered and measured. After that, an item that has not been measured is
   * assumed to be as tall as the measured ones are on average. Defaults to 40.
   */
  estimatedItemHeight?: number;
  /** Distance, in pixels, rendered beyond the top and the bottom of the viewport. Defaults to 200. */
  overscan?: number;
  /**
   * Loads items that come before the first one and inserts them at position
   * 0. Called when the viewport comes within `loadThreshold` of the first
   * item, one call at a time. It returns, or resolves to, whether there may be
   * still more to load; after `false` it is not called again. It must not
   * fail: an error ends loading at that end.
   */
  loadBefore?: LoadMore;
  /** Like `loadBefore`, for items that come after the last one. */
  loadAfter?: LoadMore;
  /** How close, in pixels, the viewport has to come to an end of the list for more to be loaded there. Defaults to 2000. */
  loadThreshold?: number;
  /**
   * Empty space, in pixels, kept above the first item for as long as
   * `loadBefore` may have more. Items that arrive during a scroll move into
   * this space, so the scroll carries on into them; it is refilled once the
   * scroll is over. A single scroll can take in this much and no more, and it
   * can also run this far past the first item while a request is slow.
   * Defaults to 50000.
   */
  headroom?: number;
  /**
   * Whether a scroll that reaches the first or the last item stays in the
   * list, by giving the scroller `overscroll-behavior-y: contain`. Otherwise
   * such a scroll carries on into the page behind the list, and on iOS a page
   * that is bouncing back keeps taking the touches that follow, so the list
   * seems stuck. Turn it off for a list that is meant to hand over to the
   * page it sits in. Defaults to true.
   */
  containOverscroll?: boolean;
}

/**
 * How far the average measured height may drift from the estimate, as a
 * fraction of the estimate, before the estimate follows. Following every
 * measurement would resize all unmeasured items, and the scrollbar with them,
 * over and over.
 */
const ESTIMATE_TOLERANCE = 0.05;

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
 * are added, removed or measured at another height than was assumed. Such a
 * change moves the first visible item within the list, and the list makes up
 * for it in one of two ways:
 *
 * - While the user is scrolling, it moves the items the other way inside the
 *   track (`base`). The scroll position is left alone, because writing it
 *   would fight with the scroll in progress.
 * - Once scrolling has stopped, it puts the items back where they belong and
 *   scrolls by the same amount in a single step, which looks like nothing
 *   happened.
 *
 * Items loaded before the first one are such a change. They are above the
 * scrollable area until the scroll is over, unless there is room for them: so
 * while more can be loaded there, the first item rests `headroom` pixels into
 * the track instead of at its top.
 */
export class VirtualList<K extends ItemKey = ItemKey> {
  private readonly scroller: HTMLElement;
  private readonly renderItem: VirtualListOptions<K>["renderItem"];
  private readonly overscan: number;
  private readonly loadThreshold: number;
  private readonly headroom: number;

  private readonly before: EdgeLoader;
  private readonly after: EdgeLoader;
  private readonly index: ItemIndex<K>;
  private readonly track = createPart("track", "position: relative;");
  private readonly slice = createPart("slice", "position: absolute; top: 0; left: 0; right: 0;");
  private readonly rendered = new Map<K, RenderedItem>();
  private readonly keyOfElement = new WeakMap<Element, K>();
  private readonly resizeObserver: ResizeObserver;
  private readonly activity: ScrollActivity;
  /** The items currently in the document. */
  private range: ItemRange = { start: 0, end: 0 };
  /**
   * Where the first item starts within the track. Changes above the viewport
   * that happen during a scroll move it; when the scroll is over it goes back
   * to `restingBase`.
   */
  private base = 0;
  /** Handle of the animation frame a render is scheduled for, or 0. */
  private scheduledRender = 0;
  /** Puts back the inline styles of the scroller that the list replaced. */
  private readonly restoreScrollerStyles: (() => void)[] = [];

  constructor(options: VirtualListOptions<K>) {
    const {
      scroller,
      renderItem,
      estimatedItemHeight = 40,
      overscan = 200,
      loadThreshold = 2000,
      headroom = 50_000,
      containOverscroll = true,
    } = options;
    if (!(estimatedItemHeight > 0) || estimatedItemHeight === Infinity) {
      throw new RangeError(
        `estimatedItemHeight must be a finite number above 0, got ${estimatedItemHeight}`,
      );
    }
    assertDistance("overscan", overscan);
    assertDistance("loadThreshold", loadThreshold);
    assertDistance("headroom", headroom);
    this.scroller = scroller;
    this.renderItem = renderItem;
    this.index = new ItemIndex<K>({ estimatedHeight: estimatedItemHeight });
    this.overscan = overscan;
    this.loadThreshold = loadThreshold;
    this.headroom = headroom;

    // A finished request may leave the viewport still close to that end.
    const checkAgain = (): void => this.scheduleRender();
    this.before = new EdgeLoader(options.loadBefore, checkAgain);
    this.after = new EdgeLoader(options.loadAfter, checkAgain);

    // The browser's own scroll anchoring would also move the scroll position
    // when items above the viewport change height. That is done here instead,
    // so that every browser behaves the same.
    this.restoreScrollerStyles.push(overrideStyle(scroller, "overflowAnchor", "none"));
    if (containOverscroll) {
      this.restoreScrollerStyles.push(overrideStyle(scroller, "overscrollBehaviorY", "contain"));
    }

    this.track.append(this.slice);
    scroller.append(this.track);
    scroller.addEventListener("scroll", this.render, { passive: true });
    this.activity = new ScrollActivity(scroller, this.rebase);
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
    this.keepingAnchor(() => this.index.insert(index, keys));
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
    this.before.stop();
    this.after.stop();
    this.scroller.removeEventListener("scroll", this.render);
    this.activity.destroy();
    this.resizeObserver.disconnect();
    for (const [key, item] of this.rendered) this.unmount(key, item);
    this.track.remove();
    for (const restore of this.restoreScrollerStyles) restore();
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
    this.place();
    if (this.activity.idle) this.rebase();
    this.loadNearEnds();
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
      this.updateEstimate();
    });
    this.place();
    if (this.activity.idle) this.rebase();

    // Mounting items here would make the observer report them within the
    // same frame, which browsers reject as a resize loop. Do it next frame.
    if (!sameRange(this.visibleRange(), this.range)) this.scheduleRender();
  };

  /** Assumes unmeasured items to be as tall as the measured ones are on average. */
  private updateEstimate(): void {
    const average = this.index.averageMeasuredHeight;
    // An average of 0 is no guess to go by: every unmeasured item would fit
    // into the viewport at once.
    if (!average) return;
    const estimate = this.index.estimatedHeight;
    if (Math.abs(average - estimate) > estimate * ESTIMATE_TOLERANCE) {
      this.index.estimatedHeight = average;
    }
  }

  /**
   * Applies a change to the items and moves them the opposite way by however
   * far the change moved the first visible item, so that item stays where it
   * is on screen. The caller places the result.
   *
   * `removed` names the positions the change is about to remove. If the first
   * visible item is one of them, the first item after them is held instead.
   */
  private keepingAnchor(change: () => void, removed?: ItemRange): void {
    const anchor = this.findAnchor(removed);
    change();
    if (anchor) this.base -= this.index.offsetOf(this.index.indexOf(anchor.key)) - anchor.offset;
  }

  /**
   * Puts the items back where they belong in the track and scrolls by the
   * same amount, so nothing moves on screen. Only to be called while the user
   * is not scrolling.
   */
  private readonly rebase = (): void => {
    const viewportHeight = this.scroller.clientHeight;
    // A scroller without height is not on screen and cannot be scrolled.
    if (viewportHeight === 0) return;
    const shift = this.restingBase - this.base;
    // The user stopped above the first item with none in view, which only
    // room kept free above it allows. Show the first item instead of nothing.
    const stranded = this.position + viewportHeight <= 0;
    // Not worth a write: the scroll position cannot hold fractions this small.
    if (!stranded && Math.abs(shift) < 1) return;
    const wanted = stranded ? this.restingBase : this.scroller.scrollTop + shift;
    this.base += shift;
    // The track has to reach its new height before the browser accepts a
    // position further down.
    this.place();
    this.scroller.scrollTop = wanted;
    // The browser rounds the position. Keep the remainder, or the items would
    // shift by that fraction of a pixel. A larger difference means the
    // position ran into the start or the end, and there is nothing to keep.
    const rounding = this.scroller.scrollTop - wanted;
    if (rounding !== 0 && Math.abs(rounding) < 1) {
      this.base += rounding;
      this.place();
    }
  };

  /** Where the first item belongs within the track when nothing is being made up for. */
  private get restingBase(): number {
    return this.before.hasMore && this.index.length > 0 ? this.headroom : 0;
  }

  /** Asks for more items at each end of the list that the viewport has come close to. */
  private loadNearEnds(): void {
    const viewportHeight = this.scroller.clientHeight;
    // An empty list has no ends to be close to, and a scroller without height
    // is not on screen.
    if (this.index.length === 0 || viewportHeight === 0) return;
    const top = this.position;
    if (top < this.loadThreshold) this.before.request();
    if (this.index.totalHeight - top - viewportHeight < this.loadThreshold) this.after.request();
  }

  private findAnchor(removed?: ItemRange): Anchor<K> | undefined {
    let at = this.index.indexAt(this.position);
    if (removed && at >= removed.start && at < removed.end) at = removed.end;
    if (at < 0 || at >= this.index.length) return undefined;
    return { key: this.index.keyAt(at), offset: this.index.offsetOf(at) };
  }

  /** How far the top edge of the viewport is below the start of the first item. */
  private get position(): number {
    return this.scroller.scrollTop - this.base;
  }

  /** The items that intersect the viewport, extended by the overscan. */
  private visibleRange(): ItemRange {
    const top = this.position;
    const bottom = top + this.scroller.clientHeight;
    return this.index.range(top - this.overscan, bottom + this.overscan);
  }

  /** Sizes the track and moves the slice to the first rendered item. */
  private place(): void {
    this.track.style.height = `${Math.max(0, this.base + this.index.totalHeight)}px`;
    // Never less than a viewport from the first item down, so that a short
    // list can still be scrolled until its first item is at the top.
    this.track.style.minHeight = `calc(100% + ${this.base}px)`;
    this.slice.style.top = `${this.base + this.index.offsetOf(this.range.start)}px`;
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

/** Sets an inline style and returns a function that puts the previous value back. */
function overrideStyle(
  element: HTMLElement,
  property: "overflowAnchor" | "overscrollBehaviorY",
  value: string,
): () => void {
  const before = element.style[property];
  element.style[property] = value;
  return () => {
    element.style[property] = before;
  };
}

function assertDistance(name: string, value: number): void {
  if (!(value >= 0) || value === Infinity) {
    throw new RangeError(`${name} must be a finite number of at least 0, got ${value}`);
  }
}

function sameRange(a: ItemRange, b: ItemRange): boolean {
  return a.start === b.start && a.end === b.end;
}
