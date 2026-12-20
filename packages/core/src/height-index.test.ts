import { describe, expect, test } from "vitest";
import { HeightIndex } from "./height-index.js";

/** Reference implementation: a plain array, summed from scratch on every query. */
function modelOffsetOf(model: number[], index: number): number {
  let offset = 0;
  for (let i = 0; i < index; i++) offset += model[i]!;
  return offset;
}

function modelIndexAt(model: number[], offset: number): number {
  let bottom = 0;
  for (let i = 0; i < model.length; i++) {
    bottom += model[i]!;
    if (bottom > offset) return i;
  }
  return model.length - 1;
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

function range(count: number, height: number): number[] {
  return new Array<number>(count).fill(height);
}

describe("empty index", () => {
  test("has no items and no height", () => {
    const index = new HeightIndex();
    expect(index.length).toBe(0);
    expect(index.totalHeight).toBe(0);
    expect(index.chunkCount).toBe(0);
    expect(index.offsetOf(0)).toBe(0);
    expect(index.indexAt(0)).toBe(-1);
  });

  test("returns to the empty state after removing everything", () => {
    const index = new HeightIndex({ chunkCapacity: 4 });
    index.insert(0, range(10, 5));
    index.remove(0, 10);
    expect(index.length).toBe(0);
    expect(index.totalHeight).toBe(0);
    expect(index.chunkCount).toBe(0);
    index.insert(0, [7]);
    expect(index.totalHeight).toBe(7);
  });
});

describe("insert", () => {
  test("appends", () => {
    const index = new HeightIndex();
    index.insert(0, [10, 20]);
    index.insert(2, [30]);
    expect(index.length).toBe(3);
    expect(index.totalHeight).toBe(60);
    expect([index.get(0), index.get(1), index.get(2)]).toEqual([10, 20, 30]);
    expect([index.offsetOf(0), index.offsetOf(1), index.offsetOf(2), index.offsetOf(3)]).toEqual([
      0, 10, 30, 60,
    ]);
  });

  test("prepending shifts every existing offset down", () => {
    const index = new HeightIndex();
    index.insert(0, [10, 20]);
    index.insert(0, [5, 5, 5]);
    expect(index.offsetOf(3)).toBe(15);
    expect(index.offsetOf(4)).toBe(25);
    expect(index.totalHeight).toBe(45);
  });

  test("inserts in the middle", () => {
    const index = new HeightIndex();
    index.insert(0, [10, 30]);
    index.insert(1, [20]);
    expect([index.get(0), index.get(1), index.get(2)]).toEqual([10, 20, 30]);
    expect(index.offsetOf(2)).toBe(30);
  });

  test("accepts typed arrays", () => {
    const index = new HeightIndex();
    index.insert(0, Float64Array.of(1.5, 2.5));
    expect(index.totalHeight).toBe(4);
  });

  test("splits into more chunks once a chunk overflows", () => {
    const index = new HeightIndex({ chunkCapacity: 4 });
    index.insert(0, range(4, 1));
    expect(index.chunkCount).toBe(1);
    index.insert(2, [9]);
    expect(index.chunkCount).toBe(2);
    expect([0, 1, 2, 3, 4].map((i) => index.get(i))).toEqual([1, 1, 9, 1, 1]);
  });

  test("spreads one large insert over several chunks", () => {
    const index = new HeightIndex({ chunkCapacity: 64 });
    index.insert(0, range(1000, 2));
    expect(index.length).toBe(1000);
    expect(index.totalHeight).toBe(2000);
    expect(index.chunkCount).toBeGreaterThanOrEqual(Math.ceil(1000 / 64));
    expect(index.offsetOf(777)).toBe(1554);
    expect(index.indexAt(1555)).toBe(777);
  });
});

describe("set", () => {
  test("changes the height and the offsets after it", () => {
    const index = new HeightIndex();
    index.insert(0, [10, 20, 30]);
    index.set(1, 50);
    expect(index.get(1)).toBe(50);
    expect(index.offsetOf(1)).toBe(10);
    expect(index.offsetOf(2)).toBe(60);
    expect(index.totalHeight).toBe(90);
  });

  test("applies a burst of updates across many chunks before the next read", () => {
    const index = new HeightIndex({ chunkCapacity: 4 });
    index.insert(0, range(100, 10));
    for (let i = 0; i < 100; i += 3) index.set(i, 25);
    const model = range(100, 10);
    for (let i = 0; i < 100; i += 3) model[i] = 25;
    expect(index.totalHeight).toBe(modelOffsetOf(model, 100));
    for (let i = 0; i <= 100; i++) expect(index.offsetOf(i)).toBe(modelOffsetOf(model, i));
  });

  test("does not let rounding errors build up over repeated updates", () => {
    const index = new HeightIndex();
    index.insert(0, range(10, 1));
    for (let i = 0; i < 10_000; i++) index.set(3, 0.1 + (i % 7) * 0.3);
    index.set(3, 1);
    expect(index.totalHeight).toBe(10);
  });
});

describe("remove", () => {
  test("removes one item by default", () => {
    const index = new HeightIndex();
    index.insert(0, [10, 20, 30]);
    index.remove(1);
    expect(index.length).toBe(2);
    expect([index.get(0), index.get(1)]).toEqual([10, 30]);
    expect(index.totalHeight).toBe(40);
  });

  test("removes a range that spans several chunks", () => {
    const index = new HeightIndex({ chunkCapacity: 4 });
    const model = Array.from({ length: 40 }, (_, i) => i + 1);
    index.insert(0, model);
    index.remove(3, 30);
    model.splice(3, 30);
    expect(index.length).toBe(model.length);
    expect(model.map((_, i) => index.get(i))).toEqual(model);
    expect(index.totalHeight).toBe(modelOffsetOf(model, model.length));
  });

  test("merges nearly empty chunks back together", () => {
    const index = new HeightIndex({ chunkCapacity: 8 });
    index.insert(0, range(800, 1));
    const before = index.chunkCount;
    // Thin every chunk out one item at a time, from the back.
    for (let i = 799; i >= 0; i--) if (i % 8 !== 0) index.remove(i);
    expect(index.length).toBe(100);
    expect(index.chunkCount).toBeLessThan(before / 2);
    expect(index.totalHeight).toBe(100);
  });
});

describe("indexAt", () => {
  test("an offset on an item's top edge belongs to that item", () => {
    const index = new HeightIndex();
    index.insert(0, [10, 20, 30]);
    expect(index.indexAt(0)).toBe(0);
    expect(index.indexAt(9.9)).toBe(0);
    expect(index.indexAt(10)).toBe(1);
    expect(index.indexAt(29.9)).toBe(1);
    expect(index.indexAt(30)).toBe(2);
  });

  test("clamps offsets outside the content", () => {
    const index = new HeightIndex();
    index.insert(0, [10, 20, 30]);
    expect(index.indexAt(-100)).toBe(0);
    expect(index.indexAt(60)).toBe(2);
    expect(index.indexAt(1e9)).toBe(2);
  });

  test("skips zero-height items", () => {
    const index = new HeightIndex({ chunkCapacity: 2 });
    index.insert(0, [0, 0, 0, 10, 0, 0, 0, 0, 5, 0]);
    expect(index.indexAt(0)).toBe(3);
    expect(index.indexAt(10)).toBe(8);
    expect(index.indexAt(14)).toBe(8);
    expect(index.indexAt(15)).toBe(9);
  });

  test("resolves to the last item when every height is zero", () => {
    const index = new HeightIndex({ chunkCapacity: 2 });
    index.insert(0, range(5, 0));
    expect(index.indexAt(0)).toBe(4);
  });

  test("handles fractional heights", () => {
    const index = new HeightIndex({ chunkCapacity: 4 });
    index.insert(0, range(50, 33.3));
    expect(index.indexAt(33.3 * 20 + 1)).toBe(20);
    expect(index.offsetOf(20)).toBeCloseTo(666, 6);
  });
});

describe("argument checks", () => {
  test("rejects an invalid chunk capacity", () => {
    expect(() => new HeightIndex({ chunkCapacity: 1 })).toThrow(RangeError);
    expect(() => new HeightIndex({ chunkCapacity: 2.5 })).toThrow(RangeError);
  });

  test("rejects out-of-range indexes", () => {
    const index = new HeightIndex();
    index.insert(0, [10, 20]);
    expect(() => index.get(2)).toThrow(RangeError);
    expect(() => index.get(-1)).toThrow(RangeError);
    expect(() => index.get(0.5)).toThrow(RangeError);
    expect(() => index.set(2, 1)).toThrow(RangeError);
    expect(() => index.insert(3, [1])).toThrow(RangeError);
    expect(() => index.remove(1, 2)).toThrow(RangeError);
    expect(() => index.remove(0, -1)).toThrow(RangeError);
    expect(() => index.offsetOf(3)).toThrow(RangeError);
  });

  test("rejects invalid heights and leaves the index untouched", () => {
    const index = new HeightIndex();
    index.insert(0, [10, 20]);
    expect(() => index.set(0, -1)).toThrow(RangeError);
    expect(() => index.set(0, Number.NaN)).toThrow(RangeError);
    expect(() => index.set(0, Infinity)).toThrow(RangeError);
    expect(() => index.insert(1, [5, Number.NaN])).toThrow(RangeError);
    expect(index.length).toBe(2);
    expect(index.totalHeight).toBe(30);
  });
});

describe("random operations match a plain array", () => {
  // Integer heights keep every sum exact, so results can be compared with toBe.
  const randomHeight = (random: () => number): number =>
    random() < 0.1 ? 0 : Math.floor(random() * 50) + 1;

  function expectSame(index: HeightIndex, model: number[], random: () => number, full: boolean): void {
    expect(index.length).toBe(model.length);
    const total = modelOffsetOf(model, model.length);
    expect(index.totalHeight).toBe(total);

    // No run of nearly empty chunks: any two neighbours hold more than half a chunk.
    const pairMinimum = Math.floor(index.chunkCapacity / 2) + 1;
    const chunkBound = model.length === 0 ? 0 : (2 * model.length) / pairMinimum + 1;
    expect(index.chunkCount).toBeLessThanOrEqual(chunkBound);

    if (full) {
      const actual: number[] = [];
      for (let i = 0; i < model.length; i++) actual.push(index.get(i));
      expect(actual).toEqual(model);
      let offset = 0;
      for (let i = 0; i <= model.length; i++) {
        expect(index.offsetOf(i)).toBe(offset);
        if (i < model.length) {
          if (model[i]! > 0) expect(index.indexAt(offset)).toBe(i);
          offset += model[i]!;
        }
      }
    }
    for (let probe = 0; probe < 5; probe++) {
      const offset = Math.floor(random() * (total + 20)) - 10;
      expect(index.indexAt(offset)).toBe(modelIndexAt(model, offset));
      const at = Math.floor(random() * (model.length + 1));
      expect(index.offsetOf(at)).toBe(modelOffsetOf(model, at));
    }
  }

  test.each([2, 3, 4, 8, 64])("chunkCapacity %i", (chunkCapacity) => {
    const random = createRandom(0xc0ffee + chunkCapacity);
    const index = new HeightIndex({ chunkCapacity });
    const model: number[] = [];

    for (let step = 0; step < 3000; step++) {
      const roll = random();
      if (roll < 0.35 || model.length === 0) {
        const big = random() < 0.1;
        const count = Math.floor(random() * (big ? chunkCapacity * 5 : 4)) + 1;
        const at = Math.floor(random() * (model.length + 1));
        const heights = Array.from({ length: count }, () => randomHeight(random));
        index.insert(at, heights);
        model.splice(at, 0, ...heights);
      } else if (roll < 0.6) {
        const big = random() < 0.15;
        const at = Math.floor(random() * model.length);
        const max = big ? model.length - at : Math.min(4, model.length - at);
        const count = Math.floor(random() * max) + 1;
        index.remove(at, count);
        model.splice(at, count);
      } else if (roll < 0.9) {
        const at = Math.floor(random() * model.length);
        const height = randomHeight(random);
        index.set(at, height);
        model[at] = height;
      } else {
        // A burst of updates with no read in between, like a batch of measurements.
        const burst = Math.floor(random() * 30) + 1;
        for (let i = 0; i < burst; i++) {
          const at = Math.floor(random() * model.length);
          const height = randomHeight(random);
          index.set(at, height);
          model[at] = height;
        }
      }
      expectSame(index, model, random, step % 100 === 0);
    }
    expectSame(index, model, random, true);
  });
});
