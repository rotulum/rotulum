<p align="center">
  <img src="assets/icon.svg" alt="rotulum" width="128" height="128">
</p>

# rotulum

A bidirectional virtual infinite scroll library, in the style of Discord and Slack.

> Status: early development. The list renders only the visible items, measures them, loads more at either end, and keeps what is on screen in place when content above it changes, without writing the scroll position while a scroll is in progress. A list can follow its end the way a chat does. All of this holds up under momentum scrolling on iOS Safari for a list in a scroller of its own; a list that scrolls with the page and the chat features have not been tried on a phone. The API will change.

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
    if (loading) return;
    loading = true;
    const older = await fetchOlderMessages();
    loading = false;
    list.insert(0, older.map((message) => message.id));
    list.hasMoreBefore = older.length > 0;
  },
});

list.insert(0, initialIds); // any position: 0 prepends, list.items.length appends
list.remove(3); // by position; list.items.indexOf(id) finds it
```

The list says when an end is reached and has to be told whether there is more to load (`hasMoreBefore`, `hasMoreAfter`; true to begin with if the matching callback is given). Requests, their errors and their retries stay with the application, so they fit whatever fetches its data.

Item heights need not be known. Each item is measured when it is rendered, and the ones not yet rendered are assumed to be as tall as the measured ones are on average.

The scroller is yours to style; it needs a height and `overflow-y: auto`.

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

`update(index)` without an id renders an item again after its content changed. `scrollToStart()`, `scrollToEnd()` and `scrollToIndex(index, align)` move the viewport; `align` is `"start"`, `"center"` or `"end"`, and the item stays there while the ones around it are measured.

`onPull` reports a pull on the list at its start, the gesture known as pull to refresh, for an application that would rather load older items that way than automatically.

`list.atEnd` tells whether the viewport is at the end of the list and `list.visibleRange` which items are in it; `onAtEndChange` and `onVisibleRangeChange` report when they change. That is enough for a "new messages" button and for marking messages as read.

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
- **`containOverscroll` does nothing.** There is nothing behind the page to keep a scroll out of, and pull-to-refresh and the bounce at the ends stay as the browser has them.
- **A change in the height of what precedes the list is only noticed on the next scroll or resize.** Until then the list may render the wrong items if that change was large.
- **One list per scroller.** Two lists in the same scroller, or in the same page, would both correct the scroll position.
- **Ancestors with a scaling `transform` are not supported**, in either mode: the list works out where it is from what is on screen.
- **Not verified on a phone yet.** Browser toolbars that slide away change the height of the window while scrolling; the list follows window resizes, but how that feels on iOS has only been tested in desktop builds of the engines.

## Examples

`pnpm demo` opens a page of examples, each a short program for one thing an application does with the list. Their source is shown on the page and lives in [`demo/src/examples`](demo/src/examples).

| Example | Shows |
| --- | --- |
| [Large list](demo/src/examples/large-list.ts) | 100,000 items of different heights; inserting and removing anywhere |
| [Load more](demo/src/examples/load-more.ts) | Loading the next page at the end of a feed, with a failing request and a retry |
| [Load both ways](demo/src/examples/load-both-ways.ts) | A window into a long conversation that loads towards either end |
| [Pull to load](demo/src/examples/pull-to-load.ts) | Loading older items when the user pulls the list down, not automatically |
| [Chat](demo/src/examples/chat.ts) | Staying at the latest message, and a "new messages" button |
| [Send before it is confirmed](demo/src/examples/optimistic-send.ts) | Showing a message at once, then confirming it in place or marking it as failed |
| [Mark as read](demo/src/examples/read-receipts.ts) | Acting on the items that are in view |
| [Jump to a message](demo/src/examples/jump-to-message.ts) | Going to an item and aligning it in the viewport |
| [Edit and remove](demo/src/examples/edit-and-remove.ts) | Changing, resizing and removing items found by key |
| [Scroll with the page](demo/src/examples/page-scroll.ts) | A list without a scroller of its own |

## Target spec

### Browsers

- Chrome and Safari
- The scroll position must not jump during Safari's momentum (inertial) scrolling

### Scrolling

- Load more upward: older items are prepended at the top, as in Discord and Slack
  - Optional refresh when loading upward
- Load more downward

### Virtualization

- Only the visible range is rendered
- Items can have different heights
- Items can be inserted in the middle, edited, appended, and removed

### Data structure

- A chunked B+tree: items are grouped 32 to 64 per chunk, and each chunk stores the sum of its item heights
- When many height measurements arrive at once, they are applied per chunk

## Packages

| Package | Description | Status |
| --- | --- | --- |
| `@rotulum/core` | Framework-free core in TypeScript and DOM | in progress |
| `@rotulum/react` | React adapter on top of the core | planned |

The core has no framework dependency. React and other libraries attach to it through adapters.

## Development

Requires Node 22 or later and pnpm.

```sh
pnpm install
pnpm exec playwright install chromium webkit   # once: download the test browsers
pnpm test        # run all tests
pnpm typecheck   # type-check all packages
pnpm build       # build all packages to dist/
pnpm demo        # open the examples, running against the library's source
pnpm demo --host # the same, also reachable from a phone on the same network
pnpm check:examples # build the examples and use each one in both browsers
```

### Testing

Tests run in real browser engines, not a simulated DOM, so layout, scrolling and input behave as they do for users.

| Command | Runs |
| --- | --- |
| `pnpm test` | Everything below |
| `pnpm test:node` | Tests that need no DOM, in Node |
| `pnpm test:browser` | Every test, in Chromium (Chrome) and WebKit (Safari) |
| `pnpm test:watch` | The Node tests, re-run on change |

A test file named `*.browser.test.ts` needs a DOM and runs only in the browsers. Any other `*.test.ts` runs in Node and in both browsers.

`pnpm check:examples` goes one step further: it opens every example at the size of a phone and uses it as a person would, with real touch input where Chromium allows it.

The browsers are headless builds of the Chrome and Safari engines at a device pixel ratio of 2. They are not the Chrome and Safari apps: momentum scrolling on a trackpad or touchscreen cannot be automated and has to be checked by hand in Safari.
