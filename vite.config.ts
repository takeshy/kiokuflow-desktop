import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import type { Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

/** PDF.js fetches these files by their original names from its worker. */
function pdfjsAssets(): Plugin {
  const require = createRequire(import.meta.url);
  const packagePath = require.resolve("pdfjs-dist/package.json");
  const { version } = JSON.parse(fs.readFileSync(packagePath, "utf8")) as { version: string };
  const prefix = `pdfjs/${version}/`;
  const assets = new Map<string, string>();
  for (const directory of ["cmaps", "standard_fonts", "wasm"]) {
    const source = path.join(path.dirname(packagePath), directory);
    for (const name of fs.readdirSync(source)) {
      if (fs.statSync(path.join(source, name)).isFile()) {
        assets.set(`${prefix}${directory}/${name}`, path.join(source, name));
      }
    }
  }
  return {
    name: "pdfjs-assets",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const pathname = new URL(req.url || "/", "http://localhost").pathname;
        const source = assets.get(pathname.slice(1));
        if (!source) return next();
        const contentType = source.endsWith(".wasm") ? "application/wasm"
          : source.endsWith(".js") ? "text/javascript" : "application/octet-stream";
        res.setHeader("Content-Type", contentType);
        res.end(fs.readFileSync(source));
      });
    },
    generateBundle() {
      for (const [fileName, source] of assets) {
        this.emitFile({ type: "asset", fileName, source: fs.readFileSync(source) });
      }
    },
  };
}

export default defineConfig({
  assetsInclude: ["**/*.json.gz"],
  build: {
    rollupOptions: {
      external: ["/wails/runtime.js"],
    },
  },
  plugins: [pdfjsAssets(), react()],
  test: {
    include: ["src/**/*.test.{ts,tsx}"],
  },
  server: {
    host: "127.0.0.1",
    port: 5173,
  },
});
