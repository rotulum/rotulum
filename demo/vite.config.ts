import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

export default defineConfig({
  // Serves the logo files at the site root.
  publicDir: "../assets",
  resolve: {
    alias: {
      // Run against the library's source, so edits show up without a build.
      "@rotulum/core": fileURLToPath(new URL("../packages/core/src/index.ts", import.meta.url)),
      "@rotulum/react": fileURLToPath(new URL("../packages/react/src/index.ts", import.meta.url)),
    },
  },
});
