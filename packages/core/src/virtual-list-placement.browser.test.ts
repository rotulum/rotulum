/**
 * Lists that are not alone in a scroller of their own: lists that scroll with
 * the page, and lists with other content before them.
 */
import { expect, onTestFinished, test } from "vitest";
import { page as testPage, userEvent } from "vitest/browser";
import { appendBlock, mountScroller, nextFrames } from "../test/dom.js";
import {
  ESTIMATE,
  VIEWPORT,
  bodyOf,
  countScrollWrites,
  createList,
  firstVisibleKey,
  holdMouse,
  itemElements,
  keysFrom,
  listKeys,
  renderedKeys,
  scrollingStopped,
  settle,
  viewportTop,
} from "../test/list-harness.js";
import type { Harness, ListOptions } from "../test/list-harness.js";

const HEADER = 150;
/** The height of the window the tests run in. */
const WINDOW = window.innerHeight;

/**
 * Creates a page that scrolls as a whole: a header, then a list whose items
 * are as tall as estimated unless `heightOf` says otherwise.
 */
function createPageList(
  count: number,
  options: ListOptions = {},
  heightOf: (key: number) => number = () => ESTIMATE,
): Harness & { header: HTMLElement; container: HTMLElement } {
  document.body.style.margin = "0";
  const header = appendBlock(document.body, HEADER);
  const container = document.createElement("div");
  // A fixed width, so that nothing but the list itself can resize the items.
  container.style.width = "320px";
  document.body.append(container);
  onTestFinished(() => {
    header.remove();
    container.remove();
    document.body.style.margin = "";
    window.scrollTo(0, 0);
  });
  const page = document.documentElement;
  const harness = createList(count, heightOf, options, { scroller: page, where: { container } });
  return { ...harness, header, container };
}

test("a list in a page renders the items that are in the window", async () => {
  const harness = createPageList(10_000);
  const { list, scroller } = harness;
  // The header takes 150px of the window; 200px more are rendered below it.
  expect(list.renderedRange).toEqual({ start: 0, end: Math.ceil((WINDOW - HEADER + 200) / ESTIMATE) });
  expect(scroller.scrollHeight).toBe(HEADER + 10_000 * ESTIMATE);
  expect(viewportTop(scroller, 0)).toBe(HEADER);

  scroller.scrollTop = HEADER + 500 * ESTIMATE + 10;
  await settle(harness);

  expect(firstVisibleKey(harness)).toBe(500);
  expect(viewportTop(scroller, 500)).toBe(-10);
  const { start, end } = list.renderedRange;
  expect(renderedKeys(scroller)).toEqual(listKeys(list, start, end));
  expect(itemElements(scroller).length).toBeLessThan(30);
});

test("a list in a page goes to an item at once, also when the page is styled to scroll smoothly", async () => {
  const harness = createPageList(2_000, {}, (key) => 30 + (key % 5) * 15);
  const { list, scroller } = harness;
  // As many pages do, for the links within them.
  scroller.style.scrollBehavior = "smooth";
  onTestFinished(() => void (scroller.style.scrollBehavior = ""));

  list.scrollToIndex(1_000);

  expect(bodyOf(scroller, 1_000)).not.toBeNull();
  await settle(harness);
  await scrollingStopped();
  expect(viewportTop(scroller, 1_000)).toBeCloseTo(0, 1);
});

test("a list in a page glides to an item when asked to", async () => {
  const harness = createPageList(2_000, {}, (key) => 30 + (key % 5) * 15);
  const { list, scroller } = harness;

  list.scrollToIndex(1_000, { smooth: true });

  // Close to it at once, and on it a moment later.
  expect(firstVisibleKey(harness)).toBeGreaterThan(900);
  expect(firstVisibleKey(harness)).toBeLessThan(1_000);
  await new Promise((resolve) => setTimeout(resolve, 400));
  await settle(harness);
  await scrollingStopped();
  expect(viewportTop(scroller, 1_000)).toBeCloseTo(0, 1);
});

test("a list in a page keeps its items in place when items are added before them", async () => {
  const harness = createPageList(200);
  const { list, scroller } = harness;
  scroller.scrollTop = HEADER + 25 * ESTIMATE + 20;
  await settle(harness);
  await scrollingStopped();

  list.insert(0, keysFrom(1_000, 20));

  expect(viewportTop(scroller, 25)).toBe(-20);
  expect(scroller.scrollTop).toBe(HEADER + 45 * ESTIMATE + 20);
});

test("a list in a page does not write the scroll position during a scroll", async () => {
  // Real heights between 30px and 90px against an estimate of 40px.
  const harness = createPageList(2_000, {}, (key) => 30 + (key % 5) * 15);
  const { scroller } = harness;
  scroller.scrollTop = 40_000;
  await settle(harness);
  await scrollingStopped();
  const release = holdMouse(scroller);
  const scrollWrites = countScrollWrites(scroller);

  for (let step = 0; step < 5; step++) {
    const key = firstVisibleKey(harness) + 3;
    const before = viewportTop(scroller, key);
    await userEvent.wheel(bodyOf(scroller, key)!, { delta: { y: -120 } });
    await expect.poll(() => viewportTop(scroller, key) - before).toBeCloseTo(120, 1);
    await settle(harness);
  }
  await scrollingStopped();
  expect(scrollWrites()).toBe(0);

  const key = firstVisibleKey(harness);
  const before = viewportTop(scroller, key);
  release();
  await expect.poll(() => scrollWrites()).toBe(1);
  expect(viewportTop(scroller, key)).toBeCloseTo(before, 1);
});

test("leaves the page where it is while the user is above the list", async () => {
  const harness = createPageList(200);
  const { list, scroller } = harness;
  await settle(harness);
  await scrollingStopped();
  const scrollWrites = countScrollWrites(scroller);

  // The header is at the top of the window. New items push the others down,
  // as they would in any page.
  list.insert(0, keysFrom(1_000, 5));
  await settle(harness);
  await scrollingStopped();

  expect(scroller.scrollTop).toBe(0);
  expect(scrollWrites()).toBe(0);
  expect(viewportTop(scroller, 1_000)).toBe(HEADER);
  expect(viewportTop(scroller, 0)).toBe(HEADER + 5 * ESTIMATE);
});

test("shows new items at once while the user is above the list, also in the middle of a scroll", async () => {
  const harness = createPageList(200);
  const { list, scroller } = harness;
  await settle(harness);
  await scrollingStopped();
  holdMouse(scroller);

  list.insert(0, keysFrom(1_000, 5));

  expect(viewportTop(scroller, 1_000)).toBe(HEADER);
  expect(viewportTop(scroller, 0)).toBe(HEADER + 5 * ESTIMATE);
});

test("puts the headroom between what precedes the list and its first item, without scrolling", async () => {
  const harness = createPageList(200, { hasMoreBefore: true, headroom: 1_000 });
  const { list, scroller } = harness;
  await scrollingStopped();

  expect(scroller.scrollTop).toBe(0);
  expect(scroller.scrollHeight).toBe(HEADER + 1_000 + 200 * ESTIMATE);
  // The first item is 1,150px down the page, out of the window.
  expect(list.renderedRange).toEqual({ start: 0, end: 0 });

  scroller.scrollTop = HEADER + 1_000;
  await settle(harness);
  expect(viewportTop(scroller, 0)).toBe(0);
});

test("stopping in the headroom of a list in a page goes back to its first item", async () => {
  const harness = createPageList(200, { hasMoreBefore: true, headroom: 1_000 });
  const { scroller } = harness;
  await scrollingStopped();
  const release = holdMouse(scroller);
  // Past the header, with the bottom of the window still 100px above the first item.
  scroller.scrollTop = HEADER + 1_000 - WINDOW - 100;
  await nextFrames(3);
  expect(viewportTop(scroller, 0)).toBe(WINDOW + 100);

  release();

  await expect.poll(() => scroller.scrollTop).toBe(HEADER + 1_000);
  await expect.poll(() => bodyOf(scroller, 0)).not.toBeNull();
  expect(viewportTop(scroller, 0)).toBe(0);
});

test("a scroll that runs past the first item of a list in a page finds what precedes the list there", async () => {
  const harness = createPageList(200, { hasMoreBefore: true, headroom: 1_000 });
  const { list, scroller } = harness;
  scroller.scrollTop = HEADER + 1_000;
  await settle(harness);
  await scrollingStopped();
  // Told in the middle of a scroll that there is nothing more, the list keeps the headroom for now.
  const release = holdMouse(scroller);
  list.hasMoreBefore = false;
  expect(viewportTop(scroller, 0)).toBe(0);
  release();

  // The scroll goes on without the mouse and passes the first item.
  scroller.scrollTop = HEADER + 1_000 - 100;
  // Three frames are long before the scroll counts as over.
  await nextFrames(3);

  // The first item has not moved, and the end of the header is above it.
  expect(viewportTop(scroller, 0)).toBe(100);
  expect(scroller.scrollTop).toBe(HEADER - 100);
});

test("items that lie above the track for a while do not cover what precedes the list", async () => {
  // The first five items are 100px tall and all others 60px.
  const harness = createPageList(200, {}, (key) => (key < 5 ? 100 : 60));
  const { header, scroller } = harness;
  scroller.scrollTop = HEADER + 400;
  await settle(harness);
  await scrollingStopped();
  const release = holdMouse(scroller);

  // Scroll back to the top of the page in steps. The first items are measured
  // on the way and turn out taller, which is made up for by moving them up:
  // to where the header is.
  while (scroller.scrollTop > 0) {
    scroller.scrollTop -= 100;
    await settle(harness);
  }
  const inHeader = { x: 100, y: HEADER - 20 };
  const itemsOverHeader = itemElements(scroller).filter((item) => {
    const { top, bottom } = item.getBoundingClientRect();
    return top <= inHeader.y && inHeader.y < bottom;
  });
  expect(itemsOverHeader).toHaveLength(1);
  expect(document.elementFromPoint(inHeader.x, inHeader.y)).toBe(header);

  // Once the scroll is over the items go back below the header, and the page stays put.
  release();
  await expect.poll(() => viewportTop(scroller, 0)).toBe(HEADER);
  expect(scroller.scrollTop).toBe(0);
});

test("a list in a page says so when the window comes near its end", async () => {
  let calls = 0;
  const harness = createPageList(200, { loadThreshold: 400, onEndReached: () => calls++ });
  const { scroller } = harness;
  await nextFrames(3);
  expect(calls).toBe(0);

  scroller.scrollTop = HEADER + 200 * ESTIMATE - WINDOW - 300;
  await expect.poll(() => calls).toBe(1);
});

test("a list in a page renders more when the window grows", async () => {
  const harness = createPageList(10_000);
  const { list } = harness;
  await settle(harness);
  const before = list.renderedRange.end;
  onTestFinished(() => testPage.viewport(window.innerWidth, WINDOW));

  await testPage.viewport(window.innerWidth, WINDOW + 400);

  await expect.poll(() => list.renderedRange.end).toBe(before + 400 / ESTIMATE);
});

test("a hidden list in a page does not ask for more until it is shown", async () => {
  let calls = 0;
  const { list, container } = createPageList(0, { onEndReached: () => calls++ });
  container.style.display = "none";
  // Five items: the end of the list is close to wherever the window is.
  list.insert(0, keysFrom(0, 5));
  await nextFrames(3);
  expect(calls).toBe(0);

  container.style.display = "";
  await expect.poll(() => calls).toBe(1);
});

test("destroying a list in a page leaves the page as it was", () => {
  const page = document.documentElement;
  page.style.overflowAnchor = "auto";
  onTestFinished(() => {
    page.style.overflowAnchor = "";
  });
  const { list, container } = createPageList(50);
  expect(page.style.overflowAnchor).toBe("none");
  // Containing overscroll is for a scroller of the list's own, not for the page.
  expect(page.style.overscrollBehaviorY).toBe("");

  list.destroy();

  expect(container.childElementCount).toBe(0);
  expect(page.style.overflowAnchor).toBe("auto");
});

test("a list needs to be told where it goes", () => {
  expect(() => createList(0, undefined, {}, { scroller: document.documentElement, where: {} })).toThrow(TypeError);
});

// From here on: a list with other content before it, inside a scroller of its own.

/** A 300px scroller holding a 500px block, then the list, then another block. */
function createListBelowABlock(count: number): Harness & { container: HTMLElement } {
  const scroller = mountScroller(VIEWPORT);
  appendBlock(scroller, 500);
  const container = document.createElement("div");
  scroller.append(container);
  appendBlock(scroller, 100);
  const harness = createList(count, () => ESTIMATE, {}, { scroller, where: { scroller, container } });
  return { ...harness, container };
}

test("a list below other content in its scroller renders once it scrolls into reach", async () => {
  const harness = createListBelowABlock(200);
  const { list, scroller, container } = harness;
  expect(container.querySelector('[data-rotulum="track"]')).not.toBeNull();
  // The list starts 500px down: beyond the 300px viewport and its 200px of overscan.
  expect(list.renderedRange).toEqual({ start: 0, end: 0 });
  expect(scroller.scrollHeight).toBe(500 + 200 * ESTIMATE + 100);

  scroller.scrollTop = 400;
  await settle(harness);

  expect(viewportTop(scroller, 0)).toBe(100);
  expect(list.renderedRange).toEqual({ start: 0, end: 10 });
});

test("a list below other content keeps its items in place only while the list is at the top of the viewport", async () => {
  const harness = createListBelowABlock(200);
  const { list, scroller } = harness;
  scroller.scrollTop = 400;
  await settle(harness);
  await scrollingStopped();

  // The block is at the top of the viewport: the list grows downwards.
  list.insert(0, [1_000]);
  await scrollingStopped();
  expect(scroller.scrollTop).toBe(400);
  expect(viewportTop(scroller, 0)).toBe(100 + ESTIMATE);

  // Now the list is: the item under the top edge stays where it is.
  scroller.scrollTop = 500 + 25 * ESTIMATE;
  await settle(harness);
  await scrollingStopped();
  const key = firstVisibleKey(harness);
  list.insert(0, [1_001]);
  await scrollingStopped();
  expect(viewportTop(scroller, key)).toBe(0);
  expect(scroller.scrollTop).toBe(500 + 26 * ESTIMATE);
});

test("takes the border of the scroller into account", async () => {
  const scroller = mountScroller(VIEWPORT);
  scroller.style.border = "10px solid";
  const harness = createList(200, () => ESTIMATE, {}, { scroller, where: { scroller } });
  const { list } = harness;
  await settle(harness);
  await scrollingStopped();

  // The first item is right at the top of the viewport, not above it: it is held in place.
  list.insert(0, [1_000]);
  await scrollingStopped();

  expect(scroller.scrollTop).toBe(ESTIMATE);
  expect(firstVisibleKey(harness)).toBe(0);
});

test("takes the padding of the scroller into account", async () => {
  const scroller = mountScroller(VIEWPORT);
  scroller.style.paddingTop = "50px";
  const harness = createList(200, () => ESTIMATE, {}, { scroller, where: { scroller } });
  const { list } = harness;
  expect(viewportTop(scroller, 0)).toBe(50);
  // The padding adds to the 300px of the scroller: 300px for items, and 200px
  // of overscan below, at 40px per item.
  expect(list.renderedRange).toEqual({ start: 0, end: 13 });

  scroller.scrollTop = 50 + 25 * ESTIMATE;
  await settle(harness);
  expect(firstVisibleKey(harness)).toBe(25);
  expect(viewportTop(scroller, 25)).toBe(0);
});
