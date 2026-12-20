/**
 * A pretend server holding one conversation: the messages numbered from
 * `first` to `last`. It answers after `latency` milliseconds, and fails
 * while `failing` is set.
 */
export class Server {
  latency = 300;
  failing = false;
  /** How many requests are on their way. */
  pending = 0;
  private readonly first: number;
  private last: number;

  constructor(first = -5_000, last = 5_000) {
    this.first = first;
    this.last = last;
  }

  /** Returns up to `count` message ids before `id`, oldest first. An empty answer means there are none. */
  async fetchBefore(id: number, count = 50): Promise<number[]> {
    await this.respond();
    const from = Math.max(this.first, id - count);
    return range(from, id - 1);
  }

  /** Returns up to `count` message ids after `id`, oldest first. */
  async fetchAfter(id: number, count = 50): Promise<number[]> {
    await this.respond();
    return range(id + 1, Math.min(this.last, id + count));
  }

  /** Stores a new message at the end of the conversation and returns its id. */
  async send(): Promise<number> {
    await this.respond();
    return ++this.last;
  }

  /** The id of a message somebody else has just written. */
  receive(): number {
    return ++this.last;
  }

  private async respond(): Promise<void> {
    this.pending++;
    await new Promise((resolve) => setTimeout(resolve, this.latency));
    this.pending--;
    if (this.failing) throw new Error("The network is down");
  }
}

/** The whole numbers from `from` to `to`, both included. */
export function range(from: number, to: number): number[] {
  return Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);
}
