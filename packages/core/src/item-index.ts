/** Identifies an item. Must be unique within one {@link ItemIndex}. */
export type ItemKey = string | number;

/** Options for {@link ItemIndex}. */
export interface ItemIndexOptions {
  /**
   * Maximum number of items per chunk. A chunk that overflows is split, so
   * chunks normally hold between half of this and all of it. Defaults to 64.
   */
  chunkCapacity?: number;
  /** Height assumed for items that have not been measured. Can be changed later. Defaults to 40. */
  estimatedHeight?: number;
}

/** A contiguous run of item positions: `start` is included, `end` is not. */
export interface ItemRange {
  start: number;
  end: number;
}

/** The part of an {@link ItemIndex} that only reads. */
export type ReadonlyItemIndex<K extends ItemKey = ItemKey> = Pick<
  ItemIndex<K>,
  | "length"
  | "totalHeight"
  | "has"
  | "indexOf"
  | "keyAt"
  | "heightAt"
  | "offsetOf"
  | "indexAt"
  | "range"
>;

interface Chunk<K> {
  /** Keys of the items in this chunk, in order. */
  keys: K[];
  /**
   * Heights of the same items, `NaN` for an item that has not been measured.
   * Only the first `keys.length` entries are in use.
   */
  heights: Float64Array;
  /** Position of this chunk in the chunk list. */
  at: number;
  /** Sum of the measured heights. Out of date while `stale` is true. */
  sum: number;
  /** Number of items that have not been measured. Out of date while `stale` is true. */
  unmeasured: number;
  stale: boolean;
}

const DEFAULT_CHUNK_CAPACITY = 64;
const DEFAULT_ESTIMATED_HEIGHT = 40;

/**
 * The ordered items of a virtual list, each a key and a height. Answers
 * "where is this key?", "where does item N start?" and "which item is at
 * offset Y?" without walking every item.
 *
 * Items live in fixed-capacity chunks (the leaves), and one summary level on
 * top stores each chunk's first position and starting offset. That is a B+tree
 * of height two: a lookup binary-searches the summary level and then scans a
 * single chunk. A key is found through a map from key to chunk.
 *
 * Positions are kept current on every change. Offsets are deferred:
 * `setHeight` only stores the value and flags the chunk, and chunk sums are
 * rebuilt once, on the next read. A burst of height measurements therefore
 * costs one rebuild, not one per measurement.
 *
 * An item need not have a height yet. Until it is measured it counts as
 * `estimatedHeight` tall, and changing that estimate changes all such items at
 * once.
 */
export class ItemIndex<K extends ItemKey = ItemKey> {
  readonly chunkCapacity: number;

  /** Target chunk size when one insert has to create several chunks. */
  private readonly bulkFill: number;
  /** Two neighbouring chunks are merged when together they hold at most this many items. */
  private readonly mergeLimit: number;

  private chunks: Chunk<K>[] = [];
  private readonly chunkOfKey = new Map<K, Chunk<K>>();
  /** `firsts[c]` is the position of chunk `c`'s first item; the entry after the last chunk is the length. */
  private readonly firsts: number[] = [0];
  /** `offsets[c]` is where chunk `c` starts; the entry after the last chunk is the total height. */
  private readonly offsets: number[] = [0];
  /**
   * `offsets` is valid up to and including this chunk position and out of
   * date after it. `Infinity` means all of it is valid.
   */
  private dirtyFrom = Infinity;
  private estimate: number;

  constructor(options: ItemIndexOptions = {}) {
    const capacity = options.chunkCapacity ?? DEFAULT_CHUNK_CAPACITY;
    if (!Number.isInteger(capacity) || capacity < 2) {
      throw new RangeError(`chunkCapacity must be an integer of at least 2, got ${capacity}`);
    }
    this.chunkCapacity = capacity;
    this.bulkFill = Math.max(1, Math.floor((capacity * 3) / 4));
    this.mergeLimit = Math.floor(capacity / 2);
    this.estimate = options.estimatedHeight ?? DEFAULT_ESTIMATED_HEIGHT;
    assertHeight(this.estimate);
  }

  /** Number of items. */
  get length(): number {
    return this.firsts[this.chunks.length]!;
  }

  /** Sum of all item heights. */
  get totalHeight(): number {
    this.refreshOffsets();
    return this.offsets[this.chunks.length]!;
  }

  /** Number of chunks currently allocated. Exposed for diagnostics and tests. */
  get chunkCount(): number {
    return this.chunks.length;
  }

  /** The height every item counts as until it has been measured. */
  get estimatedHeight(): number {
    return this.estimate;
  }

  set estimatedHeight(height: number) {
    assertHeight(height);
    this.estimate = height;
    // Chunk sums hold measured heights only, so just the offsets are affected.
    this.markDirty(0);
  }

  /** The average height of the measured items, or `undefined` while none has been measured. */
  get averageMeasuredHeight(): number | undefined {
    this.refreshOffsets();
    let sum = 0;
    let measured = this.length;
    for (const chunk of this.chunks) {
      sum += chunk.sum;
      measured -= chunk.unmeasured;
    }
    return measured > 0 ? sum / measured : undefined;
  }

  has(key: K): boolean {
    return this.chunkOfKey.has(key);
  }

  /** Returns the position of the item with this key, or `-1` if there is none. */
  indexOf(key: K): number {
    const chunk = this.chunkOfKey.get(key);
    return chunk ? this.firsts[chunk.at]! + chunk.keys.indexOf(key) : -1;
  }

  /** Returns the key of the item at `index`. */
  keyAt(index: number): K {
    this.assertItem(index);
    const c = this.chunkAt(index);
    return this.chunks[c]!.keys[index - this.firsts[c]!]!;
  }

  /**
   * Gives the item at `index` another key. Its place and its height stay as
   * they are.
   */
  setKey(index: number, key: K): void {
    this.assertItem(index);
    const c = this.chunkAt(index);
    const chunk = this.chunks[c]!;
    const pos = index - this.firsts[c]!;
    const previous = chunk.keys[pos]!;
    if (key === previous) return;
    this.assertNewKeys([key]);
    this.chunkOfKey.delete(previous);
    chunk.keys[pos] = key;
    this.chunkOfKey.set(key, chunk);
  }

  /** Returns the height of the item at `index`: its measured height, or else the estimate. */
  heightAt(index: number): number {
    this.assertItem(index);
    const c = this.chunkAt(index);
    return this.heightOf(this.chunks[c]!.heights[index - this.firsts[c]!]!);
  }

  /** Records the measured height of the item at `index`. */
  setHeight(index: number, height: number): void {
    this.assertItem(index);
    assertHeight(height);
    const c = this.chunkAt(index);
    const chunk = this.chunks[c]!;
    const pos = index - this.firsts[c]!;
    if (chunk.heights[pos] === height) return;
    chunk.heights[pos] = height;
    chunk.stale = true;
    this.markDirty(c);
  }

  /**
   * Inserts items so that the first of them ends up at `index`. Use `0` to
   * prepend and `length` to append. `heights` gives one measured height per
   * key; without it the items are not measured yet.
   */
  insert(index: number, keys: readonly K[], heights?: ArrayLike<number>): void {
    this.assertPosition(index);
    this.assertNewKeys(keys);
    if (heights) assertHeights(heights, keys.length);
    const added = keys.length;
    if (added === 0) return;

    // With no chunks yet, `chunk` is undefined and everything below is new.
    const c = this.chunkAt(index);
    const chunk = this.chunks[c];
    const pos = index - this.firsts[c]!;
    const used = chunk ? chunk.keys.length : 0;

    if (chunk && used + added <= this.chunkCapacity) {
      // Fits: shift the tail right and write the new items into the gap.
      chunk.heights.copyWithin(pos + added, pos, used);
      writeHeights(chunk.heights, pos, heights, added);
      chunk.keys.splice(pos, 0, ...keys);
      for (const key of keys) this.chunkOfKey.set(key, chunk);
      chunk.stale = true;
    } else {
      // Overflows: lay out the old and new items together and repack them
      // into evenly filled chunks that take the old chunk's place. Each new
      // chunk is at least half full, so no merging is needed afterwards.
      const oldKeys: readonly K[] = chunk ? chunk.keys : [];
      const allKeys = oldKeys.slice(0, pos).concat(keys, oldKeys.slice(pos));
      const allHeights = new Float64Array(used + added);
      if (chunk) {
        allHeights.set(chunk.heights.subarray(0, pos));
        allHeights.set(chunk.heights.subarray(pos, used), pos + added);
      }
      writeHeights(allHeights, pos, heights, added);
      const packed = this.pack(allKeys, allHeights);
      this.chunks = this.chunks.slice(0, c).concat(packed, this.chunks.slice(c + 1));
    }
    this.renumber(c);
  }

  /** Removes `count` items starting at `index`. */
  remove(index: number, count = 1): void {
    this.assertPosition(index);
    if (!Number.isInteger(count) || count < 0 || index + count > this.length) {
      throw new RangeError(
        `Cannot remove ${count} item(s) at index ${index} from ${this.length} item(s)`,
      );
    }
    if (count === 0) return;

    const chunks = this.chunks;
    const first = this.chunkAt(index);
    // Walk the touched chunks: `first` up to, but not including, `end`.
    let end = first;
    let pos = index - this.firsts[first]!;
    let left = count;
    while (left > 0) {
      const chunk = chunks[end]!;
      const used = chunk.keys.length;
      const take = Math.min(left, used - pos);
      for (const key of chunk.keys.splice(pos, take)) this.chunkOfKey.delete(key);
      chunk.heights.copyWithin(pos, pos + take, used);
      chunk.stale = true;
      left -= take;
      end++;
      pos = 0;
    }

    // Drop the chunks that were emptied. They form one run, because only the
    // first and the last touched chunk can still hold items.
    let emptyFrom = first;
    while (emptyFrom < end && chunks[emptyFrom]!.keys.length > 0) emptyFrom++;
    let emptyTo = emptyFrom;
    while (emptyTo < end && chunks[emptyTo]!.keys.length === 0) emptyTo++;
    chunks.splice(emptyFrom, emptyTo - emptyFrom);

    const from = Math.max(0, first - 1);
    this.mergeSmallNeighbours(from, first + 2);
    this.renumber(from);
  }

  /**
   * Returns the offset of the top edge of the item at `index`, which is the
   * sum of the heights of all items before it. `index` may equal `length`, in
   * which case the result is the total height.
   */
  offsetOf(index: number): number {
    this.assertPosition(index);
    if (index === this.length) return this.totalHeight;
    this.refreshOffsets();
    const c = this.chunkAt(index);
    const heights = this.chunks[c]!.heights;
    const pos = index - this.firsts[c]!;
    let offset = this.offsets[c]!;
    for (let i = 0; i < pos; i++) offset += this.heightOf(heights[i]!);
    return offset;
  }

  /**
   * Returns the position of the item that covers `offset`: the first item
   * whose bottom edge lies below it. Zero-height items cover nothing and are
   * skipped. Offsets before the start resolve to the first item and offsets at
   * or past the end to the last one. Returns `-1` when there are no items.
   */
  indexAt(offset: number): number {
    const length = this.length;
    if (length === 0) return -1;
    if (!(offset < this.totalHeight)) return length - 1;

    const c = lastAtOrBefore(this.offsets, this.chunks.length, offset);
    const chunk = this.chunks[c]!;
    const used = chunk.keys.length;
    const target = offset - this.offsets[c]!;
    let bottom = 0;
    for (let i = 0; i < used; i++) {
      bottom += this.heightOf(chunk.heights[i]!);
      if (bottom > target) return this.firsts[c]! + i;
    }
    // Only reachable through floating-point rounding at a chunk boundary.
    return this.firsts[c]! + used - 1;
  }

  /**
   * Returns the items that intersect the span from `top` to `bottom`, for
   * example a viewport. The range is empty when nothing intersects it.
   */
  range(top: number, bottom: number): ItemRange {
    const length = this.length;
    if (length === 0 || !(top < bottom) || bottom <= 0) return { start: 0, end: 0 };
    if (top >= this.totalHeight) return { start: length, end: length };
    const start = this.indexAt(top);
    const last = this.indexAt(bottom);
    // `last` is the item under the bottom edge; it only counts if part of it
    // lies above that edge.
    return { start, end: this.offsetOf(last) < bottom ? last + 1 : last };
  }

  /** Turns a stored height into the height the item counts as. */
  private heightOf(stored: number): number {
    return Number.isNaN(stored) ? this.estimate : stored;
  }

  /** Throws unless `index` is the position of an existing item. */
  private assertItem(index: number): void {
    if (!Number.isInteger(index) || index < 0 || index >= this.length) {
      throw new RangeError(`Index ${index} is out of range for ${this.length} item(s)`);
    }
  }

  /** Throws unless `index` is an existing item or the position just past the last one. */
  private assertPosition(index: number): void {
    if (!Number.isInteger(index) || index < 0 || index > this.length) {
      throw new RangeError(`Index ${index} is out of range 0..${this.length}`);
    }
  }

  private assertNewKeys(keys: readonly K[]): void {
    const seen = new Set<K>();
    for (const key of keys) {
      if (Number.isNaN(key)) throw new TypeError("NaN cannot be used as a key");
      if (seen.has(key) || this.chunkOfKey.has(key)) {
        throw new Error(`Duplicate key: ${String(key)}`);
      }
      seen.add(key);
    }
  }

  /**
   * Returns the position of the chunk that holds item `index`. `index ===
   * length` resolves to the last chunk, and an empty index resolves to `0`.
   */
  private chunkAt(index: number): number {
    return lastAtOrBefore(this.firsts, this.chunks.length, index);
  }

  private markDirty(chunkPosition: number): void {
    if (chunkPosition < this.dirtyFrom) this.dirtyFrom = chunkPosition;
  }

  /**
   * Brings `at` and `firsts` up to date after the chunks from `from` onwards
   * changed, and marks their offsets as out of date.
   */
  private renumber(from: number): void {
    const { chunks, firsts } = this;
    let first = firsts[from]!;
    for (let c = from; c < chunks.length; c++) {
      const chunk = chunks[c]!;
      chunk.at = c;
      first += chunk.keys.length;
      firsts[c + 1] = first;
    }
    firsts.length = chunks.length + 1;
    this.markDirty(from);
  }

  /** Brings chunk sums and `offsets` up to date. */
  private refreshOffsets(): void {
    const from = this.dirtyFrom;
    if (from === Infinity) return;
    const { chunks, offsets } = this;
    let offset = offsets[from]!;
    for (let c = from; c < chunks.length; c++) {
      const chunk = chunks[c]!;
      if (chunk.stale) {
        // Recomputed from scratch, never adjusted by deltas, so rounding
        // errors cannot build up over many updates.
        let sum = 0;
        let unmeasured = 0;
        for (let i = 0; i < chunk.keys.length; i++) {
          const height = chunk.heights[i]!;
          if (Number.isNaN(height)) unmeasured++;
          else sum += height;
        }
        chunk.sum = sum;
        chunk.unmeasured = unmeasured;
        chunk.stale = false;
      }
      offset += chunk.sum + chunk.unmeasured * this.estimate;
      offsets[c + 1] = offset;
    }
    offsets.length = chunks.length + 1;
    this.dirtyFrom = Infinity;
  }

  /** Splits a run of items into evenly filled chunks and takes ownership of their keys. */
  private pack(keys: readonly K[], heights: Float64Array): Chunk<K>[] {
    const total = keys.length;
    const chunkTotal = total <= this.chunkCapacity ? 1 : Math.ceil(total / this.bulkFill);
    const base = Math.floor(total / chunkTotal);
    const extra = total % chunkTotal;
    const packed: Chunk<K>[] = [];
    let at = 0;
    for (let i = 0; i < chunkTotal; i++) {
      const size = base + (i < extra ? 1 : 0);
      const chunk: Chunk<K> = {
        keys: keys.slice(at, at + size),
        heights: new Float64Array(this.chunkCapacity),
        at: 0, // Assigned by `renumber`.
        sum: 0,
        unmeasured: 0,
        stale: true,
      };
      chunk.heights.set(heights.subarray(at, at + size));
      for (const key of chunk.keys) this.chunkOfKey.set(key, chunk);
      packed.push(chunk);
      at += size;
    }
    return packed;
  }

  /**
   * Merges neighbouring chunks between chunk positions `from` and `to` that
   * are small enough to share one chunk. Keeps removals from leaving a long
   * tail of nearly empty chunks. The caller renumbers afterwards.
   */
  private mergeSmallNeighbours(from: number, to: number): void {
    const chunks = this.chunks;
    let last = Math.min(to, chunks.length - 1);
    let i = from;
    while (i < last) {
      const left = chunks[i]!;
      const right = chunks[i + 1]!;
      if (left.keys.length + right.keys.length > this.mergeLimit) {
        i++;
        continue;
      }
      // Move everything from `right` into `left`, then check `left` against
      // its new neighbour.
      left.heights.set(right.heights.subarray(0, right.keys.length), left.keys.length);
      for (const key of right.keys) {
        left.keys.push(key);
        this.chunkOfKey.set(key, left);
      }
      left.stale = true;
      chunks.splice(i + 1, 1);
      last--;
    }
  }
}

/**
 * Returns the position of the last of the first `count` entries of an
 * ascending list that is at or before `value`, or `0` if there is none.
 */
function lastAtOrBefore(ascending: readonly number[], count: number, value: number): number {
  let lo = 0;
  let hi = count - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >>> 1;
    if (ascending[mid]! <= value) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

function assertHeight(height: number): void {
  if (!(height >= 0) || height === Infinity) {
    throw new RangeError(`Height must be a finite number of at least 0, got ${height}`);
  }
}

function assertHeights(heights: ArrayLike<number>, count: number): void {
  if (heights.length !== count) {
    throw new RangeError(`Expected ${count} height(s), got ${heights.length}`);
  }
  for (let i = 0; i < count; i++) assertHeight(heights[i]!);
}

/** Writes the heights of `count` new items into `target` starting at `at`: `NaN` for each if none are given. */
function writeHeights(
  target: Float64Array,
  at: number,
  heights: ArrayLike<number> | undefined,
  count: number,
): void {
  if (heights) target.set(heights, at);
  else target.fill(Number.NaN, at, at + count);
}
