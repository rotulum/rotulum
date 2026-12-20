import { onTestFinished } from "vitest";

/**
 * Adds a vertical scroll container to the page and removes it again when the
 * current test finishes.
 */
export function mountScroller(height = 300, width = 320): HTMLElement {
  const scroller = document.createElement("div");
  scroller.style.cssText = `height: ${height}px; width: ${width}px; overflow-y: auto;`;
  // Input helpers such as `userEvent.wheel` find the element again by
  // selector. Without a test id they fall back to its text, which changes as
  // a list renders.
  scroller.dataset.testid = "scroller";
  document.body.append(scroller);
  onTestFinished(() => scroller.remove());
  return scroller;
}

/** Appends a block of the given height, in CSS pixels, to `parent`. */
export function appendBlock(parent: HTMLElement, height: number): HTMLElement {
  const block = document.createElement("div");
  block.style.height = `${height}px`;
  parent.append(block);
  return block;
}

/** Waits for the browser to render `count` frames. */
export async function nextFrames(count: number): Promise<void> {
  for (let i = 0; i < count; i++) {
    await new Promise((resolve) => requestAnimationFrame(resolve));
  }
}

/**
 * Makes a touch event with one touch per entry of `ys`, each at that vertical
 * position. Desktop browsers cannot construct real ones.
 */
export function touchEvent(type: string, ys: number[], cancelable = true): Event {
  const touches = ys.map((clientY) => ({ clientY }));
  return Object.assign(new Event(type, { bubbles: true, cancelable }), { touches });
}
