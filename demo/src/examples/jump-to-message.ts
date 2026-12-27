// `scrollToIndex` puts an item at the top, in the middle or at the bottom of
// the viewport, in a jump or, with `smooth`, in a glide. Heights on the way
// there may not be known yet: the list arrives at the item all the same, and
// the item stays aligned while they are measured.

import { VirtualList } from "@rotulum/core";
import type { ScrollAlign } from "@rotulum/core";
import { messageFor } from "../lib/messages.js";
import { renderBubble } from "../lib/render.js";
import { range } from "../lib/server.js";
import { setPressed } from "../lib/stage.js";
import type { Stage } from "../lib/stage.js";

export function mount(stage: Stage): void {
  let highlighted = -1;
  let smooth = false;

  function jump(align: ScrollAlign): void {
    const previous = highlighted;
    highlighted = Math.floor(Math.random() * list.items.length);
    // Keys are positions here; `list.items.indexOf(key)` finds a position otherwise.
    if (previous >= 0) list.update(previous);
    list.update(highlighted);
    list.scrollToIndex(highlighted, { align, smooth });
  }

  const buttons = stage.toolbar({
    "To the top": () => jump("start"),
    "To the middle": () => jump("center"),
    "To the bottom": () => jump("end"),
    "First message": () => list.scrollToStart({ smooth }),
    "Last message": () => list.scrollToEnd({ smooth }),
    // A glide covers the last stretch only: what is far away is jumped to first.
    Glide: () => {
      smooth = !smooth;
      setPressed(buttons.Glide!, smooth);
    },
  });

  const list = new VirtualList<number>({
    scroller: stage.scroller(),
    renderItem(key, element) {
      const { author, hue, text } = messageFor(key);
      renderBubble(element, { author, hue, text, label: `#${key}`, className: key === highlighted ? "highlighted" : "" });
    },
  });
  stage.onCleanup(() => list.destroy());
  list.insert(0, range(0, 49_999));

  stage.stats(() => ({ "Went to": highlighted < 0 ? "nowhere yet" : `#${highlighted}` }));
}
