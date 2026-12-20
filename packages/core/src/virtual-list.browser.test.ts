import { expect, onTestFinished, test } from "vitest";
import { userEvent } from "vitest/browser";
import { mountScroller, nextFrames } from "../test/dom.js";
import { VirtualList } from "./virtual-list.js";

const ESTIMATE = 40;
const OVERSCAN = 200;
const VIEWPORT = 300;

interface Harness {
  list: VirtualList<number>;
  scroller: HTMLElement;
  /** Keys whose `renderItem` cleanup has run, in order. */
  disposed: number[];
  /** The real height each item is rendered with. */
  heightOf: (key: number) => number;
  /** Changes the real height of an item, whether it is rendered or not. */
  resize: (key: number, height: number) => void;
}

/**
 * Creates a list of `count` items keyed 0, 1, 2, ... in a 300px tall scroller.
 * Each item renders its key as text and gets its height from `heightOf`.
 */
function createList(count: number, initialHeightOf: (key: number) => number = () => 50): Harness {
  const scroller = mountScroller(VIEWPORT);
  const disposed: number[] = [];
  const resized = new Map<number, number>();
  const heightOf = (key: number): number => resized.get(key) ?? initialHeightOf(key);
  const resize = (key: number, height: number): void => {
    resized.set(key, height);
    const body = bodyOf(scroller, key);
    if (body) body.style.height = `${height}px`;
  };
  const list = new VirtualList<number>({
    scroller,
    estimatedItemHeight: ESTIMATE,
    overscan: OVERSCAN,
    renderItem(key, element) {
      const body = document.createElement("div");
      body.dataset.key = String(key);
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
function bodyOf(scroller: HTMLElement, key: number): HTMLElement | null {
  return scroller.querySelector<HTMLElement>(`[data-key="${key}"]`);
}

/** How far below the top edge of the viewport an item is. Negative when it starts above it. */
function viewportTop(scroller: HTMLElement, key: number): number {
  return bodyOf(scroller, key)!.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
}

/** The key of the item shown `y` pixels below the top edge of the viewport. */
function keyAtViewportY(scroller: HTMLElement, y: number): number {
  const target = scroller.getBoundingClientRect().top + y;
  const bodies = Array.from(scroller.querySelectorAll<HTMLElement>("[data-key]"));
  const body = bodies.find((el) => el.getBoundingClientRect().bottom > target);
  return Number(body!.dataset.key);
}

/** The key of the item under the top edge of the viewport. */
function firstVisibleKey({ scroller }: Harness): number {
  return keyAtViewportY(scroller, 0);
}

/**
 * Counts how often the scroll position is written from here on. A write can
 * interrupt a scroll the user has in progress, even when it changes nothing.
 */
function countScrollWrites(scroller: HTMLElement): () => number {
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
  return () => count;
}

function keysFrom(first: number, count: number): number[] {
  return Array.from({ length: count }, (_, i) => first + i);
}

function itemElements(scroller: HTMLElement): HTMLElement[] {
  return Array.from(scroller.querySelectorAll<HTMLElement>('[data-rotulum="item"]'));
}

function renderedKeys(scroller: HTMLElement): number[] {
  return itemElements(scroller).map((element) => Number(element.textContent));
}

function listKeys(list: VirtualList<number>, start: number, end: number): number[] {
  return Array.from({ length: end - start }, (_, i) => list.items.keyAt(start + i));
}

/**
 * Waits until every rendered item has been measured and the rendered items
 * are exactly those within the viewport and its overscan.
 */
async function settle({ list, scroller, heightOf }: Harness): Promise<void> {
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
      const viewport = scroller.getBoundingClientRect();
      const top = viewport.top - OVERSCAN;
      const bottom = viewport.top + scroller.clientHeight + OVERSCAN;
      const reachesTop = start === 0 || first.top <= top;
      const reachesBottom = end === list.items.length || last.bottom >= bottom;
      const nothingExtra = first.bottom > top && last.top < bottom;
      return reachesTop && reachesBottom && nothingExtra ? "settled" : "rendering";
    })
    .toBe("settled");
}

/** Waits until the list no longer counts the scroller as being scrolled. */
async function scrollingStopped(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 250));
}

/**
 * Makes the list see a pressed mouse button, as during a scrollbar drag, until
 * the returned function is called.
 */
function holdMouse(scroller: HTMLElement): () => void {
  scroller.dispatchEvent(new MouseEvent("mousedown"));
  return () => window.dispatchEvent(new MouseEvent("mouseup"));
}

test("renders only the items near the viewport, as soon as they are inserted", () => {
  const { list, scroller } = createList(10_000);
  // 300px of viewport plus 200px below it, at the estimated 40px per item.
  expect(list.renderedRange).toEqual({ start: 0, end: 13 });
  expect(renderedKeys(scroller)).toEqual(listKeys(list, 0, 13));
  expect(scroller.scrollHeight).toBe(10_000 * ESTIMATE);
});

test("renders nothing for an empty list", () => {
  const { list, scroller } = createList(0);
  expect(list.renderedRange).toEqual({ start: 0, end: 0 });
  expect(itemElements(scroller)).toEqual([]);
  expect(scroller.scrollHeight).toBe(VIEWPORT);
});

test("replaces the estimate with the measured height", async () => {
  const harness = createList(10_000);
  const { list, scroller } = harness;
  await settle(harness);
  // Thirteen items were rendered and measured at 50px; ten of them cover the range now.
  expect(list.renderedRange).toEqual({ start: 0, end: 10 });
  expect(list.items.heightAt(12)).toBe(50);
  expect(list.items.heightAt(13)).toBe(ESTIMATE);
  expect(list.items.totalHeight).toBe(13 * 50 + 9_987 * ESTIMATE);
  expect(scroller.scrollHeight).toBe(list.items.totalHeight);
});

test("renders more items when they turn out smaller than estimated", async () => {
  const harness = createList(10_000, () => 20);
  await settle(harness);
  // The same 500px now take 25 items of 20px instead of 13 estimated at 40px.
  expect(harness.list.renderedRange).toEqual({ start: 0, end: 25 });
  expect(renderedKeys(harness.scroller)).toEqual(listKeys(harness.list, 0, 25));
});

test("places every rendered item at its offset", async () => {
  // Heights in half pixels, which layout represents exactly.
  const harness = createList(1_000, (key) => 20 + (key % 7) * 12.5);
  const { list, scroller } = harness;
  scroller.scrollTop = 7_000;
  await settle(harness);
  await scrollingStopped();

  const trackTop = scroller.querySelector('[data-rotulum="track"]')!.getBoundingClientRect().top;
  const tops = itemElements(scroller).map((el) => el.getBoundingClientRect().top - trackTop);
  const { start, end } = list.renderedRange;
  const offsets = listKeys(list, start, end).map((_, i) => list.items.offsetOf(start + i));
  expect(start).toBeGreaterThan(0);
  // Exact relative to each other, and within the rounding of the scroll position overall.
  expect(tops.map((top) => top - tops[0]!)).toEqual(offsets.map((offset) => offset - offsets[0]!));
  expect(Math.abs(tops[0]! - offsets[0]!)).toBeLessThan(1);
});

test("scrolling swaps the rendered items", async () => {
  const harness = createList(10_000);
  const { list, scroller, disposed } = harness;
  await settle(harness);
  const before = renderedKeys(scroller);

  scroller.scrollTop = 100_000;
  await settle(harness);

  const { start, end } = list.renderedRange;
  expect(start).toBeLessThanOrEqual(list.items.indexAt(100_000));
  expect(end).toBeGreaterThan(list.items.indexAt(100_000 + VIEWPORT - 1));
  expect(renderedKeys(scroller)).toEqual(listKeys(list, start, end));
  expect(itemElements(scroller).length).toBeLessThan(20);
  expect(disposed).toEqual(expect.arrayContaining(before));
});

test("follows real wheel input", async () => {
  const harness = createList(10_000);
  const { list, scroller } = harness;
  await userEvent.wheel(scroller, { delta: { y: 900 } });
  await expect.poll(() => scroller.scrollTop).toBe(900);
  await settle(harness);
  const { start, end } = list.renderedRange;
  expect(start).toBeGreaterThan(0);
  expect(renderedKeys(scroller)).toEqual(listKeys(list, start, end));
});

test("keeps the document in list order when items are inserted and removed", () => {
  const { list, scroller } = createList(5);
  expect(renderedKeys(scroller)).toEqual([0, 1, 2, 3, 4]);
  list.insert(2, [100, 101]);
  expect(renderedKeys(scroller)).toEqual([0, 1, 100, 101, 2, 3, 4]);
  list.insert(0, [200]);
  expect(renderedKeys(scroller)).toEqual([200, 0, 1, 100, 101, 2, 3, 4]);
  list.remove(1, 3);
  expect(renderedKeys(scroller)).toEqual([200, 101, 2, 3, 4]);
  list.insert(list.items.length, [300]);
  expect(renderedKeys(scroller)).toEqual([200, 101, 2, 3, 4, 300]);
});

test("cleans up items that are removed, and leaves the others mounted", () => {
  const { list, scroller, disposed } = createList(5);
  const kept = itemElements(scroller)[4];
  list.remove(1, 2);
  expect(disposed).toEqual([1, 2]);
  expect(itemElements(scroller)[2]).toBe(kept);
});

test("an item that changes height moves the items after it", async () => {
  const harness = createList(100);
  const { list, scroller } = harness;
  await settle(harness);
  const [first, second] = itemElements(scroller) as [HTMLElement, HTMLElement];

  (first.firstElementChild as HTMLElement).style.height = "150px";

  await expect.poll(() => list.items.heightAt(0)).toBe(150);
  expect(list.items.offsetOf(1)).toBe(150);
  expect(second.getBoundingClientRect().top - first.getBoundingClientRect().top).toBe(150);
  expect(scroller.scrollHeight).toBe(list.items.totalHeight);
});

test("renders more items when the scroller grows", async () => {
  const harness = createList(10_000);
  const { list, scroller } = harness;
  await settle(harness);
  scroller.style.height = "900px";
  await settle(harness);
  // 900px of viewport plus 200px below it, at the measured 50px per item.
  expect(list.renderedRange).toEqual({ start: 0, end: 22 });
});

test("keeps measured heights while the scroller is hidden", async () => {
  const harness = createList(100);
  const { list, scroller } = harness;
  await settle(harness);
  scroller.style.display = "none";
  await nextFrames(3);
  expect(list.items.heightAt(0)).toBe(50);
  scroller.style.display = "";
  await settle(harness);
  expect(list.renderedRange).toEqual({ start: 0, end: 10 });
});

test("destroy removes everything the list added", async () => {
  const scroller = mountScroller(VIEWPORT);
  scroller.style.overflowAnchor = "auto";
  const disposed: number[] = [];
  const list = new VirtualList<number>({ scroller, renderItem: (key) => () => disposed.push(key) });
  list.insert(0, [1, 2, 3]);
  expect(scroller.style.overflowAnchor).toBe("none");

  list.destroy();

  expect(scroller.childElementCount).toBe(0);
  expect(disposed).toEqual([1, 2, 3]);
  expect(scroller.style.overflowAnchor).toBe("auto");
});

test("rejects invalid options", () => {
  const scroller = mountScroller(VIEWPORT);
  const renderItem = (): void => {};
  expect(() => new VirtualList({ scroller, renderItem, estimatedItemHeight: 0 })).toThrow(RangeError);
  expect(() => new VirtualList({ scroller, renderItem, overscan: -1 })).toThrow(RangeError);
  expect(scroller.childElementCount).toBe(0);
});

// From here on: what is on screen stays where it is when things above it change.

/**
 * A list whose items are exactly as tall as estimated, so item N starts at
 * N * 40px, scrolled until item 25 is under the top edge with 20px of it
 * hidden. Keys from 1,000 up are 60px tall, for items added during a test.
 */
async function createScrolledList(): Promise<Harness> {
  const harness = createList(200, (key) => (key >= 1_000 ? 60 : ESTIMATE));
  harness.scroller.scrollTop = 25 * ESTIMATE + 20;
  await settle(harness);
  await scrollingStopped();
  expect(firstVisibleKey(harness)).toBe(25);
  expect(viewportTop(harness.scroller, 25)).toBe(-20);
  return harness;
}

test("prepending keeps the visible items where they are", async () => {
  const harness = await createScrolledList();
  const { list, scroller } = harness;

  list.insert(0, keysFrom(1_000, 20));

  expect(viewportTop(scroller, 25)).toBe(-20);
  expect(scroller.scrollTop).toBe(1_020 + 20 * ESTIMATE);
  await settle(harness);
  expect(viewportTop(scroller, 25)).toBe(-20);
});

test("prepending while scrolled to the bottom keeps the visible items where they are", async () => {
  const harness = await createScrolledList();
  const { list, scroller } = harness;
  scroller.scrollTop = 200 * ESTIMATE;
  await settle(harness);
  await scrollingStopped();
  // 8,000px of items in a 300px viewport: the last position is 7,700px.
  expect(scroller.scrollTop).toBe(7_700);
  const key = firstVisibleKey(harness);
  const before = viewportTop(scroller, key);

  list.insert(0, keysFrom(1_000, 20));

  expect(viewportTop(scroller, key)).toBe(before);
  expect(scroller.scrollTop).toBe(7_700 + 20 * ESTIMATE);
});

test("prepending at the very top keeps showing the same items once the new ones are measured", async () => {
  const harness = createList(200, (key) => (key >= 1_000 ? 60 : ESTIMATE));
  const { list, scroller } = harness;
  await settle(harness);

  list.insert(0, keysFrom(1_000, 20));
  await settle(harness);

  // The new items just above the viewport are rendered, and 60px tall instead of 40px.
  expect(list.items.heightAt(19)).toBe(60);
  expect(viewportTop(scroller, 0)).toBe(0);
  await expect.poll(() => scroller.scrollTop).toBe(list.items.offsetOf(20));
});

test("a list shorter than the viewport shows what is prepended", async () => {
  const harness = createList(3);
  const { list, scroller } = harness;
  await settle(harness);

  list.insert(0, [1_000]);
  await settle(harness);

  expect(scroller.scrollTop).toBe(0);
  expect(viewportTop(scroller, 1_000)).toBe(0);
  expect(viewportTop(scroller, 0)).toBe(50);
});

test("changes below the top of the viewport do not scroll", async () => {
  // Fractional heights: the position must not be rewritten over rounding noise.
  const harness = createList(200, (key) => 20 + (key % 7) * 12.5);
  const { list, scroller, resize } = harness;
  scroller.scrollTop = 1_020;
  await settle(harness);
  await scrollingStopped();
  const scrollTop = scroller.scrollTop;
  const scrollWrites = countScrollWrites(scroller);
  const below = list.items.indexOf(firstVisibleKey(harness)) + 2;

  list.insert(below, [1_000]);
  list.remove(below + 1);
  list.insert(list.items.length, [1_001]);
  resize(list.items.keyAt(below + 2), 200);
  await settle(harness);
  await nextFrames(3);

  expect(scroller.scrollTop).toBe(scrollTop);
  expect(scrollWrites()).toBe(0);
});

test("removing items above the viewport keeps the visible items where they are", async () => {
  const harness = await createScrolledList();
  const { list, scroller } = harness;

  list.remove(3, 10);

  expect(viewportTop(scroller, 25)).toBe(-20);
  expect(scroller.scrollTop).toBe(1_020 - 10 * ESTIMATE);
  await settle(harness);
  expect(viewportTop(scroller, 25)).toBe(-20);
});

test("removing the first visible item holds the next remaining one in place", async () => {
  const harness = await createScrolledList();
  const { list, scroller } = harness;
  // Items 23 to 26 go, the one under the top edge among them. Item 27 is the first to stay.
  expect(viewportTop(scroller, 27)).toBe(60);

  list.remove(23, 4);

  expect(viewportTop(scroller, 27)).toBe(60);
  await settle(harness);
  expect(viewportTop(scroller, 27)).toBe(60);
});

test("removing everything from the first visible item on scrolls back to what is left", async () => {
  const harness = await createScrolledList();
  const { list, scroller } = harness;

  list.remove(10, 190);
  await settle(harness);

  // Ten items of 40px remain in a 300px viewport.
  expect(scroller.scrollTop).toBe(100);
  expect(list.renderedRange).toEqual({ start: 0, end: 10 });
});

test("an item above the viewport that changes height does not move the view", async () => {
  const harness = await createScrolledList();
  const { list, scroller, resize } = harness;

  // Item 23 is above the viewport, but rendered as part of the overscan.
  resize(23, 120);

  await expect.poll(() => list.items.heightAt(23)).toBe(120);
  await settle(harness);
  expect(viewportTop(scroller, 25)).toBe(-20);
  await expect.poll(() => scroller.scrollTop).toBe(1_020 + 80);
});

test("scrolling up through items of unknown height moves the content by exactly the wheel distance", async () => {
  // Real heights between 30px and 90px against an estimate of 40px.
  const harness = createList(2_000, (key) => 30 + (key % 5) * 15);
  const { scroller } = harness;
  scroller.scrollTop = 40_000;
  await settle(harness);

  for (let step = 0; step < 15; step++) {
    // Watch an item in the middle of the viewport.
    const key = keyAtViewportY(scroller, VIEWPORT / 2);
    const before = viewportTop(scroller, key);

    await userEvent.wheel(scroller, { delta: { y: -120 } });

    await expect.poll(() => viewportTop(scroller, key) - before).toBe(120);
    await settle(harness);
    expect(viewportTop(scroller, key) - before).toBe(120);
  }
});

// From here on: the scroll position is not written while the user is scrolling.

test("leaves the scroll position alone during a scroll and catches up afterwards", async () => {
  // Real heights between 30px and 90px against an estimate of 40px.
  const harness = createList(2_000, (key) => 30 + (key % 5) * 15);
  const { list, scroller } = harness;
  scroller.scrollTop = 40_000;
  await settle(harness);
  await scrollingStopped();
  const release = holdMouse(scroller);
  const scrollWrites = countScrollWrites(scroller);

  for (let step = 0; step < 10; step++) {
    const key = keyAtViewportY(scroller, VIEWPORT / 2);
    const before = viewportTop(scroller, key);
    await userEvent.wheel(scroller, { delta: { y: -120 } });
    await expect.poll(() => viewportTop(scroller, key) - before).toBe(120);
    await settle(harness);
  }
  await scrollingStopped();
  expect(scrollWrites()).toBe(0);

  const key = firstVisibleKey(harness);
  const before = viewportTop(scroller, key);
  release();

  // One write puts the items back where they belong, and nothing moves on screen.
  await expect.poll(() => scrollWrites()).toBe(1);
  expect(viewportTop(scroller, key)).toBe(before);
  expect(scroller.scrollTop).toBe(list.items.offsetOf(list.items.indexOf(key)) - before);
  await scrollingStopped();
  expect(scrollWrites()).toBe(1);
});

test("catching up does not move the items by a fraction of a pixel", async () => {
  const harness = createList(2_000, (key) => 30.3 + (key % 5) * 7.7);
  const { scroller } = harness;
  scroller.scrollTop = 40_000;
  await settle(harness);
  await scrollingStopped();
  const release = holdMouse(scroller);
  await userEvent.wheel(scroller, { delta: { y: -700 } });
  await settle(harness);
  const scrollWrites = countScrollWrites(scroller);
  const key = firstVisibleKey(harness);
  const before = viewportTop(scroller, key);

  release();

  await expect.poll(() => scrollWrites()).toBe(1);
  expect(viewportTop(scroller, key)).toBeCloseTo(before, 1);
});

test("items cut off above the start during a scroll become reachable once it stops", async () => {
  // Every item is 60px tall, 20px more than estimated.
  const harness = createList(200, () => 60);
  const { scroller } = harness;
  scroller.scrollTop = 400;
  await settle(harness);
  await scrollingStopped();
  // The five items just above the viewport were measured: 100px more than assumed.
  expect(scroller.scrollTop).toBe(500);
  const release = holdMouse(scroller);

  // Scroll to the top in steps, so that items 0 to 4 are measured while they
  // are still above the viewport. They add another 100px.
  for (let scrollTop = 400; scrollTop >= 0; scrollTop -= 100) {
    await userEvent.wheel(scroller, { delta: { y: -100 } });
    await expect.poll(() => scroller.scrollTop).toBe(scrollTop);
    await settle(harness);
  }

  // The scroll position has reached 0, yet the first 100px of the list are above it.
  expect(firstVisibleKey(harness)).toBe(1);
  expect(viewportTop(scroller, 1)).toBe(-40);

  release();

  await expect.poll(() => scroller.scrollTop).toBe(100);
  expect(viewportTop(scroller, 1)).toBe(-40);
  scroller.scrollTop = 0;
  await settle(harness);
  expect(viewportTop(scroller, 0)).toBe(0);
});

test("the end of the list is where scrolling ends, also while a scroll is being made up for", async () => {
  // Every item is 60px tall, 20px more than estimated.
  const harness = createList(200, () => 60);
  const { scroller } = harness;
  scroller.scrollTop = 400;
  await settle(harness);
  await scrollingStopped();
  const release = holdMouse(scroller);
  // Three more items are measured above the viewport and made up for.
  await userEvent.wheel(scroller, { delta: { y: -200 } });
  await settle(harness);

  // Jump to the end twice: the first jump lands short of it, because the last
  // items are only measured, and found to be taller, once they are rendered.
  for (let jump = 0; jump < 2; jump++) {
    scroller.scrollTop = 1_000_000;
    await settle(harness);
  }

  expect(viewportTop(scroller, 199) + 60).toBe(VIEWPORT);
  release();
  await scrollingStopped();
  expect(viewportTop(scroller, 199) + 60).toBe(VIEWPORT);
});
