import { VirtualList } from "@rotulum/core";
import {
  bindActions,
  countScrollWrites,
  keysFrom,
  renderMessage,
  showNavigation,
  showStats,
} from "./shared.js";
import "./style.css";

showNavigation();

/** The conversation reaches this far back. Later messages have higher numbers. */
const FIRST_KEY = -5_000;
const PAGE = 50;
/** How long the pretend server takes to answer, in milliseconds. */
const LATENCY = 900;

/** A message the user wrote. Until the server has confirmed it, it goes by a temporary key. */
interface OwnMessage {
  text: string;
  confirmed: boolean;
}

const scroller = document.querySelector<HTMLElement>("#scroller")!;
const composer = document.querySelector<HTMLFormElement>("#composer")!;
const ownMessages = new Map<string | number, OwnMessage>();
let lowestKey = -99;
let highestKey = 0;
let sentCount = 0;
let loadingOlder = false;
/** Messages received while the list was not at its end. */
let unread = 0;

const list = new VirtualList<string | number>({
  scroller,
  followEnd: true,
  renderItem(key, element) {
    const own = ownMessages.get(key);
    if (own) renderOwnMessage(own, element);
    else renderMessage(key as number, element);
  },
  async onStartReached() {
    if (loadingOlder) return;
    loadingOlder = true;
    await new Promise((resolve) => setTimeout(resolve, 300));
    loadingOlder = false;
    const count = Math.min(PAGE, lowestKey - FIRST_KEY);
    lowestKey -= count;
    list.insert(0, keysFrom(lowestKey, count));
    list.hasMoreBefore = lowestKey > FIRST_KEY;
  },
  // Messages that arrive while the reader is elsewhere are counted, not shown.
  onAtEndChange(atEnd) {
    if (atEnd) unread = 0;
  },
});

list.insert(0, keysFrom(lowestKey, highestKey - lowestKey + 1));
list.scrollToEnd();
const scrollWrites = countScrollWrites(scroller);

function renderOwnMessage({ text, confirmed }: OwnMessage, element: HTMLElement): void {
  element.innerHTML = `
    <article class="message own">
      <div>
        <div class="meta"><strong>You</strong> <span></span></div>
        <p></p>
      </div>
    </article>`;
  element.querySelector("article")!.classList.toggle("pending", !confirmed);
  element.querySelector("span")!.textContent = confirmed ? "sent" : "sending…";
  element.querySelector("p")!.textContent = text;
}

/** Shows the message at once, then swaps in what the server makes of it. */
async function send(text: string): Promise<void> {
  const temporaryKey = `pending-${++sentCount}`;
  const message: OwnMessage = { text, confirmed: false };
  ownMessages.set(temporaryKey, message);
  list.insert(list.items.length, [temporaryKey]);

  await new Promise((resolve) => setTimeout(resolve, LATENCY));

  // The server has stored the message and given it its place in the conversation.
  const key = ++highestKey;
  message.confirmed = true;
  ownMessages.delete(temporaryKey);
  ownMessages.set(key, message);
  list.update(list.items.indexOf(temporaryKey), key);
}

composer.addEventListener("submit", (event) => {
  event.preventDefault();
  const input = composer.elements.namedItem("text") as HTMLInputElement;
  void send(input.value.trim() || "A message with nothing much to say");
  input.value = "";
});

bindActions({
  top: () => list.scrollToStart(),
  latest: () => list.scrollToEnd(),
  receive() {
    if (!list.atEnd) unread++;
    list.insert(list.items.length, [++highestKey]);
  },
});

showStats(() => ({
  items: list.items.length,
  pending: [...ownMessages.values()].filter((message) => !message.confirmed).length,
  unread,
  visible: `${list.visibleRange.start} – ${list.visibleRange.end}`,
  writes: scrollWrites(),
}));
