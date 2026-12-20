import { messageFor } from "./messages.js";

/** Fills a list item with the made-up message that belongs to `key`. */
export function renderMessage(key: number, element: HTMLElement): void {
  const { author, hue, text } = messageFor(key);
  renderBubble(element, { author, text, label: `#${key}`, hue });
}

/** What a message shows. */
export interface Bubble {
  author: string;
  text: string;
  /** Small print next to the author: an id or a state. */
  label: string;
  /** Colour of the avatar; without one the message counts as the user's own. */
  hue?: number;
  /** Extra class names for the message, such as "pending". */
  className?: string;
}

/** Fills a list item with a message. */
export function renderBubble(element: HTMLElement, bubble: Bubble): void {
  const own = bubble.hue === undefined;
  element.innerHTML = `
    <article class="message ${own ? "own" : ""} ${bubble.className ?? ""}">
      ${own ? "" : `<span class="avatar" style="--hue: ${bubble.hue}"></span>`}
      <div>
        <div class="meta"><strong></strong> <span></span></div>
        <p></p>
      </div>
    </article>`;
  element.querySelector("strong")!.textContent = bubble.author;
  element.querySelector("span:not(.avatar)")!.textContent = bubble.label;
  element.querySelector("p")!.textContent = bubble.text;
}
