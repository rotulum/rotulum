/**
 * Going somewhere in a glide: `smooth` on the `scrollTo…` methods.
 */
import { expect, test } from "vitest";
import { nextFrames } from "../test/dom.js";
import {
  VIEWPORT,
  countScrollWrites,
  createList,
  firstVisibleKey,
  holdMouse,
  keysFrom,
  scrollingStopped,
  settle,
  viewportTop,
} from "../test/list-harness.js";
import type { Harness } from "../test/list-harness.js";

/** Real heights between 30px and 90px against an estimate of 40px. */
const uneven = (key: number): number => 30 + (key % 5) * 15;

/** Waits until a glide is over and the list has come to rest. */
async function arrived(harness: Harness): Promise<void> {
  // A glide takes 300 ms.
  await new Promise((resolve) => setTimeout(resolve, 400));
  await settle(harness);
  await scrollingStopped();
}

/** How far the end of the list is from the bottom of the viewport. */
function distanceToEnd(scroller: HTMLElement): number {
  return scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
}

test("glides to an item nearby instead of jumping, and lines it up", async () => {
  // Every item is 50px tall.
  const harness = createList(200);
  const { list, scroller } = harness;
  await settle(harness);
  await scrollingStopped();

  list.scrollToIndex(8, { smooth: true });

  // Nothing has moved yet, and the way there goes through the places in between.
  expect(viewportTop(scroller, 8)).toBe(400);
  const onTheWay: number[] = [];
  while (viewportTop(scroller, 8) > 0.5) {
    await nextFrames(1);
    onTheWay.push(viewportTop(scroller, 8));
  }
  expect(onTheWay.length).toBeGreaterThan(3);
  expect(onTheWay).toEqual([...onTheWay].sort((a, b) => b - a));
  await arrived(harness);
  expect(viewportTop(scroller, 8)).toBeCloseTo(0, 1);
});

test("arrives at an item far away, whatever the items on the way turn out to measure", async () => {
  const harness = createList(10_000, uneven);
  const { list, scroller, disposed } = harness;
  await settle(harness);

  list.scrollToIndex(5_000, { smooth: true });

  // It is close already, with the last stretch still to go.
  const startsAt = firstVisibleKey(harness);
  expect(startsAt).toBeGreaterThan(4_950);
  expect(startsAt).toBeLessThan(5_000);
  await arrived(harness);
  expect(firstVisibleKey(harness)).toBe(5_000);
  expect(viewportTop(scroller, 5_000)).toBeCloseTo(0, 1);
  // The five thousand items on the way were never rendered.
  expect(disposed.length).toBeLessThan(100);

  // And back up, to the bottom of the viewport this time. Item 100 is 30px tall.
  list.scrollToIndex(100, { align: "end", smooth: true });
  expect(firstVisibleKey(harness)).toBeGreaterThan(100);
  expect(firstVisibleKey(harness)).toBeLessThan(150);
  await arrived(harness);
  expect(viewportTop(scroller, 100)).toBeCloseTo(VIEWPORT - 30, 1);

  // As after a jump, the item stays lined up when something above it in view changes height.
  harness.resize(99, 100);
  await settle(harness);
  expect(viewportTop(scroller, 100)).toBeCloseTo(VIEWPORT - 30, 1);
});

test("a glide to the end arrives at the end, also when items are added on the way", async () => {
  const atEnd: boolean[] = [];
  const harness = createList(200, uneven, { followEnd: true, onAtEndChange: (now) => atEnd.push(now) });
  const { list, scroller } = harness;
  // A list that follows its end starts there. Go and read something older.
  list.scrollToIndex(20);
  await settle(harness);
  await scrollingStopped();

  list.scrollToEnd({ smooth: true });
  await nextFrames(3);
  expect(distanceToEnd(scroller)).toBeGreaterThan(1);
  list.insert(list.items.length, keysFrom(200, 5));

  await arrived(harness);
  expect(firstVisibleKey(harness)).toBeGreaterThan(195);
  expect(distanceToEnd(scroller)).toBeLessThanOrEqual(1);
  expect(list.atEnd).toBe(true);
  expect(atEnd.at(-1)).toBe(true);
});

test("a glide to the start arrives at the first item, below the room kept for what can still be loaded", async () => {
  const harness = createList(200, uneven, { onStartReached() {} });
  const { list, scroller } = harness;
  list.scrollToIndex(20);
  await settle(harness);
  await scrollingStopped();

  list.scrollToStart({ smooth: true });

  await arrived(harness);
  expect(viewportTop(scroller, 0)).toBeCloseTo(0, 1);
});

test("a glide to the start arrives there, also when the first items turn out taller than assumed", async () => {
  // The first thirty items are 120px tall and all others 40px.
  const harness = createList(2_000, (key) => (key < 30 ? 120 : 40));
  const { list, scroller } = harness;
  list.scrollToIndex(1_000);
  await settle(harness);
  await scrollingStopped();

  // On the way up, items are measured at three times what they were assumed
  // to be, which leaves less room above the viewport than there are items.
  list.scrollToStart({ smooth: true });

  await arrived(harness);
  expect(firstVisibleKey(harness)).toBe(0);
  expect(viewportTop(scroller, 0)).toBeCloseTo(0, 1);
});

test("a finger or mouse button that comes down during a glide ends it", async () => {
  const harness = createList(200);
  const { list, scroller } = harness;
  await settle(harness);
  await scrollingStopped();

  list.scrollToIndex(8, { smooth: true });
  await nextFrames(3);
  const release = holdMouse(scroller);
  await nextFrames(1);
  const stoppedAt = scroller.scrollTop;
  const scrollWrites = countScrollWrites(scroller);

  await new Promise((resolve) => setTimeout(resolve, 400));
  expect(stoppedAt).toBeGreaterThan(0);
  expect(stoppedAt).toBeLessThan(400);
  expect(scroller.scrollTop).toBe(stoppedAt);
  expect(scrollWrites()).toBe(0);
  release();
});

test("a press that is under way when a glide begins does not end it", async () => {
  const harness = createList(200);
  const { list, scroller } = harness;
  await settle(harness);
  await scrollingStopped();

  // As when the glide is asked for from a handler of that very press.
  const release = holdMouse(scroller);
  list.scrollToIndex(8, { smooth: true });
  await nextFrames(2);
  release();

  await arrived(harness);
  expect(viewportTop(scroller, 8)).toBeCloseTo(0, 1);
});

test("going somewhere else takes the place of a glide", async () => {
  const harness = createList(200);
  const { list, scroller } = harness;
  await settle(harness);
  await scrollingStopped();

  list.scrollToIndex(8, { smooth: true });
  await nextFrames(3);
  list.scrollToIndex(100);

  await arrived(harness);
  expect(viewportTop(scroller, 100)).toBe(0);
});

test("a glide ends with the list", async () => {
  const harness = createList(200);
  const { list, scroller } = harness;
  await settle(harness);
  await scrollingStopped();

  list.scrollToIndex(8, { smooth: true });
  await nextFrames(3);
  const scrollWrites = countScrollWrites(scroller);
  list.destroy();

  await new Promise((resolve) => setTimeout(resolve, 400));
  expect(scrollWrites()).toBe(0);
});

test("an item that is removed while the list glides to it leaves the list where it is", async () => {
  const harness = createList(200);
  const { list, scroller } = harness;
  await settle(harness);
  await scrollingStopped();

  list.scrollToIndex(8, { smooth: true });
  await nextFrames(3);
  list.remove(8);
  await nextFrames(1);
  const key = firstVisibleKey(harness);
  const stoppedAt = viewportTop(scroller, key);

  await arrived(harness);
  expect(key).toBeLessThan(8);
  expect(firstVisibleKey(harness)).toBe(key);
  expect(viewportTop(scroller, key)).toBe(stoppedAt);
});
