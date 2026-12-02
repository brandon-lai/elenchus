import type { ModelMessage } from "ai"

import type { ProviderId, SourcedEvent, Turn } from "./types"

/** Above this many messages, send "resume from:" plus a recent tail instead of the whole history. */
export const COMPACT_AFTER = 20
/** Compaction moves its anchor in steps this size, so the prompt prefix stays the same for several turns and caches. */
export const COMPACT_STEP = 8
/** At least this many recent messages always go verbatim. */
export const MIN_TAIL = 6

const ANTHROPIC_CACHE = { anthropic: { cacheControl: { type: "ephemeral" as const } } }

export function resumeMessage(block: string): string {
  return `resume from:\n${block.trim()}`
}

function lastSaveBlock(events: SourcedEvent[] | undefined): string | undefined {
  if (!events) return undefined
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i]
    if (e.name === "save_state") return e.input.block
  }
  return undefined
}

/** The save block the tutor last emitted before message `before`. */
export function saveBlockBefore(turns: Turn[], before: number): string | undefined {
  for (let i = Math.min(before, turns.length) - 1; i >= 0; i--) {
    const t = turns[i]
    if (t.role === "assistant" && !t.interrupted) {
      const b = lastSaveBlock(t.events)
      if (b) return b
    }
  }
  return undefined
}

export interface PromptPlan {
  messages: ModelMessage[]
  /** Index into the usable turns where the verbatim tail starts; 0 means the whole history went. */
  tailStart: number
  compacted: boolean
}

/**
 * The conversation the model sees. Visible text only: tool calls are the app's
 * business and never go back to the model. Interrupted replies are left out.
 *
 * Long courses are compacted the way the PRD describes resuming: "resume from:"
 * with the skill's own save block, then the turns since that block, verbatim.
 */
export function buildMessages(turns: Turn[], provider: ProviderId): PromptPlan {
  const usable = turns.filter((t) => !t.interrupted && t.text.trim() !== "")
  let tail = usable
  let head: ModelMessage[] = []
  let tailStart = 0

  if (usable.length > COMPACT_AFTER) {
    // Latest anchor on the step grid that still leaves MIN_TAIL messages, moved
    // back to an assistant turn so the tail opens with the tutor speaking.
    let anchor = Math.floor((usable.length - MIN_TAIL) / COMPACT_STEP) * COMPACT_STEP
    while (anchor > 0 && usable[anchor].role !== "assistant") anchor--
    const block = anchor > 0 ? saveBlockBefore(usable, anchor) : undefined
    if (block) {
      head = [{ role: "user", content: resumeMessage(block) }]
      tail = usable.slice(anchor)
      tailStart = anchor
    }
  }

  const messages: ModelMessage[] = [...head]
  for (const t of tail) {
    const prev = messages[messages.length - 1]
    if (prev && prev.role === t.role && typeof prev.content === "string") {
      prev.content = `${prev.content}\n\n${t.text}`
      continue
    }
    messages.push(t.role === "user" ? { role: "user", content: t.text } : { role: "assistant", content: t.text })
  }

  if (provider === "anthropic") {
    const lastUser = messages.findLastIndex((m) => m.role === "user")
    if (lastUser >= 0) messages[lastUser] = { ...messages[lastUser], providerOptions: ANTHROPIC_CACHE } as ModelMessage
  }
  return { messages, tailStart, compacted: head.length > 0 }
}

/** System prompt as a message, so Anthropic can cache it. */
export function systemMessage(text: string, provider: ProviderId) {
  return provider === "anthropic"
    ? { role: "system" as const, content: text, providerOptions: ANTHROPIC_CACHE }
    : { role: "system" as const, content: text }
}
