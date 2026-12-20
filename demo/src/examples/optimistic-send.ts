// A message is shown the moment it is sent, under a temporary key. When the
// server answers, `update` gives the item its final key in the same place and
// renders it again. A failed message stays, marked, and can be sent again.

import { VirtualList } from "@rotulum/core";
import { renderBubble, renderMessage } from "../lib/render.js";
import { range, Server } from "../lib/server.js";
import { setPressed } from "../lib/stage.js";
import type { Stage } from "../lib/stage.js";

interface OwnMessage {
  text: string;
  state: "sending" | "sent" | "failed";
}

export function mount(stage: Stage): void {
  const server = new Server(-99, 0);
  server.latency = 900;
  const own = new Map<string | number, OwnMessage>();
  let sent = 0;

  const buttons = stage.toolbar({
    "Send a message": () => void send(`pending-${++sent}`, { text: `Message ${sent}`, state: "sending" }),
    "Break the network": () => {
      server.failing = !server.failing;
      setPressed(buttons["Break the network"]!, server.failing);
    },
    "Send failed ones again": () => {
      for (const [key, message] of own) if (message.state === "failed") void send(key, message);
    },
  });

  const list = new VirtualList<string | number>({
    scroller: stage.scroller(),
    followEnd: true,
    renderItem(key, element) {
      const message = own.get(key);
      if (!message) return renderMessage(key as number, element);
      renderBubble(element, { author: "You", text: message.text, label: message.state, className: message.state });
    },
  });
  stage.onCleanup(() => list.destroy());
  list.insert(0, range(-99, 0));

  async function send(temporaryKey: string | number, message: OwnMessage): Promise<void> {
    message.state = "sending";
    if (own.has(temporaryKey)) {
      list.update(list.items.indexOf(temporaryKey)); // a retry: render it as sending again
    } else {
      own.set(temporaryKey, message);
      list.insert(list.items.length, [temporaryKey]);
    }
    try {
      const id = await server.send();
      message.state = "sent";
      own.delete(temporaryKey);
      own.set(id, message);
      // Same place, same element, new key.
      list.update(list.items.indexOf(temporaryKey), id);
    } catch {
      message.state = "failed";
      list.update(list.items.indexOf(temporaryKey));
    }
  }

  stage.stats(() => ({
    Items: list.items.length,
    Unconfirmed: [...own.values()].filter((message) => message.state !== "sent").length,
  }));
}
