// Stands in for the application's own code in the snippets next to it: what a
// message is and where messages come from. The snippets are compiled along
// with the examples, so they cannot fall behind the library.

export interface Message {
  id: string;
  text: string;
}

/** The messages that have been loaded, by id. */
export const messages = new Map<string, Message>();

/** Asks the server for the messages before the one named. */
export async function fetchMessagesBefore(_id: string | undefined): Promise<Message[]> {
  return [];
}
