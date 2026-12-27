// The chat again, with the React component. The list follows the `items`
// prop: older messages are added in front, new ones at the end, and a message
// that is confirmed swaps its temporary id for the final one in place.
// Everything else is ordinary React state.

import { VirtualList } from "@rotulum/react";
import type { VirtualListHandle } from "@rotulum/react";
import { useRef, useState } from "react";
import type { CSSProperties, ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { messageFor } from "../lib/messages.js";
import { range, Server } from "../lib/server.js";
import type { Stage } from "../lib/stage.js";

type Id = number | string;

function Chat({ server }: { server: Server }): ReactElement {
  const [ids, setIds] = useState<Id[]>(() => range(-99, 0));
  const [hasOlder, setHasOlder] = useState(true);
  const [atEnd, setAtEnd] = useState(true);
  const [unread, setUnread] = useState(0);
  const [pending, setPending] = useState<ReadonlySet<Id>>(new Set());
  const list = useRef<VirtualListHandle>(null);
  const loadingOlder = useRef(false);
  const sent = useRef(0);

  async function loadOlder(): Promise<void> {
    if (loadingOlder.current) return;
    loadingOlder.current = true;
    const older = await server.fetchBefore(ids[0] as number);
    loadingOlder.current = false;
    setIds((current) => [...older, ...current]);
    setHasOlder(older.length > 0);
  }

  function receive(): void {
    setIds((current) => [...current, server.receive()]);
    if (!atEnd) setUnread((count) => count + 1);
  }

  async function send(): Promise<void> {
    const temporaryId = `pending-${++sent.current}`;
    setIds((current) => [...current, temporaryId]);
    setPending((current) => new Set(current).add(temporaryId));
    const id = await server.send();
    // One id in place of another: the list keeps the item where it is.
    setIds((current) => current.map((other) => (other === temporaryId ? id : other)));
    setPending((current) => new Set([...current].filter((other) => other !== temporaryId)));
  }

  return (
    <>
      <div className="toolbar">
        <button type="button" onClick={receive}>
          Receive a message
        </button>
        <button type="button" onClick={() => void send()}>
          Send a message
        </button>
        <button type="button" disabled={atEnd} onClick={() => list.current!.scrollToEnd({ smooth: true })}>
          {unread > 0 ? `Jump to latest (${unread} new)` : "Jump to latest"}
        </button>
      </div>
      <VirtualList<Id>
        ref={list}
        className="scroller"
        items={ids}
        renderItem={(id) => <Message id={id} pending={pending.has(id)} />}
        followEnd
        hasMoreBefore={hasOlder}
        onStartReached={() => void loadOlder()}
        onAtEndChange={(nowAtEnd) => {
          setAtEnd(nowAtEnd);
          if (nowAtEnd) setUnread(0);
        }}
      />
    </>
  );
}

function Message({ id, pending }: { id: Id; pending: boolean }): ReactElement {
  if (typeof id === "string" || id > 0) {
    // Our own: sent just now, or sent and confirmed.
    return (
      <article className={`message own ${pending ? "sending" : ""}`}>
        <div>
          <div className="meta">
            <strong>You</strong> <span>{pending ? "sending" : `#${id}`}</span>
          </div>
          <p>A message written here</p>
        </div>
      </article>
    );
  }
  const { author, hue, text } = messageFor(id);
  return (
    <article className="message">
      <span className="avatar" style={{ "--hue": hue } as CSSProperties} />
      <div>
        <div className="meta">
          <strong>{author}</strong> <span>#{id}</span>
        </div>
        <p>{text}</p>
      </div>
    </article>
  );
}

export function mount(stage: Stage): void {
  const server = new Server(-5_000, 0);
  server.latency = 600;
  const root = createRoot(stage.add("div", "react-root"));
  root.render(<Chat server={server} />);
  stage.onCleanup(() => root.unmount());
}
