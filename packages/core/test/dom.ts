import { onTestFinished } from "vitest";

/**
 * Adds a vertical scroll container to the page and removes it again when the
 * current test finishes.
 */
export function mountScroller(height = 300, width = 320): HTMLElement {
  const scroller = document.createElement("div");
  scroller.style.cssText = `height: ${height}px; width: ${width}px; overflow-y: auto;`;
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
