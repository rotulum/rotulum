/** Telling the caller when to load more, and keeping room for what is loaded before the first item. */
import { expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { nextFrames } from "../test/dom.js";
import {
  ESTIMATE,
  VIEWPORT,
  countScrollWrites,
  createList,
  holdMouse,
  keyAtViewportY,
  keysFrom,
  scrollingStopped,
  settle,
  viewportTop,
} from "../test/list-harness.js";
import type { Harness, ListOptions } from "../test/list-harness.js";

const HEADROOM = 1_000;
const THRESHOLD = 400;

/** Counts calls, as a stand-in for the function that would start a request. */
function counter(): { call: () => void; calls: () => number } {
  let calls = 0;
  return { call: () => void calls++, calls: () => calls };
}

/** A list of 200 items that are exactly as tall as estimated, so item N starts at N * 40px. */
function createLoadingList(options: ListOptions): Harness {
  return createList(200, () => ESTIMATE, { headroom: HEADROOM, loadThreshold: THRESHOLD, ...options });
}

/** Waits long enough for a call to have been made, if one was going to be. */
async function callsMade(): Promise<void> {
  await nextFrames(3);
}

test("the first item rests below the headroom while more can be loaded before it", () => {
  const { scroller } = createLoadingList({ hasMoreBefore: true });
  expect(scroller.scrollTop).toBe(HEADROOM);
  expect(viewportTop(scroller, 0)).toBe(0);
  expect(scroller.scrollHeight).toBe(HEADROOM + 200 * ESTIMATE);
});

test("a short list with more to load before it still starts at its first item", () => {
  const { scroller } = createList(3, () => ESTIMATE, { headroom: HEADROOM, hasMoreBefore: true });
  expect(scroller.scrollTop).toBe(HEADROOM);
  expect(viewportTop(scroller, 0)).toBe(0);
});

test("there is more to load at an end if the list is told what to do when it is reached", () => {
  const { list } = createLoadingList({ onStartReached: () => {} });
  expect(list.hasMoreBefore).toBe(true);
  expect(list.hasMoreAfter).toBe(false);
});

test("says that the start is reached when the viewport comes within the threshold of the first item", async () => {
  const reached = counter();
  const harness = createLoadingList({ onStartReached: reached.call });
  const { scroller } = harness;
  // The list starts at its first item.
  await expect.poll(() => reached.calls()).toBe(1);

  scroller.scrollTop = HEADROOM + 4_000;
  await settle(harness);
  scroller.scrollTop = HEADROOM + THRESHOLD + 1;
  await callsMade();
  expect(reached.calls()).toBe(1);

  scroller.scrollTop = HEADROOM + THRESHOLD - 1;
  await expect.poll(() => reached.calls()).toBe(2);
});

test("says it once while the viewport stays near, and again when other items have become the first", async () => {
  const reached = counter();
  const { list, scroller } = createLoadingList({ onStartReached: reached.call });
  await expect.poll(() => reached.calls()).toBe(1);

  // Scrolling about near the first item is no news.
  scroller.scrollTop = HEADROOM + 100;
  await callsMade();
  scroller.scrollTop = HEADROOM + 50;
  await callsMade();
  expect(reached.calls()).toBe(1);

  // One item arrives: the viewport is still within the threshold of the new first item.
  list.insert(0, [1_000]);
  await expect.poll(() => reached.calls()).toBe(2);

  // Twenty more put the start 800px away, out of the threshold.
  list.insert(0, keysFrom(2_000, 20));
  await callsMade();
  expect(reached.calls()).toBe(2);
});

test("the caller may change the list from inside the call", async () => {
  let pages = 0;
  const harness = createLoadingList({
    onStartReached() {
      // A request that answers at once, three times over.
      pages++;
      harness.list.insert(0, keysFrom(1_000 * pages, 2));
      if (pages === 3) harness.list.hasMoreBefore = false;
    },
  });
  const { list, scroller } = harness;

  await expect.poll(() => list.items.length).toBe(206);
  await scrollingStopped();
  expect(pages).toBe(3);
  // With nothing more to load the headroom is gone, and what was on screen is still there.
  expect(viewportTop(scroller, 0)).toBe(0);
  expect(scroller.scrollTop).toBe(6 * ESTIMATE);
});

test("items loaded during a scroll take the place of the headroom, and the scroll carries on into them", async () => {
  const harness = createLoadingList({ hasMoreBefore: true });
  const { list, scroller } = harness;
  await settle(harness);
  await scrollingStopped();
  const release = holdMouse(scroller);
  const scrollWrites = countScrollWrites(scroller);

  // Twenty items, 800px, arrive in the middle of the scroll.
  list.insert(0, keysFrom(1_000, 20));

  // Nothing moved, and the scroller was not touched.
  expect(viewportTop(scroller, 0)).toBe(0);
  expect(scroller.scrollTop).toBe(HEADROOM);
  expect(scroller.scrollHeight).toBe(HEADROOM + 200 * ESTIMATE);

  // The same scroll reaches the new items.
  await userEvent.wheel(scroller, { delta: { y: -400 } });
  await expect.poll(() => scroller.scrollTop).toBe(HEADROOM - 400);
  await settle(harness);
  expect(viewportTop(scroller, 0)).toBe(400);
  expect(keyAtViewportY(scroller, 0)).toBeGreaterThanOrEqual(1_000);
  expect(scrollWrites()).toBe(0);

  // Once the scroll is over, the headroom is refilled without anything moving.
  release();
  await expect.poll(() => scrollWrites()).toBe(1);
  expect(viewportTop(scroller, 0)).toBe(400);
  expect(scroller.scrollTop).toBe(HEADROOM + 800 - 400);
  expect(scroller.scrollHeight).toBe(HEADROOM + 220 * ESTIMATE);
});

test("stopping above the first item with none in view goes back to the first item", async () => {
  const { scroller } = createLoadingList({ hasMoreBefore: true });
  await scrollingStopped();
  const release = holdMouse(scroller);
  scroller.scrollTop = HEADROOM - VIEWPORT - 200;
  await nextFrames(3);
  expect(scroller.querySelector("[data-key]")).toBeNull();

  release();

  await expect.poll(() => scroller.scrollTop).toBe(HEADROOM);
  // The items follow with the scroll event, before the next paint.
  await expect.poll(() => scroller.querySelector("[data-key]")).not.toBeNull();
  expect(viewportTop(scroller, 0)).toBe(0);
});

test("stopping above the first item with part of the list in view stays there", async () => {
  const { scroller } = createLoadingList({ hasMoreBefore: true });
  await scrollingStopped();
  const release = holdMouse(scroller);
  scroller.scrollTop = HEADROOM - 100;
  await nextFrames(3);
  const scrollWrites = countScrollWrites(scroller);

  release();
  await scrollingStopped();

  expect(scrollWrites()).toBe(0);
  expect(viewportTop(scroller, 0)).toBe(100);
});

/**
 * A list that was told, in the middle of a scroll with the mouse down, that
 * there is nothing more to load. The headroom is still there: taking it away
 * means writing the scroll position.
 */
async function createListThatRanOutDuringScroll(): Promise<Harness & { release: () => void }> {
  const harness = createLoadingList({ hasMoreBefore: true });
  await settle(harness);
  await scrollingStopped();
  const release = holdMouse(harness.scroller);
  harness.list.hasMoreBefore = false;
  expect(harness.scroller.scrollTop).toBe(HEADROOM);
  return { ...harness, release };
}

test("a scroll that runs past the first item with nothing more to load ends at the first item", async () => {
  const { scroller, release } = await createListThatRanOutDuringScroll();
  release();

  // The scroll goes on without the mouse, as a flick or a wheel does, and
  // passes the first item.
  scroller.scrollTop = HEADROOM - 100;
  // Three frames are long before the scroll counts as over.
  await nextFrames(3);

  expect(scroller.scrollTop).toBe(0);
  expect(viewportTop(scroller, 0)).toBe(0);
  expect(scroller.scrollHeight).toBe(200 * ESTIMATE);
});

test("a scroll past the first item is left alone while the mouse steers it, and ends when it lets go", async () => {
  const { scroller, release } = await createListThatRanOutDuringScroll();
  scroller.scrollTop = HEADROOM - 100;
  const scrollWrites = countScrollWrites(scroller);
  await nextFrames(3);
  expect(scrollWrites()).toBe(0);
  expect(viewportTop(scroller, 0)).toBe(100);

  release();

  await expect.poll(() => scroller.scrollTop).toBe(0);
  expect(viewportTop(scroller, 0)).toBe(0);
});

test("a scroll past the first item goes on while more can be loaded there", async () => {
  const harness = createLoadingList({ hasMoreBefore: true });
  const { list, scroller } = harness;
  await settle(harness);
  await scrollingStopped();
  const release = holdMouse(scroller);
  // Twenty items, 800px, arrive in the middle of the scroll and are made up for.
  list.insert(0, keysFrom(1_000, 20));
  release();

  // The scroll goes on without the mouse and passes the first of them.
  scroller.scrollTop = HEADROOM - 800 - 100;
  const scrollWrites = countScrollWrites(scroller);
  await nextFrames(3);

  expect(scrollWrites()).toBe(0);
  expect(viewportTop(scroller, 1_000)).toBe(100);
});

test("gives up the headroom when told that there is nothing more to load, and asks no more", async () => {
  const reached = counter();
  const harness = createLoadingList({ onStartReached: reached.call });
  const { list, scroller } = harness;
  await expect.poll(() => reached.calls()).toBe(1);
  await scrollingStopped();

  list.hasMoreBefore = false;

  expect(scroller.scrollTop).toBe(0);
  expect(viewportTop(scroller, 0)).toBe(0);
  expect(scroller.scrollHeight).toBe(200 * ESTIMATE);
  scroller.scrollTop = 100;
  await callsMade();
  scroller.scrollTop = 0;
  await callsMade();
  expect(reached.calls()).toBe(1);
});

test("asks again once it is told that there is more after all", async () => {
  const reached = counter();
  const { list, scroller } = createLoadingList({ onStartReached: reached.call });
  await expect.poll(() => reached.calls()).toBe(1);
  await scrollingStopped();
  list.hasMoreBefore = false;
  await callsMade();

  list.hasMoreBefore = true;

  await expect.poll(() => reached.calls()).toBe(2);
  await scrollingStopped();
  expect(scroller.scrollTop).toBe(HEADROOM);
});

test("says that the end is reached when the viewport comes within the threshold of the last item", async () => {
  const reached = counter();
  const harness = createLoadingList({ onEndReached: reached.call });
  const { list, scroller } = harness;
  const end = 200 * ESTIMATE - VIEWPORT;
  // No headroom at this end: positions are the plain ones.
  expect(scroller.scrollTop).toBe(0);
  await callsMade();
  expect(reached.calls()).toBe(0);

  scroller.scrollTop = end - THRESHOLD - 1;
  await callsMade();
  expect(reached.calls()).toBe(0);

  scroller.scrollTop = end - THRESHOLD + 1;
  await expect.poll(() => reached.calls()).toBe(1);

  // Twenty more items put the end 800px further away, out of the threshold.
  list.insert(list.items.length, keysFrom(1_000, 20));
  await callsMade();
  expect(reached.calls()).toBe(1);
  expect(scroller.scrollTop).toBe(end - THRESHOLD + 1);

  scroller.scrollTop = 1_000_000;
  await expect.poll(() => reached.calls()).toBe(2);
  list.hasMoreAfter = false;
  scroller.scrollTop -= 10;
  await callsMade();
  expect(reached.calls()).toBe(2);
});

test("does not say anything about the ends of an empty list", async () => {
  const start = counter();
  const end = counter();
  const { list } = createList(0, () => ESTIMATE, { onStartReached: start.call, onEndReached: end.call });
  await callsMade();
  expect([start.calls(), end.calls()]).toEqual([0, 0]);

  // The first items make both ends something to be close to.
  list.insert(0, [1, 2, 3]);
  await expect.poll(() => [start.calls(), end.calls()]).toEqual([1, 1]);
});

test("says nothing while the scroller is hidden, and picks up when it is shown again", async () => {
  const reached = counter();
  const { list, scroller } = createLoadingList({ onStartReached: reached.call });
  await expect.poll(() => reached.calls()).toBe(1);

  scroller.style.display = "none";
  list.insert(0, [1_000]);
  await callsMade();
  expect(reached.calls()).toBe(1);

  scroller.style.display = "";
  await expect.poll(() => reached.calls()).toBe(2);
});

test("says nothing after destroy", async () => {
  const reached = counter();
  const { list, scroller } = createLoadingList({ onStartReached: reached.call });
  await expect.poll(() => reached.calls()).toBe(1);

  // A new first item is news, but not to a list that is gone by then.
  list.insert(0, [1_000]);
  list.destroy();
  scroller.scrollTop = 0;
  await callsMade();

  expect(reached.calls()).toBe(1);
  expect(scroller.childElementCount).toBe(0);
});

test("rejects an invalid threshold or headroom", () => {
  expect(() => createList(0, () => ESTIMATE, { loadThreshold: -1 })).toThrow(RangeError);
  expect(() => createList(0, () => ESTIMATE, { headroom: Number.NaN })).toThrow(RangeError);
});
