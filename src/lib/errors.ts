import { APICallError } from "@ai-sdk/provider"

import type { DesktopError } from "./bridge"
import { aName, getKey, providerName, type LiveProvider } from "./providers"
import type { ProviderId } from "./types"

export type ErrorKind =
  | "missing-key"
  | "invalid-key"
  | "rate-limit"
  | "offline"
  | "model-unavailable"
  | "model-error"
  | "network"
  // The Mac app's GitHub Copilot failures.
  | "signed-out"
  | "no-access"
  | "quota"
  | "runtime-failed"
  | "unknown"

export interface TurnError {
  kind: ErrorKind
  /** One or two plain sentences: what happened and what to do next. */
  message: string
  /** A Terminal command the message refers to, shown as code. */
  command?: string
  status?: number
  /** Seconds, from the provider's retry-after header. */
  retryAfter?: number
}

/** The command that signs the GitHub CLI in, which is how the Mac app reaches Copilot. */
export const SIGN_IN_COMMAND = "gh auth login"

export function shortDate(iso: string | undefined): string | undefined {
  if (!iso) return undefined
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? undefined : d.toLocaleDateString("en-US", { month: "long", day: "numeric" })
}

/**
 * A Mac app turn's failure, in words. Main sorts Copilot's errors into kinds;
 * nothing Copilot said verbatim, and no stack trace, reaches the screen.
 */
export function desktopErrorFor(
  e: DesktopError,
  { partial = false, answered = false }: { partial?: boolean; answered?: boolean } = {},
): TurnError {
  switch (e.kind) {
    case "signed-out":
      return {
        kind: "signed-out",
        message: "Elenchus isn’t signed in to GitHub. Run this in Terminal, then retry.",
        command: SIGN_IN_COMMAND,
      }
    case "no-access":
      return {
        kind: "no-access",
        message:
          "This GitHub account can’t use this model through Copilot. Pick another model in Settings, or sign in with an account that has Copilot.",
      }
    case "quota": {
      const until = shortDate(e.resetsAt)
      return {
        kind: "quota",
        message: `Your Copilot allowance for this period is used up${until ? ` until ${until}` : ""}. ${answered ? "Your answer is saved; retry" : "Retry"} once it resets.`,
      }
    }
    case "rate-limit": {
      const wait = e.retryAfter ? `Wait ${e.retryAfter} seconds, then retry.` : "Wait a minute, then retry."
      return { kind: "rate-limit", status: 429, retryAfter: e.retryAfter, message: `GitHub Copilot is rate-limiting this account. ${wait}` }
    }
    case "offline":
      return {
        kind: "offline",
        message: `Elenchus can’t reach GitHub. ${answered ? "Your answer is saved here; retry" : "Retry"} when you’re back online.`,
      }
    case "runtime-failed":
      return {
        kind: "runtime-failed",
        message: "Elenchus couldn’t start its connection to Copilot. Quit Elenchus, open it again, then retry.",
      }
    case "model-unavailable":
      return {
        kind: "model-unavailable",
        message: "This model isn’t available to your Copilot account now. Pick another model in Settings.",
      }
    case "model-error":
      return {
        kind: "model-error",
        status: e.status,
        message: `GitHub Copilot returned an error${partial ? " before the reply finished" : ""}. Retry this turn.`,
      }
    default:
      return { kind: "unknown", message: "Something went wrong talking to GitHub Copilot. Retry this turn." }
  }
}

const NETWORK_MESSAGES = /failed to fetch|fetch failed|load failed|networkerror|network error|cannot connect to api/i

// RetryError lives in the "ai" package, which loads lazily, so check the
// cross-version marker the AI SDK puts on its errors instead of importing it.
const RETRY_MARKER = Symbol.for("vercel.ai.error.AI_RetryError")

function unwrap(err: unknown): unknown {
  if (typeof err === "object" && err !== null && (err as Record<symbol, unknown>)[RETRY_MARKER] === true) {
    return (err as { lastError?: unknown }).lastError ?? err
  }
  return err
}

function header(headers: Record<string, string> | undefined, name: string): string | undefined {
  if (!headers) return undefined
  const k = Object.keys(headers).find((h) => h.toLowerCase() === name)
  return k ? headers[k] : undefined
}

function retryAfterSeconds(headers: Record<string, string> | undefined): number | undefined {
  const ms = Number(header(headers, "retry-after-ms"))
  if (Number.isFinite(ms) && ms > 0) return Math.ceil(ms / 1000)
  const raw = header(headers, "retry-after")
  if (!raw) return undefined
  const s = Number(raw)
  if (Number.isFinite(s)) return Math.max(1, Math.ceil(s))
  const date = Date.parse(raw)
  return Number.isFinite(date) ? Math.max(1, Math.ceil((date - Date.now()) / 1000)) : undefined
}

export function isNetworkError(err: unknown): boolean {
  const e = unwrap(err)
  if (APICallError.isInstance(e)) return e.statusCode === undefined && NETWORK_MESSAGES.test(e.message)
  return e instanceof TypeError && NETWORK_MESSAGES.test(e.message)
}

export function isAbort(err: unknown): boolean {
  const e = unwrap(err)
  return e instanceof Error && (e.name === "AbortError" || e.name === "ResponseAborted")
}

interface ErrorExtra {
  status?: number
  retryAfter?: number
  /** Part of the reply had already arrived when the error hit. */
  partial?: boolean
  /** The failed turn carried a typed answer (not a start or a command), so say it's kept. */
  answered?: boolean
}

export function errorFor(kind: ErrorKind, provider: ProviderId, extra: ErrorExtra = {}): TurnError {
  const name = providerName(provider)
  // The scripted demo only ever fakes these failures, so it says so instead of blaming a key.
  const demo = provider === "scripted"
  switch (kind) {
    case "missing-key":
      return { kind, message: `Add ${aName(name)} API key in Settings to continue. It stays in this browser.` }
    case "invalid-key":
      return { kind, status: extra.status, message: `${name} rejected this API key. Check it in Settings, then retry.` }
    case "rate-limit": {
      const cause = demo ? "The scripted demo is simulating a rate limit." : `${name} is rate-limiting this key.`
      const wait = extra.retryAfter ? `Wait ${extra.retryAfter} seconds, then retry.` : "Wait a minute, then retry."
      return { kind, status: 429, retryAfter: extra.retryAfter, message: `${cause} ${wait}` }
    }
    case "offline":
      return { kind, message: `You’re offline. ${extra.answered ? "Your answer is saved here; retry" : "Retry"} when you’re back online.` }
    case "model-unavailable":
      return { kind, status: extra.status, message: `This model isn’t available to your ${name} key. Pick another model in Settings.` }
    case "model-error": {
      const code = extra.status ? ` (${extra.status})` : ""
      const cause = demo ? `The scripted demo simulated a server error${code}` : `${name} returned an error${code}`
      return { kind, status: extra.status, message: `${cause}${extra.partial ? " before the reply finished" : ""}. Retry this turn.` }
    }
    case "network":
      return { kind, message: `Couldn’t reach ${name}. Check your connection, then retry.` }
    default:
      return { kind: "unknown", message: `Something went wrong talking to ${name}. Retry this turn.` }
  }
}

/** Sort a provider error into something the learner can act on. */
export function classifyError(
  err: unknown,
  provider: ProviderId,
  { partial = false, answered = false }: { partial?: boolean; answered?: boolean } = {},
): TurnError {
  const e = unwrap(err)
  if (typeof navigator !== "undefined" && navigator.onLine === false) return errorFor("offline", provider, { answered })
  if (isNetworkError(e)) return errorFor("network", provider)
  if (APICallError.isInstance(e)) {
    const status = e.statusCode
    const body = e.responseBody ?? ""
    if (status === 401 || status === 403 || /API_KEY_INVALID|API key not valid|invalid x-api-key|Incorrect API key/i.test(body)) {
      return errorFor("invalid-key", provider, { status })
    }
    if (status === 429) return errorFor("rate-limit", provider, { retryAfter: retryAfterSeconds(e.responseHeaders) })
    if (status === 404 || /model_not_found|not_found_error|does not exist|is not found for API version/i.test(body)) {
      return errorFor("model-unavailable", provider, { status })
    }
    if (status === 400 && /credit balance|billing|quota/i.test(body)) {
      return { kind: "model-error", status, message: `${providerName(provider)} refused the request: this key has no credit left. Add credit, then retry.` }
    }
    return errorFor("model-error", provider, { status, partial })
  }
  const message = e instanceof Error ? e.message : String(e)
  if (/overloaded/i.test(message)) return errorFor("model-error", provider, { status: 529, partial })
  return errorFor("unknown", provider)
}

/**
 * OpenAI's error responses on the generation endpoints carry no CORS header
 * (checked 2 December 2026), so the browser reports a rejected key, a spent
 * quota or an unknown model as a network failure. Its /v1/models endpoint does
 * send the header, so ask it whether the key is the problem.
 */
export async function refineNetworkError(
  err: TurnError,
  provider: ProviderId,
  { partial = false, answered = false }: { partial?: boolean; answered?: boolean } = {},
): Promise<TurnError> {
  if (err.kind !== "network" || provider !== "openai") return err
  const key = getKey(provider as LiveProvider)
  if (!key) return errorFor("missing-key", provider)
  let res: Response
  try {
    res = await fetch("https://api.openai.com/v1/models", { headers: { Authorization: `Bearer ${key}` } })
  } catch {
    return typeof navigator !== "undefined" && !navigator.onLine ? errorFor("offline", provider, { answered }) : err
  }
  if (res.status === 401 || res.status === 403) return errorFor("invalid-key", provider, { status: res.status })
  if (res.status === 429) return errorFor("rate-limit", provider, { retryAfter: Number(res.headers.get("retry-after")) || undefined })
  // The key works and OpenAI is reachable, so a request that failed before any
  // text arrived was turned down with a reply the browser isn't allowed to read.
  if (res.ok && !partial) {
    return {
      kind: "model-error",
      message:
        "OpenAI turned this request down without a reason the browser can read. Your key works, so check that it can use this model and has credit, then retry.",
    }
  }
  return err
}
