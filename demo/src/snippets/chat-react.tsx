import { VirtualList } from "@rotulum/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { fetchLatestMessages, fetchMessagesBefore } from "./api.js";
import type { Message } from "./api.js";

export function Messages() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [hasOlder, setHasOlder] = useState(true);
  const loading = useRef(false);

  // The list is given the ids, in order, and asks for what one item shows at a time.
  const ids = useMemo(() => messages.map((message) => message.id), [messages]);
  const byId = useMemo(() => new Map(messages.map((message) => [message.id, message])), [messages]);

  useEffect(() => {
    void fetchLatestMessages().then(setMessages);
  }, []);

  async function loadOlder() {
    if (loading.current) return;
    loading.current = true;
    try {
      const older = await fetchMessagesBefore(messages[0]!.id);
      // Added in front. What the user is reading stays where it is.
      setMessages((current) => [...older, ...current]);
      setHasOlder(older.length > 0);
    } catch (error) {
      console.error(error);
    } finally {
      loading.current = false;
    }
  }

  return (
    <VirtualList
      className="messages" // an element with a height and `overflow-y: auto`
      items={ids}
      renderItem={(id) => <p>{byId.get(id)!.text}</p>}
      followEnd
      hasMoreBefore={hasOlder}
      onStartReached={loadOlder}
    />
  );
}
