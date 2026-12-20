// Loading what comes before the first item when the user pulls the list
// down, instead of automatically. The list reports the pull and moves with
// it; what the pull means, and what to show meanwhile, is decided here.
// It is a touch gesture, so try it on a phone.

import { VirtualList } from "@rotulum/core";
import { renderMessage } from "../lib/render.js";
import { range, Server } from "../lib/server.js";
import type { Stage } from "../lib/stage.js";

/** How far the list has to be pulled, in pixels, for letting go to load. */
const FAR_ENOUGH = 60;

export function mount(stage: Stage): void {
  const server = new Server(-200, 0);
  let loading = false;

  const hint = stage.add("p", "hint");
  hint.textContent = "Pull the list down to load older messages";

  stage.toolbar({ "Load older, without pulling": () => void loadOlder() });

  const list = new VirtualList<number>({
    scroller: stage.scroller(),
    renderItem: renderMessage,
    onPull({ distance, released }) {
      if (loading) return;
      if (released && distance >= FAR_ENOUGH) void loadOlder();
      else if (released) hint.textContent = "Pull the list down to load older messages";
      else hint.textContent = distance >= FAR_ENOUGH ? "Let go to load" : "Keep pulling";
    },
  });
  stage.onCleanup(() => list.destroy());
  list.insert(0, range(-19, 0));

  async function loadOlder(): Promise<void> {
    if (loading) return;
    loading = true;
    hint.textContent = "Loading";
    const ids = await server.fetchBefore(list.items.keyAt(0), 20);
    loading = false;
    // The new messages go above the first one, which stays where it is.
    list.insert(0, ids);
    hint.textContent = ids.length > 0 ? `${ids.length} older messages loaded above` : "That was the first message";
  }

  stage.stats(() => ({ Items: list.items.length }));
}
