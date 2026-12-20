// A list needs a scroller and a way to render an item. Items are named by
// keys and addressed by position; their heights are measured, not declared.

import { VirtualList } from "@rotulum/core";
import { renderMessage } from "../lib/render.js";
import { range } from "../lib/server.js";
import type { Stage } from "../lib/stage.js";

export function mount(stage: Stage): void {
  let nextKey = 100_000;
  const newKeys = (count: number): number[] => range(nextKey, (nextKey += count) - 1);

  stage.toolbar({
    "Prepend 20": () => list.insert(0, newKeys(20)),
    "Append 20": () => list.insert(list.items.length, newKeys(20)),
    "Insert in view": () => list.insert(Math.min(list.visibleRange.start + 1, list.items.length), newKeys(1)),
    "Remove first visible": () => {
      if (list.items.length > 0) list.remove(list.visibleRange.start);
    },
  });

  const list = new VirtualList<number>({
    scroller: stage.scroller(),
    renderItem: renderMessage,
  });
  stage.onCleanup(() => list.destroy());

  list.insert(0, range(0, 99_999));

  stage.stats(() => ({
    Items: list.items.length,
    "In the document": list.renderedRange.end - list.renderedRange.start,
    "Total height": `${Math.round(list.items.totalHeight).toLocaleString("en")} px`,
  }));
}
