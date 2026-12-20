import { describe, expect, test } from "vitest";
import { ItemIndex } from "./item-index.js";
import type { ItemIndexOptions, ItemKey, ItemRange } from "./item-index.js";

/** Reference implementation: plain arrays, walked from the start on every query. */
class PlainList {
  keys: number[] = [];
  heights: number[] = [];

  get totalHeight(): number {
    return this.offsetOf(this.heights.length);
  }

  offsetOf(index: number): number {
    let offset = 0;
    for (let i = 0; i < index; i++) offset += this.heights[i]!;
    return offset;
  }

  indexAt(offset: number): number {
    let bottom = 0;
    for (let i = 0; i < this.heights.length; i++) {
      bottom += this.heights[i]!;
      if (bottom > offset) return i;
    }
    return this.heights.length - 1;
  }

  range(top: number, bottom: number): ItemRange {
    const length = this.heights.length;
    if (length === 0 || !(top < bottom) || bottom <= 0) return { start: 0, end: 0 };
    if (top >= this.totalHeight) return { start: length, end: length };
    const last = this.indexAt(bottom);
    return { start: this.indexAt(top), end: this.offsetOf(last) < bottom ? last + 1 : last };
  }
}

/** Builds an index from heights alone; the keys are the positions 0, 1, 2, ... */
function fromHeights(heights: number[], options?: ItemIndexOptions): ItemIndex<number> {
  const index = new ItemIndex<number>(options);
  index.insert(0, heights.map((_, i) => i), heights);
  return index;
}

function keysOf<K extends ItemKey>(index: ItemIndex<K>): K[] {
  return Array.from({ length: index.length }, (_, i) => index.keyAt(i));
}

function heightsOf(index: ItemIndex): number[] {
  return Array.from({ length: index.length }, (_, i) => index.heightAt(i));
}

function offsetsOf(index: ItemIndex): number[] {
  return Array.from({ length: index.length + 1 }, (_, i) => index.offsetOf(i));
}

/** The offset of every item's top edge, followed by the total height. */
function cumulative(heights: number[]): number[] {
  const offsets = [0];
  for (const height of heights) offsets.push(offsets.at(-1)! + height);
  return offsets;
}

function repeat(count: number, height: number): number[] {
  return new Array<number>(count).fill(height);
}

/** Small seeded PRNG (mulberry32) so a failing run can be reproduced. */
function createRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("empty index", () => {
  test("has no items and no height", () => {
    const index = new ItemIndex();
    expect(index.length).toBe(0);
    expect(index.totalHeight).toBe(0);
    expect(index.chunkCount).toBe(0);
    expect(index.offsetOf(0)).toBe(0);
    expect(index.indexAt(0)).toBe(-1);
    expect(index.indexOf("missing")).toBe(-1);
    expect(index.range(0, 100)).toEqual({ start: 0, end: 0 });
  });

  test("returns to the empty state after removing everything", () => {
    const index = fromHeights(repeat(10, 5), { chunkCapacity: 4 });
    index.remove(0, 10);
    expect(index.length).toBe(0);
    expect(index.totalHeight).toBe(0);
    expect(index.chunkCount).toBe(0);
    index.insert(0, [99], [7]);
    expect(index.totalHeight).toBe(7);
  });
});

describe("insert", () => {
  test("appends", () => {
    const index = new ItemIndex<string>();
    index.insert(0, ["a", "b"], [10, 20]);
    index.insert(2, ["c"], [30]);
    expect(keysOf(index)).toEqual(["a", "b", "c"]);
    expect(heightsOf(index)).toEqual([10, 20, 30]);
    expect(offsetsOf(index)).toEqual([0, 10, 30, 60]);
    expect(index.totalHeight).toBe(60);
  });

  test("prepending moves every existing item down", () => {
    const index = new ItemIndex<string>();
    index.insert(0, ["a", "b"], [10, 20]);
    index.insert(0, ["x", "y", "z"], [5, 5, 5]);
    expect(keysOf(index)).toEqual(["x", "y", "z", "a", "b"]);
    expect(index.indexOf("a")).toBe(3);
    expect(index.offsetOf(index.indexOf("a"))).toBe(15);
    expect(index.totalHeight).toBe(45);
  });

  test("inserts in the middle", () => {
    const index = new ItemIndex<string>();
    index.insert(0, ["a", "c"], [10, 30]);
    index.insert(1, ["b"], [20]);
    expect(keysOf(index)).toEqual(["a", "b", "c"]);
    expect(offsetsOf(index)).toEqual([0, 10, 30, 60]);
  });

  test("gives every item the same height when passed a single one", () => {
    const index = new ItemIndex<number>({ chunkCapacity: 4 });
    index.insert(0, [1, 2, 3], 40);
    index.insert(1, [4, 5, 6, 7, 8, 9], 10);
    expect(keysOf(index)).toEqual([1, 4, 5, 6, 7, 8, 9, 2, 3]);
    expect(heightsOf(index)).toEqual([40, 10, 10, 10, 10, 10, 10, 40, 40]);
  });

  test("accepts typed arrays of heights", () => {
    const index = new ItemIndex<string>();
    index.insert(0, ["a", "b"], Float64Array.of(1.5, 2.5));
    expect(index.totalHeight).toBe(4);
  });

  test("splits a chunk that overflows", () => {
    const index = fromHeights(repeat(4, 1), { chunkCapacity: 4 });
    expect(index.chunkCount).toBe(1);
    index.insert(2, [99], [9]);
    expect(index.chunkCount).toBe(2);
    expect(keysOf(index)).toEqual([0, 1, 99, 2, 3]);
    expect(heightsOf(index)).toEqual([1, 1, 9, 1, 1]);
  });

  test("spreads one large insert over several chunks", () => {
    const index = fromHeights(repeat(1000, 2));
    expect(index.length).toBe(1000);
    expect(index.totalHeight).toBe(2000);
    expect(index.chunkCount).toBeGreaterThanOrEqual(Math.ceil(1000 / index.chunkCapacity));
    expect(index.offsetOf(777)).toBe(1554);
    expect(index.indexAt(1555)).toBe(777);
    expect(index.indexOf(777)).toBe(777);
  });
});

describe("keys", () => {
  test("finds a key after items around it are inserted and removed", () => {
    const index = new ItemIndex<string>({ chunkCapacity: 4 });
    index.insert(0, ["a", "b", "c", "d", "e", "f"], 10);
    index.insert(0, ["x", "y", "z"], 10);
    expect(index.indexOf("d")).toBe(6);
    index.remove(1, 4);
    expect(keysOf(index)).toEqual(["x", "c", "d", "e", "f"]);
    expect(index.indexOf("d")).toBe(2);
    expect(index.has("y")).toBe(false);
    expect(index.indexOf("y")).toBe(-1);
  });

  test("lets a removed key be inserted again", () => {
    const index = new ItemIndex<string>();
    index.insert(0, ["a", "b"], 10);
    index.remove(0);
    index.insert(1, ["a"], 10);
    expect(keysOf(index)).toEqual(["b", "a"]);
  });

  test("rejects a key that is already present and leaves the index untouched", () => {
    const index = new ItemIndex<string>();
    index.insert(0, ["a", "b"], 10);
    expect(() => index.insert(2, ["c", "a"], 10)).toThrow("Duplicate key: a");
    expect(() => index.insert(2, ["c", "c"], 10)).toThrow("Duplicate key: c");
    expect(keysOf(index)).toEqual(["a", "b"]);
    expect(index.has("c")).toBe(false);
  });

  test("rejects NaN as a key", () => {
    const index = new ItemIndex<number>();
    expect(() => index.insert(0, [Number.NaN], 10)).toThrow(TypeError);
  });
});

describe("setHeight", () => {
  test("changes the height and the offsets after it", () => {
    const index = fromHeights([10, 20, 30]);
    index.setHeight(1, 50);
    expect(heightsOf(index)).toEqual([10, 50, 30]);
    expect(offsetsOf(index)).toEqual([0, 10, 60, 90]);
  });

  test("applies a burst of updates across many chunks before the next read", () => {
    const expected = repeat(100, 10);
    const index = fromHeights(expected, { chunkCapacity: 4 });
    for (let i = 0; i < 100; i += 3) {
      index.setHeight(i, 25);
      expected[i] = 25;
    }
    expect(offsetsOf(index)).toEqual(cumulative(expected));
  });

  test("does not let rounding errors build up over repeated updates", () => {
    const index = fromHeights(repeat(10, 1));
    for (let i = 0; i < 10_000; i++) index.setHeight(3, 0.1 + (i % 7) * 0.3);
    index.setHeight(3, 1);
    expect(index.totalHeight).toBe(10);
  });
});

describe("remove", () => {
  test("removes one item by default", () => {
    const index = fromHeights([10, 20, 30]);
    index.remove(1);
    expect(keysOf(index)).toEqual([0, 2]);
    expect(offsetsOf(index)).toEqual([0, 10, 40]);
  });

  test("removes a range that spans several chunks", () => {
    const heights = Array.from({ length: 40 }, (_, i) => i + 1);
    const index = fromHeights(heights, { chunkCapacity: 4 });
    index.remove(3, 30);
    heights.splice(3, 30);
    expect(heightsOf(index)).toEqual(heights);
    expect(keysOf(index)).toEqual([0, 1, 2, 33, 34, 35, 36, 37, 38, 39]);
    expect(index.indexOf(33)).toBe(3);
  });

  test("merges nearly empty chunks back together", () => {
    const index = fromHeights(repeat(800, 1), { chunkCapacity: 8 });
    const before = index.chunkCount;
    // Thin every chunk out one item at a time, from the back.
    for (let i = 799; i >= 0; i--) if (i % 8 !== 0) index.remove(i);
    expect(index.length).toBe(100);
    expect(index.chunkCount).toBeLessThan(before / 2);
    expect(index.totalHeight).toBe(100);
    expect(index.indexOf(792)).toBe(99);
  });
});

describe("indexAt", () => {
  test("an offset on an item's top edge belongs to that item", () => {
    const index = fromHeights([10, 20, 30]);
    expect(index.indexAt(0)).toBe(0);
    expect(index.indexAt(9.9)).toBe(0);
    expect(index.indexAt(10)).toBe(1);
    expect(index.indexAt(29.9)).toBe(1);
    expect(index.indexAt(30)).toBe(2);
  });

  test("clamps offsets outside the content", () => {
    const index = fromHeights([10, 20, 30]);
    expect(index.indexAt(-100)).toBe(0);
    expect(index.indexAt(60)).toBe(2);
    expect(index.indexAt(1e9)).toBe(2);
  });

  test("skips zero-height items", () => {
    const index = fromHeights([0, 0, 0, 10, 0, 0, 0, 0, 5, 0], { chunkCapacity: 2 });
    expect(index.indexAt(0)).toBe(3);
    expect(index.indexAt(10)).toBe(8);
    expect(index.indexAt(14)).toBe(8);
    expect(index.indexAt(15)).toBe(9);
  });

  test("resolves to the last item when every height is zero", () => {
    const index = fromHeights(repeat(5, 0), { chunkCapacity: 2 });
    expect(index.indexAt(0)).toBe(4);
  });

  test("handles fractional heights", () => {
    const index = fromHeights(repeat(50, 33.3), { chunkCapacity: 4 });
    expect(index.indexAt(33.3 * 20 + 1)).toBe(20);
    expect(index.offsetOf(20)).toBeCloseTo(666, 6);
  });
});

describe("range", () => {
  // Items start at 0, 10, 30 and 60; the content ends at 100.
  const index = fromHeights([10, 20, 30, 40]);

  test("returns the items a viewport intersects", () => {
    expect(index.range(0, 100)).toEqual({ start: 0, end: 4 });
    expect(index.range(15, 35)).toEqual({ start: 1, end: 3 });
    expect(index.range(61, 62)).toEqual({ start: 3, end: 4 });
  });

  test("leaves out items that only touch the viewport's edge", () => {
    expect(index.range(10, 30)).toEqual({ start: 1, end: 2 });
  });

  test("clamps a viewport that reaches past the content", () => {
    expect(index.range(-50, 5)).toEqual({ start: 0, end: 1 });
    expect(index.range(95, 500)).toEqual({ start: 3, end: 4 });
  });

  test("is empty when the viewport misses the content or has no height", () => {
    expect(index.range(-50, 0)).toEqual({ start: 0, end: 0 });
    expect(index.range(100, 200)).toEqual({ start: 4, end: 4 });
    expect(index.range(20, 20)).toEqual({ start: 0, end: 0 });
  });
});

describe("argument checks", () => {
  test("rejects an invalid chunk capacity", () => {
    expect(() => new ItemIndex({ chunkCapacity: 1 })).toThrow(RangeError);
    expect(() => new ItemIndex({ chunkCapacity: 2.5 })).toThrow(RangeError);
  });

  test("rejects out-of-range positions", () => {
    const index = fromHeights([10, 20]);
    expect(() => index.keyAt(2)).toThrow(RangeError);
    expect(() => index.heightAt(2)).toThrow(RangeError);
    expect(() => index.heightAt(-1)).toThrow(RangeError);
    expect(() => index.heightAt(0.5)).toThrow(RangeError);
    expect(() => index.setHeight(2, 1)).toThrow(RangeError);
    expect(() => index.insert(3, [9], [1])).toThrow(RangeError);
    expect(() => index.remove(1, 2)).toThrow(RangeError);
    expect(() => index.remove(0, -1)).toThrow(RangeError);
    expect(() => index.offsetOf(3)).toThrow(RangeError);
  });

  test("rejects invalid heights and leaves the index untouched", () => {
    const index = fromHeights([10, 20]);
    expect(() => index.setHeight(0, -1)).toThrow(RangeError);
    expect(() => index.setHeight(0, Number.NaN)).toThrow(RangeError);
    expect(() => index.setHeight(0, Infinity)).toThrow(RangeError);
    expect(() => index.insert(1, [8, 9], [5, Number.NaN])).toThrow(RangeError);
    expect(() => index.insert(1, [8, 9], [5])).toThrow(RangeError);
    expect(() => index.insert(1, [8, 9], -5)).toThrow(RangeError);
    expect(heightsOf(index)).toEqual([10, 20]);
    expect(index.has(8)).toBe(false);
  });
});

describe("random operations match a plain list", () => {
  // Integer heights keep every sum exact, so results can be compared with toBe.
  const randomHeight = (random: () => number): number =>
    random() < 0.1 ? 0 : Math.floor(random() * 50) + 1;

  function expectSame(index: ItemIndex<number>, plain: PlainList, random: () => number): void {
    const length = plain.keys.length;
    const total = plain.totalHeight;
    expect(index.length).toBe(length);
    expect(index.totalHeight).toBe(total);

    // No run of nearly empty chunks: any two neighbours hold more than half a chunk.
    const pairMinimum = Math.floor(index.chunkCapacity / 2) + 1;
    expect(index.chunkCount).toBeLessThanOrEqual(length === 0 ? 0 : (2 * length) / pairMinimum + 1);

    for (let probe = 0; probe < 5; probe++) {
      const offset = Math.floor(random() * (total + 20)) - 10;
      const span = Math.floor(random() * 200);
      expect(index.indexAt(offset)).toBe(plain.indexAt(offset));
      expect(index.range(offset, offset + span)).toEqual(plain.range(offset, offset + span));
      const at = Math.floor(random() * (length + 1));
      expect(index.offsetOf(at)).toBe(plain.offsetOf(at));
      if (at < length) expect(index.indexOf(plain.keys[at]!)).toBe(at);
    }
  }

  function expectSameEverywhere(index: ItemIndex<number>, plain: PlainList): void {
    expect(keysOf(index)).toEqual(plain.keys);
    expect(heightsOf(index)).toEqual(plain.heights);
    expect(offsetsOf(index)).toEqual(cumulative(plain.heights));
    expect(plain.keys.map((key) => index.indexOf(key))).toEqual(plain.keys.map((_, i) => i));
  }

  test.each([2, 3, 4, 8, 64])("chunkCapacity %i", (chunkCapacity) => {
    const random = createRandom(0xc0ffee + chunkCapacity);
    const index = new ItemIndex<number>({ chunkCapacity });
    const plain = new PlainList();
    const removedKeys: number[] = [];
    let nextKey = 0;

    const setHeight = (): void => {
      const at = Math.floor(random() * plain.keys.length);
      const height = randomHeight(random);
      index.setHeight(at, height);
      plain.heights[at] = height;
    };

    for (let step = 0; step < 3000; step++) {
      const roll = random();
      if (roll < 0.35 || plain.keys.length === 0) {
        const big = random() < 0.1;
        const count = Math.floor(random() * (big ? chunkCapacity * 5 : 4)) + 1;
        const at = Math.floor(random() * (plain.keys.length + 1));
        const keys = Array.from({ length: count }, () => nextKey++);
        const heights = keys.map(() => randomHeight(random));
        index.insert(at, keys, heights);
        plain.keys.splice(at, 0, ...keys);
        plain.heights.splice(at, 0, ...heights);
      } else if (roll < 0.6) {
        const big = random() < 0.15;
        const at = Math.floor(random() * plain.keys.length);
        const most = big ? plain.keys.length - at : Math.min(4, plain.keys.length - at);
        const count = Math.floor(random() * most) + 1;
        index.remove(at, count);
        removedKeys.push(...plain.keys.splice(at, count));
        plain.heights.splice(at, count);
      } else if (roll < 0.9) {
        setHeight();
      } else {
        // A burst of updates with no read in between, like a batch of measurements.
        const burst = Math.floor(random() * 30) + 1;
        for (let i = 0; i < burst; i++) setHeight();
      }
      expectSame(index, plain, random);
      if (step % 100 === 0) expectSameEverywhere(index, plain);
    }

    expectSameEverywhere(index, plain);
    expect(removedKeys.some((key) => index.has(key))).toBe(false);
  });
});
