// Changing what is in the list. An item whose content changed is rendered
// again with `update`; one whose height changes by itself needs nothing at
// all, since rendered items are measured continuously. Items are found by
// key, because positions shift as the list changes.

import { VirtualList } from "@rotulum/core";
import { messageFor } from "../lib/messages.js";
import { renderBubble } from "../lib/render.js";
import { range } from "../lib/server.js";
import type { Stage } from "../lib/stage.js";

export function mount(stage: Stage): void {
  const edits = new Map<number, string>();
  const scroller = stage.scroller();

  const list = new VirtualList<number>({
    scroller,
    renderItem(key, element) {
      const { author, hue, text } = messageFor(key);
      const edited = edits.get(key);
      renderBubble(element, { author, hue, text: edited ?? text, label: edited ? `#${key}, edited` : `#${key}` });
      const actions = document.createElement("div");
      actions.className = "actions";
      actions.innerHTML = `
        <button type="button" data-do="edit" data-key="${key}">Edit</button>
        <button type="button" data-do="expand" data-key="${key}">Expand</button>
        <button type="button" data-do="remove" data-key="${key}">Remove</button>`;
      element.querySelector(".message > div")!.append(actions);
    },
  });
  stage.onCleanup(() => list.destroy());
  list.insert(0, range(0, 9_999));

  // One listener for all items: they come and go as the list is scrolled.
  scroller.addEventListener("click", (event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>("button[data-do]");
    if (!button) return;
    const key = Number(button.dataset.key);
    const index = list.items.indexOf(key);
    if (button.dataset.do === "remove") {
      list.remove(index);
    } else if (button.dataset.do === "edit") {
      edits.set(key, `${edits.get(key) ?? messageFor(key).text} (and one more thought)`);
      list.update(index);
    } else {
      // Not the list's business: the item just becomes taller, and is measured again.
      button.closest(".message")!.classList.toggle("expanded");
    }
  });

  stage.stats(() => ({ Items: list.items.length, Edited: edits.size }));
}
