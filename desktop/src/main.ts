// Elenchus for macOS: the main process. It owns the GitHub Copilot client and
// everything the tutor can do. The window gets the narrow bridge in preload.ts
// and nothing else: no Node, no network, no files.

import { randomUUID } from "node:crypto"
import { existsSync, mkdirSync } from "node:fs"
import { readFile, stat } from "node:fs/promises"
import path from "node:path"

import type { CopilotClient, CopilotSession, Model, SessionEvent } from "@microsoft/copilot-sdk"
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
  type WebContents,
} from "electron"

import { buildSystemPrompt, SKILL_URL } from "../../src/lib/adapter"
import type {
  CopilotAuth,
  CopilotModel,
  CopilotModels,
  DesktopError,
  DesktopErrorKind,
  TurnEvent,
  TurnRequest,
  TurnUsage,
} from "../../src/lib/bridge"
import { REPO_URL, SITE_URL } from "../../src/lib/site"
import { TOOL_NAMES, toolDescriptions, toolSchemas } from "../../src/lib/toolSchemas"

// ---------------------------------------------------------------------------
// Environment. A copy launched from a terminal that is itself running inside
// the Copilot CLI inherits its COPILOT_* variables (COPILOT_CLI_PATH above all),
// which would point the SDK at someone else's runtime. Finder, for its part,
// launches apps with a PATH that has no Homebrew, so `gh` (the sign-in the
// runtime borrows) would not be found.

for (const key of Object.keys(process.env)) if (key.startsWith("COPILOT_")) delete process.env[key]
{
  const parts = (process.env.PATH || "/usr/bin:/bin:/usr/sbin:/sbin").split(":")
  const extra = ["/opt/homebrew/bin", "/usr/local/bin"].filter((d) => existsSync(d) && !parts.includes(d))
  process.env.PATH = [...extra, ...parts].join(":")
}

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

/** The model a new install starts on, when the account offers it. See README, "Default model". */
const PREFERRED_MODEL = "claude-haiku-5.5"
/** Model calls allowed per turn: one to answer, two more if it calls tools before writing. */
const MAX_MODEL_CALLS = 3
/** A turn with no word from the runtime for this long has stalled. */
const STALL_MS = 120_000

const BACKGROUND = { light: "#f7f9fc", dark: "#101214" }

function log(...parts: unknown[]) {
  console.log(new Date().toISOString(), ...parts)
}

/** An error's message, cut short, for the log. Never shown to the learner. */
function brief(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e)
  return m.replace(/\s+/g, " ").slice(0, 300)
}

// A failure in main must never become Electron's error dialog, which shows a stack trace.
process.on("uncaughtException", (e) => log("uncaught:", brief(e)))
process.on("unhandledRejection", (e) => log("unhandled rejection:", brief(e)))

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

function withTimeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${what} timed out after ${ms} ms`)), ms)
    p.then(
      (v) => {
        clearTimeout(t)
        resolve(v)
      },
      (e) => {
        clearTimeout(t)
        reject(e)
      },
    )
  })
}

// ---------------------------------------------------------------------------
// The Copilot client. Started on first use, in-process first and as a spawned
// stdio runtime if that fails. Its home is the app's own folder, so none of
// the Copilot CLI's settings, hooks, plugins, instructions or sessions apply.

class RuntimeFailed extends Error {}

type Sdk = typeof import("@microsoft/copilot-sdk")
let sdk: Promise<Sdk> | undefined
const loadSdk = () => (sdk ??= import("@microsoft/copilot-sdk"))

let clientPromise: Promise<CopilotClient> | undefined
let runtimeMode: "in-process" | "stdio" | undefined
const copilotHome = () => path.join(app.getPath("userData"), "copilot")
const workspace = () => path.join(app.getPath("userData"), "workspace")

function getClient(): Promise<CopilotClient> {
  clientPromise ??= startClient().catch((e) => {
    clientPromise = undefined
    throw e
  })
  return clientPromise
}

async function startClient(): Promise<CopilotClient> {
  if (TEST_FAULT === "runtime-failed") throw new RuntimeFailed("test fault")
  if (!existsSync(RUNTIME_BIN)) throw new RuntimeFailed(`runtime missing at ${RUNTIME_BIN}`)
  const { CopilotClient, RuntimeConnection } = await loadSdk()
  mkdirSync(copilotHome(), { recursive: true })
  mkdirSync(workspace(), { recursive: true })
  // The in-process runtime loads runtime.node from beside this path. Left
  // unset, the SDK would look inside app.asar, where native code can't load.
  process.env.COPILOT_CLI_PATH = RUNTIME_BIN

  let last: unknown
  for (const mode of FORCE_STDIO ? (["stdio"] as const) : (["in-process", "stdio"] as const)) {
    const runtime =
      mode === "in-process"
        ? RuntimeConnection.forInProcess({ baseDirectory: copilotHome() })
        : RuntimeConnection.forSpawnedStdio({ path: RUNTIME_BIN, baseDirectory: copilotHome() })
    const client = new CopilotClient({
      mode: "empty",
      runtime,
      observability: { logLevel: "error" },
      ...(DEAD_PROXY ? { network: { scope: "runtime" as const, resolveProxy: async () => "PROXY 127.0.0.1:9" } } : {}),
    })
    try {
      await withTimeout(client.start(), 30_000, `${mode} runtime start`)
      runtimeMode = mode
      log(`copilot runtime: ${mode}`)
      return client
    } catch (e) {
      last = e
      log(`copilot runtime ${mode} failed:`, brief(e))
      await client.forceStop().catch(() => {})
    }
  }
  throw new RuntimeFailed(brief(last))
}

// ---------------------------------------------------------------------------
// Errors, in the app's own words. The renderer turns a kind into a sentence;
// nothing from the runtime (message, stack) crosses the bridge.

const NETWORK =
  /error sending request|ECONNREFUSED|ENOTFOUND|ECONNRESET|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|tcp connect error|dns error|"kind":"network"|network is unreachable|getaddrinfo|socket hang up/i

interface ErrorInfo {
  errorType?: string
  errorCode?: string
  statusCode?: number
  message?: string
  remediation?: string
}

function classify(info: ErrorInfo): DesktopError {
  const type = info.errorType ?? ""
  const code = info.errorCode ?? ""
  const status = info.statusCode
  const message = info.message ?? ""
  const retryAfter = Number(/retry after (\d+)/i.exec(message)?.[1]) || undefined

  if (!status && NETWORK.test(message)) return { kind: "offline" }
  if (info.remediation === "sign_in" || type === "authentication" || code === "no_account" || status === 401)
    return { kind: "signed-out", status }
  if (type === "quota" || type === "session_limits" || status === 402 || /soft_cap|quota/.test(code)) return { kind: "quota", status }
  if (type === "rate_limit" || status === 429 || /rate_limited/.test(code)) return { kind: "rate-limit", status, retryAfter }
  if (info.remediation === "switch_account" || type === "authorization" || status === 403) return { kind: "no-access", status }
  if (type === "policy") {
    // A content policy ends one reply; an organisation's policy closes the model.
    if (/policy_violation|cyber/.test(code) || info.remediation === "rewind_conversation") return { kind: "model-error", status }
    return { kind: "no-access", status }
  }
  if (/model/i.test(message) && /not (found|available|supported|enabled)|unknown|unsupported|disabled/i.test(message))
    return { kind: "model-unavailable", status }
  return { kind: "model-error", status }
}

function classifyThrown(e: unknown): DesktopError {
  if (e instanceof RuntimeFailed) return { kind: "runtime-failed" }
  const data = (e as { data?: unknown } | undefined)?.data
  return classify({ ...(data && typeof data === "object" ? (data as ErrorInfo) : {}), message: brief(e) })
}

/** A reset date worth showing. The quota has been seen to report the current time, which says nothing. */
function futureDate(iso: string | undefined): string | undefined {
  const t = iso ? Date.parse(iso) : NaN
  return Number.isFinite(t) && t > Date.now() + 3_600_000 ? iso : undefined
}

async function withResetDate(error: DesktopError): Promise<DesktopError> {
  if (error.kind !== "quota" || error.resetsAt) return error
  try {
    const client = await getClient()
    const q = await withTimeout(client.rpc.account.getQuota({}), 10_000, "quota")
    const reset = futureDate(q.quotaSnapshots?.premium_interactions?.resetDate)
    return reset ? { ...error, resetsAt: reset } : error
  } catch {
    return error
  }
}

// ---------------------------------------------------------------------------
// Sign-in and models.

let authCache: { at: number; value: CopilotAuth } | undefined

async function authStatus(refresh: boolean): Promise<CopilotAuth> {
  if (!refresh && authCache && Date.now() - authCache.at < 30_000) return authCache.value
  let value: CopilotAuth
  if (TEST_FAULT === "signed-out") value = { state: "signed-out" }
  else {
    try {
      const client = await getClient()
      const a = await withTimeout(client.getAuthStatus(), 20_000, "auth status")
      value = a.isAuthenticated ? { state: "signed-in", login: a.login, via: a.authType } : { state: "signed-out" }
    } catch (e) {
      log("auth status failed:", brief(e))
      value = !(e instanceof RuntimeFailed) && NETWORK.test(brief(e)) ? { state: "offline" } : { state: "runtime-failed" }
    }
  }
  authCache = { at: Date.now(), value }
  return value
}

let modelsCache: { at: number; value: CopilotModels } | undefined

function toModel(m: Model, unit: string | undefined): CopilotModel {
  const prices = m.billing?.tokenPrices
  const promo = m.billing?.promo
  const supports = m.capabilities?.supports as Record<string, unknown> | undefined
  // Catalog prices are per billing batch of tokens, in AI Credits or nano-AIU.
  const perMillion = (p: number) => ((p * 1_000_000) / (prices?.batchSize || 1_000_000)) * (unit === "nano_aiu" ? 1e-9 : 1)
  return {
    id: m.id,
    name: m.name,
    vendor: m.vendor,
    multiplier: m.billing?.multiplier,
    tokenPrice:
      prices?.inputPrice != null && prices.outputPrice != null
        ? { input: perMillion(prices.inputPrice), output: perMillion(prices.outputPrice) }
        : undefined,
    priceBand: m.modelPickerPriceCategory,
    // The SDK's type says toolCalls; the runtime sends tool_calls. Accept either.
    toolCalls: supports?.toolCalls === true || supports?.tool_calls === true,
    promo: promo?.discountPercent ? { discountPercent: promo.discountPercent, endsAt: promo.endsAt } : undefined,
  }
}

const priceOf = (m: CopilotModel) => (m.tokenPrice ? m.tokenPrice.input + m.tokenPrice.output : Infinity)

/**
 * The default, in order: on plans that bill per prompt, a model that costs no
 * premium requests (0x); otherwise Claude Haiku 5.5, in GitHub's lowest price
 * band, quick, and steady at following a long system prompt; otherwise the
 * cheapest by token price; otherwise the first low-band model; otherwise the first.
 */
function pickDefault(models: CopilotModel[], billing: CopilotModels["billing"]): string {
  if (billing === "per-prompt") {
    const included = models.filter((m) => m.multiplier === 0)
    if (included.length) return (included.find((m) => m.id === PREFERRED_MODEL) ?? included[0]).id
  }
  if (models.some((m) => m.id === PREFERRED_MODEL)) return PREFERRED_MODEL
  const cheapest = models.filter((m) => m.tokenPrice).sort((a, b) => priceOf(a) - priceOf(b))[0]
  return (cheapest ?? models.find((m) => m.priceBand === "low") ?? models[0])?.id ?? PREFERRED_MODEL
}

async function listModels(refresh: boolean): Promise<CopilotModels | { error: DesktopError }> {
  if (TEST_FAULT === "signed-out") return { error: { kind: "signed-out" } }
  if (!refresh && modelsCache && Date.now() - modelsCache.at < 10 * 60_000) return modelsCache.value
  try {
    const client = await getClient()
    const [raw, quota, units] = await Promise.all([
      withTimeout(client.listModels(), 30_000, "list models"),
      withTimeout(client.rpc.account.getQuota({}), 15_000, "quota").catch(() => undefined),
      withTimeout(client.rpc.models.listTokenPriceUnits({}), 15_000, "price units").catch(() => undefined),
    ])
    const unitOf = new Map((units?.units ?? []).map((u) => [u.modelId, u.unit as string]))
    // Only models this account may use that can call the tutor's tools.
    const models = raw
      .filter((m) => m.policy?.state !== "disabled")
      .map((m) => toModel(m, unitOf.get(m.id)))
      .filter((m) => m.toolCalls)
    const billing = models.some((m) => m.multiplier != null) ? "per-prompt" : models.some((m) => m.tokenPrice) ? "per-token" : "unknown"
    const pi = quota?.quotaSnapshots?.premium_interactions
    const value: CopilotModels = {
      models,
      defaultModel: pickDefault(models, billing),
      billing,
      allowance: pi
        ? {
            percentLeft: Math.max(0, Math.min(100, pi.remainingPercentage)),
            unlimited: pi.isUnlimitedEntitlement,
            resetsAt: futureDate(pi.resetDate),
          }
        : undefined,
    }
    modelsCache = { at: Date.now(), value }
    return value
  } catch (e) {
    log("list models failed:", brief(e))
    return { error: classifyThrown(e) }
  }
}

// ---------------------------------------------------------------------------
// Turns. Each turn is a fresh Copilot session: the system prompt is the
// adapter followed by SKILL.md, verbatim; the only tools are the tutor's five;
// every permission request is refused; the history the app keeps is imported
// as plain text. The session is deleted when the turn ends, so the app's own
// database stays the single record of every course.

interface ActiveTurn {
  session?: CopilotSession
  /** The learner pressed Stop. */
  cancelled: boolean
  /** The app ended the turn itself, once the reply and its tool calls were in. */
  cut: boolean
  end: () => void
}

const active = new Map<string, ActiveTurn>()
let promptsSent = 0
const emptyUsage = (): TurnUsage => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0, calls: 0 })

async function runTurn(req: TurnRequest, sender: WebContents) {
  const emit = (e: TurnEvent) => {
    if (!sender.isDestroyed()) sender.send("elenchus:turn", e)
  }

  const usage = emptyUsage()
  let nanoAiu = 0
  let text = ""
  /** The reply is the first message with visible text; later text is not shown. */
  let replyId: string | undefined
  let replyDone = false
  const streamed = new Map<string, string>()
  /** The tutor's tool calls in the latest message, and how each one went. */
  let latestRequests = 0
  let pending: string[] = []
  const valid = new Set<string>()
  const invalid = new Set<string>()
  let failure: DesktopError | undefined
  let session: CopilotSession | undefined
  let sent = false
  let started = false

  let endTurn!: () => void
  const finished = new Promise<void>((r) => (endTurn = r))
  let settle!: () => void
  const settled = new Promise<void>((r) => (settle = r))
  let stall: ReturnType<typeof setTimeout> | undefined
  const end = () => {
    clearTimeout(stall)
    endTurn()
  }
  const turn: ActiveTurn = { cancelled: false, cut: false, end }
  active.set(req.turnId, turn)

  const poke = () => {
    clearTimeout(stall)
    stall = setTimeout(() => {
      log("turn stalled")
      if (!replyDone) failure ??= { kind: "model-error" }
      void session?.abort().catch(() => {})
      end()
    }, STALL_MS)
  }

  // End the turn once the reply is written and its tool calls are in. Copilot
  // would otherwise send the tool results back for another model call, whose
  // text the app would throw away. A reply with no tool calls ends by itself.
  const maybeCut = () => {
    if (turn.cut || turn.cancelled || !replyDone || !session || latestRequests === 0) return
    if (pending.some((id) => invalid.has(id))) return // the model gets a chance to fix them
    if (!pending.every((id) => valid.has(id))) return
    turn.cut = true
    void session.abort().catch(() => {})
    end()
  }

  const onEvent = (event: SessionEvent) => {
    // Importing the history may echo its messages; only the new prompt's events count.
    if (!sent) return
    if (event.type !== "session.idle") started = true
    poke()
    switch (event.type) {
      case "assistant.message_delta": {
        const { messageId, deltaContent } = event.data
        if (replyDone || (replyId && messageId !== replyId)) return
        const sofar = (streamed.get(messageId) ?? "") + deltaContent
        streamed.set(messageId, sofar)
        if (!replyId) {
          if (!sofar.trim()) return
          replyId = messageId
          emit({ turnId: req.turnId, type: "delta", text: sofar })
        } else emit({ turnId: req.turnId, type: "delta", text: deltaContent })
        text = sofar
        return
      }
      case "assistant.message": {
        const { messageId, content } = event.data
        const requests = event.data.toolRequests ?? []
        if (!replyId && content.trim()) replyId = messageId
        if (messageId === replyId && !replyDone) {
          replyDone = true
          text = content
        }
        latestRequests = requests.length
        if (requests.length) log("tool requests:", requests.map((r) => r.name).join(", "))
        pending = requests.filter((r) => (TOOL_NAMES as string[]).includes(r.name)).map((r) => r.toolCallId)
        maybeCut()
        return
      }
      case "tool.execution_complete":
        if (!event.data.success && pending.includes(event.data.toolCallId)) invalid.add(event.data.toolCallId)
        maybeCut()
        return
      case "assistant.usage": {
        const u = event.data
        usage.calls++
        usage.input += u.inputTokens ?? 0
        usage.output += u.outputTokens ?? 0
        usage.cacheRead += u.cacheReadTokens ?? 0
        usage.cacheWrite += u.cacheWriteTokens ?? 0
        nanoAiu += u.copilotUsage?.totalNanoAiu ?? 0
        return
      }
      case "session.error": {
        if (turn.cut || turn.cancelled) return
        log("turn error:", event.data.errorType, event.data.errorCode ?? "-", event.data.statusCode ?? "-")
        // A failure after the reply is complete (in a follow-up call) leaves the reply standing.
        if (!replyDone) failure ??= classify(event.data)
        end()
        return
      }
      case "abort":
        settle()
        end()
        return
      case "session.idle":
        if (!started) return
        settle()
        end()
        return
    }
  }

  try {
    if (TEST_FAULT && TEST_FAULT !== "signed-out" && TEST_FAULT !== "runtime-failed") {
      await testFaultTurn(req, emit, TEST_FAULT)
      return
    }
    const auth = await authStatus(false)
    if (auth.state !== "signed-in") {
      failure = { kind: auth.state }
      return
    }
    const known = await listModels(false)
    if ("error" in known) {
      failure = known.error
      return
    }
    if (!known.models.some((m) => m.id === req.model)) {
      failure = { kind: "model-unavailable" }
      return
    }

    const client = await getClient()
    const { defineTool } = await loadSdk()
    const definitions = req.tools
      ? TOOL_NAMES.map((name) =>
          defineTool(name, {
            description: toolDescriptions[name],
            // What the SDK would derive from the zod schema itself; passed as
            // JSON so the handler takes raw input, which it validates below.
            parameters: toolSchemas[name].toJSONSchema() as Record<string, unknown>,
            skipPermission: true,
            defer: "never",
            idempotent: true,
            handler: async (args, invocation) => {
              const parsed = toolSchemas[name].safeParse(args)
              if (!parsed.success) {
                invalid.add(invocation.toolCallId)
                const issues = parsed.error.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; ")
                return {
                  resultType: "failure" as const,
                  textResultForLlm: `${name} was not recorded (${issues}). Call it again with input that fits the schema.`,
                }
              }
              valid.add(invocation.toolCallId)
              emit({ turnId: req.turnId, type: "tool", name, input: parsed.data })
              maybeCut()
              return "recorded"
            },
          }),
        )
      : []

    if (turn.cancelled) return
    session = await client.createSession({
      model: req.model,
      workingDirectory: workspace(),
      systemMessage: { mode: "replace", content: buildSystemPrompt() },
      // Only the tutor's tools, or none when the learner turned them off. The
      // exclusions are a second lock: they win over availableTools, and an
      // empty allow-list is too easy to read as "no filter".
      tools: {
        definitions,
        availableTools: req.tools ? TOOL_NAMES.map((n) => `custom:${n}`) : [],
        excludedTools: req.tools ? ["builtin:*", "mcp:*"] : ["builtin:*", "mcp:*", "custom:*"],
      },
      permissions: {
        onRequest: async (request) => {
          log("permission refused:", request.kind)
          return { kind: "reject" as const, feedback: "Elenchus can't do that." }
        },
      },
      instructions: { skipCustomInstructions: true },
      events: { streaming: true },
      state: { infiniteSessions: { enabled: false } },
    })
    turn.session = session
    const unsubscribe = session.on(onEvent)
    try {
      if (turn.cancelled) return
      if (req.history.length) {
        await session.rpc.history.importConversation({
          events: req.history.map((m) =>
            m.role === "user"
              ? { type: "user.message" as const, data: { content: m.content } }
              : { type: "assistant.message" as const, data: { messageId: randomUUID(), content: m.content } },
          ),
        })
      }
      if (turn.cancelled) return

      promptsSent++
      log(`prompt #${promptsSent}: model=${req.model} tools=${req.tools} history=${req.history.length} runtime=${runtimeMode}`)
      sent = true
      poke()
      await session.send({ prompt: req.prompt, maxToolTurns: MAX_MODEL_CALLS })
      await finished
      // Let the last usage report arrive after a cut, briefly.
      await Promise.race([settled, sleep(1500)])
    } finally {
      unsubscribe()
    }
  } catch (e) {
    if (!turn.cancelled && !turn.cut) {
      log("turn failed:", brief(e))
      failure ??= classifyThrown(e)
    }
  } finally {
    clearTimeout(stall)
    active.delete(req.turnId)
    if (session) void disposeSession(session)

    const final: TurnUsage = { ...usage, credits: nanoAiu ? nanoAiu / 1e9 : undefined }
    if (usage.calls) {
      log(
        `turn usage: calls=${usage.calls} in=${usage.input} out=${usage.output} cacheRead=${usage.cacheRead} credits=${final.credits ?? "?"} cut=${turn.cut}`,
      )
    }
    if (turn.cancelled) emit({ turnId: req.turnId, type: "aborted", text, usage: final })
    else if (failure) emit({ turnId: req.turnId, type: "error", error: await withResetDate(failure), text, usage: final })
    else emit({ turnId: req.turnId, type: "done", text, usage: final })
  }
}

async function disposeSession(session: CopilotSession) {
  const id = session.sessionId
  await session.disconnect().catch(() => {})
  const client = await clientPromise?.catch(() => undefined)
  await client?.deleteSession(id).catch(() => {})
}

async function abortTurn(turnId: string) {
  const turn = active.get(turnId)
  if (!turn || turn.cut || turn.cancelled) return
  turn.cancelled = true
  await turn.session?.abort().catch(() => {})
  turn.end()
}

/** The test hooks' turn: no Copilot call, just the failure the screen needs. */
async function testFaultTurn(req: TurnRequest, emit: (e: TurnEvent) => void, kind: DesktopErrorKind) {
  const usage = emptyUsage()
  if (kind === "model-error") {
    let text = ""
    for (const piece of ["Before we go on, ", "consider what happens to the index ", "when"]) {
      await sleep(250)
      text += piece
      emit({ turnId: req.turnId, type: "delta", text: piece })
    }
    emit({ turnId: req.turnId, type: "error", error: { kind }, text, usage })
    return
  }
  await sleep(400)
  const error: DesktopError =
    kind === "quota"
      ? { kind, resetsAt: new Date(Date.now() + 9 * 86_400_000).toISOString() }
      : kind === "rate-limit"
        ? { kind, retryAfter: 30 }
        : { kind }
  emit({ turnId: req.turnId, type: "error", error, text: "", usage })
}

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
  ipcMain.handle("elenchus:auth", (e, opts: unknown) => (fromApp(e) ? authStatus(refreshFlag(opts)) : { state: "runtime-failed" }))
  ipcMain.handle("elenchus:models", (e, opts: unknown) =>
    fromApp(e) ? listModels(refreshFlag(opts)) : { error: { kind: "unknown" } },
  )
  ipcMain.handle("elenchus:start", (e, raw: unknown) => {
    if (!fromApp(e)) return { ok: false, error: { kind: "unknown" } }
    const req = asTurnRequest(raw)
    if (!req || active.has(req.turnId)) return { ok: false, error: { kind: "unknown" } }
    void runTurn(req, e.sender)
    return { ok: true }
  })
  ipcMain.handle("elenchus:abort", async (e, turnId: unknown) => {
    if (fromApp(e) && typeof turnId === "string") await abortTurn(turnId)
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
    void getClient().catch(() => {})
  })

  app.on("activate", () => {
    if (!mainWindow) createWindow()
  })

  let stopping = false
  app.on("before-quit", (e) => {
    if (stopping || !clientPromise) return
    e.preventDefault()
    stopping = true
    log(`quitting; prompts sent this run: ${promptsSent}`)
    void (async () => {
      const client = await withTimeout(clientPromise!, 3_000, "client").catch(() => undefined)
      if (client) {
        for (const id of [...active.keys()]) await abortTurn(id)
        await withTimeout(client.stop(), 4_000, "stop").catch(() => client.forceStop().catch(() => {}))
      }
      app.quit()
    })()
  })
}
