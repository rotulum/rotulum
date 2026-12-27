# rotulum

A virtual list for chat-style interfaces. Only the items near the viewport are in the document, more can be loaded at either end, and what is on screen stays where it is while things around it change. `packages/core` is plain TypeScript and DOM; framework adapters sit on top of it, and `packages/react` is the first. The README describes the API from the application's side.

## Commands

| Command | What it does |
| --- | --- |
| `pnpm test` | All tests: in Node, Chromium and WebKit |
| `pnpm test:node` | Only the tests that need no DOM, for quick feedback |
| `pnpm test:browser` | Every test in both browsers |
| `pnpm typecheck` | Type-checks the packages and the examples |
| `pnpm build` | Builds the packages to their `dist` directories |
| `pnpm demo` | Serves the site and its examples from source; add `--host` to open them on a phone |
| `pnpm check:examples` | Builds the site and uses its first page and each example in both browsers |

Once per machine: `pnpm exec playwright install chromium webkit`.

## Layout

- `packages/core/src/item-index.ts`: the items as data. Keys, heights and offsets in chunks, so that lookups do not walk the list. No DOM.
- `packages/core/src/virtual-list.ts`: the list itself. Rendering, measuring, keeping things in place, reporting to the application.
- `packages/core/src/viewport.ts`: what a list scrolls in, an element or the page.
- `packages/core/src/scroll-activity.ts`: whether the user is scrolling right now.
- `packages/core/src/pull-gesture.ts`: the pull-to-refresh gesture.
- `packages/react/src/virtual-list.tsx`: the React component. It keeps a core list in line with its props and renders item content through portals. `sync-keys.ts` turns a change of the `items` prop into inserts, removals and renames.
- `packages/core/test/`: helpers for browser tests. `list-harness.ts` builds lists and reads positions off the screen.
- `demo/`: the site at rotulum.github.io/rotulum. `index.html` is its first page and `examples/index.html` the page of examples; their scripts and styles are in `demo/src/pages/`.
- `demo/src/examples/`: one file per example, shown on the page together with its source. Page furniture and the pretend server are in `demo/src/lib/`.
- `demo/src/snippets/`: the code the first page shows under "How to use it". These files are compiled, not run.
- `demo/scripts/check-examples.mjs`: what `pnpm check:examples` runs.
- `.github/workflows/ci.yml`: the checks for every push, and the publishing of the site from `main` once they pass.

## How the list works

- The scroller gets a `track` as tall as all items, and in it a `slice` holding the rendered items in normal flow. Rendered items are measured with a ResizeObserver; the others count as the average of the measured ones.
- When something above the viewport changes, the item to hold still (`findAnchor`) would move. The list makes up for it by moving the items inside the track (`base`), and puts them back with a single scroll once the user has stopped scrolling (`rebase`).
- While more can be loaded before the first item, `base` rests at `headroom` instead of 0, so that items arriving during a scroll land inside the scrollable area.
- Room above the first item that outlives its purpose, because nothing more can be loaded, is taken away at the latest when a scroll runs into it. The user never scrolls through nothing with nothing on its way.
- A list with `followEnd` that was scrolled to its end keeps its end at the bottom of the viewport instead of holding an item.
- A `scrollTo…` method called with `smooth` glides (`scrollTowards`): for a third of a second it asks on every frame how far the destination still is, because that changes as items are measured, and covers the share of it that is due. What is further than two viewports away is jumped to first.

## Rules that hold everywhere

1. **Never write the scroll position while the user is scrolling.** It cuts momentum scrolling short on iOS and is overridden during a scrollbar drag. All writes go through `setScrollTop`, from `rebase` when `ScrollActivity` is idle, or from the `scrollTo…` methods the application calls; a glide asked for through them ends when a finger or mouse button comes down. The one exception is a scroll that has passed the first item with nothing more to load (`ranPastStart`): cutting it short is the point, and it waits until no finger or mouse button is down.
2. **The list reports, the application decides.** It says when an end is reached, where it is, and that it is being pulled. It does not run requests, retry them or decide what a gesture means.
3. **Positions come from what is on screen**, through `getBoundingClientRect`, not from `scrollTop`. That is what makes page scrolling, padding and content before the list work.
4. **Do not mount items from a ResizeObserver callback.** Browsers report that as a resize loop. Schedule a render instead.
5. **Calls to the application go through `tell`**, so they run after the list is done and never after `destroy`.
6. **Everything in the repository is written in English**: code, comments, documentation, commit messages.
7. **An adapter never lets its framework and the list fight over the same DOM.** The list owns the item elements and may empty them; the React component renders into an element of its own inside each.

## Tests

- A file named `*.browser.test.ts` needs a DOM and runs in Chromium and WebKit. One named `*.node.test.ts` runs only in Node. Any other `*.test.ts` runs in all three.
- The tests in `packages/react` run a second time with React 18, installed as `react-18` and `react-dom-18`. `vitest.config.ts` makes `react` mean that for the projects named `…-react-18`.
- The browsers are real engines. Check what is on screen (`viewportTop`, `firstVisibleKey`) rather than the list's internals.
- `settle` waits until what is rendered has been measured. `scrollingStopped` waits until the list counts the scroll as over, which it does 150 ms after the last scroll event; before that it will not write the scroll position. `holdMouse` keeps a scroll going for as long as a test needs.
- After writing a test, break the code it covers and watch it fail. A test that passes either way is checking nothing, and code that no test notices missing may not be needed.
- Touch events made up in a test do not go through the browser's input handling. `pnpm check:examples` uses real touches in Chromium for that.

## What cannot be checked on this machine

Momentum scrolling, the bounce at the ends of a list and the on-screen keyboard exist only on a phone. Anything that touches scrolling has to be tried on a device as well: `pnpm demo --host`, then open the address it prints.

## Examples

Each example shows one thing an application does with the list, and its source is part of the documentation. When the API or the behaviour changes, change the example and its check in `demo/scripts/check-examples.mjs` with it, and the snippets on the first page if they show what changed.

The site has to work under any address, as it is served from `/rotulum/` on GitHub Pages: link from one page to another with relative addresses (`examples/#chat`, `../`).
