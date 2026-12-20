import { afterEach, beforeEach, expect } from "vitest";

// Fails a test when the page reports an error that no assertion would notice.
// The important case is "ResizeObserver loop completed with undelivered
// notifications", which browsers report as an error event and not as an
// exception.
const errors: string[] = [];
window.addEventListener("error", (event) => errors.push(event.message));

beforeEach(() => {
  errors.length = 0;
});

afterEach(() => {
  expect(errors, "errors reported on window during the test").toEqual([]);
});
