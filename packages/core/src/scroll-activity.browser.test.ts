import { expect, onTestFinished, test } from "vitest";
import { appendBlock, mountScroller } from "../test/dom.js";
import { ScrollActivity } from "./scroll-activity.js";

/** Longer than the quiet period after which scrolling counts as over. */
const LONGER_THAN_QUIET = 300;

function wait(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

/** Watches a scroller with 1,000px of content. `idleCount` is how often it went idle. */
function watchScroller(): { scroller: HTMLElement; activity: ScrollActivity; idleCount: () => number } {
  const scroller = mountScroller(300);
  appendBlock(scroller, 1_000);
  let count = 0;
  const activity = new ScrollActivity(scroller, () => count++);
  onTestFinished(() => activity.destroy());
  return { scroller, activity, idleCount: () => count };
}

/** A touch event as far as ScrollActivity is concerned. Desktop browsers cannot construct real ones. */
function touchEvent(type: string, touchCount: number): Event {
  return Object.assign(new Event(type, { bubbles: true }), { touches: new Array(touchCount) });
}

test("is idle until the element scrolls", () => {
  const { activity, idleCount } = watchScroller();
  expect(activity.idle).toBe(true);
  expect(idleCount()).toBe(0);
});

test("is busy from a scroll until a moment after the last scroll event", async () => {
  const { scroller, activity, idleCount } = watchScroller();
  scroller.scrollTop = 100;
  await expect.poll(() => activity.idle).toBe(false);

  // Scrolling on keeps it busy.
  for (let i = 0; i < 5; i++) {
    await wait(60);
    scroller.scrollTop += 10;
  }
  expect(activity.idle).toBe(false);
  expect(idleCount()).toBe(0);

  await wait(LONGER_THAN_QUIET);
  expect(activity.idle).toBe(true);
  expect(idleCount()).toBe(1);
});

test("is steered while a finger or mouse button is down, and not during the scroll that follows", async () => {
  const { scroller, activity } = watchScroller();
  scroller.scrollTop = 100;
  await expect.poll(() => activity.idle).toBe(false);
  expect(activity.steered).toBe(false);

  scroller.dispatchEvent(touchEvent("touchstart", 1));
  expect(activity.steered).toBe(true);

  // What follows a lifted finger is momentum: still a scroll, with nobody steering it.
  window.dispatchEvent(touchEvent("touchend", 0));
  expect(activity.steered).toBe(false);
  expect(activity.idle).toBe(false);
});

test("stays busy while a mouse button is down", async () => {
  const { scroller, activity, idleCount } = watchScroller();
  scroller.dispatchEvent(new MouseEvent("mousedown"));
  expect(activity.idle).toBe(false);
  await wait(LONGER_THAN_QUIET);
  expect(activity.idle).toBe(false);

  // The button can be released anywhere on the page.
  window.dispatchEvent(new MouseEvent("mouseup"));
  expect(activity.idle).toBe(false);
  await wait(LONGER_THAN_QUIET);
  expect(activity.idle).toBe(true);
  expect(idleCount()).toBe(1);
});

test("stays busy until the last finger is lifted", async () => {
  const { scroller, activity, idleCount } = watchScroller();
  scroller.dispatchEvent(touchEvent("touchstart", 2));
  scroller.dispatchEvent(touchEvent("touchend", 1));
  await wait(LONGER_THAN_QUIET);
  expect(activity.idle).toBe(false);

  scroller.dispatchEvent(touchEvent("touchend", 0));
  await wait(LONGER_THAN_QUIET);
  expect(activity.idle).toBe(true);
  expect(idleCount()).toBe(1);
});

test("a press elsewhere on the page does not count", async () => {
  const { activity, idleCount } = watchScroller();
  window.dispatchEvent(new MouseEvent("mouseup"));
  window.dispatchEvent(touchEvent("touchend", 0));
  expect(activity.idle).toBe(true);
  await wait(LONGER_THAN_QUIET);
  expect(idleCount()).toBe(0);
});

test("stops reporting after destroy", async () => {
  const { scroller, activity, idleCount } = watchScroller();
  scroller.scrollTop = 100;
  await expect.poll(() => activity.idle).toBe(false);
  activity.destroy();
  await wait(LONGER_THAN_QUIET);
  expect(idleCount()).toBe(0);
});
