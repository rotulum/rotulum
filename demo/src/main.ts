import { VirtualList } from "@rotulum/core";
import { messageFor } from "./messages.js";
import "./style.css";

const INITIAL_COUNT = 100_000;
const BATCH = 20;

const scroller = document.querySelector<HTMLElement>("#scroller")!;

const list = new VirtualList<number>({
  scroller,
  estimatedItemHeight: 64,
  renderItem(key, element) {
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
  },
});

// Keys grow downwards from 0 and shrink upwards from -1, so they stay unique.
let lowestKey = 0;
let highestKey = INITIAL_COUNT - 1;
list.insert(0, keys(lowestKey, INITIAL_COUNT));

const actions: Record<string, () => void> = {
  prepend() {
    lowestKey -= BATCH;
    list.insert(0, keys(lowestKey, BATCH));
  },
  append() {
    list.insert(list.items.length, keys(highestKey + 1, BATCH));
    highestKey += BATCH;
  },
  insert() {
    if (list.items.length === 0) return actions.append!();
    highestKey += 1;
    list.insert(firstVisible() + 1, [highestKey]);
  },
  remove() {
    if (list.items.length > 0) list.remove(firstVisible());
  },
};

for (const button of document.querySelectorAll<HTMLButtonElement>("[data-action]")) {
  button.addEventListener("click", actions[button.dataset.action!]!);
}

/** The position of the item at the top edge of the viewport. */
function firstVisible(): number {
  return list.items.indexAt(scroller.scrollTop);
}

function keys(first: number, count: number): number[] {
  return Array.from({ length: count }, (_, i) => first + i);
}

const stats = {
  items: stat("items"),
  rendered: stat("rendered"),
  range: stat("range"),
  height: stat("height"),
};

function stat(name: string): HTMLElement {
  return document.querySelector<HTMLElement>(`[data-stat="${name}"]`)!;
}

function showStats(): void {
  const { start, end } = list.renderedRange;
  const format = new Intl.NumberFormat("en");
  stats.items.textContent = format.format(list.items.length);
  stats.rendered.textContent = format.format(scroller.querySelectorAll(".message").length);
  stats.range.textContent = `${format.format(start)} – ${format.format(end)}`;
  stats.height.textContent = `${format.format(Math.round(list.items.totalHeight))} px`;
  requestAnimationFrame(showStats);
}
showStats();
