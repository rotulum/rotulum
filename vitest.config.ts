import { fileURLToPath } from "node:url";
import { playwright } from "@vitest/browser-playwright";
import { configDefaults, defineConfig } from "vitest/config";
import type { TestProjectConfiguration } from "vitest/config";

/** Tests that need a real DOM run only in the browsers, and tests of what happens without one only in Node. */
const browserOnly = "**/*.browser.test.{ts,tsx}";
const nodeOnly = "**/*.node.test.{ts,tsx}";

/** Makes `react` mean React 18, the oldest version the React component supports. */
const react18 = { react: "react-18", "react-dom": "react-dom-18" };

/** Fast feedback for logic that needs no DOM. */
function inNode(name: string, tests: string, alias = {}): TestProjectConfiguration {
  return {
    extends: true,
    resolve: { alias },
    test: {
      name,
      include: [tests],
      exclude: [...configDefaults.exclude, browserOnly],
    },
  };
}

/**
 * In the real engines behind Chrome and Safari: real layout, real scrolling
 * and real input instead of a simulated DOM.
 */
function inBrowsers(name: string, tests: string, alias = {}): TestProjectConfiguration {
  return {
    extends: true,
    resolve: { alias },
    test: {
      name,
      include: [tests],
      exclude: [...configDefaults.exclude, nodeOnly],
      setupFiles: ["packages/core/test/setup.browser.ts"],
      browser: {
        enabled: true,
        headless: true,
        // Macs and phones have high-density screens, where layout and
        // scroll positions can land on half pixels. Test at that density.
        provider: playwright({ contextOptions: { deviceScaleFactor: 2 } }),
        viewport: { width: 800, height: 600 },
        screenshotFailures: false,
        instances: [{ browser: "chromium" }, { browser: "webkit" }],
      },
    },
  };
}

const allTests = "packages/*/{src,test}/**/*.test.{ts,tsx}";
const reactTests = "packages/react/src/**/*.test.{ts,tsx}";

export default defineConfig({
  resolve: {
    alias: {
      // Packages that build on the core are tested against its source, not its last build.
      "@rotulum/core": fileURLToPath(new URL("packages/core/src/index.ts", import.meta.url)),
    },
  },
  test: {
    projects: [
      inNode("node", allTests),
      inBrowsers("browser", allTests),
      // The React component once more, with the oldest React it supports.
      inNode("node-react-18", reactTests, react18),
      inBrowsers("browser-react-18", reactTests, react18),
    ],
  },
});
