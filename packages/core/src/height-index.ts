/** Options for {@link HeightIndex}. */
export interface HeightIndexOptions {
  /**
   * Maximum number of items per chunk. A chunk that overflows is split, so
   * chunks normally hold between half of this and all of it. Defaults to 64.
   */
  chunkCapacity?: number;
}

interface Chunk {
  /** Item heights. Only the first `count` entries are in use. */
  heights: Float64Array;
  count: number;
  /** Sum of the heights in use. Out of date while `stale` is true. */
  sum: number;
  stale: boolean;
}

const DEFAULT_CHUNK_CAPACITY = 64;

/**
 * An ordered sequence of item heights that answers "where does item N start?"
 * and "which item is at offset Y?" without walking every item.
 *
 * Heights live in fixed-capacity chunks (the leaves), and one summary level on
 * top stores each chunk's starting offset and starting item index. That is a
 * B+tree of height two: lookups binary-search the summary level and then scan
 * a single chunk.
 *
 * Writes are cheap and deferred. `set` only stores the value and flags the
 * chunk; chunk sums and the summary level are rebuilt once, on the next read.
 * A burst of height measurements therefore costs one rebuild, not one per
 * measurement.
 *
 * Items are addressed by position only. Mapping keys to positions is the
 * caller's job.
 */
export class HeightIndex {
  readonly chunkCapacity: number;

  /** Target chunk size when one insert has to create several chunks. */
  private readonly bulkFill: number;
  /** Two neighbouring chunks are merged when together they hold at most this many items. */
  private readonly mergeLimit: number;

  private chunks: Chunk[] = [];
  /** `offsets[c]` is where chunk `c` starts; the entry after the last chunk is the total height. */
  private readonly offsets: number[] = [0];
  /** `firsts[c]` is the index of chunk `c`'s first item; the entry after the last chunk is the length. */
  private readonly firsts: number[] = [0];
  /**
   * `offsets` and `firsts` are valid up to and including this chunk index and
   * out of date after it. `Infinity` means everything is up to date.
   */
  private dirtyFrom = Infinity;
  /** True when `firsts` is out of date, so positions cannot be located yet. */
  private countsStale = false;
  private itemCount = 0;

  // Result of the last `locate` call, kept in fields to avoid allocating.
  private foundChunk = 0;
  private foundPos = 0;

  constructor(options: HeightIndexOptions = {}) {
    const capacity = options.chunkCapacity ?? DEFAULT_CHUNK_CAPACITY;
    if (!Number.isInteger(capacity) || capacity < 2) {
      throw new RangeError(`chunkCapacity must be an integer of at least 2, got ${capacity}`);
    }
    this.chunkCapacity = capacity;
    this.bulkFill = Math.max(1, Math.floor((capacity * 3) / 4));
    this.mergeLimit = Math.floor(capacity / 2);
  }

  /** Number of items. */
  get length(): number {
    return this.itemCount;
  }

  /** Sum of all item heights. */
  get totalHeight(): number {
    this.flush();
    return this.offsets[this.chunks.length]!;
  }

  /** Number of chunks currently allocated. Exposed for diagnostics and tests. */
  get chunkCount(): number {
    return this.chunks.length;
  }

  /** Returns the height of the item at `index`. */
  get(index: number): number {
    this.assertItemIndex(index);
    this.locate(index);
    return this.chunks[this.foundChunk]!.heights[this.foundPos]!;
  }

  /** Sets the height of the item at `index`. */
  set(index: number, height: number): void {
    this.assertItemIndex(index);
    assertHeight(height);
    this.locate(index);
    const chunk = this.chunks[this.foundChunk]!;
    if (chunk.heights[this.foundPos] === height) return;
    chunk.heights[this.foundPos] = height;
    chunk.stale = true;
    this.markDirty(this.foundChunk);
  }

  /**
   * Inserts items so that the first of them ends up at `index`. Use `0` to
   * prepend and `length` to append.
   */
  insert(index: number, heights: ArrayLike<number>): void {
    if (!Number.isInteger(index) || index < 0 || index > this.itemCount) {
      throw new RangeError(`Insert index ${index} is out of range 0..${this.itemCount}`);
    }
    const added = heights.length;
    for (let i = 0; i < added; i++) assertHeight(heights[i]!);
    if (added === 0) return;

    let c = 0;
    let pos = 0;
    let chunk: Chunk | undefined;
    if (this.chunks.length > 0) {
      this.locate(index);
      c = this.foundChunk;
      pos = this.foundPos;
      chunk = this.chunks[c]!;
    }
    const used = chunk ? chunk.count : 0;

    if (chunk && used + added <= this.chunkCapacity) {
      // Fits: shift the tail right and write the new heights into the gap.
      chunk.heights.copyWithin(pos + added, pos, used);
      chunk.heights.set(heights, pos);
      chunk.count = used + added;
      chunk.stale = true;
      this.markDirty(c);
    } else {
      // Overflows (or there is no chunk yet): lay out the old and new heights
      // together and repack them into evenly filled chunks.
      const combined = new Float64Array(used + added);
      if (chunk) {
        combined.set(chunk.heights.subarray(0, pos));
        combined.set(chunk.heights.subarray(pos, used), pos + added);
      }
      combined.set(heights, pos);
      const packed = this.pack(combined);
      this.chunks = chunk
        ? this.chunks.slice(0, c).concat(packed, this.chunks.slice(c + 1))
        : packed;
      this.markDirty(c);
      this.mergeSmallNeighbours(c - 1, c + packed.length);
    }

    this.itemCount += added;
    this.countsStale = true;
  }

  /** Removes `count` items starting at `index`. */
  remove(index: number, count = 1): void {
    if (
      !Number.isInteger(index) ||
      !Number.isInteger(count) ||
      index < 0 ||
      count < 0 ||
      index + count > this.itemCount
    ) {
      throw new RangeError(
        `Cannot remove ${count} item(s) at index ${index} from ${this.itemCount} item(s)`,
      );
    }
    if (count === 0) return;

    this.locate(index);
    const chunks = this.chunks;
    const firstTouched = this.foundChunk;
    let c = firstTouched;
    let pos = this.foundPos;
    let left = count;
    while (left > 0) {
      const chunk = chunks[c]!;
      const take = Math.min(left, chunk.count - pos);
      if (take === chunk.count) {
        chunk.count = 0;
      } else {
        chunk.heights.copyWithin(pos, pos + take, chunk.count);
        chunk.count -= take;
        chunk.stale = true;
      }
      left -= take;
      c++;
      pos = 0;
    }

    // Emptied chunks form one contiguous run: only the first and the last
    // touched chunk can keep items.
    let emptyStart = firstTouched;
    if (chunks[emptyStart]!.count > 0) emptyStart++;
    let emptyEnd = emptyStart;
    while (emptyEnd < c && chunks[emptyEnd]!.count === 0) emptyEnd++;
    if (emptyEnd > emptyStart) chunks.splice(emptyStart, emptyEnd - emptyStart);

    this.itemCount -= count;
    this.countsStale = true;
    this.markDirty(firstTouched);
    this.mergeSmallNeighbours(firstTouched - 1, firstTouched + 2);
  }

  /**
   * Returns the offset of the top edge of the item at `index`, which is the
   * sum of the heights of all items before it. `index` may equal `length`, in
   * which case the result is the total height.
   */
  offsetOf(index: number): number {
    if (!Number.isInteger(index) || index < 0 || index > this.itemCount) {
      throw new RangeError(`Index ${index} is out of range 0..${this.itemCount}`);
    }
    this.flush();
    if (index === this.itemCount) return this.offsets[this.chunks.length]!;
    this.locate(index);
    const heights = this.chunks[this.foundChunk]!.heights;
    let offset = this.offsets[this.foundChunk]!;
    for (let i = 0; i < this.foundPos; i++) offset += heights[i]!;
    return offset;
  }

  /**
   * Returns the index of the item that covers `offset`: the first item whose
   * bottom edge lies below it. Zero-height items cover nothing and are
   * skipped. Offsets before the start resolve to the first item and offsets at
   * or past the end to the last one. Returns `-1` when there are no items.
   */
  indexAt(offset: number): number {
    if (this.itemCount === 0) return -1;
    this.flush();
    const offsets = this.offsets;
    const last = this.chunks.length - 1;
    if (!(offset < offsets[last + 1]!)) return this.itemCount - 1;

    // Last chunk that starts at or before the offset.
    let lo = 0;
    let hi = last;
    while (lo < hi) {
      const mid = (lo + hi + 1) >>> 1;
      if (offsets[mid]! <= offset) lo = mid;
      else hi = mid - 1;
    }

    const chunk = this.chunks[lo]!;
    const target = offset - offsets[lo]!;
    let bottom = 0;
    for (let i = 0; i < chunk.count; i++) {
      bottom += chunk.heights[i]!;
      if (bottom > target) return this.firsts[lo]! + i;
    }
    // Only reachable through floating-point rounding at a chunk boundary.
    return this.firsts[lo]! + chunk.count - 1;
  }

  private assertItemIndex(index: number): void {
    if (!Number.isInteger(index) || index < 0 || index >= this.itemCount) {
      throw new RangeError(`Index ${index} is out of range for ${this.itemCount} item(s)`);
    }
  }

  private markDirty(chunkIndex: number): void {
    if (chunkIndex < this.dirtyFrom) this.dirtyFrom = chunkIndex;
  }

  /** Brings chunk sums, `offsets` and `firsts` up to date. */
  private flush(): void {
    const from = this.dirtyFrom;
    if (from === Infinity) return;
    const { chunks, offsets, firsts } = this;
    let offset = offsets[from]!;
    let first = firsts[from]!;
    for (let c = from; c < chunks.length; c++) {
      const chunk = chunks[c]!;
      if (chunk.stale) {
        // Recomputed from scratch, never adjusted by deltas, so rounding
        // errors cannot build up over many updates.
        let sum = 0;
        for (let i = 0; i < chunk.count; i++) sum += chunk.heights[i]!;
        chunk.sum = sum;
        chunk.stale = false;
      }
      offset += chunk.sum;
      first += chunk.count;
      offsets[c + 1] = offset;
      firsts[c + 1] = first;
    }
    offsets.length = chunks.length + 1;
    firsts.length = chunks.length + 1;
    this.dirtyFrom = Infinity;
    this.countsStale = false;
  }

  /**
   * Finds the chunk holding item `index` and stores the result in
   * `foundChunk` / `foundPos`. `index === length` resolves to the position
   * just past the end of the last chunk. Requires at least one chunk.
   */
  private locate(index: number): void {
    if (this.countsStale) this.flush();
    const firsts = this.firsts;
    let lo = 0;
    let hi = this.chunks.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >>> 1;
      if (firsts[mid]! <= index) lo = mid;
      else hi = mid - 1;
    }
    this.foundChunk = lo;
    this.foundPos = index - firsts[lo]!;
  }

  /** Splits a run of heights into evenly filled chunks. */
  private pack(heights: Float64Array): Chunk[] {
    const total = heights.length;
    const chunkTotal = total <= this.chunkCapacity ? 1 : Math.ceil(total / this.bulkFill);
    const base = Math.floor(total / chunkTotal);
    const extra = total % chunkTotal;
    const packed: Chunk[] = [];
    let at = 0;
    for (let i = 0; i < chunkTotal; i++) {
      const count = base + (i < extra ? 1 : 0);
      const storage = new Float64Array(this.chunkCapacity);
      storage.set(heights.subarray(at, at + count));
      packed.push({ heights: storage, count, sum: 0, stale: true });
      at += count;
    }
    return packed;
  }

  /**
   * Merges neighbouring chunks between chunk indexes `from` and `to` that are
   * small enough to share one chunk. Keeps removals from leaving a long tail
   * of nearly empty chunks.
   */
  private mergeSmallNeighbours(from: number, to: number): void {
    const chunks = this.chunks;
    let i = Math.max(0, from);
    let last = Math.min(to, chunks.length - 1);
    while (i < last) {
      const left = chunks[i]!;
      const right = chunks[i + 1]!;
      if (left.count + right.count <= this.mergeLimit) {
        left.heights.set(right.heights.subarray(0, right.count), left.count);
        left.count += right.count;
        left.stale = true;
        chunks.splice(i + 1, 1);
        this.markDirty(i);
        last--;
      } else {
        i++;
      }
    }
  }
}

function assertHeight(height: number): void {
  if (!(height >= 0) || height === Infinity) {
    throw new RangeError(`Height must be a finite number of at least 0, got ${height}`);
  }
}
