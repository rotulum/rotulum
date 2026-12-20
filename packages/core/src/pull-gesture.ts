/** How much of the finger's travel the pulled content follows. Less than all of it, so the pull feels held back. */
const RESISTANCE = 0.5;

/** What a {@link PullGesture} asks and reports. */
export interface PullGestureOptions {
  /** Whether a pull may begin now: whether the content is at its start. */
  canStart: () => boolean;
  /** Called with the distance, in pixels, the content should be moved down by. */
  onMove: (distance: number) => void;
  /** Called when the finger lifts from a pull, with the distance the pull had reached. */
  onEnd: (distance: number) => void;
}

/**
 * Recognises a pull: one finger dragging content downwards while that
 * content is already at its start, as in "pull to refresh".
 *
 * While a pull lasts, the touch does not scroll. That only works for a touch
 * that begins as a pull: once the browser has started to scroll with a touch,
 * it does not give it back.
 */
export class PullGesture {
  private readonly element: HTMLElement;
  private readonly options: PullGestureOptions;
  /** Where the one finger of this touch went down, or undefined when the touch cannot become a pull. */
  private downAt: number | undefined;
  private pulling = false;
  private distance = 0;

  constructor(element: HTMLElement, options: PullGestureOptions) {
    this.element = element;
    this.options = options;
    element.addEventListener("touchstart", this.onTouchStart, { passive: true });
    // Not passive: the pull has to keep the touch from scrolling.
    element.addEventListener("touchmove", this.onTouchMove, { passive: false });
    element.addEventListener("touchend", this.onTouchEnd);
    element.addEventListener("touchcancel", this.onTouchEnd);
  }

  destroy(): void {
    this.element.removeEventListener("touchstart", this.onTouchStart);
    this.element.removeEventListener("touchmove", this.onTouchMove);
    this.element.removeEventListener("touchend", this.onTouchEnd);
    this.element.removeEventListener("touchcancel", this.onTouchEnd);
  }

  private readonly onTouchStart = (event: Event): void => {
    const { touches } = event as TouchEvent;
    if (touches.length === 1) this.downAt = touches[0]!.clientY;
    else this.giveUp();
  };

  private readonly onTouchMove = (event: Event): void => {
    if (this.downAt === undefined) return;
    const { touches, cancelable } = event as TouchEvent;
    // A touch the browser already scrolls with cannot be taken over, and a
    // second finger makes it another gesture.
    if (!cancelable || touches.length !== 1) {
      this.giveUp();
      return;
    }
    const travelled = touches[0]!.clientY - this.downAt;
    // The pull has to begin with the first move the browser reports, or the
    // browser begins to scroll and keeps the touch.
    if (!this.pulling && travelled > 0 && this.options.canStart()) this.pulling = true;
    const distance = this.pulling ? Math.max(0, travelled * RESISTANCE) : 0;
    // Keep the touch from scrolling while it pulls, and for the one move that
    // takes the pull back to nothing. After that it may scroll again.
    if (distance > 0 || this.distance > 0) event.preventDefault();
    this.moveTo(distance);
  };

  private readonly onTouchEnd = (event: Event): void => {
    if ((event as TouchEvent).touches.length > 0) return;
    const distance = this.distance;
    this.downAt = undefined;
    this.pulling = false;
    this.distance = 0;
    // A finger that was back where it began has let go of nothing.
    if (distance > 0) this.options.onEnd(distance);
  };

  /** Ends a pull that turned into something else, without a release. */
  private giveUp(): void {
    this.downAt = undefined;
    this.pulling = false;
    this.moveTo(0);
  }

  private moveTo(distance: number): void {
    if (distance === this.distance) return;
    this.distance = distance;
    this.options.onMove(distance);
  }
}
