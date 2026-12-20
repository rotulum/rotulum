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
}

/**
 * Creates a list of `count` items keyed 0, 1, 2, ... in a 300px tall scroller.
 * Each item renders its key as text and gets its height from `heightOf`.
 */
function createList(count: number, heightOf: (key: number) => number = () => 50): Harness {
  const scroller = mountScroller(VIEWPORT);
  const disposed: number[] = [];
  const list = new VirtualList<number>({
    scroller,
    estimatedItemHeight: ESTIMATE,
    overscan: OVERSCAN,
    renderItem(key, element) {
      const body = document.createElement("div");
      body.textContent = String(key);
      body.style.height = `${heightOf(key)}px`;
      element.append(body);
      return () => disposed.push(key);
    },
  });
  onTestFinished(() => list.destroy());
  list.insert(0, Array.from({ length: count }, (_, key) => key));
  return { list, scroller, disposed, heightOf };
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
 * Waits until every rendered item has been measured and the rendered range
 * matches the scroll position.
 */
async function settle({ list, scroller, heightOf }: Harness): Promise<void> {
  await expect
    .poll(() => {
      const { start, end } = list.renderedRange;
      for (let i = start; i < end; i++) {
        if (list.items.heightAt(i) !== heightOf(list.items.keyAt(i))) return "measuring";
      }
      const top = scroller.scrollTop;
      const wanted = list.items.range(top - OVERSCAN, top + scroller.clientHeight + OVERSCAN);
      return wanted.start === start && wanted.end === end ? "settled" : "rendering";
    })
    .toBe("settled");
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

  const trackTop = scroller.querySelector('[data-rotulum="track"]')!.getBoundingClientRect().top;
  const tops = itemElements(scroller).map((el) => el.getBoundingClientRect().top - trackTop);
  const { start, end } = list.renderedRange;
  expect(tops).toEqual(listKeys(list, start, end).map((_, i) => list.items.offsetOf(start + i)));
  expect(start).toBeGreaterThan(0);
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
