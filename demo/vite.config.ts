import { readFile } from "node:fs/promises";
import { extname } from "node:path";
import { fileURLToPath } from "node:url";
import { codeToHtml } from "shiki";
import { defineConfig } from "vite";
import type { Plugin } from "vite";

const HIGHLIGHTED = "?highlighted";

/**
 * Makes `import html from "./file.ts?highlighted"` give the file as HTML with
 * its syntax coloured, for a light and a dark page. The work is done while
 * building, so the page ships no highlighter.
 */
function highlighted(): Plugin {
  return {
    name: "highlighted",
    async load(id) {
      if (!id.endsWith(HIGHLIGHTED)) return;
      const file = id.slice(0, -HIGHLIGHTED.length);
      this.addWatchFile(file);
      const html = await codeToHtml((await readFile(file, "utf8")).trimEnd(), {
        lang: extname(file).slice(1),
        themes: { light: "github-light", dark: "github-dark" },
        defaultColor: "light-dark()",
      });
      // The colours are given twice, the second time as variables nothing here reads.
      return `export default ${JSON.stringify(html.replace(/;--shiki-[\w-]+:[^;"]+/g, ""))};`;
    },
  };
}

function page(path: string): string {
  return fileURLToPath(new URL(path, import.meta.url));
}

export default defineConfig({
  // Relative addresses, so the site works wherever it is put: at the root while
  // developing, under the name of the repository on GitHub Pages.
  base: "./",
  // An address with no page behind it is not found, as on GitHub Pages. Left
  // alone, the server answers with the first page, whose relative links then
  // lead one directory further in with every click.
  appType: "mpa",
  // Serves the logo files at the site root.
  publicDir: "../assets",
  plugins: [highlighted()],
  build: {
    rolldownOptions: {
      input: { home: page("index.html"), examples: page("examples/index.html") },
    },
  },
  resolve: {
    alias: {
      // Run against the library's source, so edits show up without a build.
      "@rotulum/core": fileURLToPath(new URL("../packages/core/src/index.ts", import.meta.url)),
      "@rotulum/react": fileURLToPath(new URL("../packages/react/src/index.ts", import.meta.url)),
    },
  },
});
