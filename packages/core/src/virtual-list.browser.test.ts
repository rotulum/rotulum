import { expect, onTestFinished, test } from "vitest";
import { userEvent } from "vitest/browser";
import { appendBlock, mountScroller, nextFrames } from "../test/dom.js";
import {
  ESTIMATE,
  VIEWPORT,
  countScrollWrites,
  createList,
  firstVisibleKey,
  holdMouse,
  itemElements,
  keyAtViewportY,
  keysFrom,
  listKeys,
  renderedKeys,
  scrollTopNear,
  scrollingStopped,
  settle,
  viewportTop,
} from "../test/list-harness.js";
import type { Harness, ListOptions } from "../test/list-harness.js";
import { VirtualList } from "./virtual-list.js";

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

test("takes the measured height of rendered items, and assumes the others to be like them", async () => {
  const harness = createList(10_000);
  const { list, scroller } = harness;
  await settle(harness);
  // Thirteen items were rendered and measured at 50px; ten of them cover the range now.
  expect(list.renderedRange).toEqual({ start: 0, end: 10 });
  expect(list.items.heightAt(12)).toBe(50);
  // No other item has been rendered. They count as 50px too, not as the 40px estimate.
  expect(list.items.heightAt(9_999)).toBe(50);
  expect(list.items.totalHeight).toBe(10_000 * 50);
  expect(scroller.scrollHeight).toBe(list.items.totalHeight);
});

test("assumes unmeasured items to be about as tall as the measured ones are on average", async () => {
  // 30px and 70px in turn: 50px on average.
  const harness = createList(10_000, (key) => (key % 2 === 0 ? 30 : 70));
  await settle(harness);
  const assumed = harness.list.items.heightAt(9_999);
  expect(assumed).toBeGreaterThan(45);
  expect(assumed).toBeLessThan(55);
});

test("starts from the estimate it is given", () => {
  const { list, scroller } = createList(1_000, () => 20, { estimatedItemHeight: 20 });
  // 300px of viewport plus 200px below it, at 20px per item.
  expect(list.renderedRange).toEqual({ start: 0, end: 25 });
  expect(scroller.scrollHeight).toBe(1_000 * 20);
});

test("does not change its assumption over a small shift in the average", async () => {
  const harness = createList(10_000);
  const { list, resize } = harness;
  await settle(harness);
  expect(list.items.heightAt(9_999)).toBe(50);

  // One of ten measured items grows by 5px: the average moves by one percent.
  resize(3, 55);
  await expect.poll(() => list.items.heightAt(3)).toBe(55);
  await nextFrames(3);

  expect(list.items.heightAt(9_999)).toBe(50);
  expect(list.items.totalHeight).toBe(10_000 * 50 + 5);
});

test("keeps the estimate when it is told nothing better", async () => {
  // Items without height say nothing about the others.
  const harness = createList(100, () => 0);
  await expect.poll(() => harness.list.items.heightAt(0)).toBe(0);
  await nextFrames(3);
  expect(harness.list.items.heightAt(99)).toBe(ESTIMATE);
  expect(itemElements(harness.scroller).length).toBeLessThan(100);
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
  expect(scroller.scrollHeight).toBe(Math.round(list.items.totalHeight));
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
  scroller.style.overscrollBehaviorY = "none";
  const disposed: number[] = [];
  const list = new VirtualList<number>({ scroller, renderItem: (key) => () => disposed.push(key) });
  list.insert(0, [1, 2, 3]);
  expect(scroller.style.overflowAnchor).toBe("none");
  expect(scroller.style.overscrollBehaviorY).toBe("contain");

  list.destroy();

  expect(scroller.childElementCount).toBe(0);
  expect(disposed).toEqual([1, 2, 3]);
  expect(scroller.style.overflowAnchor).toBe("auto");
  expect(scroller.style.overscrollBehaviorY).toBe("none");
});

/**
 * Puts a list into a scrollable page and scrolls the list to its end, so that
 * a further scroll down either stays in the list or moves the page.
 */
async function createListAtItsEndInAPage(options: ListOptions): Promise<{ page: HTMLElement; scroller: HTMLElement }> {
  const harness = createList(50, () => ESTIMATE, options);
  const { scroller } = harness;
  const page = document.createElement("div");
  page.style.cssText = "height: 400px; overflow-y: auto;";
  document.body.append(page);
  onTestFinished(() => page.remove());
  page.append(scroller);
  appendBlock(page, 1_000);

  scroller.scrollTop = 50 * ESTIMATE;
  await settle(harness);
  await scrollingStopped();
  expect(scroller.scrollTop).toBe(50 * ESTIMATE - VIEWPORT);
  return { page, scroller };
}

test("a scroll that reaches the end of the list stays in the list", async () => {
  const { page, scroller } = await createListAtItsEndInAPage({});
  await userEvent.wheel(scroller, { delta: { y: 300 } });
  await nextFrames(10);
  expect(page.scrollTop).toBe(0);
});

test("a scroll that reaches the end of the list carries on into the page when asked to", async () => {
  const { page, scroller } = await createListAtItsEndInAPage({ containOverscroll: false });
  expect(scroller.style.overscrollBehaviorY).toBe("");
  await userEvent.wheel(scroller, { delta: { y: 300 } });
  await expect.poll(() => page.scrollTop).toBe(300);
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
  await scrollTopNear(scroller, () => list.items.offsetOf(20));
  expect(viewportTop(scroller, 0)).toBeCloseTo(0, 1);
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

test("changes below the top of the viewport do not scroll when everything above is measured", async () => {
  // Fractional heights: the position must not be rewritten over rounding noise.
  const harness = createList(200, (key) => 20 + (key % 7) * 12.5);
  const { list, scroller, resize } = harness;
  // Scroll down in steps small enough to render, and so measure, every item on the way.
  for (const scrollTop of [0, 250, 500, 750, 1_020]) {
    scroller.scrollTop = scrollTop;
    await settle(harness);
  }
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

test("the item cut off by the top edge can change height without moving what is below it", async () => {
  const harness = await createScrolledList();
  const { list, scroller, resize } = harness;
  // Item 25 has its first 20px above the top edge. Item 26 is the first to start in view.
  expect(viewportTop(scroller, 26)).toBe(20);

  resize(25, 100);

  await expect.poll(() => list.items.heightAt(25)).toBe(100);
  await settle(harness);
  expect(viewportTop(scroller, 26)).toBeCloseTo(20, 1);
  expect(viewportTop(scroller, 25)).toBeCloseTo(-80, 1);
});

test("an item taller than the viewport is held by its top when nothing else starts in view", async () => {
  const harness = createList(50, (key) => (key === 5 ? 900 : ESTIMATE));
  const { list, scroller, resize } = harness;
  for (const scrollTop of [0, 250, 5 * ESTIMATE + 300]) {
    scroller.scrollTop = scrollTop;
    await settle(harness);
  }
  await scrollingStopped();
  // Item 5 fills the viewport: it starts 300px above it and ends 300px below it.
  const before = viewportTop(scroller, 5);

  resize(5, 1_000);

  await expect.poll(() => list.items.heightAt(5)).toBe(1_000);
  expect(viewportTop(scroller, 5)).toBeCloseTo(before, 1);
});

test("an item above the viewport that changes height does not move the view", async () => {
  const harness = await createScrolledList();
  const { list, scroller, resize } = harness;

  // Item 23 is above the viewport, but rendered as part of the overscan.
  resize(23, 120);

  await expect.poll(() => list.items.heightAt(23)).toBe(120);
  await settle(harness);
  // The scroll position follows item 25, wherever the new height and the new
  // average of the measured heights have moved it.
  await scrollTopNear(scroller, () => list.items.offsetOf(25) + 20);
  expect(list.items.offsetOf(25)).toBeGreaterThan(25 * ESTIMATE + 80);
  expect(viewportTop(scroller, 25)).toBeCloseTo(-20, 1);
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

test("keeps its place while hidden, also when items are added above it meanwhile", async () => {
  const harness = await createScrolledList();
  const { list, scroller } = harness;

  scroller.style.display = "none";
  await nextFrames(2);
  list.insert(0, keysFrom(1_000, 20));
  await scrollingStopped();
  scroller.style.display = "";
  await settle(harness);
  await scrollingStopped();

  expect(firstVisibleKey(harness)).toBe(25);
  expect(viewportTop(scroller, 25)).toBe(-20);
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
  expect(viewportTop(scroller, key)).toBeCloseTo(before, 1);
  await scrollTopNear(scroller, () => list.items.offsetOf(list.items.indexOf(key)) - before);
  await scrollingStopped();
  expect(scrollWrites()).toBe(1);
});

test("a scroll that goes on after the mouse lets go, as a flick does, is left alone until it is over", async () => {
  const harness = createList(200);
  const { list, scroller } = harness;
  scroller.scrollTop = 2_000;
  await settle(harness);
  await scrollingStopped();
  const release = holdMouse(scroller);
  // Ten items arrive above the viewport and are made up for.
  list.insert(0, keysFrom(1_000, 10));
  const key = firstVisibleKey(harness);
  release();

  scroller.scrollTop -= 100;
  const scrollWrites = countScrollWrites(scroller);
  // Three frames are long before the scroll counts as over.
  await nextFrames(3);
  expect(scrollWrites()).toBe(0);
  expect(viewportTop(scroller, key)).toBe(100);

  await expect.poll(() => scrollWrites()).toBe(1);
  expect(viewportTop(scroller, key)).toBe(100);
});

test("catching up moves nothing on screen, also in a scroller that is styled to scroll smoothly", async () => {
  const harness = createList(200);
  const { list, scroller } = harness;
  scroller.scrollTop = 2_000;
  await settle(harness);
  await scrollingStopped();
  scroller.style.scrollBehavior = "smooth";
  const release = holdMouse(scroller);
  // Ten items arrive above the viewport and are made up for.
  list.insert(0, keysFrom(1_000, 10));
  const key = firstVisibleKey(harness);
  const before = viewportTop(scroller, key);
  const scrollTop = scroller.scrollTop;
  const scrollWrites = countScrollWrites(scroller);

  release();

  // The write that puts the items back is there at once: the style does not
  // turn it into a glide, during which the items would be out of place.
  await expect.poll(() => scrollWrites()).toBe(1);
  expect(scroller.scrollTop).toBe(scrollTop + list.items.offsetOf(10));
  expect(viewportTop(scroller, key)).toBe(before);
});

test("catching up does not move the items by a fraction of a pixel", async () => {
  const harness = createList(2_000, (key) => 30.3 + (key % 5) * 7.7);
  const { scroller } = harness;
  scroller.scrollTop = 40_000;
  await settle(harness);
  await scrollingStopped();
  const release = holdMouse(scroller);
  const scrollTop = scroller.scrollTop;
  await userEvent.wheel(scroller, { delta: { y: -700 } });
  await expect.poll(() => scroller.scrollTop).toBe(scrollTop - 700);
  await settle(harness);
  const scrollWrites = countScrollWrites(scroller);
  const key = firstVisibleKey(harness);
  const before = viewportTop(scroller, key);

  release();

  await expect.poll(() => scrollWrites()).toBe(1);
  expect(viewportTop(scroller, key)).toBeCloseTo(before, 1);
});

test("items cut off above the start during a scroll become reachable once it stops", async () => {
  // The first five items are 100px tall and all others 60px.
  const harness = createList(200, (key) => (key < 5 ? 100 : 60));
  const { scroller } = harness;
  scroller.scrollTop = 400;
  await settle(harness);
  await scrollingStopped();
  // Only 60px items have been measured, so every item counts as 60px: the
  // ten items above the viewport take 600px instead of the 400px first assumed.
  expect(scroller.scrollTop).toBe(600);
  const release = holdMouse(scroller);

  // Scroll to the top in steps, so that the first five items are measured
  // while they are still above the viewport. They are 200px taller in total.
  for (let scrollTop = 500; scrollTop >= 0; scrollTop -= 100) {
    await userEvent.wheel(scroller, { delta: { y: -100 } });
    await expect.poll(() => scroller.scrollTop).toBe(scrollTop);
    await settle(harness);
  }

  // The scroll position has reached 0, yet the first 200px of the list are above it.
  expect(firstVisibleKey(harness)).toBe(2);
  expect(viewportTop(scroller, 2)).toBeCloseTo(0, 1);

  release();

  await scrollTopNear(scroller, () => 200);
  expect(viewportTop(scroller, 2)).toBeCloseTo(0, 1);
  scroller.scrollTop = 0;
  await settle(harness);
  expect(viewportTop(scroller, 0)).toBe(0);
});

test("the end of the list is where scrolling ends, also while a scroll is being made up for", async () => {
  // The first ten items are 100px tall and all others 60px.
  const harness = createList(200, (key) => (key < 10 ? 100 : 60));
  const { scroller } = harness;
  scroller.scrollTop = 400;
  await settle(harness);
  await scrollingStopped();
  const release = holdMouse(scroller);
  // More of the tall items are measured above the viewport and made up for.
  const scrollTop = scroller.scrollTop;
  await userEvent.wheel(scroller, { delta: { y: -200 } });
  await expect.poll(() => scroller.scrollTop).toBe(scrollTop - 200);
  await settle(harness);

  // Jump to the end twice: the first jump can land short of it, because the
  // last items are only measured once they are rendered.
  for (let jump = 0; jump < 2; jump++) {
    scroller.scrollTop = 1_000_000;
    await settle(harness);
  }

  const gapBelowLastItem = (): number => VIEWPORT - (viewportTop(scroller, 199) + 60);
  expect(Math.abs(gapBelowLastItem())).toBeLessThan(1);
  release();
  await scrollingStopped();
  expect(Math.abs(gapBelowLastItem())).toBeLessThan(1);
});
