import path from "node:path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig, type Plugin } from "vite"
import { VitePWA } from "vite-plugin-pwa"

import { palette } from "./src/lib/palette.ts"

// Absolute URLs for og:image. Vercel sets the production domain at build time;
// elsewhere the tags fall back to a relative path.
const productionHost = process.env.VERCEL_PROJECT_PRODUCTION_URL
const siteUrl = productionHost ? `https://${productionHost}` : ""

const siteUrlPlugin: Plugin = {
  name: "elenchus-site-url",
  transformIndexHtml: (html) => html.replaceAll("%SITE_URL%", siteUrl),
}

// `vite build --mode desktop` builds the Mac app's renderer: the same UI, with
// the Copilot paths switched on (src/lib/platform.ts) and no service worker,
// since the app serves its own files from disk.
export default defineConfig(({ mode }) => {
  const desktop = mode === "desktop"
  return {
    plugins: [
      react(),
      tailwindcss(),
      siteUrlPlugin,
      !desktop && VitePWA({
        registerType: "autoUpdate",
        injectRegister: "script-defer",
        includeAssets: ["theme.js", "favicon.svg", "favicon-32.png", "apple-touch-icon.png"],
        manifest: {
          name: "Elenchus",
          short_name: "Elenchus",
          description: "Learn any topic one question at a time, with a live map of what you know.",
          lang: "en",
          start_url: "/",
          scope: "/",
          display: "standalone",
          background_color: palette.light.background,
          theme_color: palette.light.background,
          icons: [
            { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
            { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
            { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
          ],
        },
        workbox: {
          // The shell, the screens and the Latin fonts work offline. Provider
          // SDKs, code grammars and KaTeX are cached the first time they load.
          globPatterns: ["**/*.{html,js,css,svg}", "**/*-latin-opsz-*.woff2", "**/*-latin-wght-*.woff2"],
          globIgnores: ["**/sdk-*.js", "**/lang-*.js", "**/shiki-*.js", "**/katex-*.css", "**/rehype-katex-*.js"],
          navigateFallback: "/index.html",
          cleanupOutdatedCaches: true,
          runtimeCaching: [
            {
              urlPattern: ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith("/assets/"),
              handler: "CacheFirst",
              options: { cacheName: "elenchus-assets", expiration: { maxEntries: 200 } },
            },
          ],
        },
      }),
    ],
    resolve: {
      alias: { "@": path.resolve(import.meta.dirname, "./src") },
    },
    build: {
      outDir: desktop ? "desktop/renderer" : "dist",
      emptyOutDir: true,
      rolldownOptions: {
        output: {
          // Named so the service worker can tell them apart: it precaches the
          // app and the turn engine, and leaves SDKs and grammars to the runtime cache.
          chunkFileNames(chunk) {
            const ids = chunk.moduleIds
            const every = (re: RegExp) => ids.length > 0 && ids.every((id) => re.test(id))
            const sdk = /node_modules\/@ai-sdk\/(anthropic|openai|google)\//.exec(chunk.facadeModuleId ?? "")
            if (sdk) return `assets/sdk-${sdk[1]}-[hash].js`
            if (every(/node_modules\/(@shikijs\/langs|shiki\/dist\/langs)\//)) return "assets/lang-[name]-[hash].js"
            if (
              /node_modules\/(shiki|@shikijs)\//.test(chunk.facadeModuleId ?? "") ||
              every(/node_modules\/(shiki|@shikijs|oniguruma-to-es|oniguruma-parser|regex|regex-recursion|regex-utilities)\//)
            )
              return "assets/shiki-[name]-[hash].js"
            if (ids.some((id) => /node_modules\/(ai|@ai-sdk\/provider-utils|@ai-sdk\/gateway)\//.test(id))) return "assets/engine-[hash].js"
            return "assets/[name]-[hash].js"
          },
        },
      },
    },
  }
})
