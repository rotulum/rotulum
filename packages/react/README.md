# @rotulum/react

A virtual list for chat-style interfaces as a React component, for React 18 and later. It is [`@rotulum/core`](https://www.npmjs.com/package/@rotulum/core) kept in line with props: only the items near the viewport are in the document, more can be loaded at either end, and what is on screen stays where it is while things around it change.

```sh
npm install @rotulum/react
```

```tsx
import { VirtualList } from "@rotulum/react";

function Messages() {
  const [ids, setIds] = useState(initialIds);
  const [hasOlder, setHasOlder] = useState(true);
  const loading = useRef(false);

  async function loadOlder() {
    if (loading.current) return; // the list may ask again while a request is under way
    loading.current = true;
    try {
      const older = await fetchOlderMessages(ids[0]);
      setIds((current) => [...older, ...current]);
      setHasOlder(older.length > 0);
    } finally {
      loading.current = false;
    }
  }

  return (
    <VirtualList
      className="messages" // an element with a height and `overflow-y: auto`
      items={ids}
      renderItem={(id) => <Message id={id} />}
      followEnd
      hasMoreBefore={hasOlder}
      onStartReached={loadOlder}
    />
  );
}
```

`items` are the keys of the items, in order, and `renderItem` returns what an item shows. Items that stay from one render to the next keep the state of their components, wherever items were added or removed around them.

On a server the component renders its element empty, and the items appear in the browser. Where components are server components unless they say otherwise, as in Next.js, use it from a client component.

The [documentation](https://github.com/rotulum/rotulum#readme) has the props, what a ref gives access to and examples.

## Licence

[MIT](LICENSE)
