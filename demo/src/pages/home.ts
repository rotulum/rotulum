import { examples } from "../examples/index.js";
import { Stage } from "../lib/stage.js";
import reactSnippet from "../snippets/chat-react.tsx?highlighted";
import chatSnippet from "../snippets/chat.ts?highlighted";
import feedSnippet from "../snippets/feed.ts?highlighted";
import "../style.css";
import "./home.css";

// The list at the top of the page is the chat example, as it is.
const chat = examples.find(({ id }) => id === "chat")!;
chat.mount(new Stage(document.querySelector<HTMLElement>("#demo")!));

document.querySelector("#feed-snippet")!.innerHTML = feedSnippet;
document.querySelector("#chat-snippet")!.innerHTML = chatSnippet;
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
