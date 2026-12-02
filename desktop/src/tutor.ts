// The tutor's GitHub Copilot side: the client, sign-in, the model list, and
// each turn as one locked-down session. Nothing here touches Electron, so the
// Mac app's main process and the faithfulness eval (`npm run eval` with a
// `copilot:<model>` target) run the very same code.

import { randomUUID } from "node:crypto"
import { existsSync, mkdirSync } from "node:fs"

import type { CopilotClient, CopilotSession, Model, SessionEvent, Tool } from "@microsoft/copilot-sdk"

import { buildSystemPrompt } from "../../src/lib/adapter"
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
import { passedOn, PREFERRED_MODEL } from "../../src/lib/checkedModels"
import { MAX_MODEL_CALLS, TOOL_NAMES, toolDescriptions, toolSchemas, type ToolName } from "../../src/lib/toolSchemas"

/** A turn with no word from the runtime for this long has stalled. */
const STALL_MS = 120_000

/**
 * Run once before the first client starts. A process launched from a terminal
 * that is itself running inside the Copilot CLI inherits its COPILOT_*
 * variables (COPILOT_CLI_PATH above all), which would point the SDK at someone
 * else's runtime. Finder, for its part, launches apps with a PATH that has no
 * Homebrew, so `gh` (the sign-in the runtime borrows) would not be found.
 */
export function prepareEnvironment() {
  for (const key of Object.keys(process.env)) if (key.startsWith("COPILOT_")) delete process.env[key]
  const parts = (process.env.PATH || "/usr/bin:/bin:/usr/sbin:/sbin").split(":")
  const extra = ["/opt/homebrew/bin", "/usr/local/bin"].filter((d) => existsSync(d) && !parts.includes(d))
  process.env.PATH = [...extra, ...parts].join(":")
}

/** An error's message, cut short, for the log. Never shown to the learner. */
export function brief(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e)
  return m.replace(/\s+/g, " ").slice(0, 300)
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

export function withTimeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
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

class RuntimeFailed extends Error {}

type Sdk = typeof import("@microsoft/copilot-sdk")
let sdk: Promise<Sdk> | undefined
const loadSdk = () => (sdk ??= import("@microsoft/copilot-sdk"))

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

export function classify(info: ErrorInfo): DesktopError {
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

// ---------------------------------------------------------------------------
// Models.

export function toModel(m: Model, unit: string | undefined): CopilotModel {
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
 * The default. A model that passed the faithfulness gate (checkedModels.ts)
 * comes first whenever the account offers one; the rest only matter when it
 * offers none, which is the case today: no model has passed yet. Within that
 * pool, in order: on plans that bill per prompt, a model that costs no premium
 * requests (0x); otherwise Claude Haiku 5.5, quick and in GitHub's lowest
 * price band; otherwise the cheapest by token price; otherwise the first
 * low-band model; otherwise the first.
 */
export function pickDefault(models: CopilotModel[], billing: CopilotModels["billing"]): string {
  const passed = models.filter((m) => passedOn(m.id))
  const pool = passed.length ? passed : models
  if (billing === "per-prompt") {
    const included = pool.filter((m) => m.multiplier === 0)
    if (included.length) return (included.find((m) => m.id === PREFERRED_MODEL) ?? included[0]).id
  }
  if (pool.some((m) => m.id === PREFERRED_MODEL)) return PREFERRED_MODEL
  const cheapest = pool.filter((m) => m.tokenPrice).sort((a, b) => priceOf(a) - priceOf(b))[0]
  return (cheapest ?? pool.find((m) => m.priceBand === "low") ?? pool[0])?.id ?? PREFERRED_MODEL
}

// ---------------------------------------------------------------------------
// The tutor.

export interface TutorOptions {
  /** The copilot-runtime binary from @microsoft/copilot-sdk-darwin-arm64. */
  runtimeBin: string
  /** Copilot's home: its settings, caches and sessions, and nobody else's. */
  home: string
  /** The sessions' working directory, kept empty. */
  workspace: string
  log?: (...parts: unknown[]) => void
  /** Test hook: fail every call with this kind instead of calling Copilot. */
  testFault?: DesktopErrorKind
  /** Test hook: route Copilot through a closed port, a real network failure. */
  deadProxy?: boolean
  /** Skip the in-process runtime, to test the stdio fallback. */
  forceStdio?: boolean
}

/** What a turn's session holds before any prompt, in tokens, and its tools. */
export interface SessionInspection {
  systemPrompt: number
  customInstructions: number
  toolDefinitions: number
  mcpTools: number
  tools: string[]
}

export interface Tutor {
  authStatus(refresh: boolean): Promise<CopilotAuth>
  listModels(refresh: boolean): Promise<CopilotModels | { error: DesktopError }>
  /** One turn. Every event goes to `emit`; the last is done, error or aborted. */
  runTurn(req: TurnRequest, emit: (e: TurnEvent) => void): Promise<void>
  abortTurn(turnId: string): Promise<void>
  isActive(turnId: string): boolean
  /** Builds the session a turn on this model would run in and measures it. Sends no prompt. */
  inspect(model: string): Promise<SessionInspection>
  /** Start the runtime ahead of the first call. */
  warm(): void
  /** Prompts sent to Copilot so far. Each one is billed. */
  readonly promptsSent: number
  /** Whether a runtime is up or starting, so there's something to stop. */
  readonly started: boolean
  /** Abort every turn and stop the runtime. Never throws. */
  stop(): Promise<void>
}

interface ActiveTurn {
  session?: CopilotSession
  /** The learner pressed Stop. */
  cancelled: boolean
  /** The app ended the turn itself, once the reply and its tool calls were in. */
  cut: boolean
  end: () => void
}

const emptyUsage = (): TurnUsage => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0, calls: 0 })

export function createTutor(opts: TutorOptions): Tutor {
  const log = opts.log ?? (() => {})
  const testFault = opts.testFault

  // -------------------------------------------------------------------------
  // The client. Started on first use, in-process first and as a spawned stdio
  // runtime if that fails. Its home is the caller's own folder, so none of the
  // Copilot CLI's settings, hooks, plugins, instructions or sessions apply.

  let clientPromise: Promise<CopilotClient> | undefined
  let runtimeMode: "in-process" | "stdio" | undefined

  function getClient(): Promise<CopilotClient> {
    clientPromise ??= startClient().catch((e) => {
      clientPromise = undefined
      throw e
    })
    return clientPromise
  }

  async function startClient(): Promise<CopilotClient> {
    if (testFault === "runtime-failed") throw new RuntimeFailed("test fault")
    if (!existsSync(opts.runtimeBin)) throw new RuntimeFailed(`runtime missing at ${opts.runtimeBin}`)
    const { CopilotClient, RuntimeConnection } = await loadSdk()
    mkdirSync(opts.home, { recursive: true })
    mkdirSync(opts.workspace, { recursive: true })
    // The in-process runtime loads runtime.node from beside this path. Left
    // unset, the SDK would look inside app.asar, where native code can't load.
    process.env.COPILOT_CLI_PATH = opts.runtimeBin

    let last: unknown
    for (const mode of opts.forceStdio ? (["stdio"] as const) : (["in-process", "stdio"] as const)) {
      const runtime =
        mode === "in-process"
          ? RuntimeConnection.forInProcess({ baseDirectory: opts.home })
          : RuntimeConnection.forSpawnedStdio({ path: opts.runtimeBin, baseDirectory: opts.home })
      const client = new CopilotClient({
        mode: "empty",
        runtime,
        observability: { logLevel: "error" },
        ...(opts.deadProxy ? { network: { scope: "runtime" as const, resolveProxy: async () => "PROXY 127.0.0.1:9" } } : {}),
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

  // -------------------------------------------------------------------------
  // Sign-in and models.

  let authCache: { at: number; value: CopilotAuth } | undefined

  async function authStatus(refresh: boolean): Promise<CopilotAuth> {
    if (!refresh && authCache && Date.now() - authCache.at < 30_000) return authCache.value
    let value: CopilotAuth
    if (testFault === "signed-out") value = { state: "signed-out" }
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

  async function listModels(refresh: boolean): Promise<CopilotModels | { error: DesktopError }> {
    if (testFault === "signed-out") return { error: { kind: "signed-out" } }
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

  // -------------------------------------------------------------------------
  // The session. Each turn is a fresh Copilot session: the system prompt is
  // the adapter followed by SKILL.md, verbatim; the only tools are the tutor's
  // five; every permission request is refused; the history the app keeps is
  // imported as plain text. The session is deleted when the turn ends, so the
  // app's own database stays the single record of every course.

  async function tutorTools(on: {
    valid: (name: ToolName, toolCallId: string, input: unknown) => void
    invalid: (toolCallId: string) => void
  }): Promise<Tool[]> {
    const { defineTool } = await loadSdk()
    return TOOL_NAMES.map((name) =>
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
            on.invalid(invocation.toolCallId)
            const issues = parsed.error.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; ")
            return {
              resultType: "failure" as const,
              textResultForLlm: `${name} was not recorded (${issues}). Call it again with input that fits the schema.`,
            }
          }
          on.valid(name, invocation.toolCallId, parsed.data)
          return "recorded"
        },
      }),
    )
  }

  function openSession(client: CopilotClient, model: string, tools: boolean, definitions: Tool[]): Promise<CopilotSession> {
    return client.createSession({
      model,
      workingDirectory: opts.workspace,
      systemMessage: { mode: "replace", content: buildSystemPrompt() },
      // Only the tutor's tools, or none when the learner turned them off. The
      // exclusions are a second lock: they win over availableTools, and an
      // empty allow-list is too easy to read as "no filter".
      tools: {
        definitions,
        availableTools: tools ? TOOL_NAMES.map((n) => `custom:${n}`) : [],
        excludedTools: tools ? ["builtin:*", "mcp:*"] : ["builtin:*", "mcp:*", "custom:*"],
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
  }

  async function disposeSession(session: CopilotSession) {
    const id = session.sessionId
    await session.disconnect().catch(() => {})
    const client = await clientPromise?.catch(() => undefined)
    await client?.deleteSession(id).catch(() => {})
  }

  async function inspect(model: string): Promise<SessionInspection> {
    const client = await getClient()
    const session = await openSession(client, model, true, await tutorTools({ valid: () => {}, invalid: () => {} }))
    try {
      await session.rpc.tools.initializeAndValidate()
      const [attribution, metadata] = await Promise.all([
        session.rpc.metadata.getContextAttribution(),
        session.rpc.tools.getCurrentMetadata(),
      ])
      const c = attribution.contextAttribution?.categories
      return {
        systemPrompt: c?.systemPrompt ?? -1,
        customInstructions: c?.customInstructions ?? -1,
        toolDefinitions: c?.systemTools ?? -1,
        mcpTools: c?.mcpTools ?? -1,
        tools: (metadata.tools ?? []).map((t) => t.name),
      }
    } finally {
      await disposeSession(session)
    }
  }

  // -------------------------------------------------------------------------
  // Turns.

  const active = new Map<string, ActiveTurn>()
  let promptsSent = 0

  async function runTurn(req: TurnRequest, emit: (e: TurnEvent) => void) {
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
      if (testFault && testFault !== "signed-out" && testFault !== "runtime-failed") {
        await testFaultTurn(req, emit, testFault)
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
      const definitions = req.tools
        ? await tutorTools({
            valid: (name, toolCallId, input) => {
              valid.add(toolCallId)
              emit({ turnId: req.turnId, type: "tool", name, input })
              maybeCut()
            },
            invalid: (toolCallId) => invalid.add(toolCallId),
          })
        : []

      if (turn.cancelled) return
      session = await openSession(client, req.model, req.tools, definitions)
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

  async function abortTurn(turnId: string) {
    const turn = active.get(turnId)
    if (!turn || turn.cut || turn.cancelled) return
    turn.cancelled = true
    await turn.session?.abort().catch(() => {})
    turn.end()
  }

  async function stop() {
    if (!clientPromise) return
    const client = await withTimeout(clientPromise, 3_000, "client").catch(() => undefined)
    if (!client) return
    for (const id of [...active.keys()]) await abortTurn(id)
    await withTimeout(client.stop(), 4_000, "stop").catch(() => client.forceStop().catch(() => {}))
  }

  return {
    authStatus,
    listModels,
    runTurn,
    abortTurn,
    isActive: (turnId) => active.has(turnId),
    inspect,
    warm: () => void getClient().catch(() => {}),
    get promptsSent() {
      return promptsSent
    },
    get started() {
      return clientPromise !== undefined
    },
    stop,
  }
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
