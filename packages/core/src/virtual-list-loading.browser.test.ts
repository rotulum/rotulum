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

/**
 * Stands in for a server. Each call to `load` stays pending until the test
 * calls `deliver`, after inserting whatever that request is supposed to bring.
 */
function createPager(): {
  load: () => Promise<boolean>;
  calls: () => number;
  deliver: (hasMore: boolean) => void;
} {
  let calls = 0;
  let resolve: ((hasMore: boolean) => void) | undefined;
  return {
    load() {
      calls++;
      return new Promise<boolean>((r) => (resolve = r));
    },
    calls: () => calls,
    deliver(hasMore) {
      resolve!(hasMore);
      resolve = undefined;
    },
  };
}

/** A list of 200 items that are exactly as tall as estimated, so item N starts at N * 40px. */
function createLoadingList(options: ListOptions): Harness {
  return createList(200, () => ESTIMATE, { headroom: HEADROOM, loadThreshold: THRESHOLD, ...options });
}

/** Waits long enough for a request to have been made, if one was going to be. */
async function requestsMade(): Promise<void> {
  await nextFrames(3);
}

test("the first item rests below the headroom while more can be loaded before it", () => {
  const { scroller } = createLoadingList({ loadBefore: createPager().load });
  expect(scroller.scrollTop).toBe(HEADROOM);
  expect(viewportTop(scroller, 0)).toBe(0);
  expect(scroller.scrollHeight).toBe(HEADROOM + 200 * ESTIMATE);
});

test("a short list with more to load before it still starts at its first item", () => {
  const { scroller } = createList(3, () => ESTIMATE, {
    headroom: HEADROOM,
    loadBefore: createPager().load,
  });
  expect(scroller.scrollTop).toBe(HEADROOM);
  expect(viewportTop(scroller, 0)).toBe(0);
});

test("asks for more before the first item when the viewport comes within the threshold of it", async () => {
  const pager = createPager();
  const harness = createLoadingList({ loadBefore: pager.load });
  const { scroller } = harness;
  // The list starts at its first item, so the first request is due at once.
  await expect.poll(() => pager.calls()).toBe(1);

  // Far away from the first item when the request finishes: no further request.
  scroller.scrollTop = HEADROOM + 4_000;
  await settle(harness);
  pager.deliver(true);
  await requestsMade();
  expect(pager.calls()).toBe(1);

  scroller.scrollTop = HEADROOM + THRESHOLD + 1;
  await requestsMade();
  expect(pager.calls()).toBe(1);

  scroller.scrollTop = HEADROOM + THRESHOLD - 1;
  await expect.poll(() => pager.calls()).toBe(2);
});

test("makes one request at a time, and the next one as soon as the last has finished close to the end", async () => {
  const pager = createPager();
  const { list, scroller } = createLoadingList({ loadBefore: pager.load });
  await expect.poll(() => pager.calls()).toBe(1);

  // Scrolling about near the first item does not start a second request.
  scroller.scrollTop = HEADROOM + 100;
  await requestsMade();
  scroller.scrollTop = HEADROOM + 50;
  await requestsMade();
  expect(pager.calls()).toBe(1);

  // The request finishes while the viewport is still within the threshold:
  // the next one follows, whether items arrived or not.
  pager.deliver(true);
  await expect.poll(() => pager.calls()).toBe(2);
  list.insert(0, [1_000]);
  pager.deliver(true);
  await expect.poll(() => pager.calls()).toBe(3);
});

test("items loaded during a scroll take the place of the headroom, and the scroll carries on into them", async () => {
  const pager = createPager();
  const harness = createLoadingList({ loadBefore: pager.load });
  const { list, scroller } = harness;
  await expect.poll(() => pager.calls()).toBe(1);
  await settle(harness);
  await scrollingStopped();
  const release = holdMouse(scroller);
  const scrollWrites = countScrollWrites(scroller);

  // Twenty items, 800px, arrive in the middle of the scroll.
  list.insert(0, keysFrom(1_000, 20));
  pager.deliver(true);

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
  const { scroller } = createLoadingList({ loadBefore: createPager().load });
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
  const { scroller } = createLoadingList({ loadBefore: createPager().load });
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

test("gives up the headroom once there is nothing more to load", async () => {
  const pager = createPager();
  const harness = createLoadingList({ loadBefore: pager.load });
  const { scroller } = harness;
  await expect.poll(() => pager.calls()).toBe(1);

  pager.deliver(false);

  await expect.poll(() => scroller.scrollTop).toBe(0);
  expect(viewportTop(scroller, 0)).toBe(0);
  expect(scroller.scrollHeight).toBe(200 * ESTIMATE);

  // And it does not ask again.
  scroller.scrollTop = 100;
  await requestsMade();
  scroller.scrollTop = 0;
  await requestsMade();
  expect(pager.calls()).toBe(1);
});

test("asks for more after the last item when the viewport comes within the threshold of it", async () => {
  const pager = createPager();
  const harness = createLoadingList({ loadAfter: pager.load });
  const { list, scroller } = harness;
  const end = 200 * ESTIMATE - VIEWPORT;
  // No headroom at this end: positions are the plain ones.
  expect(scroller.scrollTop).toBe(0);
  await requestsMade();
  expect(pager.calls()).toBe(0);

  scroller.scrollTop = end - THRESHOLD - 1;
  await requestsMade();
  expect(pager.calls()).toBe(0);

  scroller.scrollTop = end - THRESHOLD + 1;
  await expect.poll(() => pager.calls()).toBe(1);

  // Twenty more items put the end 800px further away, out of the threshold.
  list.insert(list.items.length, keysFrom(1_000, 20));
  pager.deliver(true);
  await requestsMade();
  expect(pager.calls()).toBe(1);
  expect(scroller.scrollTop).toBe(end - THRESHOLD + 1);

  scroller.scrollTop = 1_000_000;
  await expect.poll(() => pager.calls()).toBe(2);
  pager.deliver(false);
  await requestsMade();
  scroller.scrollTop -= 10;
  await requestsMade();
  expect(pager.calls()).toBe(2);
});

test("does not load for an empty list", async () => {
  const before = createPager();
  const after = createPager();
  const { list } = createList(0, () => ESTIMATE, { loadBefore: before.load, loadAfter: after.load });
  await requestsMade();
  expect([before.calls(), after.calls()]).toEqual([0, 0]);

  // The first items make both ends something to be close to.
  list.insert(0, [1, 2, 3]);
  await expect.poll(() => [before.calls(), after.calls()]).toEqual([1, 1]);
});

test("does not load while the scroller is hidden, and picks up when it is shown again", async () => {
  const pager = createPager();
  const { scroller } = createLoadingList({ loadBefore: pager.load });
  await expect.poll(() => pager.calls()).toBe(1);

  scroller.style.display = "none";
  pager.deliver(true);
  await requestsMade();
  expect(pager.calls()).toBe(1);

  scroller.style.display = "";
  await expect.poll(() => pager.calls()).toBe(2);
});

test("a load function that fails ends loading at that end and lets the error surface", async () => {
  const errors: unknown[] = [];
  const onRejection = (event: PromiseRejectionEvent): void => {
    event.preventDefault();
    errors.push(event.reason);
  };
  window.addEventListener("unhandledrejection", onRejection);
  let calls = 0;
  const { scroller } = createLoadingList({
    loadBefore: () => {
      calls++;
      throw new Error("offline");
    },
  });

  await expect.poll(() => errors.length).toBe(1);
  window.removeEventListener("unhandledrejection", onRejection);
  expect(errors[0]).toEqual(new Error("offline"));

  // The headroom goes, and nothing is asked for again.
  await expect.poll(() => scroller.scrollTop).toBe(0);
  scroller.scrollTop = 100;
  await requestsMade();
  expect(calls).toBe(1);
});

test("a request that finishes after destroy is ignored", async () => {
  const pager = createPager();
  const { list, scroller } = createLoadingList({ loadBefore: pager.load });
  await expect.poll(() => pager.calls()).toBe(1);

  list.destroy();
  pager.deliver(true);
  await requestsMade();

  expect(pager.calls()).toBe(1);
  expect(scroller.childElementCount).toBe(0);
});

test("rejects an invalid threshold or headroom", () => {
  expect(() => createList(0, () => ESTIMATE, { loadThreshold: -1 })).toThrow(RangeError);
  expect(() => createList(0, () => ESTIMATE, { headroom: Number.NaN })).toThrow(RangeError);
});
