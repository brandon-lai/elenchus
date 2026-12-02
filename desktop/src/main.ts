// Elenchus for macOS: the main process. The GitHub Copilot side of the tutor
// lives in tutor.ts, shared with the faithfulness eval; this file gives it a
// window. The window gets the narrow bridge in preload.ts and nothing else:
// no Node, no network, no files.

import { readFile, stat } from "node:fs/promises"
import path from "node:path"

import {
  app,
  BrowserWindow,
  ipcMain,
  Menu,
  nativeTheme,
  protocol,
  session as electronSession,
  shell,
  type IpcMainInvokeEvent,
  type MenuItemConstructorOptions,
} from "electron"

import { SKILL_URL } from "../../src/lib/adapter"
import type { DesktopErrorKind, TurnRequest } from "../../src/lib/bridge"
import { REPO_URL, SITE_URL } from "../../src/lib/site"
import { brief, createTutor, prepareEnvironment } from "./tutor"

prepareEnvironment()

/**
 * Test hooks, read once at launch and never set by the app itself. They let
 * every failure screen be checked without breaking a real account:
 * - ELENCHUS_TEST_FAULT=signed-out|runtime-failed|no-access|quota|rate-limit|offline|model-error
 *   (the last streams a few words, then fails mid-reply; none of them call Copilot)
 * - ELENCHUS_TEST_DEAD_PROXY=1 routes Copilot through a closed port: a real network failure
 * - ELENCHUS_RUNTIME=stdio skips the in-process runtime, to test the fallback
 */
const TEST_FAULT = process.env.ELENCHUS_TEST_FAULT as DesktopErrorKind | undefined
const DEAD_PROXY = process.env.ELENCHUS_TEST_DEAD_PROXY === "1"
const FORCE_STDIO = process.env.ELENCHUS_RUNTIME === "stdio"

const ORIGIN = "app://elenchus"
const APP_ROOT = app.isPackaged ? `${app.getAppPath()}.unpacked` : app.getAppPath()
const RUNTIME_BIN = path.join(
  APP_ROOT,
  "node_modules/@microsoft/copilot-sdk-darwin-arm64/prebuilds/darwin-arm64/copilot-runtime",
)
const RENDERER_DIR = path.join(app.getAppPath(), "renderer")

const BACKGROUND = { light: "#f7f9fc", dark: "#101214" }

function log(...parts: unknown[]) {
  console.log(new Date().toISOString(), ...parts)
}

// A failure in main must never become Electron's error dialog, which shows a stack trace.
process.on("uncaughtException", (e) => log("uncaught:", brief(e)))
process.on("unhandledRejection", (e) => log("unhandled rejection:", brief(e)))

// Copilot's home is the app's own folder, so none of the Copilot CLI's
// settings, hooks, plugins, instructions or sessions apply.
const tutor = createTutor({
  runtimeBin: RUNTIME_BIN,
  home: path.join(app.getPath("userData"), "copilot"),
  workspace: path.join(app.getPath("userData"), "workspace"),
  log,
  testFault: TEST_FAULT,
  deadProxy: DEAD_PROXY,
  forceStdio: FORCE_STDIO,
})

// ---------------------------------------------------------------------------
// IPC. Every call must come from this app's own page, and a turn request must
// have the right shape and sizes.

function fromApp(e: IpcMainInvokeEvent): boolean {
  return !!mainWindow && e.sender === mainWindow.webContents && (e.senderFrame?.url ?? "").startsWith(`${ORIGIN}/`)
}

function asTurnRequest(x: unknown): TurnRequest | undefined {
  if (!x || typeof x !== "object") return undefined
  const r = x as Record<string, unknown>
  if (typeof r.turnId !== "string" || !/^[\w-]{1,80}$/.test(r.turnId)) return undefined
  if (typeof r.model !== "string" || !/^[\w.:/-]{1,120}$/.test(r.model)) return undefined
  if (typeof r.tools !== "boolean") return undefined
  if (typeof r.prompt !== "string" || !r.prompt.trim() || r.prompt.length > 100_000) return undefined
  if (!Array.isArray(r.history) || r.history.length > 500) return undefined
  let size = r.prompt.length
  const history: TurnRequest["history"] = []
  for (const m of r.history as unknown[]) {
    if (!m || typeof m !== "object") return undefined
    const { role, content } = m as Record<string, unknown>
    if ((role !== "user" && role !== "assistant") || typeof content !== "string") return undefined
    size += content.length
    history.push({ role, content })
  }
  if (size > 2_000_000) return undefined
  return { turnId: r.turnId, model: r.model, tools: r.tools, prompt: r.prompt, history }
}

const refreshFlag = (opts: unknown) => !!(opts && typeof opts === "object" && (opts as { refresh?: unknown }).refresh === true)

function registerIpc() {
  ipcMain.handle("elenchus:auth", (e, opts: unknown) =>
    fromApp(e) ? tutor.authStatus(refreshFlag(opts)) : { state: "runtime-failed" },
  )
  ipcMain.handle("elenchus:models", (e, opts: unknown) =>
    fromApp(e) ? tutor.listModels(refreshFlag(opts)) : { error: { kind: "unknown" } },
  )
  ipcMain.handle("elenchus:start", (e, raw: unknown) => {
    if (!fromApp(e)) return { ok: false, error: { kind: "unknown" } }
    const req = asTurnRequest(raw)
    if (!req || tutor.isActive(req.turnId)) return { ok: false, error: { kind: "unknown" } }
    const sender = e.sender
    void tutor.runTurn(req, (event) => {
      if (!sender.isDestroyed()) sender.send("elenchus:turn", event)
    })
    return { ok: true }
  })
  ipcMain.handle("elenchus:abort", async (e, turnId: unknown) => {
    if (fromApp(e) && typeof turnId === "string") await tutor.abortTurn(turnId)
  })
}

// ---------------------------------------------------------------------------
// The page, served from app://elenchus: a privileged scheme over the files in
// the bundle, with a strict CSP. The page can't reach the network at all, and
// links open in the default browser.

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "worker-src 'self'",
  "media-src 'none'",
  "object-src 'none'",
  "frame-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join("; ")

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
  ".txt": "text/plain; charset=utf-8",
  ".wasm": "application/wasm",
}

protocol.registerSchemesAsPrivileged([
  { scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true, codeCache: true } },
])

async function serve(request: Request): Promise<Response> {
  const headers = {
    "content-security-policy": CSP,
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "cache-control": "no-cache",
  }
  const notFound = () => new Response("Not found", { status: 404, headers })
  const url = new URL(request.url)
  if (url.host !== "elenchus") return notFound()
  let rel: string
  try {
    rel = decodeURIComponent(url.pathname)
  } catch {
    return notFound()
  }
  const file = path.join(RENDERER_DIR, path.normalize(rel))
  if (file !== RENDERER_DIR && !file.startsWith(RENDERER_DIR + path.sep)) return notFound()

  const send = async (p: string) =>
    new Response(new Uint8Array(await readFile(p)), {
      headers: { ...headers, "content-type": MIME[path.extname(p).toLowerCase()] ?? "application/octet-stream" },
    })
  try {
    if ((await stat(file)).isFile()) return await send(file)
  } catch {
    // Not a file: a route, or a missing asset.
  }
  if (!path.extname(rel) || request.headers.get("sec-fetch-dest") === "document") return send(path.join(RENDERER_DIR, "index.html"))
  return notFound()
}

function lockDownSession() {
  const ses = electronSession.defaultSession
  ses.protocol.handle("app", serve)
  // Nothing in the page talks to the network. If something tries, it fails.
  ses.webRequest.onBeforeRequest({ urls: ["http://*/*", "https://*/*", "ws://*/*", "wss://*/*", "file://*/*"] }, (_d, cb) =>
    cb({ cancel: true }),
  )
  ses.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === "clipboard-sanitized-write"))
  ses.setPermissionCheckHandler((_wc, permission) => permission === "clipboard-sanitized-write")
}

const isWebLink = (url: string) => /^https?:\/\//i.test(url)

function openOutside(url: string) {
  if (isWebLink(url)) void shell.openExternal(url)
  return { action: "deny" as const }
}

let mainWindow: BrowserWindow | undefined

function createWindow() {
  const win = new BrowserWindow({
    width: 1200,
    height: 860,
    minWidth: 400,
    minHeight: 600,
    show: false,
    title: "Elenchus",
    backgroundColor: nativeTheme.shouldUseDarkColors ? BACKGROUND.dark : BACKGROUND.light,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      devTools: !app.isPackaged,
      spellcheck: true,
      navigateOnDragDrop: false,
      safeDialogs: true,
    },
  })
  mainWindow = win
  win.once("ready-to-show", () => win.show())
  win.on("closed", () => {
    if (mainWindow === win) mainWindow = undefined
  })

  const wc = win.webContents
  wc.setWindowOpenHandler(({ url }) => openOutside(url))
  const guard = (e: { preventDefault: () => void }, url: string) => {
    if (url.startsWith(`${ORIGIN}/`)) return
    e.preventDefault()
    openOutside(url)
  }
  wc.on("will-navigate", guard)
  wc.on("will-redirect", guard)
  wc.on("will-attach-webview", (e) => e.preventDefault())
  wc.on("render-process-gone", (_e, details) => log("renderer gone:", details.reason))
  void win.loadURL(`${ORIGIN}/`)
}

function buildMenu() {
  const toSettings = () => mainWindow?.webContents.send("elenchus:menu", "settings")
  const template: MenuItemConstructorOptions[] = [
    {
      label: app.name,
      submenu: [
        { role: "about" },
        { type: "separator" },
        { label: "Settings…", accelerator: "CommandOrControl+,", click: toSettings },
        { type: "separator" },
        { role: "services" },
        { type: "separator" },
        { role: "hide" },
        { role: "hideOthers" },
        { role: "unhide" },
        { type: "separator" },
        { role: "quit" },
      ],
    },
    {
      label: "Edit",
      submenu: [
        { role: "undo" },
        { role: "redo" },
        { type: "separator" },
        { role: "cut" },
        { role: "copy" },
        { role: "paste" },
        { role: "pasteAndMatchStyle" },
        { role: "delete" },
        { role: "selectAll" },
      ],
    },
    {
      label: "View",
      submenu: [
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
        ...(app.isPackaged
          ? []
          : ([{ type: "separator" }, { role: "reload" }, { role: "toggleDevTools" }] satisfies MenuItemConstructorOptions[])),
      ],
    },
    { role: "windowMenu" },
    {
      role: "help",
      submenu: [
        { label: "Elenchus on the Web", click: () => void shell.openExternal(SITE_URL) },
        { label: "Elenchus on GitHub", click: () => void shell.openExternal(REPO_URL) },
        { label: "The socratic-tutor skill", click: () => void shell.openExternal(SKILL_URL) },
      ],
    },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

// ---------------------------------------------------------------------------
// Lifecycle.

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on("second-instance", () => {
    if (!mainWindow) return createWindow()
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()
  })

  app.setAboutPanelOptions({
    applicationName: "Elenchus",
    applicationVersion: app.getVersion(),
    copyright: "MIT licence. The tutor is Jane Street's socratic-tutor skill (MIT), run unmodified. Not affiliated with Jane Street.",
  })

  app.on("web-contents-created", (_e, contents) => contents.setWindowOpenHandler(({ url }) => openOutside(url)))

  void app.whenReady().then(() => {
    lockDownSession()
    registerIpc()
    buildMenu()
    createWindow()
    // Warm the runtime while the page loads; the first screen asks for the sign-in status.
    tutor.warm()
  })

  app.on("activate", () => {
    if (!mainWindow) createWindow()
  })

  let stopping = false
  app.on("before-quit", (e) => {
    if (stopping || !tutor.started) return
    e.preventDefault()
    stopping = true
    log(`quitting; prompts sent this run: ${tutor.promptsSent}`)
    void tutor.stop().finally(() => app.quit())
  })
}
