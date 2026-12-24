/** What a chat needs on top of a list: updating items, going to an item, and staying at the end. */
import { expect, test } from "vitest";
import { nextFrames, touchEvent } from "../test/dom.js";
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
  renderedKeys,
  scrollingStopped,
  settle,
  viewportTop,
} from "../test/list-harness.js";
import type { Harness, ListOptions } from "../test/list-harness.js";

/** How far the bottom of the item `key`, `height` tall, is above the bottom edge of the viewport. */
function gapBelow(scroller: HTMLElement, key: number, height: number): number {
  return scroller.clientHeight - (viewportTop(scroller, key) + height);
}

test("update renders an item again, into the same emptied element", async () => {
  const harness = createList(5);
  const { list, scroller, disposed } = harness;
  await settle(harness);
  const element = itemElements(scroller)[2]!;
  const oldBody = bodyOf(scroller, 2);

  list.update(2);

  expect(itemElements(scroller)[2]).toBe(element);
  expect(element.childElementCount).toBe(1);
  expect(bodyOf(scroller, 2)).not.toBe(oldBody);
  expect(disposed).toEqual([2]);
});

test("update with a key gives the item that key, in the same place and at the same height", async () => {
  const harness = createList(5);
  const { list, scroller, disposed } = harness;
  await settle(harness);
  const element = itemElements(scroller)[2]!;

  list.update(2, 100);

  expect(renderedKeys(scroller)).toEqual([0, 1, 100, 3, 4]);
  expect(itemElements(scroller)[2]).toBe(element);
  expect(list.items.indexOf(100)).toBe(2);
  expect(list.items.has(2)).toBe(false);
  expect(list.items.heightAt(2)).toBe(50);
  expect(disposed).toEqual([2]);

  // From now on it is item 100 in every respect: it stays mounted when the
  // list renders again, and is cleaned up under that key.
  list.insert(list.items.length, [200]);
  expect(itemElements(scroller)[2]).toBe(element);
  list.remove(2);
  expect(disposed).toEqual([2, 100]);
});

test("an updated item that comes out at another height is measured again", async () => {
  const harness = createList(5, (key) => (key >= 100 ? 90 : 50));
  const { list, scroller } = harness;
  await settle(harness);

  list.update(2, 100);

  await expect.poll(() => list.items.heightAt(2)).toBe(90);
  expect(viewportTop(scroller, 3)).toBe(50 + 50 + 90);
});

test("update of an item that is not rendered only changes its key", () => {
  const { list, disposed } = createList(10_000);
  list.update(5_000, -1);
  expect(list.items.indexOf(-1)).toBe(5_000);
  list.update(5_000);
  expect(disposed).toEqual([]);
});

test("update rejects a key that is taken and leaves the item as it was", () => {
  const { list, scroller, disposed } = createList(5);
  expect(() => list.update(2, 3)).toThrow("Duplicate key: 3");
  expect(() => list.update(5)).toThrow(RangeError);
  expect(renderedKeys(scroller)).toEqual([0, 1, 2, 3, 4]);
  expect(disposed).toEqual([]);
});

// From here on: going to an item.

test("scrollToIndex puts an item at the top of the viewport, however tall its neighbours turn out to be", async () => {
  // Real heights between 30px and 90px against an estimate of 40px.
  const harness = createList(10_000, (key) => 30 + (key % 5) * 15);
  const { list, scroller } = harness;

  list.scrollToIndex(5_000);

  // The item is rendered at once. The items above it are measured before the
  // next paint, and made up for.
  expect(bodyOf(scroller, 5_000)).not.toBeNull();
  await settle(harness);
  await scrollingStopped();
  expect(viewportTop(scroller, 5_000)).toBeCloseTo(0, 1);
  expect(firstVisibleKey(harness)).toBe(5_000);
});

test("scrollToIndex arrives at once, also in a scroller that is styled to scroll smoothly", async () => {
  // Real heights between 30px and 90px against an estimate of 40px.
  const harness = createList(10_000, (key) => 30 + (key % 5) * 15);
  const { list, scroller } = harness;
  scroller.style.scrollBehavior = "smooth";

  list.scrollToIndex(5_000);

  expect(bodyOf(scroller, 5_000)).not.toBeNull();
  await settle(harness);
  await scrollingStopped();
  expect(viewportTop(scroller, 5_000)).toBeCloseTo(0, 1);
  expect(firstVisibleKey(harness)).toBe(5_000);
});

test("scrollToIndex lines an item up exactly, also where the scroll position cannot", async () => {
  // Heights with fractions, so that items start at fractions of a pixel.
  const harness = createList(2_000, (key) => 30.3 + (key % 5) * 7.7);
  const { list, scroller } = harness;
  await settle(harness);

  for (const index of [501, 502, 503]) {
    list.scrollToIndex(index);
    await settle(harness);
    await scrollingStopped();
    expect(viewportTop(scroller, index)).toBeCloseTo(0, 1);
  }
});

test("scrollToIndex goes as far as the list can be scrolled", async () => {
  const harness = createList(200, () => ESTIMATE);
  const { list, scroller } = harness;
  list.scrollToIndex(199);
  expect(scroller.scrollTop).toBe(200 * ESTIMATE - VIEWPORT);
  expect(() => list.scrollToIndex(200)).toThrow(RangeError);
});

test("scrollToIndex can put an item in the middle or at the bottom of the viewport", async () => {
  // Real heights between 30px and 90px against an estimate of 40px. Item 5,000 is 30px tall.
  const harness = createList(10_000, (key) => 30 + (key % 5) * 15);
  const { list, scroller } = harness;

  list.scrollToIndex(5_000, "center");
  await settle(harness);
  await scrollingStopped();
  // Within a pixel: scroll positions are rounded.
  expect(Math.abs(viewportTop(scroller, 5_000) + 30 / 2 - VIEWPORT / 2)).toBeLessThan(1);

  list.scrollToIndex(7_000, "end");
  await settle(harness);
  await scrollingStopped();
  expect(Math.abs(viewportTop(scroller, 7_000) + 30 - VIEWPORT)).toBeLessThan(1);
});

test("the item scrolled to stays aligned when items are added above it", async () => {
  const harness = createList(200, () => ESTIMATE);
  const { list, scroller } = harness;
  list.scrollToIndex(100, "center");
  await settle(harness);
  await scrollingStopped();
  const before = viewportTop(scroller, 100);
  expect(before).toBe((VIEWPORT - ESTIMATE) / 2);

  // Items that are 60px tall, also right above item 100: only its own middle is held.
  list.insert(100, [1_000]);
  harness.resize(1_000, 60);
  await settle(harness);
  await scrollingStopped();

  expect(viewportTop(scroller, 100)).toBe(before);
});

test("once the user scrolls, the item scrolled to is no longer what is held", async () => {
  const harness = createList(200, () => ESTIMATE);
  const { list, scroller, resize } = harness;
  list.scrollToIndex(100, "end");
  await settle(harness);
  await scrollingStopped();
  // Item 100 ends at the bottom edge. Scroll on by a few pixels.
  scroller.scrollTop += 10;
  await settle(harness);
  await scrollingStopped();
  const first = firstVisibleKey(harness) + 1;
  const before = viewportTop(scroller, first);

  // An item between the first one in view and item 100 grows: the first one stays, item 100 moves.
  resize(99, 100);
  await expect.poll(() => list.items.heightAt(99)).toBe(100);
  await scrollingStopped();

  expect(viewportTop(scroller, first)).toBe(before);
  expect(viewportTop(scroller, 100) + ESTIMATE).toBe(VIEWPORT - 10 + 60);
});

test("scrolling somewhere else lets go of the item scrolled to before", async () => {
  const harness = createList(200, () => ESTIMATE);
  const { list, scroller, resize } = harness;
  list.scrollToIndex(100, "center");
  await settle(harness);
  await scrollingStopped();

  list.scrollToStart();
  await settle(harness);
  await scrollingStopped();
  resize(2, 100);
  await expect.poll(() => list.items.heightAt(2)).toBe(100);
  await scrollingStopped();

  // Had item 100 still been held, the growth above it would have scrolled the list.
  expect(viewportTop(scroller, 0)).toBe(0);
});

test("scrollToStart works on an empty list", () => {
  const { list, scroller } = createList(0);
  list.scrollToStart();
  expect(scroller.scrollTop).toBe(0);
});

test("scrollToStart goes to the first item, which is below the headroom while more can be loaded", async () => {
  const options: ListOptions = { headroom: 1_000, hasMoreBefore: true };
  const harness = createList(200, () => ESTIMATE, options);
  const { list, scroller } = harness;
  scroller.scrollTop = 1_000 + 3_000;
  await settle(harness);

  list.scrollToStart();

  expect(scroller.scrollTop).toBe(1_000);
  expect(viewportTop(scroller, 0)).toBe(0);
});

test("scrollToEnd goes to the end and, when following it, stays there as the last items are measured", async () => {
  // Every item is 60px tall, 20px more than first assumed.
  const harness = createList(1_000, () => 60, { followEnd: true });
  const { list, scroller } = harness;

  list.scrollToEnd();
  await settle(harness);
  await scrollingStopped();

  expect(gapBelow(scroller, 999, 60)).toBeCloseTo(0, 1);
  expect(scroller.scrollTop).toBe(scroller.scrollHeight - VIEWPORT);
});

// From here on: staying at the end.

/** A list of 200 items of 40px that follows its end and has been scrolled there. */
async function createListAtItsEnd(options: ListOptions = {}): Promise<Harness> {
  const harness = createList(200, () => ESTIMATE, { followEnd: true, ...options });
  harness.list.scrollToEnd();
  await settle(harness);
  await scrollingStopped();
  expect(gapBelow(harness.scroller, 199, ESTIMATE)).toBe(0);
  return harness;
}

test("a list at its end stays there when items are added at the end", async () => {
  const harness = await createListAtItsEnd();
  const { list, scroller } = harness;

  list.insert(list.items.length, [1_000, 1_001]);

  expect(gapBelow(scroller, 1_001, ESTIMATE)).toBe(0);
  await settle(harness);
  await scrollingStopped();
  expect(gapBelow(scroller, 1_001, ESTIMATE)).toBe(0);
  expect(scroller.scrollTop).toBe(202 * ESTIMATE - VIEWPORT);
});

test("a list that follows its end starts there", async () => {
  // Every item is 60px tall, 20px more than first assumed.
  const harness = createList(200, () => 60, { followEnd: true });
  await settle(harness);
  await scrollingStopped();
  expect(gapBelow(harness.scroller, 199, 60)).toBeCloseTo(0, 1);
});

test("a list stays at its end when the viewport shrinks right after the list got there", async () => {
  // As when the page around a new list is still being laid out.
  const harness = createList(200, () => 60, { followEnd: true });
  const { scroller } = harness;

  scroller.style.height = "283px";
  await settle(harness);
  await scrollingStopped();

  expect(gapBelow(scroller, 199, 60)).toBeCloseTo(0, 1);
});

test("a list at its end stays there when the viewport changes size", async () => {
  const harness = await createListAtItsEnd();
  const { scroller } = harness;

  // Smaller, as when a keyboard or a taller toolbar takes room away.
  scroller.style.height = "180px";
  await expect.poll(() => gapBelow(scroller, 199, ESTIMATE)).toBe(0);

  scroller.style.height = "420px";
  await expect.poll(() => gapBelow(scroller, 199, ESTIMATE)).toBe(0);
  await settle(harness);
  expect(gapBelow(scroller, 199, ESTIMATE)).toBe(0);
});

test("a list follows its end again once it has been scrolled back there", async () => {
  const harness = await createListAtItsEnd();
  const { list, scroller } = harness;
  scroller.scrollTop -= 500;
  await settle(harness);
  list.insert(list.items.length, [1_000]);
  await scrollingStopped();
  expect(scroller.scrollTop).toBe(200 * ESTIMATE - VIEWPORT - 500);

  scroller.scrollTop = 1_000_000;
  await settle(harness);
  list.insert(list.items.length, [1_001]);

  expect(gapBelow(scroller, 1_001, ESTIMATE)).toBe(0);
});

test("a list at its end stays there when its last item grows", async () => {
  const harness = await createListAtItsEnd();
  const { list, scroller, resize } = harness;

  resize(199, 140);

  await expect.poll(() => list.items.heightAt(199)).toBe(140);
  expect(gapBelow(scroller, 199, 140)).toBe(0);
});

test("following the end does not write the scroll position during a scroll", async () => {
  const harness = await createListAtItsEnd();
  const { list, scroller } = harness;
  const release = holdMouse(scroller);
  const scrollWrites = countScrollWrites(scroller);

  list.insert(list.items.length, keysFrom(1_000, 3));

  expect(gapBelow(scroller, 1_002, ESTIMATE)).toBe(0);
  await scrollingStopped();
  expect(scrollWrites()).toBe(0);

  release();
  await expect.poll(() => scrollWrites()).toBe(1);
  expect(gapBelow(scroller, 1_002, ESTIMATE)).toBe(0);
});

test("a list that is not at its end does not move when items are added at the end", async () => {
  const harness = await createListAtItsEnd();
  const { list, scroller } = harness;
  scroller.scrollTop -= 500;
  await settle(harness);
  await scrollingStopped();
  const scrollTop = scroller.scrollTop;
  const scrollWrites = countScrollWrites(scroller);

  list.insert(list.items.length, [1_000]);
  await scrollingStopped();

  expect(scroller.scrollTop).toBe(scrollTop);
  expect(scrollWrites()).toBe(0);
});

test("a list that does not fill the viewport grows downwards, and follows its end once it does", async () => {
  const harness = createList(2, () => ESTIMATE, { followEnd: true });
  const { list, scroller } = harness;
  holdMouse(scroller);

  // Seven items are 280px: still less than the 300px viewport.
  list.insert(list.items.length, keysFrom(1_000, 5));
  expect(viewportTop(scroller, 0)).toBe(0);

  // Nine items are 360px: the end has passed the bottom of the viewport.
  list.insert(list.items.length, keysFrom(2_000, 2));
  expect(gapBelow(scroller, 2_001, ESTIMATE)).toBe(0);
});

test("a list does not follow its end while more can be loaded after it", async () => {
  const harness = await createListAtItsEnd({ hasMoreAfter: true });
  const { list, scroller } = harness;
  const scrollTop = scroller.scrollTop;

  list.insert(list.items.length, [1_000]);
  await scrollingStopped();

  expect(scroller.scrollTop).toBe(scrollTop);
});

test("a list does not follow its end unless asked to", async () => {
  const harness = await createListAtItsEnd({ followEnd: false });
  const { list, scroller } = harness;
  const scrollTop = scroller.scrollTop;

  list.insert(list.items.length, [1_000]);
  await scrollingStopped();

  expect(scroller.scrollTop).toBe(scrollTop);
});

test("a message shown before it is confirmed keeps the list at its end when it is confirmed", async () => {
  // The confirmed message, key 500, is taller than the pending one, key -1.
  const harness = await createListAtItsEnd();
  const { list, scroller, resize } = harness;
  resize(500, 70);

  list.insert(list.items.length, [-1]);
  expect(gapBelow(scroller, -1, ESTIMATE)).toBe(0);
  await settle(harness);

  list.update(list.items.indexOf(-1), 500);

  await expect.poll(() => list.items.heightAt(200)).toBe(70);
  expect(renderedKeys(scroller).at(-1)).toBe(500);
  expect(gapBelow(scroller, 500, 70)).toBe(0);
});

// From here on: telling the caller where the list is.

test("says whether the list is at its end, and when that changes", async () => {
  const changes: boolean[] = [];
  const harness = createList(0, () => ESTIMATE, { onAtEndChange: (atEnd) => changes.push(atEnd) });
  const { list, scroller } = harness;
  // An empty list is at its end.
  expect(list.atEnd).toBe(true);

  list.insert(0, keysFrom(0, 200));
  expect(list.atEnd).toBe(false);

  scroller.scrollTop = 1_000_000;
  await expect.poll(() => list.atEnd).toBe(true);
  // Two items up: the last two are now below the viewport.
  scroller.scrollTop -= 2 * ESTIMATE;
  await expect.poll(() => list.atEnd).toBe(false);

  // Removing what is below the viewport leaves it at the end.
  list.remove(list.visibleRange.end, list.items.length - list.visibleRange.end);
  expect(list.atEnd).toBe(true);
  await scrollingStopped();
  expect(changes).toEqual([false, true, false, true]);
});

test("a list that fits in the viewport is still at its end after a scroll that ran past its first item", async () => {
  const changes: boolean[] = [];
  // Five items of 50px in a viewport of 300px, with room above them for more.
  const harness = createList(5, () => 50, {
    hasMoreBefore: true,
    headroom: 1_000,
    onAtEndChange: (atEnd) => changes.push(atEnd),
  });
  const { list, scroller } = harness;
  await settle(harness);
  await scrollingStopped();
  // Told in the middle of a scroll that there is nothing more, the list keeps the room for now.
  const release = holdMouse(scroller);
  list.hasMoreBefore = false;
  release();

  // The scroll goes on into that room, and the list ends it at its first item.
  scroller.scrollTop -= 100;
  await expect.poll(() => scroller.scrollTop).toBe(0);
  await scrollingStopped();

  expect(viewportTop(scroller, 0)).toBe(0);
  expect(list.atEnd).toBe(true);
  expect(changes).toEqual([]);
});

test("a list that follows its end stays at its end, and says nothing, when items are added there", async () => {
  const changes: boolean[] = [];
  const harness = await createListAtItsEnd({ onAtEndChange: (atEnd) => changes.push(atEnd) });
  const { list } = harness;
  changes.length = 0;

  list.insert(list.items.length, keysFrom(1_000, 5));
  await settle(harness);
  await scrollingStopped();

  expect(list.atEnd).toBe(true);
  expect(changes).toEqual([]);
});

test("says which items are in the viewport, without the overscan, and when that changes", async () => {
  const ranges: { start: number; end: number }[] = [];
  const harness = createList(200, () => ESTIMATE, { onVisibleRangeChange: (range) => ranges.push(range) });
  const { list, scroller } = harness;
  // 300px of viewport at 40px per item: seven and a half items.
  expect(list.visibleRange).toEqual({ start: 0, end: 8 });
  expect(list.renderedRange).toEqual({ start: 0, end: 13 });
  await settle(harness);
  expect(ranges).toEqual([{ start: 0, end: 8 }]);

  scroller.scrollTop = 10;
  await nextFrames(3);
  // Still the same items: nothing to say.
  expect(ranges).toHaveLength(1);

  // Item 25 is cut off by the top edge, and item 32 ends exactly at the bottom edge.
  scroller.scrollTop = 25 * ESTIMATE + 20;
  await expect.poll(() => ranges.at(-1)).toEqual({ start: 25, end: 33 });
  expect(list.visibleRange).toEqual({ start: 25, end: 33 });
});

// From here on: pulling the list down at its start.

test("a pull at the start moves the list down, tells the caller, and goes back on release", async () => {
  const pulls: { distance: number; released: boolean }[] = [];
  const harness = createList(50, () => ESTIMATE, { onPull: (pull) => pulls.push(pull) });
  const { scroller } = harness;
  await settle(harness);

  scroller.dispatchEvent(touchEvent("touchstart", [100]));
  scroller.dispatchEvent(touchEvent("touchmove", [220]));

  // Half of the 120px the finger went.
  expect(viewportTop(scroller, 0)).toBe(60);
  await nextFrames(1);
  expect(pulls).toEqual([{ distance: 60, released: false }]);

  scroller.dispatchEvent(touchEvent("touchend", []));

  await expect.poll(() => viewportTop(scroller, 0)).toBe(0);
  expect(pulls).toEqual([
    { distance: 60, released: false },
    { distance: 60, released: true },
  ]);
});

test("a list scrolled away from its start is not pulled", async () => {
  const pulls: unknown[] = [];
  const harness = createList(50, () => ESTIMATE, { onPull: (pull) => pulls.push(pull) });
  const { scroller } = harness;
  scroller.scrollTop = 100;
  await settle(harness);

  scroller.dispatchEvent(touchEvent("touchstart", [100]));
  const stillScrolls = scroller.dispatchEvent(touchEvent("touchmove", [220]));
  await nextFrames(1);

  expect(stillScrolls).toBe(true);
  expect(pulls).toEqual([]);
});

test("a list that was not asked to report pulls leaves touches alone", async () => {
  const harness = createList(50, () => ESTIMATE);
  const { scroller } = harness;
  await settle(harness);

  scroller.dispatchEvent(touchEvent("touchstart", [100]));
  const stillScrolls = scroller.dispatchEvent(touchEvent("touchmove", [220]));

  expect(stillScrolls).toBe(true);
  expect(viewportTop(scroller, 0)).toBe(0);
});

test("items loaded on release go above the first item, which stays in view", async () => {
  const harness = createList(50, () => ESTIMATE, {
    onPull({ distance, released }) {
      if (released && distance >= 50) harness.list.insert(0, keysFrom(1_000, 10));
    },
  });
  const { list, scroller } = harness;
  await settle(harness);

  scroller.dispatchEvent(touchEvent("touchstart", [100]));
  scroller.dispatchEvent(touchEvent("touchmove", [220]));
  scroller.dispatchEvent(touchEvent("touchend", []));

  await expect.poll(() => list.items.length).toBe(60);
  await expect.poll(() => viewportTop(scroller, 0)).toBe(0);
  await scrollingStopped();
  expect(scroller.scrollTop).toBe(10 * ESTIMATE);
});
