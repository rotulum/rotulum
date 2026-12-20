// `visibleRange` names the items that are in the viewport, without the ones
// rendered just outside it. Here every message counts as read once it has
// been in view, and is rendered again to lose its marker.

import { VirtualList } from "@rotulum/core";
import { messageFor } from "../lib/messages.js";
import { renderBubble } from "../lib/render.js";
import { range } from "../lib/server.js";
import type { Stage } from "../lib/stage.js";

export function mount(stage: Stage): void {
  const read = new Set<number>();

  const list = new VirtualList<number>({
    scroller: stage.scroller(),
    renderItem(key, element) {
      const { author, hue, text } = messageFor(key);
      const unread = !read.has(key);
      renderBubble(element, { author, hue, text, label: unread ? "unread" : "read", className: unread ? "unread" : "" });
    },
    onVisibleRangeChange({ start, end }) {
      for (let index = start; index < end; index++) {
        const key = list.items.keyAt(index);
        if (read.has(key)) continue;
        read.add(key);
        list.update(index);
      }
    },
  });
  stage.onCleanup(() => list.destroy());
  list.insert(0, range(0, 999));

  stage.stats(() => ({
    Visible: `${list.visibleRange.start} – ${list.visibleRange.end}`,
    Read: read.size,
    Unread: list.items.length - read.size,
  }));
}
