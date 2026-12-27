// Opens the first page of the site and every example in Chromium and WebKit,
// at the size of a phone, uses each the way a person would, and checks what is
// on screen afterwards.
//
//   pnpm check:examples
//
// It builds the examples and serves that build, so it does not get in the way
// of a `pnpm demo` that is running.

import { fileURLToPath } from "node:url";
import { chromium, webkit } from "playwright";
import { build, preview } from "vite";

const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 };
/** A point over the list, for wheel input. */
const OVER_LIST = { x: 195, y: 560 };

// What the checks read from the page.

/** The value shown under `label` in the row of statistics. */
function stat(page, label) {
  return page.evaluate((label) => {
    const boxes = [...document.querySelectorAll(".stats div")];
    const box = boxes.find((candidate) => candidate.querySelector("dt").textContent === label);
    return box.querySelector("dd").textContent;
  }, label);
}

async function count(page, label) {
  return Number((await stat(page, label)).replaceAll(",", ""));
}

/** The small print of the last message in the document: its id or its state. */
function lastLabel(page) {
  return page.evaluate(() => [...document.querySelectorAll(".message .meta span")].at(-1).textContent);
}

/** How far the bottom of the last message is from the bottom of the list, in pixels. */
function gapBelowLast(page) {
  return page.evaluate(() => {
    const list = document.querySelector(".scroller").getBoundingClientRect();
    const last = [...document.querySelectorAll(".message")].at(-1).getBoundingClientRect();
    // The list has a border of one pixel.
    return Math.abs(list.bottom - 1 - last.bottom);
  });
}

/** Where the top of the message labelled `label` is, measured from the top of the list. */
function topOf(page, label) {
  return page.evaluate((label) => {
    const list = document.querySelector(".scroller").getBoundingClientRect();
    const messages = [...document.querySelectorAll(".message")];
    const message = messages.find((candidate) => candidate.querySelector(".meta span").textContent === label);
    return message ? Math.round(message.getBoundingClientRect().top - list.top - 1) : null;
  }, label);
}

// What the checks do to the page.

function press(page, label) {
  return page.locator("button", { hasText: label }).first().click();
}

async function wheel(page, deltaY, times) {
  await page.mouse.move(OVER_LIST.x, OVER_LIST.y);
  for (let i = 0; i < times; i++) {
    await page.mouse.wheel(0, deltaY);
    await page.waitForTimeout(25);
  }
}

/**
 * One check per example. Each uses the example and returns what should be
 * true afterwards, by name, or a reason why it cannot be checked in this
 * browser. `browser` is "chromium" or "webkit".
 */
const checks = {
  async "large-list"(page) {
    const before = await count(page, "Items");
    await press(page, "Prepend 20");
    await press(page, "Insert in view");
    await press(page, "Remove first visible");
    await wheel(page, 400, 20);
    return {
      "twenty items more": (await count(page, "Items")) === before + 20,
      "few items in the document": (await count(page, "In the document")) < 30,
    };
  },

  async "load-more"(page) {
    await page.waitForTimeout(500);
    const first = await count(page, "Items");
    await wheel(page, 800, 15);
    await page.waitForTimeout(600);
    const afterScrolling = await count(page, "Items");
    await press(page, "Break the network");
    await wheel(page, 2000, 30);
    await page.waitForTimeout(700);
    const state = await stat(page, "Request");
    const stuckAt = await count(page, "Items");
    await press(page, "Break the network");
    await press(page, "Retry");
    await page.waitForTimeout(700);
    return {
      "loads as the end comes near": afterScrolling > first,
      "says so when the request fails": state === "failed",
      "loads again on retry": (await count(page, "Items")) > stuckAt,
    };
  },

  async "load-both-ways"(page) {
    await page.waitForTimeout(600);
    const oldest = async () => Number((await stat(page, "Loaded")).match(/#(-?\d+)/)[1]);
    const before = await oldest();
    await wheel(page, -600, 40);
    await page.waitForTimeout(800);
    return { "loads older messages on the way up": (await oldest()) < before };
  },

  async "pull-to-load"(page, browser) {
    if (browser !== "chromium") return "real touches can only be made in Chromium";
    await page.waitForTimeout(400);
    const session = await page.context().newCDPSession(page);
    const touch = (type, y) =>
      session.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: 195, y }] });
    await touch("touchStart", 400);
    for (let y = 410; y <= 600; y += 10) {
      await touch("touchMove", y);
      await page.waitForTimeout(16);
    }
    const pulledTo = await topOf(page, "#-19");
    const hint = await page.locator(".hint").textContent();
    await touch("touchEnd");
    await page.waitForTimeout(900);
    return {
      "the list follows the finger at half its travel": pulledTo === 100,
      "says when letting go will load": hint === "Let go to load",
      "loads on release": (await count(page, "Items")) === 40,
      "the first message stays in place": (await topOf(page, "#-19")) === 0,
    };
  },

  async chat(page) {
    await page.waitForTimeout(600);
    const atStart = await gapBelowLast(page);
    await press(page, "Receive a message");
    await page.waitForTimeout(300);
    const afterReceiving = await gapBelowLast(page);
    await wheel(page, -300, 6);
    await page.waitForTimeout(400);
    await press(page, "Receive a message");
    await press(page, "Receive a message");
    await page.waitForTimeout(300);
    const button = page.locator("button", { hasText: "Jump to latest" });
    const whileAway = await button.textContent();
    await button.click();
    // The way back is a glide, which takes a third of a second.
    await page.waitForTimeout(800);
    const backAtLatest = await gapBelowLast(page);
    const countAfterwards = await button.textContent();
    // Back through the whole conversation and on, in one scroll without a pause.
    await wheel(page, -300, 280);
    return {
      "starts at the latest message": atStart <= 1,
      "stays there when a message arrives": afterReceiving <= 1,
      "counts what arrives while reading older ones": whileAway === "Jump to latest (2 new)",
      "jumps back to the latest": backAtLatest <= 1,
      "and forgets the count": countAfterwards === "Jump to latest",
      "a scroll that outruns the conversation ends at its first message": (await topOf(page, "#-500")) === 0,
    };
  },

  async "optimistic-send"(page) {
    await page.waitForTimeout(400);
    await press(page, "Send a message");
    await page.waitForTimeout(150);
    const rightAway = await lastLabel(page);
    await page.waitForTimeout(1100);
    const later = await lastLabel(page);
    await press(page, "Break the network");
    await press(page, "Send a message");
    await page.waitForTimeout(1200);
    const whenBroken = await lastLabel(page);
    await press(page, "Break the network");
    await press(page, "Send failed ones again");
    await page.waitForTimeout(1200);
    return {
      "shows a message at once": rightAway === "sending",
      "confirms it in place": later === "sent",
      "marks one that failed": whenBroken === "failed",
      "sends it again": (await lastLabel(page)) === "sent",
      "stays at the latest message": (await gapBelowLast(page)) <= 1,
    };
  },

  async "read-receipts"(page) {
    await page.waitForTimeout(400);
    const before = await count(page, "Read");
    await wheel(page, 500, 10);
    await page.waitForTimeout(400);
    const unreadInView = await page.evaluate(() => {
      const list = document.querySelector(".scroller").getBoundingClientRect();
      return [...document.querySelectorAll(".message.unread")].filter((message) => {
        const { top, bottom } = message.getBoundingClientRect();
        return bottom > list.top + 1 && top < list.bottom - 1;
      }).length;
    });
    return {
      "what is in view counts as read": before > 0 && unreadInView === 0,
      "and more of it after scrolling": (await count(page, "Read")) > before,
    };
  },

  async "jump-to-message"(page) {
    const marked = () =>
      page.evaluate(() => {
        const list = document.querySelector(".scroller").getBoundingClientRect();
        const message = document.querySelector(".message.highlighted").getBoundingClientRect();
        return {
          top: Math.abs(message.top - list.top - 1),
          offCentre: Math.abs((message.top + message.bottom) / 2 - (list.top + list.bottom) / 2),
        };
      });
    await press(page, "To the middle");
    await page.waitForTimeout(500);
    const { offCentre } = await marked();
    await press(page, "To the top");
    await page.waitForTimeout(500);
    const { top } = await marked();
    await press(page, "Last message");
    await page.waitForTimeout(500);
    const last = await lastLabel(page);
    // The same again in a glide, which takes a third of a second.
    await press(page, "Glide");
    await press(page, "To the middle");
    await page.waitForTimeout(100);
    const onTheWay = await marked();
    await page.waitForTimeout(700);
    const afterGliding = await marked();
    await press(page, "First message");
    await page.waitForTimeout(800);
    return {
      "puts a message in the middle": offCentre <= 2,
      "puts a message at the top": top <= 2,
      "goes to the last message": last === "#49999",
      "a glide is on its way before it is there": onTheWay.offCentre > 2,
      "glides a message into the middle": afterGliding.offCentre <= 2,
      "glides to the first message": (await topOf(page, "#0")) === 0,
    };
  },

  async "edit-and-remove"(page) {
    await page.waitForTimeout(300);
    await wheel(page, 300, 4);
    await page.waitForTimeout(300);
    const items = await count(page, "Items");
    const message = page.locator(".message").nth(2);
    const label = await message.locator(".meta span").textContent();
    const heightBefore = (await message.boundingBox()).height;
    await message.locator('button[data-do="expand"]').click();
    await page.waitForTimeout(200);
    const expanded = page.locator(".message.expanded");
    const heightAfter = (await expanded.boundingBox()).height;
    await expanded.locator('button[data-do="edit"]').click();
    await page.waitForTimeout(200);
    const edited = page.locator(".message", { hasText: `${label}, edited` });
    const editedCount = await edited.count();
    await edited.locator('button[data-do="remove"]').click();
    await page.waitForTimeout(200);
    return {
      "expands a message": heightAfter > heightBefore,
      "edits it": editedCount === 1,
      "removes it": (await count(page, "Items")) === items - 1 && (await edited.count()) === 0,
    };
  },

  async "react-chat"(page) {
    await page.waitForTimeout(600);
    const atStart = await gapBelowLast(page);
    await press(page, "Receive a message");
    await page.waitForTimeout(300);
    const afterReceiving = await gapBelowLast(page);
    await press(page, "Send a message");
    await page.waitForTimeout(150);
    const rightAway = await lastLabel(page);
    await page.waitForTimeout(900);
    const later = await lastLabel(page);
    await wheel(page, -300, 6);
    await page.waitForTimeout(400);
    const older = await page.evaluate(() => document.querySelectorAll(".message").length > 0);
    await press(page, "Receive a message");
    await page.waitForTimeout(300);
    const button = page.locator("button", { hasText: "Jump to latest" });
    const whileAway = await button.textContent();
    await button.click();
    // The way back is a glide, which takes a third of a second.
    await page.waitForTimeout(800);
    return {
      "starts at the latest message": atStart <= 1,
      "stays there when a message arrives": afterReceiving <= 1,
      "shows a sent message at once": rightAway === "sending",
      "confirms it in place": /^#\d+$/.test(later),
      "shows messages while scrolled up": older,
      "counts what arrives while reading older ones": whileAway === "Jump to latest (1 new)",
      "jumps back to the latest": (await gapBelowLast(page)) <= 1,
    };
  },

  async "page-scroll"(page) {
    await page.waitForTimeout(500);
    const first = await count(page, "Items");
    await wheel(page, 800, 25);
    await page.waitForTimeout(600);
    return {
      "the page scrolls": (await page.evaluate(() => scrollY)) > 1000,
      "more loads as the end comes near": (await count(page, "Items")) > first,
      "few items in the document": (await count(page, "In the document")) < 30,
    };
  },
};

/** An example does what its own check says, and shows the file it is written in. */
async function example(id, page, browser) {
  const claims = await checks[id](page, browser);
  if (typeof claims === "string") return claims;
  const source = await page.locator("#source code").textContent();
  return { ...claims, "shows its source": source.includes("VirtualList") };
}

/** The first page shows the list itself, how to use it, and the way to every example. */
async function home(page) {
  await page.waitForTimeout(600);
  await press(page, "Receive a message");
  await page.waitForTimeout(300);
  const snippet = (name) => page.locator(`#${name}-snippet code`).textContent();
  const cards = page.locator("#example-cards a");
  const links = await cards.evaluateAll((all) => all.map((card) => card.getAttribute("href")));
  const claims = {
    "the list at the top is a real one": (await count(page, "Loaded")) === 101 && (await gapBelowLast(page)) <= 1,
    "shows how to load more at the end": (await snippet("feed")).includes("onEndReached"),
    "shows how to load older items": (await snippet("chat")).includes("onStartReached"),
    "shows how to use the React component": (await snippet("react")).includes('from "@rotulum/react"'),
    "links to every example": links.sort().join() === Object.keys(checks).map((id) => `examples/#${id}`).sort().join(),
    // Served in its place, the first page would link one directory further in with every click.
    "an address with no page is not found": (await page.request.get(new URL("nowhere/", page.url()).href)).status() === 404,
  };
  await cards.filter({ hasText: "Jump to a message" }).click();
  await page.waitForTimeout(400);
  claims["a link opens its example"] = (await page.title()) === "Jump to a message · rotulum examples";
  return claims;
}

/** Where there is room the source stands next to its example, and can be read to its last line. */
async function sourceBeside(page) {
  await page.setViewportSize({ width: 1440, height: 800 });
  await page.mouse.move(1100, 400);
  for (let i = 0; i < 20; i++) await page.mouse.wheel(0, 400);
  await page.waitForTimeout(300);
  const lastLine = await page.evaluate(() => [...document.querySelectorAll("#source .line")].at(-1).getBoundingClientRect().bottom);
  return { "the source scrolls to its last line": lastLine <= 800 };
}

/** Every page of the site: where it is and what should be true of it. */
const pages = [
  { name: "home", path: "", check: home },
  { name: "source beside an example", path: "examples/#chat", check: sourceBeside },
  ...Object.keys(checks).map((id) => ({ name: id, path: `examples/#${id}`, check: (page, browser) => example(id, page, browser) })),
];

/** Checks one page. Returns the names of what went wrong, or the reason it was skipped. */
async function run(engine, browser, { name, path, check }, url) {
  const touch = name === "pull-to-load";
  const context = await engine.newContext({ ...PHONE, hasTouch: touch, isMobile: touch && browser === "chromium" });
  const page = await context.newPage();
  const failures = [];
  page.on("pageerror", (error) => failures.push(`error on the page: ${error.message}`));
  await page.goto(url + path);
  await page.waitForTimeout(400);
  try {
    const claims = await check(page, browser);
    if (typeof claims === "string") {
      await context.close();
      return claims;
    }
    for (const [claim, holds] of Object.entries(claims)) if (!holds) failures.push(claim);
  } catch (error) {
    failures.push(`the check itself failed: ${error.message.split("\n")[0]}`);
  }
  await context.close();
  return failures;
}

const root = fileURLToPath(new URL("..", import.meta.url));
await build({ root, logLevel: "error" });
const server = await preview({ root, logLevel: "error", preview: { port: 0 } });
const url = server.resolvedUrls.local[0];

let failed = 0;
for (const [browser, type] of Object.entries({ chromium, webkit })) {
  const engine = await type.launch();
  for (const page of pages) {
    const result = await run(engine, browser, page, url);
    if (typeof result === "string") {
      console.log(`skip ${browser} ${page.name}: ${result}`);
      continue;
    }
    failed += result.length;
    console.log(`${result.length === 0 ? "ok  " : "FAIL"} ${browser} ${page.name}`);
    for (const failure of result) console.log(`       not true: ${failure}`);
  }
  await engine.close();
}
await new Promise((resolve) => server.httpServer.close(resolve));
console.log(failed === 0 ? "\nEvery page does what it says." : `\n${failed} thing(s) went wrong.`);
process.exit(failed === 0 ? 0 : 1);
