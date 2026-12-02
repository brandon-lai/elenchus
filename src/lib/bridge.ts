// The contract between the Mac app's main process and this UI. Types only: the
// preload script implements it on `window.elenchusDesktop`, and main owns
// everything behind it (the Copilot client, the prompt and the five tools).

/** Whether the Copilot runtime is up and signed in to GitHub. */
export type CopilotAuth =
  | { state: "signed-in"; login?: string; via?: string }
  | { state: "signed-out" }
  | { state: "offline" }
  | { state: "runtime-failed" }

export interface CopilotModel {
  id: string
  name: string
  vendor?: string
  /** Premium-request multiplier, on plans that bill per prompt. 0 means included. */
  multiplier?: number
  /** AI Credits per million tokens, on plans that bill by token. */
  tokenPrice?: { input: number; output: number }
  /** GitHub's own price band for the model picker. */
  priceBand?: "low" | "medium" | "high" | "very_high"
  toolCalls: boolean
  promo?: { discountPercent: number; endsAt?: string }
}

export interface CopilotAllowance {
  /** Percent of this period's allowance left, 0–100. */
  percentLeft: number
  unlimited: boolean
  resetsAt?: string
}

export interface CopilotModels {
  models: CopilotModel[]
  /** The model a new install starts on. */
  defaultModel: string
  billing: "per-prompt" | "per-token" | "unknown"
  allowance?: CopilotAllowance
}

export type DesktopErrorKind =
  | "signed-out"
  | "no-access"
  | "quota"
  | "rate-limit"
  | "offline"
  | "runtime-failed"
  | "model-unavailable"
  | "model-error"
  | "unknown"

export interface DesktopError {
  kind: DesktopErrorKind
  status?: number
  /** Seconds to wait, when Copilot said. */
  retryAfter?: number
  /** When the allowance resets, for "quota". */
  resetsAt?: string
}

export interface TurnUsage {
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
  /** AI Credits Copilot reported for the turn, when it reported them. */
  credits?: number
  /** Model calls the turn took. */
  calls: number
}

export interface HistoryMessage {
  role: "user" | "assistant"
  content: string
}

export interface TurnRequest {
  /** The app's id for this turn, echoed on every event. */
  turnId: string
  model: string
  /** Offer the five reporting tools. Off: the app reads the ASCII map instead. */
  tools: boolean
  /** The conversation so far, visible text only, oldest first. */
  history: HistoryMessage[]
  /** The learner's new message. */
  prompt: string
}

export type TurnEvent =
  | { turnId: string; type: "delta"; text: string }
  | { turnId: string; type: "tool"; name: string; input: unknown }
  | { turnId: string; type: "done"; text: string; usage: TurnUsage }
  | { turnId: string; type: "error"; error: DesktopError; text: string; usage?: TurnUsage }
  | { turnId: string; type: "aborted"; text: string; usage?: TurnUsage }

export interface DesktopBridge {
  appVersion: string
  authStatus(opts?: { refresh?: boolean }): Promise<CopilotAuth>
  listModels(opts?: { refresh?: boolean }): Promise<CopilotModels | { error: DesktopError }>
  startTurn(req: TurnRequest): Promise<{ ok: true } | { ok: false; error: DesktopError }>
  abortTurn(turnId: string): Promise<void>
  onTurnEvent(listener: (e: TurnEvent) => void): () => void
  /** Menu commands from the app menu, such as "settings" for ⌘,. */
  onMenu(listener: (command: "settings") => void): () => void
}
