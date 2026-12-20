/**
 * What an example is built on: the area of the page it may fill, and the
 * controls every example needs. Everything created through a stage is taken
 * down again when the example is left.
 */
export class Stage {
  private readonly root: HTMLElement;
  private readonly cleanups: (() => void)[] = [];

  constructor(root: HTMLElement) {
    this.root = root;
  }

  /** Registers something to undo when the example is left, such as destroying its list. */
  onCleanup(cleanup: () => void): void {
    this.cleanups.push(cleanup);
  }

  /** Adds a row of buttons, one per entry, and returns them by label. */
  toolbar(actions: Record<string, () => void>): Record<string, HTMLButtonElement> {
    const toolbar = this.add("div", "toolbar");
    const buttons: Record<string, HTMLButtonElement> = {};
    for (const [label, action] of Object.entries(actions)) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = label;
      button.addEventListener("click", action);
      toolbar.append(button);
      buttons[label] = button;
    }
    return buttons;
  }

  /** Adds a row of labelled values that `read` is asked for on every frame. */
  stats(read: () => Record<string, string | number>): void {
    const stats = this.add("dl", "stats");
    const format = new Intl.NumberFormat("en");
    const values = new Map<string, HTMLElement>();
    let frame = 0;
    const update = (): void => {
      for (const [label, value] of Object.entries(read())) {
        let element = values.get(label);
        if (!element) {
          const box = document.createElement("div");
          box.innerHTML = "<dt></dt><dd></dd>";
          box.querySelector("dt")!.textContent = label;
          element = box.querySelector("dd")!;
          values.set(label, element);
          stats.append(box);
        }
        element.textContent = typeof value === "number" ? format.format(value) : value;
      }
      frame = requestAnimationFrame(update);
    };
    update();
    this.onCleanup(() => cancelAnimationFrame(frame));
  }

  /** Adds the element a list scrolls in: it takes the height that is left. */
  scroller(): HTMLElement {
    return this.add("div", "scroller");
  }

  /** Adds any other element. */
  add<T extends keyof HTMLElementTagNameMap>(tag: T, className = ""): HTMLElementTagNameMap[T] {
    const element = document.createElement(tag);
    element.className = className;
    this.root.append(element);
    return element;
  }

  /**
   * Lets the page itself scroll for as long as the example is shown. Every
   * other example keeps the page still and scrolls only its list.
   */
  usePageScroll(): void {
    document.documentElement.classList.add("page-scroll");
    this.onCleanup(() => {
      document.documentElement.classList.remove("page-scroll");
      window.scrollTo(0, 0);
    });
  }

  /** Takes the example down. */
  clear(): void {
    for (const cleanup of this.cleanups.reverse()) cleanup();
    this.cleanups.length = 0;
    this.root.replaceChildren();
  }
}

/** Marks a button as switched on or off. */
export function setPressed(button: HTMLButtonElement, pressed: boolean): void {
  button.setAttribute("aria-pressed", String(pressed));
}
