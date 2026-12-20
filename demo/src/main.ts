import { examples } from "./examples/index.js";
import { Stage } from "./lib/stage.js";
import "./style.css";

const nav = document.querySelector<HTMLElement>("#examples")!;
const summary = document.querySelector<HTMLElement>("#summary")!;
const source = document.querySelector<HTMLElement>("#source code")!;
const stage = new Stage(document.querySelector<HTMLElement>("#stage")!);

for (const example of examples) {
  const link = document.createElement("a");
  link.href = `#${example.id}`;
  link.textContent = example.title;
  nav.append(link);
}

/** Shows the example named in the address, or the first one. */
function show(): void {
  const example = examples.find(({ id }) => `#${id}` === location.hash) ?? examples[0]!;
  stage.clear();
  for (const link of nav.querySelectorAll("a")) {
    if (link.hash === `#${example.id}`) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  document.title = `${example.title} · rotulum examples`;
  summary.textContent = example.summary;
  source.textContent = example.source;
  example.mount(stage);
}

window.addEventListener("hashchange", show);
show();
