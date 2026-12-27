<p align="center">
  <img src="assets/icon.svg" alt="rotulum" width="128" height="128">
</p>

# rotulum

A virtual list for chat-style interfaces, in the manner of Discord and Slack: long, loaded in both directions, and steady under the user's finger.

- Only the items near the viewport are in the document, however many there are.
- Item heights are measured, not declared, and may change at any time.
- More items can be loaded at either end. What is on screen stays where it is while they arrive, also in the middle of a momentum scroll on iOS Safari.
- Items can be inserted, updated and removed anywhere.
- A list can follow its end the way a chat does, and tells the application where it is.
- The core is plain TypeScript and DOM, with no dependencies. A React component sits on top of it.

**[rotulum.github.io/rotulum](https://rotulum.github.io/rotulum/)** has the list to try, on a desktop or a phone, and every example below.

> Early development: the API will change before 1.0. [Status](#status) lists what is done, what has been tried on a phone and what is missing.

## Install

```sh
npm install @rotulum/core
```

With React, install `@rotulum/react` instead. It brings the core along.

## Usage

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

list.insert(0, initialIds); // any position: 0 prepends, list.items.length appends
list.remove(3); // by position; list.items.indexOf(id) finds it
```

Items are named by keys, strings or numbers, and addressed by position. What an item looks like is up to `renderItem`, which fills the element it is given.

The list says when an end is reached and has to be told whether there is more to load (`hasMoreBefore`, `hasMoreAfter`; true to begin with if the matching callback is given). Requests, their errors and their retries stay with the application, so they fit whatever fetches its data. After a request that failed, nothing was inserted, and the list says so again the next time the user comes to that end. An empty list has no end to come near: its first items are the application's to fetch.

Item heights need not be known. Each item is measured when it is rendered, and the ones not yet rendered are assumed to be as tall as the measured ones are on average.

The scroller is yours to style; it needs a height and `overflow-y: auto`. It may have `scroll-behavior: smooth`, as may the page: the list does its own scrolling, and that style has no part in it.

A scroll that reaches the first or the last item stays in the list: the list gives the scroller `overscroll-behavior-y: contain`. Without it, such a scroll carries on into the page behind the list, and on iOS a page that is bouncing back keeps taking the touches that follow, so the list seems stuck. Pass `containOverscroll: false` for a list that should hand over to the page it sits in.

That covers touches that start on the list. If the page is not meant to scroll at all, also give `html` and `body` `overflow: hidden` and `overscroll-behavior: none`, so that a touch elsewhere cannot make it bounce either.

### A chat

```ts
const list = new VirtualList<string>({
  scroller,
  renderItem,
  onStartReached: loadOlderMessages,
  followEnd: true,
  onAtEndChange: (atEnd) => showJumpToLatest(!atEnd),
});
list.insert(0, latestIds); // an empty list is at its end, so this one starts at the latest message
```

With `followEnd`, a list that has been scrolled to its end stays there until the user scrolls away: when a message arrives, when a message turns out taller than assumed, and when the viewport changes size. A list that is somewhere else is left alone, so a reader of older messages is not pulled away.

A message can be shown before the server has confirmed it, and take its final id afterwards without leaving its place:

```ts
list.insert(list.items.length, [temporaryId]); // shown at once, as pending
const message = await send(text);
list.update(list.items.indexOf(temporaryId), message.id); // same place, same element, rendered again
```

`list.atEnd` and `list.visibleRange` are what a "new messages" button and read receipts are built on. The [examples](#examples) show both, along with a message that fails to send.

### With React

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

The component takes the keys of its items as a prop and brings the list in line with them on every change. Items that are in both the old and the new keys are left alone, wherever items were added or removed around them, and keep the state of the components rendered for them. Where items are replaced by as many new ones in the same place, they are taken to be the same items under new keys: replacing a temporary id by the final one keeps the message where it is.

`renderItem` returns what an item shows. The other props are the options below; callbacks, `hasMoreBefore` and `hasMoreAfter` may change from render to render, the rest is read when the component mounts. A ref gives `scrollToIndex`, `scrollToStart`, `scrollToEnd`, `atEnd` and `visibleRange`. `scrollsWithPage` makes it a list that scrolls with the page.

On a server the component renders its element empty, and the items appear in the browser. Where components are server components unless they say otherwise, as in Next.js, use it from a client component: its props include functions, which a server component cannot pass on.

### Scrolling with the page

A list does not need a scroller of its own. Leave `scroller` out and name the element to render into, and the list scrolls with the page:

```ts
const list = new VirtualList<string>({
  container: document.querySelector("#feed")!,
  renderItem,
  onEndReached: loadMore,
});
```

`container` also works together with `scroller`, for a list that shares its scroller with other content, such as a header above it.

This suits a feed that grows downwards. It comes with limits that a scroller of the list's own does not have:

- **Loading before the first item does not fit well.** The headroom lies between whatever precedes the list and its first item, so with the default `headroom` the user has to scroll 50,000 pixels of empty space to get from the list to the page header. Pass `headroom: 0` if content precedes the list; items loaded during a scroll then become reachable when the scroll is over, not during it.
- **While the top of the window shows what precedes the list, the list does not hold its items in place.** Scrolling to do so would move what the user is looking at. Items added or resized then push the following ones down, as in any page.
- **The list switches off the browser's scroll anchoring for its scroller**, which here is the whole page (`overflow-anchor: none` on the root element).
- **`containOverscroll` and `onPull` do nothing.** There is nothing behind the page to keep a scroll out of, and pull-to-refresh and the bounce at the ends stay as the browser has them.
- **A change in the height of what precedes the list is only noticed on the next scroll or resize.** Until then the list may render the wrong items if that change was large.
- **One list per scroller.** Two lists in the same scroller, or in the same page, would both correct the scroll position.

## API

### Options

| Option | Default | What it is |
| --- | --- | --- |
| `scroller` | | The element that scrolls. Leave it out for a list that scrolls with the page |
| `container` | the scroller | The element the list renders into |
| `renderItem(key, element)` | required | Fills `element` with the item. May return a function to call when the item leaves the document |
| `estimatedItemHeight` | `40` | Height assumed for items until the first ones have been measured |
| `overscan` | `200` | Pixels rendered beyond the top and the bottom of the viewport |
| `onStartReached()`, `onEndReached()` | | Called when the viewport comes within `loadThreshold` of an end that has more to load |
| `hasMoreBefore`, `hasMoreAfter` | whether the callback is given | Whether there is more to load at that end. Also settable on the list |
| `loadThreshold` | `2000` | How close to an end, in pixels, counts as reaching it |
| `headroom` | `50000` | Free space kept above the first item while `hasMoreBefore`, so that items arriving during a scroll do not interrupt it |
| `followEnd` | `false` | Whether a list scrolled to its end stays there as it grows |
| `containOverscroll` | `true` | Whether a scroll that reaches an end of the list stays in the list |
| `onPull({ distance, released })` | | Called while the user pulls the list down at its start, as in pull to refresh |
| `onAtEndChange(atEnd)` | | Called when `atEnd` changes |
| `onVisibleRangeChange(range)` | | Called when `visibleRange` changes |

### The list

| Member | What it does |
| --- | --- |
| `insert(index, keys)` | Inserts items at a position |
| `remove(index, count = 1)` | Removes items |
| `update(index, key?)` | Renders an item again, and gives it another key if one is passed |
| `scrollToIndex(index, options?)` | Puts an item at the `"start"`, `"center"` or `"end"` of the viewport, and keeps it there while its neighbours are measured. `options` is that alignment, `"start"` unless given, or `{ align, smooth }` |
| `scrollToStart(options?)`, `scrollToEnd(options?)` | Go to either end of the list. `{ smooth: true }` glides there |
| `items` | The items, read-only: `length`, `indexOf(key)`, `keyAt(index)`, `has(key)`, `heightAt(index)`, `offsetOf(index)`, `totalHeight` |
| `visibleRange` | The positions of the items in the viewport, as `{ start, end }` |
| `renderedRange` | The positions of the items in the document, which include the overscan |
| `atEnd` | Whether the viewport is at the end of the list |
| `hasMoreBefore`, `hasMoreAfter` | See the options. Assign to change them |
| `destroy()` | Removes everything the list added to the page |

With `smooth: true` the list glides to where it is sent instead of jumping:

```ts
list.scrollToIndex(list.items.indexOf(quotedId), { align: "center", smooth: true });
list.scrollToEnd({ smooth: true }); // a "jump to latest" button
```

A glide takes a third of a second, however far away the destination is. What is more than two viewports away is jumped to first, short of that last stretch, so that the thousands of items in between are not rendered on the way. It arrives at its item also when the heights on the way there were not known, which the browser's own smooth scrolling in a list like this does not. A finger or mouse button that comes down during a glide ends it.

Whether to glide for a user who has asked for less motion is the application's call: `smooth: !matchMedia("(prefers-reduced-motion: reduce)").matches`.

## Examples

The [site](https://rotulum.github.io/rotulum/examples/) has an example for each thing an application does with the list. Each is a short program, shown on the page together with its source, which lives in [`demo/src/examples`](demo/src/examples). `pnpm demo` serves the same site from the library's source.

| Example | Shows |
| --- | --- |
| [Large list](demo/src/examples/large-list.ts) | 100,000 items of different heights; inserting and removing anywhere |
| [Load more](demo/src/examples/load-more.ts) | Loading the next page at the end of a feed, with a failing request and a retry |
| [Load both ways](demo/src/examples/load-both-ways.ts) | A window into a long conversation that loads towards either end |
| [Pull to load](demo/src/examples/pull-to-load.ts) | Loading older items when the user pulls the list down, not automatically |
| [Chat](demo/src/examples/chat.ts) | Staying at the latest message, and a "new messages" button |
| [Send before it is confirmed](demo/src/examples/optimistic-send.ts) | Showing a message at once, then confirming it in place or marking it as failed |
| [Mark as read](demo/src/examples/read-receipts.ts) | Acting on the items that are in view |
| [Jump to a message](demo/src/examples/jump-to-message.ts) | Going to an item and aligning it in the viewport, in a jump or in a glide |
| [Edit and remove](demo/src/examples/edit-and-remove.ts) | Changing, resizing and removing items found by key |
| [With React](demo/src/examples/react-chat.tsx) | The chat as a React component, driven by state |
| [Scroll with the page](demo/src/examples/page-scroll.ts) | A list without a scroller of its own |

## Status

### What the project set out to do

| Goal | State |
| --- | --- |
| Chrome and Safari | Done. Every test runs in both engines |
| Loading before the first item, as in Discord and Slack | Done |
| Loading by pulling the list down instead | Done |
| Loading after the last item | Done |
| No jump during Safari's momentum scrolling | Done |
| Only the visible items are rendered | Done |
| Items of different heights | Done |
| Inserting, editing, appending and removing anywhere | Done |
| Items kept in chunks with a height sum each | Done |
| A core in TypeScript and DOM | Done |
| React and other libraries on top of it | A React component is there. Other libraries can be served the same way: an adapter renders into the elements the list creates |

### What has been tried on a phone

Momentum scrolling, the bounce at the ends of a list and the on-screen keyboard cannot be automated, so they are checked by hand on an iPhone.

| Behaviour | On iOS Safari |
| --- | --- |
| Momentum carries on while older items load above | Confirmed |
| Touches at the first and last item do not move the page behind the list | Confirmed |
| A scroll that passes the first item once nothing more can be loaded ends there | Confirmed |
| Pull to load | Confirmed |
| A chat when the keyboard opens | Confirmed |
| A list that scrolls with the page | Confirmed |
| A glide to an item or to an end (`smooth`) | Confirmed |

### What is missing

- Headers that stay in view, such as the date above a day's messages.
- Restoring a list to where it was, with the heights it had measured.
- Keeping chosen items in the document when they scroll out of view, and accessibility attributes.
- A setting for how close to the end still counts as at the end. It is one pixel now.
- Horizontal lists, grids and server-side rendering. These are not planned.

### Known limits

- **One scroll takes in at most `headroom` pixels of newly loaded items.** Past that the scroll stops at the top as if the list ended there, and goes on once it has come to rest.
- **Very long lists run into the browser's limit on the height of an element**, around 33 million pixels in Chrome. That is hundreds of thousands of items of ordinary height.
- **Ancestors with a scaling `transform` are not supported.** The list works out where it is from what is on screen.

## Packages

| Package | Description | Status |
| --- | --- | --- |
| [`@rotulum/core`](https://www.npmjs.com/package/@rotulum/core) | Framework-free core in TypeScript and DOM | Feature-complete for the goals above |
| [`@rotulum/react`](https://www.npmjs.com/package/@rotulum/react) | React component on top of the core, for React 18 and later | First version |

## Development

Requires Node 22 or later and pnpm.

```sh
pnpm install
pnpm exec playwright install chromium webkit   # once: download the test browsers
pnpm test            # run all tests
pnpm typecheck       # type-check all packages
pnpm build           # build all packages to dist/
pnpm demo            # serve the site with its examples, running against the library's source
pnpm demo --host     # the same, also reachable from a phone on the same network
pnpm check:examples  # build the site and use its first page and each example in both browsers
```

[`CLAUDE.md`](CLAUDE.md) describes how the code is laid out, how the list works and the rules it keeps.

### Testing

Tests run in real browser engines, not a simulated DOM, so layout, scrolling and input behave as they do for users.

| Command | Runs |
| --- | --- |
| `pnpm test` | Everything below |
| `pnpm test:node` | Tests that need no DOM, in Node |
| `pnpm test:browser` | Every test that can run in a browser, in Chromium (Chrome) and WebKit (Safari) |
| `pnpm test:watch` | The Node tests, re-run on change |

A test file named `*.browser.test.ts` needs a DOM and runs only in the browsers. One named `*.node.test.ts` is about what happens where there is no DOM, as on a server, and runs only in Node. Any other `*.test.ts` runs in Node and in both browsers.

The tests of the React component run twice: with the current React and with React 18, the oldest version it supports.

`pnpm check:examples` goes one step further: it opens the first page of the site and every example at the size of a phone and uses each as a person would, with real touch input where Chromium allows it.

Every push runs the type check, the build, the tests and the check of the examples on GitHub. When all of it passes on `main`, the site as it was built for that check is published.

The browsers are headless builds of the Chrome and Safari engines at a device pixel ratio of 2. They are not the Chrome and Safari apps, which is why the behaviours listed under [Status](#what-has-been-tried-on-a-phone) are checked on a device.

## Licence

[MIT](LICENSE)
