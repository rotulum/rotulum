// A chat stays at its latest message while messages arrive, and leaves a
// reader of older messages alone. `followEnd` does both; `atEnd` tells which
// of the two is the case, which is what a "new messages" button needs.

import { VirtualList } from "@rotulum/core";
import { renderMessage } from "../lib/render.js";
import { range, Server } from "../lib/server.js";
import type { Stage } from "../lib/stage.js";

export function mount(stage: Stage): void {
  // A conversation short enough to scroll back to its beginning.
  const server = new Server(-500, 0);
  let loadingOlder = false;
  let unread = 0;

  const buttons = stage.toolbar({
    "Receive a message": () => {
      if (!list.atEnd) unread++;
      list.insert(list.items.length, [server.receive()]);
      showUnread();
    },
    "Jump to latest": () => list.scrollToEnd({ smooth: true }),
  });

  const list = new VirtualList<number>({
    scroller: stage.scroller(),
    renderItem: renderMessage,
    followEnd: true,
    // Back at the end: everything has been seen.
    onAtEndChange(atEnd) {
      if (atEnd) unread = 0;
      showUnread();
    },
    async onStartReached() {
      if (loadingOlder) return;
      loadingOlder = true;
      const ids = await server.fetchBefore(list.items.keyAt(0));
      loadingOlder = false;
      list.insert(0, ids);
      list.hasMoreBefore = ids.length > 0;
    },
  });
  stage.onCleanup(() => list.destroy());

  function showUnread(): void {
    const button = buttons["Jump to latest"]!;
    button.textContent = unread > 0 ? `Jump to latest (${unread} new)` : "Jump to latest";
    button.disabled = list.atEnd;
  }

  // An empty list is at its end, so the first messages leave it at the latest one.
  list.insert(0, range(-99, 0));
  showUnread();

  stage.stats(() => ({
    Loaded: list.items.length,
    "In the document": list.renderedRange.end - list.renderedRange.start,
  }));
}
