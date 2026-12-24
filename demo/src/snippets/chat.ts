import { VirtualList } from "@rotulum/core";
import { fetchLatestMessages, fetchMessagesBefore } from "./api.js";
import type { Message } from "./api.js";

const messages = new Map<string, Message>();
let loading = false;

const list = new VirtualList<string>({
  scroller: document.querySelector<HTMLElement>("#messages")!,
  renderItem(id, element) {
    element.textContent = messages.get(id)!.text;
  },
  // Stay at the latest message while messages arrive, and leave a reader of older ones alone.
  followEnd: true,
  // Called when the user scrolls near the first item, while there is more to load before it.
  onStartReached: loadOlder,
});

// An empty list is at its end, so with `followEnd` this one starts at the latest message.
void fetchLatestMessages().then((latest) => add(0, latest));

async function loadOlder(): Promise<void> {
  if (loading) return;
  loading = true;
  try {
    const older = await fetchMessagesBefore(list.items.keyAt(0));
    // Before the first item. What the user is reading stays where it is.
    add(0, older);
    list.hasMoreBefore = older.length > 0;
  } catch (error) {
    console.error(error);
  } finally {
    loading = false;
  }
}

/** A message that arrives, from the user or from someone else, goes after the last one. */
export function receive(message: Message): void {
  add(list.items.length, [message]);
}

function add(at: number, added: Message[]): void {
  for (const message of added) messages.set(message.id, message);
  list.insert(at, added.map((message) => message.id));
}
