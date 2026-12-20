import { VirtualList } from "@rotulum/core";
import {
  ESTIMATED_MESSAGE_HEIGHT,
  bindActions,
  countScrollWrites,
  firstVisible,
  keysFrom,
  renderMessage,
  showStats,
} from "./shared.js";
import "./style.css";

const INITIAL_COUNT = 100_000;
const BATCH = 20;

const scroller = document.querySelector<HTMLElement>("#scroller")!;
const scrollWrites = countScrollWrites(scroller);
const list = new VirtualList<number>({
  scroller,
  estimatedItemHeight: ESTIMATED_MESSAGE_HEIGHT,
  renderItem: renderMessage,
});

// Keys grow downwards from 0 and shrink upwards from -1, so they stay unique.
let lowestKey = 0;
let highestKey = INITIAL_COUNT - 1;
list.insert(0, keysFrom(lowestKey, INITIAL_COUNT));

bindActions({
  prepend() {
    lowestKey -= BATCH;
    list.insert(0, keysFrom(lowestKey, BATCH));
  },
  append() {
    list.insert(list.items.length, keysFrom(highestKey + 1, BATCH));
    highestKey += BATCH;
  },
  insert() {
    highestKey += 1;
    const at = list.items.length === 0 ? 0 : firstVisible(scroller, list.renderedRange.start) + 1;
    list.insert(at, [highestKey]);
  },
  remove() {
    if (list.items.length > 0) list.remove(firstVisible(scroller, list.renderedRange.start));
  },
});

showStats(() => ({
  items: list.items.length,
  rendered: scroller.querySelectorAll(".message").length,
  range: `${list.renderedRange.start} – ${list.renderedRange.end}`,
  height: `${Math.round(list.items.totalHeight).toLocaleString("en")} px`,
  writes: scrollWrites(),
}));
