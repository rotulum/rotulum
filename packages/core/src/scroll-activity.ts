/** How long, in milliseconds, scrolling has to be quiet before it counts as over. */
const QUIET_PERIOD = 150;

/**
 * Tells whether the user is in the middle of scrolling an element or the page.
 *
 * It matters because writing the scroll position during a scroll fights with
 * the browser: it can cut momentum scrolling short on touch devices, and it is
 * overridden while a finger or a scrollbar drag is in control.
 *
 * The element is busy while a finger or mouse button is down on it, and for a
 * short quiet period after its last scroll event. Otherwise it is idle.
 */
export class ScrollActivity {
  private readonly element: HTMLElement | Window;
  private readonly onIdle: () => void;
  private held = false;
  /** Handle of the timer that ends the quiet period, or 0 when none is running. */
  private quietTimer = 0;

  /** `onIdle` is called every time the element goes from busy to idle. */
  constructor(element: HTMLElement | Window, onIdle: () => void) {
    this.element = element;
    this.onIdle = onIdle;
    element.addEventListener("scroll", this.startQuietPeriod, { passive: true });
    element.addEventListener("touchstart", this.onTouch, { passive: true });
    element.addEventListener("mousedown", this.onMouseDown, { passive: true });
    // A press that started on the element can end anywhere.
    window.addEventListener("touchend", this.onTouch, { passive: true });
    window.addEventListener("touchcancel", this.onTouch, { passive: true });
    window.addEventListener("mouseup", this.onMouseUp, { passive: true });
  }

  get idle(): boolean {
    return !this.held && this.quietTimer === 0;
  }

  /** Whether a finger or mouse button is down, and so in control of where the scroll goes. */
  get steered(): boolean {
    return this.held;
  }

  destroy(): void {
    clearTimeout(this.quietTimer);
    this.element.removeEventListener("scroll", this.startQuietPeriod);
    this.element.removeEventListener("touchstart", this.onTouch);
    this.element.removeEventListener("mousedown", this.onMouseDown);
    window.removeEventListener("touchend", this.onTouch);
    window.removeEventListener("touchcancel", this.onTouch);
    window.removeEventListener("mouseup", this.onMouseUp);
  }

  private readonly onTouch = (event: Event): void => {
    this.setHeld((event as TouchEvent).touches.length > 0);
  };
  private readonly onMouseDown = (): void => this.setHeld(true);
  private readonly onMouseUp = (): void => this.setHeld(false);

  private setHeld(held: boolean): void {
    if (held === this.held) return;
    this.held = held;
    // Letting go is often followed by momentum scrolling, so wait and see.
    if (!held) this.startQuietPeriod();
  }

  private readonly startQuietPeriod = (): void => {
    clearTimeout(this.quietTimer);
    this.quietTimer = window.setTimeout(this.endQuietPeriod, QUIET_PERIOD);
  };

  private readonly endQuietPeriod = (): void => {
    this.quietTimer = 0;
    if (!this.held) this.onIdle();
  };
}
