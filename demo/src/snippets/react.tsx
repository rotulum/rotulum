import { VirtualList } from "@rotulum/react";
import { useRef, useState } from "react";
import { fetchMessagesBefore, messages } from "./api.js";

export function Messages() {
  const [ids, setIds] = useState(() => [...messages.keys()]);
  const [hasOlder, setHasOlder] = useState(true);
  const loading = useRef(false);

  async function loadOlder() {
    if (loading.current) return;
    loading.current = true;
    const older = await fetchMessagesBefore(ids[0]);
    loading.current = false;
    for (const message of older) messages.set(message.id, message);
    setIds((current) => [...older.map((message) => message.id), ...current]);
    setHasOlder(older.length > 0);
  }

  return (
    <VirtualList
      className="messages" // an element with a height and `overflow-y: auto`
      items={ids}
      renderItem={(id) => <p>{messages.get(id)!.text}</p>}
      followEnd
      hasMoreBefore={hasOlder}
      onStartReached={loadOlder}
    />
  );
}
