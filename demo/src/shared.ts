import { messageFor } from "./messages.js";

/**
 * Roughly the average height of a message, in pixels: about 93 in a wide
 * window and 117 on a phone. The further off the estimate, the more the list
 * has to make up for as items are measured.
 */
export const ESTIMATED_MESSAGE_HEIGHT = 100;

/** Fills a list item with the message for `key`. */
export function renderMessage(key: number, element: HTMLElement): void {
  const { author, hue, text } = messageFor(key);
  element.innerHTML = `
    <article class="message">
      <span class="avatar" style="--hue: ${hue}"></span>
      <div>
        <div class="meta"><strong></strong> <span>#${key}</span></div>
        <p></p>
      </div>
    </article>`;
  element.querySelector("strong")!.textContent = author;
  element.querySelector("p")!.textContent = text;
}

export function keysFrom(first: number, count: number): number[] {
  return Array.from({ length: count }, (_, i) => first + i);
}

/**
 * Counts how often the scroll position of `element` is written by a script.
 * The list should not do that while a scroll is in progress.
 */
export function countScrollWrites(element: HTMLElement): () => number {
  const native = Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop")!;
  let count = 0;
  Object.defineProperty(element, "scrollTop", {
    configurable: true,
    get: () => native.get!.call(element),
    set(value: number) {
      count++;
      native.set!.call(element, value);
    },
  });
  return () => count;
}

/** The list position of the first item that reaches below the top edge of the viewport. */
export function firstVisible(scroller: HTMLElement, renderedStart: number): number {
  const top = scroller.getBoundingClientRect().top;
  const items = Array.from(scroller.querySelectorAll('[data-rotulum="item"]'));
  const visible = items.findIndex((item) => item.getBoundingClientRect().bottom > top);
  return renderedStart + Math.max(0, visible);
}

/** Calls each button's action, named by its `data-action` attribute, on click. */
export function bindActions(actions: Record<string, () => void>): void {
  for (const button of document.querySelectorAll<HTMLButtonElement>("[data-action]")) {
    button.addEventListener("click", actions[button.dataset.action!]!);
  }
}

/**
 * Shows the values returned by `read` in the elements whose `data-stat`
 * attribute names them, and keeps them current on every frame.
 */
export function showStats(read: () => Record<string, string | number>): void {
  const format = new Intl.NumberFormat("en");
  const update = (): void => {
    for (const [name, value] of Object.entries(read())) {
      const text = typeof value === "number" ? format.format(value) : value;
      document.querySelector(`[data-stat="${name}"]`)!.textContent = text;
    }
    requestAnimationFrame(update);
  };
  update();
}
