// Bundles the main process and the preload script into build/. The tutor's
// prompt, SKILL.md and tool schemas come from ../src, so the Mac app and the
// web app run the same words; zod is bundled, while Electron and the Copilot
// SDK (native runtime and all) stay external and ship in node_modules.

import { readFile } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"

import { build } from "esbuild"

const here = path.dirname(fileURLToPath(import.meta.url))
const src = path.resolve(here, "../src")
const { version } = JSON.parse(await readFile(path.join(here, "package.json"), "utf8"))

/** `@/x` is ../src/x, as in Vite; `?raw` imports the file's text, as in Vite. */
const viteImports = {
  name: "vite-imports",
  setup(b) {
    b.onResolve({ filter: /\?raw$/ }, async (args) => {
      const spec = args.path.slice(0, -"?raw".length)
      const file = spec.startsWith("@/") ? path.join(src, spec.slice(2)) : path.resolve(args.resolveDir, spec)
      return { path: file, namespace: "raw" }
    })
    b.onLoad({ filter: /.*/, namespace: "raw" }, async (args) => ({
      contents: await readFile(args.path, "utf8"),
      loader: "text",
    }))
    b.onResolve({ filter: /^@\// }, (args) =>
      b.resolve(`./${args.path.slice(2)}`, { resolveDir: src, kind: args.kind, importer: args.importer }),
    )
  },
}

const common = {
  bundle: true,
  format: "cjs",
  outdir: path.join(here, "build"),
  external: ["electron", "@microsoft/copilot-sdk"],
  define: { __APP_VERSION__: JSON.stringify(version) },
  plugins: [viteImports],
  legalComments: "none",
  logLevel: "warning",
}

await Promise.all([
  build({ ...common, entryPoints: { main: path.join(here, "src/main.ts") }, platform: "node", target: "node24" }),
  build({ ...common, entryPoints: { preload: path.join(here, "src/preload.ts") }, platform: "browser", target: "chrome140" }),
])
console.log(`built main.js and preload.js (v${version})`)
