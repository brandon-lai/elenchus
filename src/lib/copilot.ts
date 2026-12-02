import { useEffect, useSyncExternalStore } from "react"

import type { CopilotAuth, CopilotModel, CopilotModels, DesktopError, TurnRequest, TurnUsage } from "./bridge"
import { DESKTOP, desktopBridge } from "./platform"

// The Mac app's view of GitHub Copilot: whether the runtime is up and signed
// in, and which models the account can use. Main caches both; this mirrors
// them for React and for the runner.

export interface CopilotState {
  /** Undefined until the first check finishes. */
  auth?: CopilotAuth
  models?: CopilotModels
  /** Why the model list didn't load, when signed in. */
  modelsError?: DesktopError
  checking: boolean
}

let state: CopilotState = { checking: false }
const listeners = new Set<() => void>()

function set(next: Partial<CopilotState>) {
  state = { ...state, ...next }
  for (const l of listeners) l()
}

function subscribe(l: () => void) {
  listeners.add(l)
  return () => listeners.delete(l)
}

let inflight: Promise<CopilotState> | undefined
let generation = 0

/** Ask main again. `force` skips its caches, for "Check again" and Retry. */
export function refreshCopilot({ force = false }: { force?: boolean } = {}): Promise<CopilotState> {
  const bridge = desktopBridge()
  if (!bridge) return Promise.resolve(state)
  if (inflight && !force) return inflight
  const mine = ++generation
  set({ checking: true })
  inflight = (async () => {
    let next: Partial<CopilotState>
    try {
      const auth = await bridge.authStatus({ refresh: force })
      if (auth.state !== "signed-in") next = { auth, models: undefined, modelsError: undefined }
      else {
        const r = await bridge.listModels({ refresh: force })
        next = "error" in r ? { auth, models: undefined, modelsError: r.error } : { auth, models: r, modelsError: undefined }
      }
    } catch {
      next = { auth: { state: "runtime-failed" }, models: undefined, modelsError: undefined }
    }
    // A forced check that started later wins over this one, and answers its callers too.
    if (mine !== generation) return inflight ?? state
    inflight = undefined
    set({ ...next, checking: false })
    return state
  })()
  return inflight
}

/** After a turn failed because of the account or the runtime, show that everywhere. */
export function noteCopilotError(error: DesktopError) {
  if (error.kind === "signed-out" || error.kind === "offline" || error.kind === "runtime-failed") {
    set({ auth: { state: error.kind }, models: undefined, modelsError: undefined })
  }
}

let watching = false
function watchFocus() {
  if (watching || typeof window === "undefined") return
  watching = true
  // Signing in happens in Terminal, so check again when the learner comes back.
  window.addEventListener("focus", () => {
    if (state.auth && state.auth.state !== "signed-in" && !state.checking) void refreshCopilot({ force: true })
  })
}

export function useCopilot(): CopilotState {
  const s = useSyncExternalStore(subscribe, () => state)
  useEffect(() => {
    if (!DESKTOP) return
    watchFocus()
    if (!state.auth && !inflight) void refreshCopilot()
  }, [])
  return s
}

/** The model a turn runs on: the learner's pick while the account still offers it, else the account's default. */
export function resolveModel(models: CopilotModels, chosen: string): string {
  return chosen && models.models.some((m) => m.id === chosen) ? chosen : models.defaultModel
}

/** For the runner: the model to use now, or why there isn't one. */
export async function copilotModelFor(chosen: string): Promise<{ model: string } | { error: DesktopError }> {
  let s = state
  // A stale "signed out" may predate the learner signing in, so check for real.
  if (!s.auth || s.auth.state !== "signed-in" || !s.models) s = await refreshCopilot({ force: !!s.auth })
  if (!s.auth || s.auth.state !== "signed-in") return { error: { kind: s.auth?.state ?? "runtime-failed" } }
  if (!s.models) return { error: s.modelsError ?? { kind: "unknown" } }
  if (!s.models.models.length) return { error: { kind: "no-access" } }
  return { model: resolveModel(s.models, chosen) }
}

export function copilotModel(id: string): CopilotModel | undefined {
  return state.models?.models.find((m) => m.id === id)
}

export function copilotModelName(id: string): string {
  return copilotModel(id)?.name ?? id
}

const number = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: n < 1 ? 2 : 1 })

/** What one turn on this model costs, for the model picker. */
export function priceOf(m: CopilotModel, billing: CopilotModels["billing"]): string | undefined {
  if (billing === "per-prompt" && m.multiplier != null) {
    return m.multiplier === 0 ? "Included with your plan" : `${number(m.multiplier)}× a premium request per turn`
  }
  if (m.tokenPrice) {
    return `${number(m.tokenPrice.input)} AI Credits per million tokens in, ${number(m.tokenPrice.output)} out`
  }
  if (m.priceBand) return `${BANDS[m.priceBand]} cost`
  return undefined
}

const BANDS = { low: "Low", medium: "Medium", high: "High", very_high: "Very high" } as const

/** A short price for a list row. */
export function shortPriceOf(m: CopilotModel, billing: CopilotModels["billing"]): string | undefined {
  if (billing === "per-prompt" && m.multiplier != null) return m.multiplier === 0 ? "0×" : `${number(m.multiplier)}×`
  if (m.priceBand) return BANDS[m.priceBand]
  return undefined
}

export function credits(n: number): string {
  if (n === 0) return "0 credits"
  if (n < 0.01) return "Under 0.01 credits"
  return `${n.toLocaleString("en-US", { maximumFractionDigits: n < 10 ? 2 : 1 })} credits`
}

export type CopilotTurnResult =
  | { outcome: "done"; text: string; usage: TurnUsage }
  | { outcome: "error"; error: DesktopError; text: string; usage?: TurnUsage }
  | { outcome: "aborted"; text: string; usage?: TurnUsage }

export interface CopilotTurnHandlers {
  signal: AbortSignal
  /** The reply so far, each time more arrives. */
  onText: (text: string) => void
  /** A tool call main has already checked against its schema. */
  onTool: (name: string, input: unknown) => void
}

/** One tutor turn through main. Resolves once the turn ends, however it ends. */
export function runCopilotTurn(req: Omit<TurnRequest, "turnId">, h: CopilotTurnHandlers): Promise<CopilotTurnResult> {
  const bridge = desktopBridge()
  if (!bridge) return Promise.resolve({ outcome: "error", error: { kind: "runtime-failed" }, text: "" })
  if (h.signal.aborted) return Promise.resolve({ outcome: "aborted", text: "" })
  const turnId = crypto.randomUUID()

  return new Promise((resolve) => {
    let text = ""
    let ended = false
    const abort = () => void bridge.abortTurn(turnId).catch(() => {})
    const finish = (r: CopilotTurnResult) => {
      if (ended) return
      ended = true
      off()
      h.signal.removeEventListener("abort", abort)
      resolve(r)
    }
    // Listen before starting, so no event can arrive unheard.
    const off = bridge.onTurnEvent((e) => {
      if (e.turnId !== turnId) return
      switch (e.type) {
        case "delta":
          text += e.text
          h.onText(text)
          return
        case "tool":
          h.onTool(e.name, e.input)
          return
        case "done":
          finish({ outcome: "done", text: e.text, usage: e.usage })
          return
        case "error":
          finish({ outcome: "error", error: e.error, text: e.text || text, usage: e.usage })
          return
        case "aborted":
          finish({ outcome: "aborted", text: e.text || text, usage: e.usage })
      }
    })
    h.signal.addEventListener("abort", abort, { once: true })
    bridge.startTurn({ ...req, turnId }).then(
      (r) => {
        if (!r.ok) finish({ outcome: "error", error: r.error, text: "" })
      },
      () => finish({ outcome: "error", error: { kind: "runtime-failed" }, text: "" }),
    )
  })
}
