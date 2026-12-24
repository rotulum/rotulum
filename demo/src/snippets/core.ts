import { VirtualList } from "@rotulum/core";
import { fetchMessagesBefore, messages } from "./api.js";

let loading = false;

const list = new VirtualList<string>({
  // An element with a height and `overflow-y: auto`.
  scroller: document.querySelector<HTMLElement>("#messages")!,
  // Fills the element of an item. Its height is measured, not declared.
  renderItem(id, element) {
    element.textContent = messages.get(id)!.text;
  },
  // Stay at the latest message while messages arrive, the way a chat does.
  followEnd: true,
  // Called when the user scrolls near the first item, while there is more to load before it.
  async onStartReached() {
    if (loading) return;
    loading = true;
    const older = await fetchMessagesBefore(list.items.keyAt(0));
    loading = false;
    for (const message of older) messages.set(message.id, message);
    list.insert(0, older.map((message) => message.id));
    list.hasMoreBefore = older.length > 0;
  },
});

// Items are named by keys and addressed by position: 0 puts these first.
list.insert(0, [...messages.keys()]);
