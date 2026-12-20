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

/** The conversation holds the messages with these keys. Only a part is loaded at any time. */
const FIRST_KEY = -5_000;
const LAST_KEY = 5_000;
const PAGE = 50;
const FAST = 300;
const SLOW = 2_500;

const scroller = document.querySelector<HTMLElement>("#scroller")!;
/** `?headroom=20000` in the address tries another amount of room above the first message. */
const headroom = new URLSearchParams(location.search).get("headroom");

/** How long a request takes, in milliseconds. */
let latency = FAST;
/** The requests in flight, by direction. */
const loading = new Set<"older" | "newer">();
/** The loaded part of the conversation: 200 messages from its middle to begin with. */
let lowestKey = -100;
let highestKey = 99;

const list = new VirtualList<number>({
  scroller,
  renderItem: renderMessage,
  ...(headroom === null ? {} : { headroom: Number(headroom) }),
  onStartReached: () => void loadOlder(),
  onEndReached: () => void loadNewer(),
});

// The list says when an end is reached; requests are this page's business.
async function loadOlder(): Promise<void> {
  if (loading.has("older")) return;
  await request("older");
  const count = Math.min(PAGE, lowestKey - FIRST_KEY);
  lowestKey -= count;
  list.insert(0, keysFrom(lowestKey, count));
  list.hasMoreBefore = lowestKey > FIRST_KEY;
}

async function loadNewer(): Promise<void> {
  if (loading.has("newer")) return;
  await request("newer");
  const count = Math.min(PAGE, LAST_KEY - highestKey);
  list.insert(list.items.length, keysFrom(highestKey + 1, count));
  highestKey += count;
  list.hasMoreAfter = highestKey < LAST_KEY;
}

list.insert(0, keysFrom(lowestKey, highestKey - lowestKey + 1));
// Start in the middle of what is loaded, then count only the list's own writes.
scroller.scrollTop += list.items.offsetOf(100);
const scrollWrites = countScrollWrites(scroller);

/** Pretends to ask a server for a page of messages. */
async function request(direction: "older" | "newer"): Promise<void> {
  loading.add(direction);
  await new Promise((resolve) => setTimeout(resolve, latency));
  loading.delete(direction);
}

bindActions({
  slow() {
    latency = latency === FAST ? SLOW : FAST;
    document.querySelector('[data-action="slow"]')!.setAttribute("aria-pressed", String(latency === SLOW));
  },
});

showStats(() => ({
  items: list.items.length,
  loaded: `#${lowestKey} – #${highestKey}`,
  loading: loading.size === 0 ? "nothing" : [...loading].join(" and "),
  rendered: scroller.querySelectorAll(".message").length,
  writes: scrollWrites(),
}));
