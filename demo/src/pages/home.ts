import { examples } from "../examples/index.js";
import { Stage } from "../lib/stage.js";
import coreSnippet from "../snippets/core.ts?highlighted";
import reactSnippet from "../snippets/react.tsx?highlighted";
import "../style.css";
import "./home.css";

// The list at the top of the page is the chat example, as it is.
const chat = examples.find(({ id }) => id === "chat")!;
chat.mount(new Stage(document.querySelector<HTMLElement>("#demo")!));

document.querySelector("#core-snippet")!.innerHTML = coreSnippet;
document.querySelector("#react-snippet")!.innerHTML = reactSnippet;

const cards = document.querySelector("#example-cards")!;
for (const example of examples) {
  const card = document.createElement("a");
  card.href = `examples/#${example.id}`;
  card.innerHTML = "<strong></strong><span></span>";
  card.querySelector("strong")!.textContent = example.title;
  card.querySelector("span")!.textContent = example.summary;
  cards.append(card);
}
