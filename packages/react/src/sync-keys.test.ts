import { expect, test } from "vitest";
import { syncKeys } from "./sync-keys.js";
import type { KeyedList } from "./sync-keys.js";

/** A list that is nothing but its keys, and that records what is done to it. */
function createList(keys: string[]): KeyedList<string> & { keys: string[]; calls: string[] } {
  const calls: string[] = [];
  return {
    keys,
    calls,
    insert(index, added) {
      calls.push(`insert ${added.join("")} at ${index}`);
      keys.splice(index, 0, ...added);
    },
    remove(index, count) {
      calls.push(`remove ${count} at ${index}`);
      keys.splice(index, count);
    },
    update(index, key) {
      calls.push(`rename ${keys[index]} to ${key}`);
      keys[index] = key;
    },
  };
}

/** Syncs a list from one string of keys to another and returns what was done. */
function sync(previous: string, next: string): string[] {
  const list = createList([...previous]);
  syncKeys(list, [...previous], [...next]);
  expect(list.keys.join("")).toBe(next);
  return list.calls;
}

test("does nothing when nothing changed", () => {
  expect(sync("abc", "abc")).toEqual([]);
  expect(sync("", "")).toEqual([]);
});

test("inserts what was added at the start, at the end or in between", () => {
  expect(sync("", "abc")).toEqual(["insert abc at 0"]);
  expect(sync("cd", "abcd")).toEqual(["insert ab at 0"]);
  expect(sync("ab", "abcd")).toEqual(["insert cd at 2"]);
  expect(sync("ad", "abcd")).toEqual(["insert bc at 1"]);
});

test("removes what is gone", () => {
  expect(sync("abcd", "")).toEqual(["remove 4 at 0"]);
  expect(sync("abcd", "cd")).toEqual(["remove 2 at 0"]);
  expect(sync("abcd", "ad")).toEqual(["remove 2 at 1"]);
});

test("handles changes in several places, leaving what is between them alone", () => {
  // Older items arrive at the start while a new one arrives at the end.
  expect(sync("cd", "abcde")).toEqual(["insert ab at 0", "insert e at 4"]);
  expect(sync("abcdef", "acdf")).toEqual(["remove 1 at 1", "remove 1 at 3"]);
  expect(sync("abcde", "xbcd")).toEqual(["rename a to x", "remove 1 at 4"]);
  expect(sync("abcde", "abXdYZe")).toEqual(["rename c to X", "insert YZ at 4"]);
  expect(sync("abc", "xyabz")).toEqual(["insert xy at 0", "rename c to z"]);
});

test("renames items that are replaced one for one by keys it has not seen", () => {
  expect(sync("abc", "abC")).toEqual(["rename c to C"]);
  expect(sync("abcd", "aXYd")).toEqual(["rename b to X", "rename c to Y"]);
});

test("replaces the rest of the list from where the items that stay change their order", () => {
  expect(sync("abcd", "acbd")).toEqual(["remove 2 at 1", "insert cb at 1"]);
  expect(sync("abcdef", "xabdcyf")).toEqual(["insert x at 0", "remove 3 at 3", "insert dcy at 3"]);
});

test("copes with keys that repeat around the change", () => {
  // The shared start and the shared end must not overlap.
  expect(sync("aa", "aaa")).toEqual(["insert a at 2"]);
  expect(sync("aaa", "aa")).toEqual(["remove 1 at 2"]);
});

test("ends up with the right keys whatever the change", () => {
  // Every list of up to four of the keys a to d, without repeats, into every other.
  const lists = [""];
  for (const list of lists) {
    if (list.length === 4) continue;
    for (const key of "abcd") if (!list.includes(key)) lists.push(list + key);
  }
  for (const previous of lists) for (const next of lists) sync(previous, next);
  expect(lists).toHaveLength(65);
});
