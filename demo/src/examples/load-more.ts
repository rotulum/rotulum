// Loading more at the end, the way a feed does. The list only says when the
// end is near; the request, its failure and the retry are written here.

import { VirtualList } from "@rotulum/core";
import { renderMessage } from "../lib/render.js";
import { Server } from "../lib/server.js";
import { setPressed } from "../lib/stage.js";
import type { Stage } from "../lib/stage.js";

export function mount(stage: Stage): void {
  const server = new Server(0, 2_000);
  let state: "idle" | "loading" | "failed" = "idle";
  let lastId = -1;

  const buttons = stage.toolbar({
    "Break the network": () => {
      server.failing = !server.failing;
      setPressed(buttons["Break the network"]!, server.failing);
    },
    Retry: () => void loadMore(),
  });

  const list = new VirtualList<number>({
    scroller: stage.scroller(),
    renderItem: renderMessage,
    // Called when the viewport comes near the last item, once per last item.
    onEndReached: () => void loadMore(),
  });
  stage.onCleanup(() => list.destroy());

  async function loadMore(): Promise<void> {
    if (state === "loading") return;
    state = "loading";
    try {
      const ids = await server.fetchAfter(lastId);
      list.insert(list.items.length, ids);
      lastId = ids.at(-1) ?? lastId;
      // Tell the list when there is nothing left, so it stops asking.
      list.hasMoreAfter = ids.length > 0;
      state = "idle";
    } catch {
      // Nothing was inserted, so the list will not ask again by itself until
      // the viewport has left the end and come back. Retry is up to us.
      state = "failed";
    }
  }

  // An empty list has no end to come near: the first page is ours to fetch.
  void loadMore();

  stage.stats(() => ({ Items: list.items.length, Request: state }));
}
