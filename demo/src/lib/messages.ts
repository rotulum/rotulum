/** A made-up chat message. The same key always produces the same message. */
export interface Message {
  author: string;
  /** Hue of the author's avatar, in degrees. */
  hue: number;
  text: string;
}

const AUTHORS = ["Ada", "Grace", "Linus", "Margaret", "Dennis", "Barbara", "Ken", "Radia"];

const WORDS =
  "the list only renders what is near the viewport so a long conversation stays fast while every message keeps its own height and the scrollbar still reflects the whole thing".split(
    " ",
  );

export function messageFor(key: number): Message {
  const random = createRandom(key);
  random(); // The first value barely differs between neighbouring keys.
  const author = Math.floor(random() * AUTHORS.length);
  // Mostly short messages, with the occasional long one.
  const wordCount = 2 + Math.floor(random() ** 3 * 90);
  const words = Array.from({ length: wordCount }, () => WORDS[Math.floor(random() * WORDS.length)]);
  return { author: AUTHORS[author]!, hue: author * 45, text: words.join(" ") };
}

/** A seeded random number generator: good enough to make demo content vary. */
function createRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}
