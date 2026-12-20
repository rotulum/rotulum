import { playwright } from "@vitest/browser-playwright";
import { configDefaults, defineConfig } from "vitest/config";

const allTests = "packages/*/{src,test}/**/*.test.ts";
/** Tests that need a real DOM. Everything else also runs in Node. */
const browserOnlyTests = "packages/*/{src,test}/**/*.browser.test.ts";

export default defineConfig({
  test: {
    projects: [
      {
        // Fast feedback for logic that needs no DOM.
        test: {
          name: "node",
          include: [allTests],
          exclude: [...configDefaults.exclude, browserOnlyTests],
        },
      },
      {
        // Every test again, in the real engines behind Chrome and Safari:
        // real layout, real scrolling and real input instead of a simulated DOM.
        test: {
          name: "browser",
          include: [allTests],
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
      },
    ],
  },
});
