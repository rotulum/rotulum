import { expect, test } from "vitest";
import { DEFAULT_CHUNK_SIZE } from "./index.js";

test("toolchain smoke test: the core entry point is importable", () => {
  expect(DEFAULT_CHUNK_SIZE).toBe(32);
});
