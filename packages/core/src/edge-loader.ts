/**
 * Loads more items at one end of a list and adds them to it. Returns, or
 * resolves to, whether there may be still more to load at that end.
 */
export type LoadMore = () => boolean | Promise<boolean>;

/**
 * Asks for more items at one end of a list: one request at a time, until a
 * request reports that there are no more.
 */
export class EdgeLoader {
  private readonly load: LoadMore;
  private readonly onSettled: () => void;
  private state: "ready" | "loading" | "done";

  /**
   * `onSettled` is called after every request that finishes, so the owner can
   * check whether the next one is already due. Without `load` there is
   * nothing to ask for.
   */
  constructor(load: LoadMore | undefined, onSettled: () => void) {
    this.load = load ?? (() => false);
    this.onSettled = onSettled;
    this.state = load ? "ready" : "done";
  }

  /** Whether more items may still arrive at this end. */
  get hasMore(): boolean {
    return this.state !== "done";
  }

  /** Starts a request, unless one is running or there are no more items. */
  request(): void {
    if (this.state !== "ready") return;
    this.state = "loading";
    // Calling `load` from a microtask keeps it from running in the middle of
    // whatever asked for it, and treats a plain value, a promise and a thrown
    // error alike.
    Promise.resolve()
      .then(this.load)
      .then(
        (hasMore) => this.settle(hasMore),
        (error: unknown) => {
          // Asking again could fail again, over and over. Stop, and let the
          // error surface as an unhandled rejection.
          this.settle(false);
          throw error;
        },
      );
  }

  /** Ends loading for good. A request that is still running is ignored when it finishes. */
  stop(): void {
    this.state = "done";
  }

  private settle(hasMore: boolean): void {
    if (this.state !== "loading") return;
    this.state = hasMore ? "ready" : "done";
    this.onSettled();
  }
}
