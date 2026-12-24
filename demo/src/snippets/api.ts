// Stands in for the application's own code in the snippets next to it: what
// it shows and how it asks its server for more. The snippets are compiled
// along with the examples, so they cannot fall behind the library.

export interface Post {
  id: string;
  text: string;
}

export interface Message {
  id: string;
  text: string;
}

/** The posts that follow the one named, or the first ones. None when there are no more. */
export async function fetchPostsAfter(_id: string | undefined): Promise<Post[]> {
  return [];
}

/** The latest messages of the conversation, oldest first. */
export async function fetchLatestMessages(): Promise<Message[]> {
  return [];
}

/** The messages before the one named, oldest first. None when there are no more. */
export async function fetchMessagesBefore(_id: string): Promise<Message[]> {
  return [];
}
