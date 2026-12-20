/**
 * What a list is scrolled in: an element with its own overflow, or the page.
 * The two differ in where their events arrive and how their size is read.
 */
export interface Viewport {
  /** Receives the scroll events, and the touches and mouse presses that scroll. */
  readonly eventTarget: HTMLElement | Window;
  /** The element whose `scrollTop` is the scroll position. */
  readonly scrollElement: HTMLElement;
  /** The top edge of the visible area, in the coordinates of `getBoundingClientRect`. */
  top(): number;
  /** The height of the visible area. */
  height(): number;
  /** Calls `callback` whenever the visible area changes size. Returns a function that stops it. */
  onResize(callback: () => void): () => void;
}

/** The visible area of an element that scrolls its own content. */
export function elementViewport(scroller: HTMLElement): Viewport {
  return {
    eventTarget: scroller,
    scrollElement: scroller,
    // Below the top border: content scrolls under the padding, not under the border.
    top: () => scroller.getBoundingClientRect().top + scroller.clientTop,
    height: () => scroller.clientHeight,
    onResize(callback) {
      const observer = new ResizeObserver(() => callback());
      observer.observe(scroller);
      return () => observer.disconnect();
    },
  };
}

/** The visible area of the page, for a list that scrolls with the document. */
export function pageViewport(): Viewport {
  return {
    // Scroll events of the page are dispatched on the document and bubble to the window.
    eventTarget: window,
    scrollElement: (document.scrollingElement ?? document.documentElement) as HTMLElement,
    top: () => 0,
    // Unlike the height of the root element, this follows the browser toolbars
    // that slide away on phones.
    height: () => window.innerHeight,
    onResize(callback) {
      window.addEventListener("resize", callback);
      return () => window.removeEventListener("resize", callback);
    },
  };
}
