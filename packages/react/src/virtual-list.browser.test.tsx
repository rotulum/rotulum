import { StrictMode, createRef, useState } from "react";
import type { ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { expect, onTestFinished, test } from "vitest";
import { nextFrames, touchEvent } from "../../core/test/dom.js";
import { bodyOf, itemElements, keysFrom, scrollingStopped, viewportTop } from "../../core/test/list-harness.js";
import { VirtualList } from "./virtual-list.js";
import type { VirtualListHandle, VirtualListProps } from "./virtual-list.js";

const VIEWPORT = 300;
const SCROLLER = { height: VIEWPORT, width: 320, overflowY: "auto" } as const;

/** Renders into the page and removes it again when the test is over. `rerender` renders something else in its place. */
function render(ui: ReactElement): { scroller: HTMLElement; rerender: (ui: ReactElement) => void } {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  flushSync(() => root.render(ui));
  onTestFinished(() => {
    root.unmount();
    container.remove();
  });
  return {
    scroller: container.firstElementChild as HTMLElement,
    rerender: (next) => flushSync(() => root.render(next)),
  };
}

/** A list of numbered items of 40px each, unless `props` say otherwise. */
function List(props: Partial<VirtualListProps<number>> & { items: readonly number[]; height?: number }): ReactElement {
  const { height = 40, ...rest } = props;
  return (
    <VirtualList<number>
      style={SCROLLER}
      renderItem={(key) => (
        <div data-key={key} style={{ height }}>
          {key}
        </div>
      )}
      {...rest}
    />
  );
}

function renderedKeys(scroller: HTMLElement): number[] {
  return Array.from(scroller.querySelectorAll<HTMLElement>("[data-key]"), (body) => Number(body.dataset.key));
}

test("renders the items near the viewport, and their content before the browser paints", async () => {
  const { scroller } = render(<List items={keysFrom(0, 10_000)} />);
  // One turn of the microtask queue, well before the next frame.
  await Promise.resolve();
  expect(renderedKeys(scroller)).toEqual(keysFrom(0, 13));
  expect(scroller.scrollHeight).toBe(10_000 * 40);

  scroller.scrollTop = 20_000;
  await nextFrames(2);
  expect(renderedKeys(scroller)[0]).toBeGreaterThan(400);
  // No item without its content.
  expect(itemElements(scroller).every((item) => item.querySelector("[data-key]"))).toBe(true);
  expect(itemElements(scroller).length).toBeLessThan(20);
});

test("follows its items as they are added, removed and renamed", async () => {
  const { scroller, rerender } = render(<List items={[1, 2, 3]} />);
  await Promise.resolve();
  const two = bodyOf(scroller, 2);
  const item = two!.closest('[data-rotulum="item"]');

  rerender(<List items={[0, 1, 2, 3, 4]} />);
  await Promise.resolve();
  expect(renderedKeys(scroller)).toEqual([0, 1, 2, 3, 4]);
  // An item that stays is not rendered anew.
  expect(bodyOf(scroller, 2)).toBe(two);

  rerender(<List items={[0, 2, 4]} />);
  await Promise.resolve();
  expect(renderedKeys(scroller)).toEqual([0, 2, 4]);

  // One key replaced by another the list has not seen: the same item, renamed.
  rerender(<List items={[0, 20, 4]} />);
  await Promise.resolve();
  expect(renderedKeys(scroller)).toEqual([0, 20, 4]);
  expect(bodyOf(scroller, 20)!.closest('[data-rotulum="item"]')).toBe(item);
});

test("keeps the state of the components it renders for items that stay", async () => {
  function Counter({ id }: { id: number }): ReactElement {
    const [count, setCount] = useState(0);
    return (
      <button data-key={id} style={{ height: 40, display: "block" }} onClick={() => setCount(count + 1)}>
        {count}
      </button>
    );
  }
  const list = (items: number[]): ReactElement => (
    <VirtualList<number> style={SCROLLER} items={items} renderItem={(key) => <Counter id={key} />} />
  );
  const { scroller, rerender } = render(list([1, 2, 3]));
  await Promise.resolve();
  flushSync(() => bodyOf(scroller, 2)!.click());
  expect(bodyOf(scroller, 2)!.textContent).toBe("1");

  rerender(list([0, 1, 2, 3, 4]));
  await Promise.resolve();

  expect(bodyOf(scroller, 2)!.textContent).toBe("1");
});

test("renders items again when what they show changes, and measures them again", async () => {
  const items = keysFrom(0, 100);
  const { scroller, rerender } = render(<List items={items} height={40} />);
  await nextFrames(2);
  expect(scroller.scrollHeight).toBe(100 * 40);

  rerender(<List items={items} height={60} />);

  expect(bodyOf(scroller, 0)!.style.height).toBe("60px");
  await expect.poll(() => scroller.scrollHeight).toBe(100 * 60);
});

test("keeps what is on screen in place when items are added above it", async () => {
  const { scroller, rerender } = render(<List items={keysFrom(0, 200)} />);
  scroller.scrollTop = 25 * 40 + 20;
  await nextFrames(3);
  await scrollingStopped();

  rerender(<List items={[...keysFrom(1_000, 20), ...keysFrom(0, 200)]} />);
  await nextFrames(2);

  expect(viewportTop(scroller, 26)).toBe(20);
});

test("calls the callbacks of the latest render", async () => {
  const calls: string[] = [];
  const items = keysFrom(0, 200);
  const { scroller, rerender } = render(<List items={items} loadThreshold={400} onEndReached={() => calls.push("first")} />);
  rerender(<List items={items} loadThreshold={400} onEndReached={() => calls.push("second")} />);

  scroller.scrollTop = 1_000_000;

  await expect.poll(() => calls).toEqual(["second"]);
});

test("keeps headroom for as long as its props say there is more to load before the first item", async () => {
  const items = keysFrom(0, 200);
  const { scroller, rerender } = render(<List items={items} headroom={1_000} onStartReached={() => {}} />);
  await scrollingStopped();
  expect(scroller.scrollTop).toBe(1_000);

  rerender(<List items={items} headroom={1_000} onStartReached={() => {}} hasMoreBefore={false} />);

  expect(scroller.scrollTop).toBe(0);
  expect(viewportTop(scroller, 0)).toBe(0);
});

test("stays at its end as a chat does", async () => {
  const { scroller, rerender } = render(<List items={keysFrom(0, 200)} followEnd />);
  await nextFrames(3);
  await scrollingStopped();
  expect(viewportTop(scroller, 199) + 40).toBe(VIEWPORT);

  rerender(<List items={keysFrom(0, 202)} followEnd />);
  await nextFrames(2);

  expect(viewportTop(scroller, 201) + 40).toBe(VIEWPORT);
});

test("reports pulls only when it is asked to", async () => {
  const pulls: number[] = [];
  const items = keysFrom(0, 50);
  const pull = (scroller: HTMLElement): boolean => {
    scroller.dispatchEvent(touchEvent("touchstart", [100]));
    // Whether the browser would still scroll with the touch.
    return scroller.dispatchEvent(touchEvent("touchmove", [200]));
  };

  const plain = render(<List items={items} />);
  expect(pull(plain.scroller)).toBe(true);

  const pulled = render(<List items={items} onPull={({ distance }) => pulls.push(distance)} />);
  expect(pull(pulled.scroller)).toBe(false);
  await nextFrames(1);
  expect(pulls).toEqual([50]);
});

test("can be told where to scroll, and asked where it is, through a ref", async () => {
  const handle = createRef<VirtualListHandle>();
  const { scroller } = render(
    <VirtualList<number>
      ref={handle}
      style={SCROLLER}
      items={keysFrom(0, 1_000)}
      renderItem={(key) => (
        <div data-key={key} style={{ height: 40 }}>
          {key}
        </div>
      )}
    />,
  );
  await nextFrames(2);
  expect(handle.current!.visibleRange).toEqual({ start: 0, end: 8 });
  expect(handle.current!.atEnd).toBe(false);

  handle.current!.scrollToIndex(500, "center");
  await nextFrames(2);
  expect(viewportTop(scroller, 500)).toBe((VIEWPORT - 40) / 2);

  handle.current!.scrollToEnd();
  await nextFrames(2);
  expect(handle.current!.atEnd).toBe(true);

  // Each of them glides when asked to: not there at once, and there a moment later.
  handle.current!.scrollToIndex(980, { smooth: true });
  expect(handle.current!.visibleRange.start).not.toBe(980);
  await expect.poll(() => handle.current!.visibleRange.start).toBe(980);
  await expect.poll(() => viewportTop(scroller, 980)).toBeCloseTo(0, 1);
  handle.current!.scrollToEnd({ smooth: true });
  expect(handle.current!.atEnd).toBe(false);
  await expect.poll(() => handle.current!.atEnd).toBe(true);
  handle.current!.scrollToStart({ smooth: true });
  expect(scroller.scrollTop).toBeGreaterThan(0);
  await expect.poll(() => scroller.scrollTop).toBe(0);
});

test("works under StrictMode, which sets a component up twice", async () => {
  const { scroller } = render(
    <StrictMode>
      <List items={keysFrom(0, 100)} />
    </StrictMode>,
  );
  await nextFrames(2);
  expect(renderedKeys(scroller)).toEqual(keysFrom(0, 13));
  // One list, not two.
  expect(scroller.querySelectorAll('[data-rotulum="track"]')).toHaveLength(1);
});

test("can scroll with the page", async () => {
  document.body.style.margin = "0";
  onTestFinished(() => {
    document.body.style.margin = "";
    window.scrollTo(0, 0);
  });
  const { scroller: container } = render(
    <VirtualList<number>
      scrollsWithPage
      items={keysFrom(0, 1_000)}
      renderItem={(key) => (
        <div data-key={key} style={{ height: 40 }}>
          {key}
        </div>
      )}
    />,
  );
  await nextFrames(2);
  expect(document.documentElement.scrollHeight).toBe(1_000 * 40);

  window.scrollTo(0, 20_000);
  await nextFrames(3);
  expect(renderedKeys(container)).toContain(500);
});

test("leaves nothing behind when it is unmounted", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  flushSync(() => root.render(<List items={keysFrom(0, 100)} />));
  await nextFrames(2);

  flushSync(() => root.unmount());
  await nextFrames(2);

  expect(container.childElementCount).toBe(0);
  container.remove();
});
