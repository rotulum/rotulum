import { ItemIndex } from "./item-index.js";
import type { ItemKey, ItemRange, ReadonlyItemIndex } from "./item-index.js";
import { PullGesture } from "./pull-gesture.js";
import { ScrollActivity } from "./scroll-activity.js";
import { elementViewport, pageViewport } from "./viewport.js";
import type { Viewport } from "./viewport.js";

/** Options for {@link VirtualList}. */
export interface VirtualListOptions<K extends ItemKey = ItemKey> {
  /**
   * The element that scrolls; its size and `overflow` are the caller's to
   * style. Leave it out for a list that scrolls with the page, and name a
   * `container` instead.
   */
  scroller?: HTMLElement;
  /**
   * The element the list renders into. Defaults to the scroller. It can also
   * be an element inside the scroller, or anywhere in a page that scrolls,
   * with other content before and after it.
   */
  container?: HTMLElement;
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
   * Called when the viewport comes within `loadThreshold` of the first item
   * while `hasMoreBefore` is true: the moment to load what comes before and
   * insert it at position 0. It is called once for that item being the first
   * one, and again when another item has become the first and the viewport
   * is still that close, or has come back. Requests, their errors and their
   * retries are the caller's business; the list only says when.
   */
  onStartReached?: () => void;
  /** Like `onStartReached`, for the last item and `hasMoreAfter`. */
  onEndReached?: () => void;
  /**
   * Whether there are items to load before the first one. It decides whether
   * `onStartReached` is called and whether headroom is kept. Can be changed
   * later through the property of the same name. Defaults to whether
   * `onStartReached` is given.
   */
  hasMoreBefore?: boolean;
  /**
   * Whether there are items to load after the last one. It decides whether
   * `onEndReached` is called, and a list does not follow its end while it is
   * true. Can be changed later through the property of the same name.
   * Defaults to whether `onEndReached` is given.
   */
  hasMoreAfter?: boolean;
  /** How close, in pixels, the viewport has to come to an end of the list for `onStartReached` or `onEndReached` to be called. Defaults to 2000. */
  loadThreshold?: number;
  /**
   * Empty space, in pixels, kept above the first item for as long as
   * `hasMoreBefore` is true. Items that arrive during a scroll move into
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
   * page it sits in. Has no effect on a list that scrolls with the page.
   * Defaults to true.
   */
  containOverscroll?: boolean;
  /**
   * Whether a list that has been scrolled to its end stays there until it is
   * scrolled away again: when items are added or turn out taller than
   * assumed, and when the viewport changes size. That is what a chat does
   * when a message arrives. Such a list also starts at its end, since an
   * empty list is at its end. It does not apply while `hasMoreAfter` is true,
   * because the end of the list is then not the end of what there is.
   * Defaults to false.
   */
  followEnd?: boolean;
  /**
   * Called while the user pulls the list down by touch with its start already
   * in view, as in "pull to refresh": with how far the list has moved, and
   * once more when the finger lifts. The list goes back by itself. What a pull
   * is for is up to the caller: typically to load what comes before the first
   * item, if the pull went far enough, in place of `onStartReached`. Only for
   * a list with a scroller of its own; a page has the browser's own pull.
   */
  onPull?: (pull: PullState) => void;
  /** Called when `atEnd` changes. */
  onAtEndChange?: (atEnd: boolean) => void;
  /** Called when `visibleRange` changes. */
  onVisibleRangeChange?: (range: ItemRange) => void;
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

/** How far a pull has moved the list, and whether the finger has just lifted. */
export interface PullState {
  /** How far the list is moved down, in pixels. On release, how far it was. */
  distance: number;
  released: boolean;
}

/** Where in the viewport `scrollToIndex` puts an item. */
export type ScrollAlign = "start" | "center" | "end";

/** How a `scrollTo…` method gets where it goes. */
export interface ScrollMotion {
  /**
   * Glide to the destination instead of jumping there. What is further away
   * than a few viewports is jumped to first, short of the last stretch.
   */
  smooth?: boolean;
}

export interface ScrollToIndexOptions extends ScrollMotion {
  /** Where in the viewport the item ends up. At the top unless told otherwise. */
  align?: ScrollAlign;
}

/** Which point of an item each alignment lines up with the same point of the viewport: 0 is the top edge, 1 the bottom edge. */
const ALIGN_FRACTION: Record<ScrollAlign, number> = { start: 0, center: 0.5, end: 1 };

/** How long a glide takes, in milliseconds. */
const GLIDE_DURATION = 300;
/** How many viewport heights a glide covers at most. */
const GLIDE_REACH = 2;

/** A point of an item: `fraction` of the way from its top edge to its bottom edge. */
interface ItemPoint<K> {
  key: K;
  fraction: number;
}

/** A point of an item and where it was, used to hold it still while things around it change. */
interface Anchor<K> extends ItemPoint<K> {
  /** Where the point was, as an offset in the list. */
  offset: number;
}

/**
 * Renders a long list of items into a scroll container, keeping only the items
 * near the viewport in the document.
 *
 * The list adds two elements to its container, which is the scroller unless
 * told otherwise:
 *
 *     container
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
 *
 * One scroll is not left alone: the one that passes the first item when
 * nothing can be loaded before it, into room that is only waiting to be taken
 * away. That scroll has reached the start of the list, and the list ends it
 * there, as the top of the scrollable area would have.
 *
 * With `followEnd`, a list that was scrolled to its end keeps its end at the
 * bottom of the viewport instead of holding its first visible item still.
 */
export class VirtualList<K extends ItemKey = ItemKey> {
  private readonly viewport: Viewport;
  private readonly renderItem: VirtualListOptions<K>["renderItem"];
  private readonly overscan: number;
  private readonly loadThreshold: number;
  private readonly headroom: number;
  private readonly followEnd: boolean;

  private readonly onStartReached: (() => void) | undefined;
  private readonly onEndReached: (() => void) | undefined;
  private readonly onAtEndChange: ((atEnd: boolean) => void) | undefined;
  private readonly onVisibleRangeChange: ((range: ItemRange) => void) | undefined;
  private moreBefore: boolean;
  private moreAfter: boolean;
  /**
   * The first item as it was when `onStartReached` was last called for it,
   * while the viewport has stayed close to the start since. Otherwise
   * undefined, and the next time it is close is news.
   */
  private startReachedFor: K | undefined;
  /** Like `startReachedFor`, for the last item and `onEndReached`. */
  private endReachedFor: K | undefined;
  /** The visible range as it was last reported. */
  private reportedRange: ItemRange = { start: 0, end: 0 };
  private readonly index: ItemIndex<K>;
  private readonly track = createPart("track", "position: relative;");
  private readonly slice = createPart("slice", "position: absolute; top: 0; left: 0; right: 0;");
  private readonly rendered = new Map<K, RenderedItem>();
  private readonly keyOfElement = new WeakMap<Element, K>();
  private readonly resizeObserver: ResizeObserver;
  private readonly activity: ScrollActivity;
  private readonly pullGesture: PullGesture | undefined;
  /** The items currently in the document. */
  private range: ItemRange = { start: 0, end: 0 };
  /**
   * Where the first item starts within the track. Changes above the viewport
   * that happen during a scroll move it; when the scroll is over it goes back
   * to `restingBase`.
   */
  private base = 0;
  /**
   * The point `scrollToIndex` last lined up with the viewport. It is held in
   * place of the first visible item until the user scrolls, so that the item
   * stays aligned while the ones around it are measured.
   */
  private target: ItemPoint<K> | undefined;
  /** See the `atEnd` getter. */
  private isAtEndNow = true;
  private destroyed = false;
  /** The scroll position as the list last saw or set it. */
  private lastScrollTop: number;
  /** Handle of the animation frame a render is scheduled for, or 0. */
  private scheduledRender = 0;
  /** Handle of the animation frame the last glide was to go on in. */
  private glideFrame = 0;
  /** Puts back the inline styles of the scroller that the list replaced. */
  private readonly restoreScrollerStyles: (() => void)[] = [];
  private readonly stopWatchingViewport: () => void;

  constructor(options: VirtualListOptions<K>) {
    const {
      scroller,
      renderItem,
      estimatedItemHeight = 40,
      overscan = 200,
      loadThreshold = 2000,
      headroom = 50_000,
      containOverscroll = true,
      followEnd = false,
    } = options;
    if (!(estimatedItemHeight > 0) || estimatedItemHeight === Infinity) {
      throw new RangeError(
        `estimatedItemHeight must be a finite number above 0, got ${estimatedItemHeight}`,
      );
    }
    assertDistance("overscan", overscan);
    assertDistance("loadThreshold", loadThreshold);
    assertDistance("headroom", headroom);
    const container = options.container ?? scroller;
    if (!container) throw new TypeError("A list needs a scroller or a container");
    this.viewport = scroller ? elementViewport(scroller) : pageViewport();
    this.renderItem = renderItem;
    this.index = new ItemIndex<K>({ estimatedHeight: estimatedItemHeight });
    this.overscan = overscan;
    this.loadThreshold = loadThreshold;
    this.headroom = headroom;
    this.followEnd = followEnd;

    this.onStartReached = options.onStartReached;
    this.onEndReached = options.onEndReached;
    this.onAtEndChange = options.onAtEndChange;
    this.onVisibleRangeChange = options.onVisibleRangeChange;
    this.moreBefore = options.hasMoreBefore ?? options.onStartReached !== undefined;
    this.moreAfter = options.hasMoreAfter ?? options.onEndReached !== undefined;

    // The browser's own scroll anchoring would also move the scroll position
    // when items above the viewport change height. That is done here instead,
    // so that every browser behaves the same.
    const { scrollElement, eventTarget } = this.viewport;
    this.lastScrollTop = scrollElement.scrollTop;
    this.restoreScrollerStyles.push(overrideStyle(scrollElement, "overflowAnchor", "none"));
    if (scroller && containOverscroll) {
      this.restoreScrollerStyles.push(overrideStyle(scroller, "overscrollBehaviorY", "contain"));
    }

    this.track.append(this.slice);
    container.append(this.track);
    eventTarget.addEventListener("scroll", this.onScroll, { passive: true });
    this.activity = new ScrollActivity(eventTarget, this.rebase);
    const { onPull } = options;
    if (scroller && onPull) {
      this.pullGesture = new PullGesture(scroller, {
        canStart: () => scroller.scrollTop <= 0 && this.position <= 1,
        onMove: (distance) => this.showPull(onPull, { distance, released: false }),
        onEnd: (distance) => this.showPull(onPull, { distance, released: true }),
      });
    }
    this.resizeObserver = new ResizeObserver(this.onItemsResize);
    this.stopWatchingViewport = this.viewport.onResize(this.onViewportResize);
  }

  /** The items of the list: their keys, positions, heights and offsets. */
  get items(): ReadonlyItemIndex<K> {
    return this.index;
  }

  /** The positions of the items currently in the document. */
  get renderedRange(): ItemRange {
    return { ...this.range };
  }

  /** The positions of the items that are in the viewport, in whole or in part. */
  get visibleRange(): ItemRange {
    const top = this.position;
    return this.index.range(top, top + this.viewport.height());
  }

  /**
   * Whether the viewport is at the end of the list. An empty list is at its
   * end. A list that follows its end stays at its end until it is scrolled
   * away, whatever is added to it meanwhile.
   */
  get atEnd(): boolean {
    return this.isAtEndNow;
  }

  /** Whether there are items to load before the first one. */
  get hasMoreBefore(): boolean {
    return this.moreBefore;
  }

  set hasMoreBefore(hasMore: boolean) {
    this.moreBefore = hasMore;
    // The headroom comes or goes with it.
    this.render();
  }

  /** Whether there are items to load after the last one. */
  get hasMoreAfter(): boolean {
    return this.moreAfter;
  }

  set hasMoreAfter(hasMore: boolean) {
    this.moreAfter = hasMore;
    this.render();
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

  /**
   * Renders the item at `index` again, for example after its content changed.
   * Its element is emptied first. With `key`, the item also goes by that key
   * from now on: a message that was shown before the server confirmed it can
   * take its final id without leaving its place. The item keeps the height it
   * had until it has been measured again.
   */
  update(index: number, key: K = this.index.keyAt(index)): void {
    const previous = this.index.keyAt(index);
    this.index.setKey(index, key);
    const item = this.rendered.get(previous);
    if (!item) return;
    item.dispose?.();
    item.element.replaceChildren();
    this.rendered.delete(previous);
    this.rendered.set(key, item);
    this.keyOfElement.set(item.element, key);
    item.dispose = this.renderItem(key, item.element) ?? undefined;
  }

  /**
   * Scrolls until the item at `index` is at the top, in the middle or at the
   * bottom of the viewport, or as close to it as the list can be scrolled. It
   * stays there while the items around it are measured.
   */
  scrollToIndex(index: number, options: ScrollAlign | ScrollToIndexOptions = {}): void {
    const { align = "start", smooth } = typeof options === "string" ? { align: options } : options;
    const point = { key: this.index.keyAt(index), fraction: ALIGN_FRACTION[align] };
    // An item that is removed on the way there leaves nowhere to go.
    const distance = (): number =>
      this.index.has(point.key) ? this.offsetOfPoint(point) - point.fraction * this.viewport.height() - this.position : 0;
    this.scrollTowards(distance, smooth, point);
  }

  /** Scrolls to the start of the list. */
  scrollToStart({ smooth }: ScrollMotion = {}): void {
    this.scrollTowards(() => -this.position, smooth);
  }

  /**
   * Scrolls to the end of the list. Where that is depends on items that may
   * not have been measured yet; with `followEnd` the list stays at its end as
   * they are, otherwise it can come to rest a little short of it.
   */
  scrollToEnd({ smooth }: ScrollMotion = {}): void {
    this.scrollTowards(() => this.index.totalHeight - this.viewport.height() - this.position, smooth);
  }

  /** Removes everything the list added to the page. The list cannot be used afterwards. */
  destroy(): void {
    this.destroyed = true;
    this.cancelScheduledRender();
    this.stopGliding();
    this.viewport.eventTarget.removeEventListener("scroll", this.onScroll);
    this.activity.destroy();
    this.pullGesture?.destroy();
    this.stopWatchingViewport();
    this.resizeObserver.disconnect();
    for (const [key, item] of this.rendered) this.unmount(key, item);
    this.track.remove();
    for (const restore of this.restoreScrollerStyles) restore();
  }

  private readonly onScroll = (): void => {
    const scrollTop = this.viewport.scrollElement.scrollTop;
    // A scroll event for a position the list set itself says nothing about
    // where the user wants to be. It can even mislead: by the time it
    // arrives, the list or the viewport may have changed size.
    if (scrollTop !== this.lastScrollTop) {
      this.lastScrollTop = scrollTop;
      this.target = undefined;
      if (this.ranPastStart()) this.rebase();
      this.setAtEnd(this.isAtEnd());
    }
    this.render();
  };

  /**
   * Whether a scroll has gone past the first item, into room that is there
   * only until the scroll is over, while nothing can be loaded into it. The
   * list takes the room away then, which ends the scroll at the first item:
   * the alternative is a view of nothing for as long as the scroll goes on.
   * A scroll that a finger or the mouse steers cannot be ended. The room goes
   * when they let go.
   */
  private ranPastStart(): boolean {
    return !this.moreBefore && !this.activity.steered && this.position < 0;
  }

  private readonly onViewportResize = (): void => {
    this.keepEndOrNote();
    this.place();
    this.scheduleRender();
  };

  /** Brings the document in line with the scroll position and the items. */
  private readonly render = (): void => {
    this.cancelScheduledRender();
    const range = this.rangeToRender();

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
    this.reportEnds();
    this.reportVisibleRange();
  };

  /**
   * Takes in new measurements. Runs after layout and before paint, so the
   * corrected positions are what gets painted.
   */
  private readonly onItemsResize = (entries: ResizeObserverEntry[]): void => {
    this.keepingAnchor(() => {
      for (const entry of entries) {
        const size = entry.borderBoxSize[0]!;
        // An item without width is not laid out, for example because the
        // list is hidden. Its last known height is still the best guess.
        if (size.inlineSize === 0) continue;
        const key = this.keyOfElement.get(entry.target);
        const at = key === undefined ? -1 : this.index.indexOf(key);
        if (at >= 0) this.index.setHeight(at, size.blockSize);
      }
      this.updateEstimate();
    });
    this.place();
    if (this.activity.idle) this.rebase();
    // Other items may belong in the document now, or an end of the list may
    // have come close. Mounting items here would make the observer report
    // them within the same frame, which browsers reject as a resize loop, so
    // render on the next frame.
    this.scheduleRender();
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
   * Applies a change to the items and moves them so that what should stay
   * where it is on screen does: the end of the list when the list follows it,
   * and otherwise the first visible item. The caller places the result.
   *
   * `removed` names the positions the change is about to remove.
   */
  private keepingAnchor(change: () => void, removed?: ItemRange): void {
    const anchor = this.followsEnd() ? undefined : this.findAnchor(removed);
    change();
    if (anchor) this.base -= this.offsetOfPoint(anchor) - anchor.offset;
    this.keepEndOrNote();
  }

  /**
   * Picks the point to hold still. That is the item `scrollToIndex` went to,
   * if the user has not scrolled since. Otherwise it is the top of the first
   * item that starts in view: the item cut off by the top edge is passed
   * over, so that when its own height changes, what is below it stays put and
   * only its hidden top moves. If no item starts in view, or the list ends
   * there, it is that item after all. An item that is about to be removed
   * gives way to the first one after the removed ones.
   */
  private findAnchor(removed?: ItemRange): Anchor<K> | undefined {
    // What the user is looking at is not in the list: nothing to hold.
    if (this.isAboveList()) return undefined;
    const isRemoved = (at: number): boolean =>
      removed !== undefined && at >= removed.start && at < removed.end;
    if (this.target && this.index.has(this.target.key)) {
      if (!isRemoved(this.index.indexOf(this.target.key))) {
        return { ...this.target, offset: this.offsetOfPoint(this.target) };
      }
    }
    const top = this.position;
    const length = this.index.length;
    let at = this.index.indexAt(top);
    const next = at + 1;
    const cutOff = at >= 0 && this.index.offsetOf(at) < top;
    if (cutOff && next < length && this.index.offsetOf(next) < top + this.viewport.height()) at = next;
    if (isRemoved(at)) at = removed!.end;
    if (at < 0 || at >= length) return undefined;
    return { key: this.index.keyAt(at), fraction: 0, offset: this.index.offsetOf(at) };
  }

  /** Where a point of an item is, as an offset in the list. */
  private offsetOfPoint({ key, fraction }: ItemPoint<K>): number {
    const at = this.index.indexOf(key);
    return this.index.offsetOf(at) + fraction * this.index.heightAt(at);
  }

  /** Whether the list is to keep its end at the bottom of the viewport. */
  private followsEnd(): boolean {
    return this.followEnd && this.isAtEndNow && !this.moreAfter;
  }

  /**
   * To be called when the items or the viewport have changed size. A list
   * that follows its end moves its items so that it is at its end again; any
   * other list notes whether it still is.
   */
  private keepEndOrNote(): void {
    if (this.followsEnd()) this.keepEndInView();
    else this.setAtEnd(this.isAtEnd());
  }

  private setAtEnd(atEnd: boolean): void {
    if (atEnd === this.isAtEndNow) return;
    this.isAtEndNow = atEnd;
    this.tell(() => this.onAtEndChange?.(atEnd));
  }

  /** How far the end of the list is below the bottom edge of the viewport. Negative when it is above it. */
  private distanceToEnd(): number {
    return this.index.totalHeight - this.position - this.viewport.height();
  }

  private isAtEnd(): boolean {
    return this.distanceToEnd() <= 1;
  }

  /**
   * Moves the items up until the end of the list is at the bottom edge of the
   * viewport, if it has gone below that edge. When it has come away from the
   * edge instead, the list either does not fill the viewport or the browser
   * closes the gap, because the scroll position is then past its limit.
   */
  private keepEndInView(): void {
    this.base -= Math.max(0, this.distanceToEnd());
  }

  /**
   * Puts the items back where they belong in the track and scrolls by the
   * same amount, so nothing moves on screen. Only to be called while the user
   * is not scrolling.
   */
  private readonly rebase = (): void => {
    if (!this.isOnScreen()) return;
    const shift = this.restingBase - this.base;
    if (this.isAboveList()) {
      // Scrolling would move what the user is looking at, and that is not the
      // list. Let the items move instead.
      this.base += shift;
      this.place();
      if (shift !== 0) this.scheduleRender();
      return;
    }
    const position = this.position;
    // The user stopped in the room kept free above the first item, with no
    // item in view. Show the first item instead of nothing.
    const stranded = position + this.viewport.height() <= 0;
    // Not worth a write: the scroll position cannot hold fractions this small.
    if (!stranded && Math.abs(shift) < 1) return;
    const wanted = this.viewport.scrollElement.scrollTop + shift - (stranded ? position : 0);
    this.base += shift;
    // The track has to reach its new height before the browser accepts a
    // position further down.
    this.place();
    this.setScrollTop(wanted);
  };

  /** Where the first item belongs within the track when nothing is being made up for. */
  private get restingBase(): number {
    return this.moreBefore && this.index.length > 0 ? this.headroom : 0;
  }

  /** Moves the list down with a pull, lets it glide back on release, and tells the caller. */
  private showPull(onPull: (pull: PullState) => void, pull: PullState): void {
    const { style } = this.track;
    style.transition = pull.released ? "transform 200ms ease-out" : "";
    style.transform = pull.released || pull.distance === 0 ? "" : `translateY(${pull.distance}px)`;
    this.tell(() => onPull(pull));
  }

  /** Calls `onStartReached` and `onEndReached` when the viewport has come close to an end with more to load. */
  private reportEnds(): void {
    // An empty list has no ends to be close to.
    if (this.index.length === 0 || !this.isOnScreen()) return;
    const top = this.position;
    const bottom = top + this.viewport.height();
    const first = this.index.keyAt(0);
    const last = this.index.keyAt(this.index.length - 1);
    const nearStart = this.moreBefore && top < this.loadThreshold;
    const nearEnd = this.moreAfter && this.index.totalHeight - bottom < this.loadThreshold;
    // By the time the caller hears of it, it may have been told there is no more.
    if (nearStart && first !== this.startReachedFor) {
      this.tell(() => {
        if (this.moreBefore) this.onStartReached?.();
      });
    }
    if (nearEnd && last !== this.endReachedFor) {
      this.tell(() => {
        if (this.moreAfter) this.onEndReached?.();
      });
    }
    this.startReachedFor = nearStart ? first : undefined;
    this.endReachedFor = nearEnd ? last : undefined;
  }

  private reportVisibleRange(): void {
    const range = this.visibleRange;
    const reported = this.reportedRange;
    if (range.start === reported.start && range.end === reported.end) return;
    this.reportedRange = range;
    this.tell(() => this.onVisibleRangeChange?.(range));
  }

  /**
   * Tells the caller something, once the list is done with what it is doing:
   * the caller is free to change the list in response.
   */
  private tell(notify: () => void): void {
    queueMicrotask(() => {
      if (!this.destroyed) notify();
    });
  }

  /** Whether the list is laid out: not hidden, and not in a scroller without height. */
  private isOnScreen(): boolean {
    return this.viewport.height() > 0 && this.track.getClientRects().length > 0;
  }

  /**
   * How far the top edge of the viewport is below the top of the track. Taken
   * from where things are on screen, not from the scroll position, so it also
   * holds when other content comes before the list.
   */
  private get depth(): number {
    return this.viewport.top() - this.track.getBoundingClientRect().top;
  }

  /** How far the top edge of the viewport is below the start of the first item. */
  private get position(): number {
    return this.depth - this.base;
  }

  /**
   * Whether the top of the viewport shows what comes before the list, such as
   * a page header, and not the list. A pixel of slack absorbs rounding.
   */
  private isAboveList(): boolean {
    return this.depth < -1;
  }

  /** The items that intersect the viewport, extended by the overscan. */
  private rangeToRender(): ItemRange {
    const top = this.position;
    const bottom = top + this.viewport.height();
    return this.index.range(top - this.overscan, bottom + this.overscan);
  }

  /** Sizes the track and moves the slice to the first rendered item. */
  private place(): void {
    this.track.style.height = `${Math.max(0, this.base + this.index.totalHeight)}px`;
    // Never less than the height of the container from the first item down,
    // so that a short list in a scroller of its own can still be scrolled
    // until its first item is at the top.
    this.track.style.minHeight = `calc(100% + ${this.base}px)`;
    // While a scroll is being made up for, the first items can lie above the
    // track. Cut them off at its top edge, and only there, so that they do
    // not cover what comes before the list.
    this.track.style.clipPath = this.base < 0 ? "inset(0 -100vw -100vh -100vw)" : "";
    this.slice.style.top = `${this.base + this.index.offsetOf(this.range.start)}px`;
  }

  /**
   * Scrolls to a destination, at once or in a glide. `distance` tells how far
   * away it is at any moment, and `hold` names the point to keep in place
   * once the list is there.
   *
   * A glide asks for the distance again on every frame, because it changes on
   * the way: items that come into view are measured, and items may be added.
   * That is how it arrives where the browser's own smooth scrolling, which
   * is told its destination once, comes to rest somewhere else.
   *
   * What is far away is jumped to first, short of the last stretch. A glide
   * past thousands of items would render every one of them and show none.
   *
   * A finger or mouse button that comes down during a glide ends it, as it
   * would be the one to decide where the scroll goes from there.
   */
  private scrollTowards(distance: () => number, smooth = false, hold?: ItemPoint<K>): void {
    this.stopGliding();
    if (!smooth) {
      this.scrollBy(distance());
      this.target = hold;
      return;
    }
    const reach = GLIDE_REACH * this.viewport.height();
    const far = distance();
    if (Math.abs(far) > reach) this.scrollBy(far - Math.sign(far) * reach);

    const start = performance.now();
    // A press that is under way when the glide begins is likely the one that asked for it.
    let pressed = this.activity.steered;
    let eased = 0;
    const frame = (now: number): void => {
      if (this.activity.steered && !pressed) return;
      pressed = this.activity.steered;
      // A frame can have begun before the glide was asked for within it.
      const time = Math.min(1, Math.max(0, now - start) / GLIDE_DURATION);
      // Fast at first, then slowing down.
      const easedNow = 1 - (1 - time) ** 3;
      // Items measured on the way are made up for as during any scroll. Put
      // them back now and not when the glide is over: nobody is scrolling but
      // the list, and the destination may lie where they have yet to make room.
      this.rebase();
      // Of what is left, cover the share that is due in this frame. In the last one that is all of it.
      this.scrollBy((distance() * (easedNow - eased)) / (1 - eased));
      eased = easedNow;
      // Rounding makes this 1 a moment before the time is up, and nothing would be left to share out after that.
      if (eased === 1) this.target = hold;
      else this.glideFrame = requestAnimationFrame(frame);
    };
    this.glideFrame = requestAnimationFrame(frame);
  }

  private stopGliding(): void {
    cancelAnimationFrame(this.glideFrame);
    this.glideFrame = 0;
  }

  /** Scrolls by `distance` and renders what is there, without waiting for the scroll event. */
  private scrollBy(distance: number): void {
    this.setScrollTop(this.viewport.scrollElement.scrollTop + distance);
    this.target = undefined;
    this.setAtEnd(this.isAtEnd());
    this.render();
  }

  /**
   * Sets the scroll position, at once. A scroller styled with
   * `scroll-behavior: smooth` would glide there if it were merely assigned,
   * while the items have already been placed for having arrived.
   *
   * The browser rounds the position, and the items move by the remainder, so
   * that they end up where the exact position would have shown them and not
   * a fraction of a pixel off.
   */
  private setScrollTop(wanted: number): void {
    const { scrollElement } = this.viewport;
    scrollElement.scrollTo({ top: wanted, behavior: "instant" });
    this.lastScrollTop = scrollElement.scrollTop;
    const rounding = this.lastScrollTop - wanted;
    // A larger difference means the position ran into the start or the end,
    // and there is nothing to keep.
    if (rounding !== 0 && Math.abs(rounding) < 1) {
      this.base += rounding;
      this.place();
    }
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

  /** Renders on the next frame, however often this is called until then. */
  private readonly scheduleRender = (): void => {
    this.scheduledRender ||= requestAnimationFrame(this.render);
  };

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
