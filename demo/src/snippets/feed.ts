import { VirtualList } from "@rotulum/core";
import { fetchPostsAfter } from "./api.js";
import type { Post } from "./api.js";

// The list holds the ids, in order. What a post says is kept here.
const posts = new Map<string, Post>();
let loading = false;

const list = new VirtualList<string>({
  // An element with a height and `overflow-y: auto`.
  scroller: document.querySelector<HTMLElement>("#feed")!,
  // Fills the element of an item. Its height is measured, not declared.
  renderItem(id, element) {
    element.textContent = posts.get(id)!.text;
  },
  // Called when the user scrolls near the last item, while there is more to load after it.
  onEndReached: loadMore,
});

// An empty list has no end to come near: the first page is yours to fetch.
void loadMore();

async function loadMore(): Promise<void> {
  // The list asks again when the user leaves the end and comes back, also while a request is under way.
  if (loading) return;
  loading = true;
  try {
    const next = await fetchPostsAfter(list.items.length > 0 ? list.items.keyAt(list.items.length - 1) : undefined);
    for (const post of next) posts.set(post.id, post);
    // Items go in at a position: after the last one here.
    list.insert(list.items.length, next.map((post) => post.id));
    // Tell the list when there is nothing left, so that it stops asking.
    list.hasMoreAfter = next.length > 0;
  } catch (error) {
    // Nothing was inserted, so the list asks again the next time the user comes to the end.
    // Whether to retry sooner, and what to show meanwhile, is up to you.
    console.error(error);
  } finally {
    loading = false;
  }
}
