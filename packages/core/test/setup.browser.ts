import { afterEach, beforeEach, expect } from "vitest";

// Fails a test when the page reports an error that no assertion would notice.
// The important case is "ResizeObserver loop completed with undelivered
// notifications", which browsers report as an error event and not as an
// exception.
const errors: string[] = [];
window.addEventListener("error", (event) => errors.push(event.message));

beforeEach(async () => {
  errors.length = 0;
  // A test that ends on a frame it waited for would hand the middle of that
  // frame to the next test: after the browser has sent the frame's scroll
  // events, and before it measures. Start every test in a task of its own.
  await new Promise((resolve) => setTimeout(resolve));
});

afterEach(() => {
  expect(errors, "errors reported on window during the test").toEqual([]);
});
