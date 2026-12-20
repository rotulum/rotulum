import { expect, test, vi } from "vitest";
import { EdgeLoader } from "./edge-loader.js";

/** A promise together with the function that resolves it. */
function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

/** Lets pending promise callbacks run. */
function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

test("has nothing to load without a load function", async () => {
  const onSettled = vi.fn();
  const loader = new EdgeLoader(undefined, onSettled);
  expect(loader.hasMore).toBe(false);
  loader.request();
  await flush();
  expect(onSettled).not.toHaveBeenCalled();
});

test("does not call the load function from inside request", async () => {
  const load = vi.fn(() => true);
  const loader = new EdgeLoader(load, () => {});
  loader.request();
  expect(load).not.toHaveBeenCalled();
  await flush();
  expect(load).toHaveBeenCalledTimes(1);
});

test("runs one request at a time", async () => {
  const pending = deferred<boolean>();
  const load = vi.fn(() => pending.promise);
  const onSettled = vi.fn();
  const loader = new EdgeLoader(load, onSettled);

  loader.request();
  loader.request();
  await flush();
  loader.request();
  await flush();
  expect(load).toHaveBeenCalledTimes(1);
  expect(onSettled).not.toHaveBeenCalled();

  pending.resolve(true);
  await flush();
  expect(onSettled).toHaveBeenCalledTimes(1);
  loader.request();
  await flush();
  expect(load).toHaveBeenCalledTimes(2);
});

test("stops asking once a request reports that there are no more items", async () => {
  const load = vi.fn(() => false);
  const onSettled = vi.fn();
  const loader = new EdgeLoader(load, onSettled);
  expect(loader.hasMore).toBe(true);

  loader.request();
  await flush();
  expect(loader.hasMore).toBe(false);
  expect(onSettled).toHaveBeenCalledTimes(1);

  loader.request();
  await flush();
  expect(load).toHaveBeenCalledTimes(1);
});

test("accepts a load function that returns a promise or a plain value", async () => {
  for (const load of [() => true, () => Promise.resolve(true)]) {
    const onSettled = vi.fn();
    const loader = new EdgeLoader(load, onSettled);
    loader.request();
    await flush();
    expect(onSettled).toHaveBeenCalledTimes(1);
    expect(loader.hasMore).toBe(true);
  }
});

test("ignores a request that finishes after stop", async () => {
  const pending = deferred<boolean>();
  const onSettled = vi.fn();
  const loader = new EdgeLoader(() => pending.promise, onSettled);
  loader.request();
  await flush();

  loader.stop();
  pending.resolve(true);
  await flush();

  expect(loader.hasMore).toBe(false);
  expect(onSettled).not.toHaveBeenCalled();
});
