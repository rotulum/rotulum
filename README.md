# rotulum

A bidirectional virtual infinite scroll library, in the style of Discord and Slack.

> Status: design stage. Nothing is implemented yet.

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

## Packages (planned)

| Package | Description |
| --- | --- |
| `@rotulum/core` | Framework-free core in TypeScript and DOM |
| `@rotulum/react` | React adapter on top of the core |

The core has no framework dependency. React and other libraries attach to it through adapters.
