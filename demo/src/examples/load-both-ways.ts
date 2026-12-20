// A window into a long conversation that loads in both directions. While
// there is more to load before the first item, the list keeps free room above
// it (striped here), so that what arrives during a scroll does not interrupt
// the scroll.

import { VirtualList } from "@rotulum/core";
import { renderMessage } from "../lib/render.js";
import { range, Server } from "../lib/server.js";
import { setPressed } from "../lib/stage.js";
import type { Stage } from "../lib/stage.js";

export function mount(stage: Stage): void {
  const server = new Server(-5_000, 5_000);
  // Guards against asking twice for the same page.
  const loading = { before: false, after: false };

  const buttons = stage.toolbar({
    "Slow network": () => {
      server.latency = server.latency === 300 ? 2_500 : 300;
      setPressed(buttons["Slow network"]!, server.latency > 300);
    },
  });

  const scroller = stage.scroller();
  scroller.classList.add("striped");
  const list = new VirtualList<number>({
    scroller,
    renderItem: renderMessage,
    onStartReached: () => void loadBefore(),
    onEndReached: () => void loadAfter(),
  });
  stage.onCleanup(() => list.destroy());

  async function loadBefore(): Promise<void> {
    if (loading.before) return;
    loading.before = true;
    const ids = await server.fetchBefore(list.items.keyAt(0));
    loading.before = false;
    list.insert(0, ids);
    list.hasMoreBefore = ids.length > 0;
  }

  async function loadAfter(): Promise<void> {
    if (loading.after) return;
    loading.after = true;
    const ids = await server.fetchAfter(list.items.keyAt(list.items.length - 1));
    loading.after = false;
    list.insert(list.items.length, ids);
    list.hasMoreAfter = ids.length > 0;
  }

  // Start in the middle of the conversation.
  list.insert(0, range(-100, 99));
  list.scrollToIndex(100);

  stage.stats(() => ({
    Loaded: `#${list.items.keyAt(0)} – #${list.items.keyAt(list.items.length - 1)}`,
    Requests: server.pending,
  }));
}
