import { renderToString } from "react-dom/server";
import { expect, test } from "vitest";
import { VirtualList } from "./virtual-list.js";

test("renders an empty element on a server, for the browser to fill", () => {
  const html = renderToString(<VirtualList className="chat" items={[1, 2, 3]} renderItem={(key) => <p>{key}</p>} />);
  expect(html).toBe('<div class="chat"></div>');
});
