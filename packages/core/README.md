# @rotulum/core

A virtual list for chat-style interfaces, in the manner of Discord and Slack: long, loaded in both directions, and steady under the user's finger. Plain TypeScript and DOM, with no dependencies.

- Only the items near the viewport are in the document, however many there are.
- Item heights are measured, not declared, and may change at any time.
- More items can be loaded at either end. What is on screen stays where it is while they arrive, also in the middle of a momentum scroll on iOS Safari.
- Items can be inserted, updated and removed anywhere.
- A list can follow its end the way a chat does, and tells the application where it is.

```sh
npm install @rotulum/core
```

```ts
import { VirtualList } from "@rotulum/core";

const list = new VirtualList<string>({
  scroller: document.querySelector("#messages")!, // an element with a height and `overflow-y: auto`
  renderItem(id, element) {
    element.textContent = messages.get(id)!.text;
  },
  // Called when the user scrolls near the first item, while there is more to load before it.
  async onStartReached() {
    if (loading) return; // the list may ask again while a request is under way
    loading = true;
    try {
      const older = await fetchOlderMessages();
      list.insert(0, older.map((message) => message.id));
      list.hasMoreBefore = older.length > 0; // tell the list when there is nothing left
    } finally {
      loading = false;
    }
  },
});

list.insert(0, initialIds);
```

The [documentation](https://github.com/rotulum/rotulum#readme) has the options, the methods and examples of what applications do with the list. For React there is [`@rotulum/react`](https://www.npmjs.com/package/@rotulum/react).

## Licence

[MIT](LICENSE)
