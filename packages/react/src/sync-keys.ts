/** The part of a list that {@link syncKeys} uses. */
export interface KeyedList<K> {
  insert(index: number, keys: readonly K[]): void;
  remove(index: number, count: number): void;
  update(index: number, key: K): void;
}

/**
 * Changes a list that holds the keys `previous` into one that holds `next`,
 * leaving alone every item that is in both.
 *
 * Items that are gone are removed and new ones inserted, wherever they are:
 * a list may gain items at both ends in one go. Where items are replaced by
 * as many new ones in the same place, they are taken to be the same items
 * under new keys, and keep their place and their elements. That is what
 * happens when a message shown before it was confirmed gets its final id.
 *
 * Items that stay are expected to stay in order. From the first one that
 * does not, the rest of the list is replaced.
 */
export function syncKeys<K>(list: KeyedList<K>, previous: readonly K[], next: readonly K[]): void {
  // Most changes touch one place. Skip what the two have in common at either
  // end, so that the work below is in proportion to the change.
  const shorter = Math.min(previous.length, next.length);
  let start = 0;
  while (start < shorter && previous[start] === next[start]) start++;
  let common = 0;
  while (common < shorter - start && previous.at(-1 - common) === next.at(-1 - common)) common++;
  const before = previous.slice(start, previous.length - common);
  const after = next.slice(start, next.length - common);
  const wasThere = new Set(before);
  const isThere = new Set(after);

  let i = 0;
  let j = 0;
  while (i < before.length || j < after.length) {
    if (i < before.length && j < after.length && before[i] === after[j]) {
      i++;
      j++;
      continue;
    }
    // Here the two differ: by items that are gone, by items that are new, or both.
    let gone = 0;
    while (i + gone < before.length && !isThere.has(before[i + gone]!)) gone++;
    let fresh = 0;
    while (j + fresh < after.length && !wasThere.has(after[j + fresh]!)) fresh++;
    const at = start + j;

    if (gone === 0 && fresh === 0) {
      // Neither: the items that stay have changed their order.
      list.remove(at, before.length - i);
      list.insert(at, after.slice(j));
      return;
    }
    if (gone === fresh) {
      for (let k = 0; k < fresh; k++) list.update(at + k, after[j + k]!);
    } else {
      if (gone > 0) list.remove(at, gone);
      if (fresh > 0) list.insert(at, after.slice(j, j + fresh));
    }
    i += gone;
    j += fresh;
  }
}
