/**
 * Checks the browser behaviour the library is built on, in every engine the
 * tests run in. If one of these fails, the test setup or a browser changed,
 * not the library.
 */
import { expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { appendBlock, mountScroller } from "./dom.js";

test("runs at the pixel density of a high-density screen", () => {
  expect(devicePixelRatio).toBe(2);
});

test("layout keeps fractional heights, while offsetHeight rounds them", () => {
  const scroller = mountScroller();
  const block = appendBlock(scroller, 33.3);
  expect(block.getBoundingClientRect().height).toBeCloseTo(33.3, 1);
  expect(block.offsetHeight).toBe(33);
});

test("the scrollable height is the sum of the content heights", () => {
  const scroller = mountScroller(300);
  for (const height of [120, 80, 400]) appendBlock(scroller, height);
  expect(scroller.clientHeight).toBe(300);
  expect(scroller.scrollHeight).toBe(600);
});

test("setting scrollTop takes effect immediately and is clamped", () => {
  const scroller = mountScroller(300);
  appendBlock(scroller, 1000);
  scroller.scrollTop = 250;
  expect(scroller.scrollTop).toBe(250);
  scroller.scrollTop = 99_999;
  expect(scroller.scrollTop).toBe(700);
});

test("a scroll event follows a programmatic scroll", async () => {
  const scroller = mountScroller(300);
  appendBlock(scroller, 1000);
  let scrollEvents = 0;
  scroller.addEventListener("scroll", () => scrollEvents++);
  scroller.scrollTop = 250;
  await expect.poll(() => scrollEvents).toBeGreaterThan(0);
});

test("ResizeObserver reports the first size and every later change", async () => {
  const scroller = mountScroller();
  const block = appendBlock(scroller, 40);
  const heights: number[] = [];
  const observer = new ResizeObserver((entries) => {
    for (const entry of entries) heights.push(entry.borderBoxSize[0]!.blockSize);
  });
  observer.observe(block);
  await expect.poll(() => heights).toEqual([40]);
  block.style.height = "90.5px";
  await expect.poll(() => heights).toEqual([40, 90.5]);
  observer.disconnect();
});

test("wheel input goes through the browser's own input handling", async () => {
  const scroller = mountScroller(300);
  appendBlock(scroller, 1000);
  const trusted: boolean[] = [];
  scroller.addEventListener("wheel", (event) => trusted.push(event.isTrusted));
  await userEvent.wheel(scroller, { delta: { y: 120 } });
  await expect.poll(() => scroller.scrollTop).toBe(120);
  expect(trusted).toEqual([true]);
});
