/**
 * Builds the demo bank as one static file: demo/dist/index.html.
 *
 *   npm run build:demo
 *
 * The page is demo/public/index.html unchanged, with the engine bundled in
 * front of its script. Only the payment context of each scenario is shipped,
 * so the hidden truth is not in the page source.
 */

import { build } from "esbuild";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { loadScenarios } from "../src/scenarios.ts";

const HERE = dirname(fileURLToPath(import.meta.url));

const scenarios = [...loadScenarios("main"), ...loadScenarios("heldout")].map((s) => ({
  id: s.id,
  context: s.context,
}));

const result = await build({
  stdin: {
    contents: `import { mount } from "./browser.ts";\nmount(${JSON.stringify(scenarios)});`,
    resolveDir: HERE,
    loader: "ts",
  },
  bundle: true,
  format: "iife",
  platform: "browser",
  target: "es2022",
  minify: true,
  write: false,
});

const js = (result.outputFiles[0]?.text ?? "").replace(/<\/script/gi, "<\\/script");
if (js.length === 0) throw new Error("the bundle came out empty");

const marker = '<script type="module">';
const page = readFileSync(join(HERE, "public", "index.html"), "utf8");
if (!page.includes(marker)) throw new Error("index.html has no module script to put the engine in front of");

mkdirSync(join(HERE, "dist"), { recursive: true });
writeFileSync(
  join(HERE, "dist", "index.html"),
  // A function, not a string: the bundle is full of "$", which replace() would
  // otherwise read as substitution patterns and corrupt.
  page.replace(marker, () => `<script>${js}</script>\n${marker}`));
console.log(`demo/dist/index.html written, ${scenarios.length} scenarios, ${Math.round(js.length / 1024)} KB of engine`);
