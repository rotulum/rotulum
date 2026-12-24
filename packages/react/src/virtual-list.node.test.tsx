import { renderToString } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { VirtualList } from "./virtual-list.js";

test("renders an empty element on a server, for the browser to fill, and React has nothing to warn about", () => {
  // React reports what it does not like about a component through `console.error`.
  const complaints = vi.spyOn(console, "error").mockImplementation(() => {});

  const html = renderToString(<VirtualList className="chat" items={[1, 2, 3]} renderItem={(key) => <p>{key}</p>} />);

  expect(html).toBe('<div class="chat"></div>');
  expect(complaints).not.toHaveBeenCalled();
});
