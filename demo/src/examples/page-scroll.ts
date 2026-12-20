// A list without a scroller of its own: it is part of the page and scrolls
// with it. Leave `scroller` out and name the element to render into.
// This suits a feed that grows downwards; see the README for its limits.

import { VirtualList } from "@rotulum/core";
import { renderMessage } from "../lib/render.js";
import { Server } from "../lib/server.js";
import type { Stage } from "../lib/stage.js";

export function mount(stage: Stage): void {
  stage.usePageScroll();
  const server = new Server(0, 5_000);
  let loading = false;
  let lastId = -1;

  const list = new VirtualList<number>({
    container: stage.add("div", "list"),
    renderItem: renderMessage,
    onEndReached: () => void loadMore(),
  });
  stage.onCleanup(() => list.destroy());

  async function loadMore(): Promise<void> {
    if (loading) return;
    loading = true;
    const ids = await server.fetchAfter(lastId);
    loading = false;
    list.insert(list.items.length, ids);
    lastId = ids.at(-1) ?? lastId;
    list.hasMoreAfter = ids.length > 0;
  }
  void loadMore();

  stage.stats(() => ({
    Items: list.items.length,
    "In the document": list.renderedRange.end - list.renderedRange.start,
  }));
}
