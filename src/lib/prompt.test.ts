import { APICallError, RetryError } from "ai"
import { afterEach, describe, expect, it, vi } from "vitest"

import { buildSystemPrompt, SKILL } from "./adapter"
import { classifyError, desktopErrorFor, errorFor, refineNetworkError } from "./errors"
import { buildMessages, COMPACT_AFTER } from "./prompt"
import { setKey } from "./providers"
import type { SourcedEvent, Turn } from "./types"

function turn(index: number, role: Turn["role"], text: string, events?: SourcedEvent[]): Turn {
  return { id: `t${index}`, courseId: "c", index, role, text, phase: "teaching", at: index, events }
}

function conversation(n: number): Turn[] {
  return Array.from({ length: n }, (_, i) =>
    turn(
      i,
      i % 2 === 0 ? "user" : "assistant",
      `message ${i}`,
      i % 2 === 1 ? [{ name: "save_state", source: "tool", input: { block: `block after ${i}` } }] : undefined,
    ),
  )
}

describe("system prompt", () => {
  it("is the adapter followed by SKILL.md verbatim", () => {
    const prompt = buildSystemPrompt()
    expect(prompt.endsWith(SKILL)).toBe(true)
    expect(SKILL.startsWith("---\nname: \"socratic-tutor\"")).toBe(true)
  })
})

describe("buildMessages", () => {
  it("sends the whole history for a short course", () => {
    const { messages, compacted } = buildMessages(conversation(7), "openai")
    expect(compacted).toBe(false)
    expect(messages).toHaveLength(7)
    expect(messages[0]).toEqual({ role: "user", content: "message 0" })
  })

  it("compacts a long course into resume from: plus a verbatim tail", () => {
    const turns = conversation(COMPACT_AFTER + 9)
    const { messages, compacted, tailStart } = buildMessages(turns, "google")
    expect(compacted).toBe(true)
    expect(messages[0].role).toBe("user")
    // The block is the last one saved before the tail starts, so it matches the tail.
    expect(messages[0].content).toBe(`resume from:\nblock after ${tailStart - 2}`)
    expect(messages[1].role).toBe("assistant")
    expect(messages.at(-1)).toEqual({ role: "user", content: `message ${turns.length - 1}` })
    expect(messages.length).toBeLessThan(turns.length)
  })

  it("keeps the compacted prefix stable for several turns so it caches", () => {
    const a = buildMessages(conversation(COMPACT_AFTER + 3), "anthropic")
    const b = buildMessages(conversation(COMPACT_AFTER + 5), "anthropic")
    expect(a.tailStart).toBe(b.tailStart)
    expect(a.messages[0].content).toBe(b.messages[0].content)
  })

  it("leaves out interrupted replies and marks the last user message for Anthropic's cache", () => {
    const turns = [turn(0, "user", "teach me"), turn(1, "assistant", "half a rep"), turn(2, "user", "hello")]
    turns[1].interrupted = true
    const { messages } = buildMessages(turns, "anthropic")
    expect(messages.map((m) => m.content)).toEqual(["teach me\n\nhello"])
    expect(messages[0].providerOptions).toEqual({ anthropic: { cacheControl: { type: "ephemeral" } } })
  })
})

describe("classifyError", () => {
  const apiError = (statusCode: number, responseBody = "", responseHeaders?: Record<string, string>) =>
    new APICallError({ message: "x", url: "u", requestBodyValues: {}, statusCode, responseBody, responseHeaders })

  it("sorts provider failures into things the learner can act on", () => {
    expect(classifyError(apiError(401), "anthropic").kind).toBe("invalid-key")
    expect(classifyError(apiError(400, '{"error":{"status":"INVALID_ARGUMENT","details":[{"reason":"API_KEY_INVALID"}]}}'), "google").kind).toBe("invalid-key")
    expect(classifyError(apiError(404, "model_not_found"), "openai").kind).toBe("model-unavailable")
    expect(classifyError(apiError(529), "anthropic").kind).toBe("model-error")
    expect(classifyError(new TypeError("Failed to fetch"), "openai").kind).toBe("network")
  })

  it("reads retry-after on a rate limit, through a RetryError", () => {
    const err = new RetryError({ message: "m", reason: "maxRetriesExceeded", errors: [apiError(429, "", { "Retry-After": "20" })] })
    const r = classifyError(err, "anthropic")
    expect(r).toMatchObject({ kind: "rate-limit", retryAfter: 20 })
    expect(r.message).toContain("20 seconds")
  })

  it("says the reply broke off only when part of it arrived, and never blames a key in the demo", () => {
    expect(classifyError(apiError(500), "openai").message).toBe("OpenAI returned an error (500). Retry this turn.")
    expect(classifyError(apiError(529), "anthropic", { partial: true }).message).toBe(
      "Anthropic returned an error (529) before the reply finished. Retry this turn.",
    )
    expect(classifyError(apiError(429, "", { "Retry-After": "20" }), "scripted").message).toBe(
      "The scripted demo is simulating a rate limit. Wait 20 seconds, then retry.",
    )
    expect(errorFor("missing-key", "openai").message).toMatch(/^Add an OpenAI API key/)
  })

  it("promises a saved answer only when the failed turn had one", () => {
    expect(errorFor("offline", "openai", { answered: true }).message).toMatch(/Your answer is saved/)
    expect(desktopErrorFor({ kind: "quota" }, { answered: true }).message).toMatch(/Your answer is saved/)
    expect(errorFor("offline", "openai", { answered: false }).message).toBe("You’re offline. Retry when you’re back online.")
    expect(desktopErrorFor({ kind: "offline" }, { answered: false }).message).toBe(
      "Elenchus can’t reach GitHub. Retry when you’re back online.",
    )
    expect(desktopErrorFor({ kind: "quota" }, { answered: false }).message).not.toMatch(/answer/)
    // A caller that forgets the flag must not promise an answer it never had.
    expect(errorFor("offline", "openai").message).not.toMatch(/answer/)
    expect(desktopErrorFor({ kind: "offline" }).message).not.toMatch(/answer/)
    vi.stubGlobal("navigator", { onLine: false })
    try {
      const offline = classifyError(new TypeError("Failed to fetch"), "openai")
      expect(offline.kind).toBe("offline")
      expect(offline.message).not.toMatch(/answer/)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe("refineNetworkError", () => {
  // OpenAI's generation errors have no CORS header, so the browser sees only "Failed to fetch".
  const network = () => classifyError(new TypeError("Failed to fetch"), "openai")
  const models = (status: number) => vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status })))
  afterEach(() => vi.unstubAllGlobals())

  it("asks /v1/models whether the key is the problem", async () => {
    setKey("openai", "sk-test")
    models(401)
    expect((await refineNetworkError(network(), "openai")).kind).toBe("invalid-key")
    models(200)
    const declined = await refineNetworkError(network(), "openai")
    expect(declined.kind).toBe("model-error")
    expect(declined.message).toContain("Your key works")
  })

  it("keeps the network error when part of the reply arrived, and leaves other providers alone", async () => {
    setKey("openai", "sk-test")
    models(200)
    expect((await refineNetworkError(network(), "openai", { partial: true })).kind).toBe("network")
    expect((await refineNetworkError(classifyError(new TypeError("Failed to fetch"), "anthropic"), "anthropic")).kind).toBe("network")
  })
})
