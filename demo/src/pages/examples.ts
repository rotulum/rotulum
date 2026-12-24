import { examples } from "../examples/index.js";
import { Stage } from "../lib/stage.js";
import "../style.css";
import "./examples.css";

const nav = document.querySelector<HTMLElement>("#examples")!;
const summary = document.querySelector<HTMLElement>("#summary")!;
const source = document.querySelector<HTMLDetailsElement>("#source")!;
const code = source.querySelector<HTMLElement>(".code")!;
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
  code.innerHTML = example.source;
  example.mount(stage);
}

// Next to the example the source is open; below it, it waits to be asked for.
const besideExample = matchMedia("(min-width: 1200px)");
const placeSource = (): void => void (source.open = besideExample.matches);
besideExample.addEventListener("change", placeSource);
placeSource();

window.addEventListener("hashchange", show);
show();
