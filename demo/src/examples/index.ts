import type { Stage } from "../lib/stage.js";
import * as chat from "./chat.js";
import chatSource from "./chat.ts?highlighted";
import * as editAndRemove from "./edit-and-remove.js";
import editAndRemoveSource from "./edit-and-remove.ts?highlighted";
import * as jumpToMessage from "./jump-to-message.js";
import jumpToMessageSource from "./jump-to-message.ts?highlighted";
import * as largeList from "./large-list.js";
import largeListSource from "./large-list.ts?highlighted";
import * as loadBothWays from "./load-both-ways.js";
import loadBothWaysSource from "./load-both-ways.ts?highlighted";
import * as loadMore from "./load-more.js";
import loadMoreSource from "./load-more.ts?highlighted";
import * as optimisticSend from "./optimistic-send.js";
import optimisticSendSource from "./optimistic-send.ts?highlighted";
import * as pageScroll from "./page-scroll.js";
import pageScrollSource from "./page-scroll.ts?highlighted";
import * as pullToLoad from "./pull-to-load.js";
import pullToLoadSource from "./pull-to-load.ts?highlighted";
import * as reactChat from "./react-chat.js";
import reactChatSource from "./react-chat.tsx?highlighted";
import * as readReceipts from "./read-receipts.js";
import readReceiptsSource from "./read-receipts.ts?highlighted";

/** One example: a small program that shows a single thing the list does. */
export interface Example {
  /** Used in the address of the page. */
  id: string;
  title: string;
  /** What to try and what to look for. */
  summary: string;
  /** Builds the example on a stage. */
  mount(stage: Stage): void;
  /** The file the example is written in, as HTML with its syntax coloured. */
  source: string;
}

export const examples: Example[] = [
  {
    id: "large-list",
    title: "Large list",
    summary: "100,000 messages of different heights. Only the ones near the viewport are in the document. Add and remove some anywhere.",
    ...largeList,
    source: largeListSource,
  },
  {
    id: "load-more",
    title: "Load more",
    summary: "A feed that loads the next page as the end comes near. Break the network, scroll to the end, then retry.",
    ...loadMore,
    source: loadMoreSource,
  },
  {
    id: "load-both-ways",
    title: "Load both ways",
    summary: "A conversation of 10,000 messages, loaded 50 at a time towards either end. Scroll up fast; with a slow network you outrun it into the striped room.",
    ...loadBothWays,
    source: loadBothWaysSource,
  },
  {
    id: "pull-to-load",
    title: "Pull to load",
    summary: "On a phone, pull the list down at its first message and let go to load older ones. Nothing loads by itself here.",
    ...pullToLoad,
    source: pullToLoadSource,
  },
  {
    id: "chat",
    title: "Chat",
    summary: "Starts at the latest message and stays there as messages arrive. Scroll up and receive some: nothing moves, and the button counts them.",
    ...chat,
    source: chatSource,
  },
  {
    id: "optimistic-send",
    title: "Send before it is confirmed",
    summary: "A sent message shows at once and is confirmed a moment later, in place. Break the network to see one fail, then send it again.",
    ...optimisticSend,
    source: optimisticSendSource,
  },
  {
    id: "read-receipts",
    title: "Mark as read",
    summary: "Messages are unread until they have been in view. Scroll and watch the counts.",
    ...readReceipts,
    source: readReceiptsSource,
  },
  {
    id: "jump-to-message",
    title: "Jump to a message",
    summary: "Go to a random message among 50,000 and put it at the top, in the middle or at the bottom, in a jump or in a glide.",
    ...jumpToMessage,
    source: jumpToMessageSource,
  },
  {
    id: "edit-and-remove",
    title: "Edit and remove",
    summary: "Every message can be edited, expanded and removed. What is on screen above the change stays where it is.",
    ...editAndRemove,
    source: editAndRemoveSource,
  },
  {
    id: "react-chat",
    title: "With React",
    summary: "The chat as a React component. Receive and send messages, scroll up for older ones: the list follows the component's state.",
    ...reactChat,
    source: reactChatSource,
  },
  {
    id: "page-scroll",
    title: "Scroll with the page",
    summary: "The list has no scroller of its own here: the whole page scrolls, and more loads as the end comes near.",
    ...pageScroll,
    source: pageScrollSource,
  },
];
