<p align="center">
  <img src="assets/icon.svg" alt="rotulum" width="128" height="128">
</p>

# rotulum

A bidirectional virtual infinite scroll library, in the style of Discord and Slack.

> Status: early development. The list renders only the visible items, measures them, loads more at either end, and keeps what is on screen in place when content above it changes, without writing the scroll position while a scroll is in progress. Momentum scrolling on iOS Safari still has to be verified on a device, and the API will change.

## Usage

```ts
import { VirtualList } from "@rotulum/core";

const list = new VirtualList<string>({
  scroller: document.querySelector("#messages")!, // an element with a height and `overflow-y: auto`
  renderItem(id, element) {
    element.textContent = messages.get(id)!.text;
  },
  // Called when the user scrolls near the first item. Resolves to whether there may be more.
  async loadBefore() {
    const older = await fetchOlderMessages();
    list.insert(0, older.map((message) => message.id));
    return older.length > 0;
  },
});

list.insert(0, initialIds); // any position: 0 prepends, list.items.length appends
list.remove(3); // by position; list.items.indexOf(id) finds it
```

Item heights need not be known. Each item is measured when it is rendered, and the ones not yet rendered are assumed to be as tall as the measured ones are on average.

The scroller is yours to style; it needs a height and `overflow-y: auto`.

A scroll that reaches the first or the last item stays in the list: the list gives the scroller `overscroll-behavior-y: contain`. Without it, such a scroll carries on into the page behind the list, and on iOS a page that is bouncing back keeps taking the touches that follow, so the list seems stuck. Pass `containOverscroll: false` for a list that should hand over to the page it sits in.

That covers touches that start on the list. If the page is not meant to scroll at all, also give `html` and `body` `overflow: hidden` and `overscroll-behavior: none`, so that a touch elsewhere cannot make it bounce either.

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
pnpm demo        # open the demo page, running against the library's source
pnpm demo --host # the same, also reachable from a phone on the same network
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

The browsers are headless builds of the Chrome and Safari engines at a device pixel ratio of 2. They are not the Chrome and Safari apps: momentum scrolling on a trackpad or touchscreen cannot be automated and has to be checked by hand in Safari.
