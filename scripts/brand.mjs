// Regenerates the favicon, the app icons and the social card from the palette.
//
//   npm run dev            # in another terminal, for the social card
//   node scripts/brand.mjs [http://localhost:5173]
//
// The mark is a three-row skill map: two pencil bars (levels 3 and 2) and one
// solid ink bar at 5, the app's level ramp at icon size.
import { spawn } from "node:child_process"
import { readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const base = process.argv[2] ?? "http://localhost:5173"
const src = readFileSync(new URL("../src/lib/palette.ts", import.meta.url), "utf8")
const palette = JSON.parse(src.slice(src.indexOf("{"), src.lastIndexOf("}") + 1))

function bars(c, scale = 1) {
  const rows = [
    [7, 3, c["level-pencil"]],
    [14, 2, c["level-pencil"]],
    [21, 5, c["level-ink"]],
  ]
  const t = scale === 1 ? "" : ` transform="translate(16 16) scale(${scale}) translate(-16 -16)"`
  return `<g${t}>${rows.map(([y, level, fill]) => `<rect x="7" y="${y}" width="${(18 * level) / 5}" height="4" rx="1" fill="${fill}"/>`).join("")}</g>`
}

/** rounded: a tile with transparent corners and a hairline edge; otherwise full bleed. */
function icon({ scheme = "light", rounded = true, scale = 1 } = {}) {
  const c = palette[scheme]
  const tile = rounded
    ? `<rect x="0.5" y="0.5" width="31" height="31" rx="7" fill="${c.background}" stroke="${c.border}" stroke-width="1" vector-effect="non-scaling-stroke"/>`
    : `<rect width="32" height="32" fill="${c.background}"/>`
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">${tile}${bars(c, scale)}</svg>`
}

// The favicon follows the browser's colour scheme.
const L = palette.light
const D = palette.dark
writeFileSync(
  new URL("../public/favicon.svg", import.meta.url),
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
  <style>
    .tile { fill: ${L.background}; stroke: ${L.border} }
    .pencil { fill: ${L["level-pencil"]} }
    .ink { fill: ${L["level-ink"]} }
    @media (prefers-color-scheme: dark) {
      .tile { fill: ${D.background}; stroke: ${D.border} }
      .pencil { fill: ${D["level-pencil"]} }
      .ink { fill: ${D["level-ink"]} }
    }
  </style>
  <rect class="tile" x="0.5" y="0.5" width="31" height="31" rx="7" stroke-width="1" vector-effect="non-scaling-stroke"/>
  <rect class="pencil" x="7" y="7" width="10.8" height="4" rx="1"/>
  <rect class="pencil" x="7" y="14" width="7.2" height="4" rx="1"/>
  <rect class="ink" x="7" y="21" width="18" height="4" rx="1"/>
</svg>
`
)

const pngs = [
  ["favicon-32.png", 32, icon()],
  ["icon-192.png", 192, icon()],
  ["icon-512.png", 512, icon()],
  // Maskable icons are cropped to a circle of 80%: keep the bars inside it.
  ["icon-maskable-512.png", 512, icon({ rounded: false, scale: 0.78 })],
  // iOS rounds the corners itself and fills transparency with black.
  ["apple-touch-icon.png", 180, icon({ rounded: false })],
]

const CHROME = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
const PORT = 9200 + Math.floor(Math.random() * 700)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const chrome = spawn(
  CHROME,
  ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-first-run", `--remote-debugging-port=${PORT}`, `--user-data-dir=${join(tmpdir(), `elenchus-brand-${PORT}`)}`, "about:blank"],
  { stdio: "ignore" }
)

async function main() {
  let target
  for (let i = 0; i < 60 && !target; i++) {
    try {
      target = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find((t) => t.type === "page")
    } catch {}
    if (!target) await sleep(250)
  }
  if (!target) throw new Error("Chrome never opened a debugging port")
  const ws = new WebSocket(target.webSocketDebuggerUrl)
  const pending = new Map()
  let id = 0
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data)
    pending.get(m.id)?.(m)
    pending.delete(m.id)
  }
  await new Promise((r) => (ws.onopen = r))
  const send = (method, params = {}) =>
    new Promise((r) => {
      pending.set(++id, r)
      ws.send(JSON.stringify({ id, method, params }))
    })
  await send("Page.enable")

  async function shot(url, width, height, file, transparent) {
    await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false })
    await send("Emulation.setDefaultBackgroundColorOverride", transparent ? { color: { r: 0, g: 0, b: 0, a: 0 } } : {})
    await send("Page.navigate", { url })
    await sleep(url.startsWith("data:") ? 300 : 3000)
    const r = await send("Page.captureScreenshot", { format: "png" })
    writeFileSync(new URL(`../public/${file}`, import.meta.url), Buffer.from(r.result.data, "base64"))
    console.log("wrote public/" + file)
  }

  for (const [file, size, svg] of pngs) {
    const html = `<!doctype html><style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`
    await shot(`data:text/html;base64,${Buffer.from(html).toString("base64")}`, size, size, file, true)
  }
  await shot(`${base}/scripts/og.html`, 1200, 630, "og.png", false)
}

main()
  .catch((e) => {
    console.error(e.message)
    process.exitCode = 1
  })
  .finally(() => chrome.kill())
