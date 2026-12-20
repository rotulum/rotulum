import { VirtualList } from "@rotulum/core";
import { countScrollWrites, keysFrom, renderMessage, showNavigation, showStats } from "./shared.js";
import "./style.css";

showNavigation();

const LAST_KEY = 5_000;
const PAGE = 50;

const container = document.querySelector<HTMLElement>("#list")!;
const scrollWrites = countScrollWrites(document.documentElement);
let highestKey = -1;

// Without `scroller`, the list scrolls with the page and renders into `container`.
let loading = false;
const list = new VirtualList<number>({
  container,
  renderItem: renderMessage,
  async onEndReached() {
    if (loading) return;
    loading = true;
    await new Promise((resolve) => setTimeout(resolve, 300));
    loading = false;
    append();
    list.hasMoreAfter = highestKey < LAST_KEY;
  },
});
append();

function append(): void {
  list.insert(list.items.length, keysFrom(highestKey + 1, PAGE));
  highestKey += PAGE;
}

showStats(() => ({
  items: list.items.length,
  rendered: container.querySelectorAll(".message").length,
  writes: scrollWrites(),
}));
