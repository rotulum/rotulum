<p align="center">
  <img src="assets/icon.svg" alt="rotulum" width="128" height="128">
</p>

# rotulum

A bidirectional virtual infinite scroll library, in the style of Discord and Slack.

> Status: early development. The item index (keys, heights, offsets and visible range) is implemented; scrolling and rendering are not.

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
| `@rotulum/core` | Framework-free core in TypeScript and DOM | item index only |
| `@rotulum/react` | React adapter on top of the core | planned |

The core has no framework dependency. React and other libraries attach to it through adapters.

## Development

Requires Node 22 or later and pnpm.

```sh
pnpm install
pnpm test        # run tests
pnpm typecheck   # type-check all packages
pnpm build       # build all packages to dist/
```
