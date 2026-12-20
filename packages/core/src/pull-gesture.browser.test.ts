import { expect, onTestFinished, test } from "vitest";
import { mountScroller, touchEvent } from "../test/dom.js";
import { PullGesture } from "./pull-gesture.js";

/** Watches an element for pulls and records what the gesture reports. */
function watch(atStart = true): { element: HTMLElement; log: string[]; touch: (type: string, ys: number[], cancelable?: boolean) => boolean } {
  const element = mountScroller();
  const log: string[] = [];
  const gesture = new PullGesture(element, {
    canStart: () => atStart,
    onMove: (distance) => log.push(`move ${distance}`),
    onEnd: (distance) => log.push(`end ${distance}`),
  });
  onTestFinished(() => gesture.destroy());
  // Returns whether the browser would still scroll with the touch.
  const touch = (type: string, ys: number[], cancelable = true): boolean =>
    element.dispatchEvent(touchEvent(type, ys, cancelable));
  return { element, log, touch };
}

test("reports a pull at half the distance the finger travels, and its end", () => {
  const { log, touch } = watch();
  touch("touchstart", [100]);
  touch("touchmove", [140]);
  touch("touchmove", [220]);
  touch("touchend", []);
  expect(log).toEqual(["move 20", "move 60", "end 60"]);
});

test("keeps the touch from scrolling from the first move of a pull", () => {
  const { touch } = watch();
  touch("touchstart", [100]);
  // The very first move has to be taken, or the browser keeps the touch.
  expect(touch("touchmove", [160])).toBe(false);
  // Back to where it began: this move still belongs to the pull ...
  expect(touch("touchmove", [100])).toBe(false);
  // ... and from here on the finger scrolls.
  expect(touch("touchmove", [60])).toBe(true);
});

test("does not start unless the content is at its start", () => {
  const { log, touch } = watch(false);
  touch("touchstart", [100]);
  expect(touch("touchmove", [200])).toBe(true);
  touch("touchend", []);
  expect(log).toEqual([]);
});

test("leaves a touch alone that the browser already scrolls with", () => {
  const { log, touch } = watch();
  touch("touchstart", [100]);
  touch("touchmove", [200], false);
  touch("touchend", []);
  expect(log).toEqual([]);
});

test("gives up a pull when the browser takes the touch or a second finger joins", () => {
  const { log, touch } = watch();
  touch("touchstart", [100]);
  touch("touchmove", [160]);
  touch("touchmove", [160, 300]);
  touch("touchend", [300]);
  touch("touchend", []);
  expect(log).toEqual(["move 30", "move 0"]);
});

test("does nothing for a finger that moves up, or that ends where it began", () => {
  const { log, touch } = watch();
  touch("touchstart", [100]);
  expect(touch("touchmove", [40])).toBe(true);
  touch("touchend", []);
  expect(log).toEqual([]);

  touch("touchstart", [100]);
  touch("touchmove", [150]);
  touch("touchmove", [100]);
  touch("touchend", []);
  expect(log).toEqual(["move 25", "move 0"]);
});

test("stops listening after destroy", () => {
  const element = mountScroller();
  const log: string[] = [];
  const gesture = new PullGesture(element, { canStart: () => true, onMove: () => log.push("move"), onEnd: () => log.push("end") });
  gesture.destroy();
  element.dispatchEvent(touchEvent("touchstart", [100]));
  element.dispatchEvent(touchEvent("touchmove", [200]));
  expect(log).toEqual([]);
});

test("a touch that began with two fingers is not a pull", () => {
  const { log, touch } = watch();
  touch("touchstart", [100, 300]);
  touch("touchend", [100]);
  expect(touch("touchmove", [200])).toBe(true);
  touch("touchend", []);
  expect(log).toEqual([]);
});
