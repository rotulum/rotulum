import { expect, onTestFinished } from "vitest";
import { VirtualList } from "../src/virtual-list.js";
import type { VirtualListOptions } from "../src/virtual-list.js";
import { mountScroller } from "./dom.js";

export const ESTIMATE = 40;
export const OVERSCAN = 200;
export const VIEWPORT = 300;

export interface Harness {
  list: VirtualList<number>;
  scroller: HTMLElement;
  /** Keys whose `renderItem` cleanup has run, in order. */
  disposed: number[];
  /** The real height each item is rendered with. */
  heightOf: (key: number) => number;
  /** Changes the real height of an item, whether it is rendered or not. */
  resize: (key: number, height: number) => void;
}

/** Options a test may pass on to the list. */
export type ListOptions = Omit<VirtualListOptions<number>, "scroller" | "container" | "renderItem">;

/** Where a test puts its list. */
export interface Placement {
  /** What scrolls: an element, or `document.documentElement` for the page. */
  scroller: HTMLElement;
  /** What the list is told about it. */
  where: Pick<VirtualListOptions<number>, "scroller" | "container">;
}

/**
 * Creates a list of `count` items keyed 0, 1, 2, ..., in a 300px tall scroller
 * unless `placement` says otherwise. Each item renders its key as text and
 * gets its height from `heightOf`.
 */
export function createList(
  count: number,
  initialHeightOf: (key: number) => number = () => 50,
  options: ListOptions = {},
  placement?: Placement,
): Harness {
  const scroller = placement ? placement.scroller : mountScroller(VIEWPORT);
  const where = placement ? placement.where : { scroller };
  const disposed: number[] = [];
  const resized = new Map<number, number>();
  const heightOf = (key: number): number => resized.get(key) ?? initialHeightOf(key);
  const resize = (key: number, height: number): void => {
    resized.set(key, height);
    const body = bodyOf(scroller, key);
    if (body) body.style.height = `${height}px`;
  };
  const list = new VirtualList<number>({
    ...where,
    estimatedItemHeight: ESTIMATE,
    overscan: OVERSCAN,
    ...options,
    renderItem(key, element) {
      const body = document.createElement("div");
      body.dataset.key = String(key);
      // Lets input helpers such as `userEvent.wheel` find a single item again.
      body.dataset.testid = `item-${key}`;
      body.textContent = String(key);
      body.style.height = `${heightOf(key)}px`;
      element.append(body);
      return () => disposed.push(key);
    },
  });
  onTestFinished(() => list.destroy());
  list.insert(0, keysFrom(0, count));
  return { list, scroller, disposed, heightOf, resize };
}

/** The element an item's content was rendered into, if the item is in the document. */
export function bodyOf(scroller: HTMLElement, key: number): HTMLElement | null {
  return scroller.querySelector<HTMLElement>(`[data-key="${key}"]`);
}

/** The top edge of what `scroller` shows: the inside of its border, or the window when it is the page. */
function viewportEdge(scroller: HTMLElement): number {
  if (scroller === document.documentElement) return 0;
  return scroller.getBoundingClientRect().top + scroller.clientTop;
}

/** How far below the top edge of the viewport an item is. Negative when it starts above it. */
export function viewportTop(scroller: HTMLElement, key: number): number {
  return bodyOf(scroller, key)!.getBoundingClientRect().top - viewportEdge(scroller);
}

/** The key of the item shown `y` pixels below the top edge of the viewport. */
export function keyAtViewportY(scroller: HTMLElement, y: number): number {
  const target = viewportEdge(scroller) + y;
  const bodies = Array.from(scroller.querySelectorAll<HTMLElement>("[data-key]"));
  const body = bodies.find((el) => el.getBoundingClientRect().bottom > target);
  return Number(body!.dataset.key);
}

/** The key of the item under the top edge of the viewport. */
export function firstVisibleKey({ scroller }: Harness): number {
  return keyAtViewportY(scroller, 0);
}

/**
 * Counts how often the scroll position is written from here on, by assigning
 * `scrollTop` or by calling `scrollTo`. A write can interrupt a scroll the
 * user has in progress, even when it changes nothing.
 */
export function countScrollWrites(scroller: HTMLElement): () => number {
  const native = Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop")!;
  let count = 0;
  Object.defineProperty(scroller, "scrollTop", {
    configurable: true,
    get: () => native.get!.call(scroller),
    set(value: number) {
      count++;
      native.set!.call(scroller, value);
    },
  });
  scroller.scrollTo = (...where: unknown[]): void => {
    count++;
    Reflect.apply(Element.prototype.scrollTo, scroller, where);
  };
  return () => count;
}

export function keysFrom(first: number, count: number): number[] {
  return Array.from({ length: count }, (_, i) => first + i);
}

export function itemElements(scroller: HTMLElement): HTMLElement[] {
  return Array.from(scroller.querySelectorAll<HTMLElement>('[data-rotulum="item"]'));
}

export function renderedKeys(scroller: HTMLElement): number[] {
  return itemElements(scroller).map((element) => Number(element.textContent));
}

export function listKeys(list: VirtualList<number>, start: number, end: number): number[] {
  return Array.from({ length: end - start }, (_, i) => list.items.keyAt(start + i));
}

/**
 * Waits until every rendered item has been measured and the rendered items
 * are exactly those within the viewport and its overscan.
 */
export async function settle({ list, scroller, heightOf }: Harness): Promise<void> {
  await expect
    .poll(() => {
      const { start, end } = list.renderedRange;
      if (start === end) return list.items.length === 0 ? "settled" : "rendering";
      for (let i = start; i < end; i++) {
        // Layout keeps heights in 1/64 pixels, so a measurement can be that far off.
        const difference = list.items.heightAt(i) - heightOf(list.items.keyAt(i));
        if (Math.abs(difference) > 1 / 64) return "measuring";
      }
      const elements = itemElements(scroller);
      const first = elements[0]!.getBoundingClientRect();
      const last = elements.at(-1)!.getBoundingClientRect();
      const top = viewportEdge(scroller) - OVERSCAN;
      const bottom = viewportEdge(scroller) + scroller.clientHeight + OVERSCAN;
      const reachesTop = start === 0 || first.top <= top;
      const reachesBottom = end === list.items.length || last.bottom >= bottom;
      const nothingExtra = first.bottom > top && last.top < bottom;
      return reachesTop && reachesBottom && nothingExtra ? "settled" : "rendering";
    })
    .toBe("settled");
}

/**
 * Waits until the scroll position is where `expected` says, give or take the
 * rounding of scroll positions.
 */
export async function scrollTopNear(scroller: HTMLElement, expected: () => number): Promise<void> {
  await expect.poll(() => Math.abs(scroller.scrollTop - expected())).toBeLessThan(1);
}

/** Waits until the list no longer counts the scroller as being scrolled. */
export async function scrollingStopped(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 250));
}

/**
 * Makes the list see a pressed mouse button, as during a scrollbar drag, until
 * the returned function is called.
 */
export function holdMouse(scroller: HTMLElement): () => void {
  scroller.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
  return () => window.dispatchEvent(new MouseEvent("mouseup"));
}
