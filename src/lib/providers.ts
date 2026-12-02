import type { LanguageModel } from "ai"

import { copilotModelName } from "./copilot"
import type { ProviderId, Settings, Usage } from "./types"

/** The providers the web app calls with the learner's own key. */
export type LiveProvider = Exclude<ProviderId, "scripted" | "copilot">

export interface ModelInfo {
  id: string
  label: string
  /** US dollars per million tokens, from the provider's list price page. */
  price?: { input: number; output: number }
}

export interface ProviderInfo {
  id: LiveProvider
  name: string
  keyUrl: string
  keyPlaceholder: string
  origin: string
  defaultModel: string
  models: ModelInfo[]
}

/** The date the prices below were read from each provider's pricing page. */
export const PRICES_AS_OF = "2 December 2026"

export const PROVIDERS: Record<LiveProvider, ProviderInfo> = {
  anthropic: {
    id: "anthropic",
    name: "Anthropic",
    keyUrl: "https://console.anthropic.com/settings/keys",
    keyPlaceholder: "sk-ant-…",
    origin: "https://api.anthropic.com",
    defaultModel: "claude-sonnet-5-5",
    models: [
      { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5", price: { input: 2, output: 10 } },
      { id: "claude-opus-5-5", label: "Claude Opus 5.5", price: { input: 4, output: 20 } },
      { id: "claude-fable-5-2", label: "Claude Fable 5.2", price: { input: 8, output: 40 } },
      { id: "claude-haiku-5-5", label: "Claude Haiku 5.5" },
    ],
  },
  openai: {
    id: "openai",
    name: "OpenAI",
    keyUrl: "https://platform.openai.com/api-keys",
    keyPlaceholder: "sk-…",
    origin: "https://api.openai.com",
    defaultModel: "gpt-6.2-sol",
    models: [
      { id: "gpt-6.2-sol", label: "GPT-6.2 Sol", price: { input: 2, output: 10 } },
      { id: "gpt-6.2-astra", label: "GPT-6.2 Astra", price: { input: 8, output: 40 } },
      { id: "gpt-6.1-terra", label: "GPT-6.1 Terra", price: { input: 1, output: 5 } },
      { id: "gpt-6-luna", label: "GPT-6 Luna", price: { input: 0.1, output: 0.5 } },
    ],
  },
  google: {
    id: "google",
    name: "Google",
    keyUrl: "https://aistudio.google.com/apikey",
    keyPlaceholder: "AIza…",
    origin: "https://generativelanguage.googleapis.com",
    defaultModel: "gemini-4-neon",
    models: [
      { id: "gemini-4-neon", label: "Gemini 4 Neon" },
      { id: "gemini-4-carbon", label: "Gemini 4 Carbon" },
      { id: "gemini-4-hydrogen", label: "Gemini 4 Hydrogen" },
      { id: "gemini-4-argon", label: "Gemini 4 Argon" },
      { id: "gemini-3.8-flash", label: "Gemini 3.8 Flash" },
    ],
  },
}

export const LIVE_PROVIDERS = Object.keys(PROVIDERS) as LiveProvider[]

export const DEFAULT_SETTINGS: Settings = {
  provider: "anthropic",
  models: {
    anthropic: PROVIDERS.anthropic.defaultModel,
    openai: PROVIDERS.openai.defaultModel,
    google: PROVIDERS.google.defaultModel,
  },
  copilotModel: "",
  tools: true,
}

export function providerName(id: ProviderId): string {
  if (id === "scripted") return "Scripted demo"
  if (id === "copilot") return "GitHub Copilot"
  return PROVIDERS[id].name
}

/** The name with its article: "an Anthropic", "an OpenAI", "a Google". */
export function aName(name: string, { capital = false } = {}): string {
  const article = /^[aeiou]/i.test(name) ? "an" : "a"
  return `${capital ? article.replace("a", "A") : article} ${name}`
}

export function modelLabel(provider: ProviderId, model: string): string {
  if (provider === "scripted") return "Scripted demo"
  if (provider === "copilot") return copilotModelName(model)
  return PROVIDERS[provider].models.find((m) => m.id === model)?.label ?? model
}

/**
 * Usage is kept per model. Copilot's model ids overlap the providers' own
 * (both have gemini-3.8-flash), and Copilot bills in AI Credits rather than at
 * list price, so its rows get a prefix.
 */
export function usageKey(provider: ProviderId, model: string): string {
  return provider === "copilot" ? `copilot:${model}` : model
}

export function parseUsageKey(key: string): { provider: ProviderId; model: string } {
  if (key.startsWith("copilot:")) return { provider: "copilot", model: key.slice("copilot:".length) }
  if (key === "scripted-demo") return { provider: "scripted", model: key }
  const provider = LIVE_PROVIDERS.find((p) => PROVIDERS[p].models.some((m) => m.id === key)) ?? "anthropic"
  return { provider, model: key }
}

export function findPrice(model: string): ModelInfo["price"] {
  for (const p of LIVE_PROVIDERS) {
    const m = PROVIDERS[p].models.find((x) => x.id === model)
    if (m) return m.price
  }
  return undefined
}

/**
 * An upper bound on what the tokens cost at list prices: cache reads are
 * charged at the full input rate and cache writes at 1.25x, which is never
 * less than any of the three providers charges.
 */
export function estimateCost(model: string, u: Usage): number | undefined {
  const price = findPrice(model)
  if (!price) return undefined
  const input = Math.max(0, u.input - u.cacheRead - u.cacheWrite)
  return ((input + u.cacheRead + u.cacheWrite * 1.25) * price.input + u.output * price.output) / 1e6
}

// Keys live in localStorage only. They are never put in IndexedDB, so they
// can't end up in an export.
const keyName = (p: LiveProvider) => `elenchus:key:${p}`

export function getKey(p: LiveProvider): string {
  try {
    return localStorage.getItem(keyName(p)) ?? ""
  } catch {
    return ""
  }
}

export function setKey(p: LiveProvider, key: string): void {
  const k = key.trim()
  if (k) localStorage.setItem(keyName(p), k)
  else localStorage.removeItem(keyName(p))
  if (typeof window !== "undefined") window.dispatchEvent(new Event("elenchus:keys"))
}

export function clearKeys(): void {
  for (const p of LIVE_PROVIDERS) localStorage.removeItem(keyName(p))
  if (typeof window !== "undefined") window.dispatchEvent(new Event("elenchus:keys"))
}

export function hasAnyKey(): boolean {
  return LIVE_PROVIDERS.some((p) => getKey(p) !== "")
}

/** Anthropic refuses browser calls unless the request opts in with this header. */
export const ANTHROPIC_BROWSER_HEADER = { "anthropic-dangerous-direct-browser-access": "true" }

/** Each provider's SDK is its own chunk, fetched the first time that provider is used. */
export async function loadModel(provider: LiveProvider, modelId: string, apiKey: string): Promise<LanguageModel> {
  switch (provider) {
    case "anthropic": {
      const { createAnthropic } = await import("@ai-sdk/anthropic")
      return createAnthropic({ apiKey, headers: ANTHROPIC_BROWSER_HEADER })(modelId)
    }
    case "openai": {
      const { createOpenAI } = await import("@ai-sdk/openai")
      return createOpenAI({ apiKey }).responses(modelId)
    }
    case "google": {
      const { createGoogleGenerativeAI } = await import("@ai-sdk/google")
      return createGoogleGenerativeAI({ apiKey })(modelId)
    }
  }
}

/** Provider options for every turn: no server-side storage, and prompt caching on Anthropic. */
export function providerOptionsFor(provider: ProviderId) {
  if (provider === "openai") return { openai: { store: false } }
  return undefined
}

export type KeyCheck =
  | { ok: true; models: string[] }
  | { ok: false; reason: "invalid" | "offline" | "error"; status?: number }

/** List the models a key can use. Doubles as the key check in Settings. */
export async function listModels(provider: LiveProvider, apiKey: string, signal?: AbortSignal): Promise<KeyCheck> {
  let res: Response
  try {
    if (provider === "anthropic") {
      res = await fetch("https://api.anthropic.com/v1/models?limit=100", {
        headers: { "x-api-key": apiKey, "anthropic-version": "2023-06-01", ...ANTHROPIC_BROWSER_HEADER },
        signal,
      })
    } else if (provider === "openai") {
      res = await fetch("https://api.openai.com/v1/models", { headers: { Authorization: `Bearer ${apiKey}` }, signal })
    } else {
      res = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=200", {
        headers: { "x-goog-api-key": apiKey },
        signal,
      })
    }
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e
    return { ok: false, reason: "offline" }
  }
  if (res.status === 401 || res.status === 403) return { ok: false, reason: "invalid", status: res.status }
  if (!res.ok) {
    const body = await res.text().catch(() => "")
    if (/API_KEY_INVALID|API key not valid/i.test(body)) return { ok: false, reason: "invalid", status: res.status }
    return { ok: false, reason: "error", status: res.status }
  }
  const json = (await res.json()) as {
    data?: { id: string }[]
    models?: { name: string; supportedGenerationMethods?: string[] }[]
  }
  let ids: string[] = []
  if (provider === "google") {
    ids = (json.models ?? [])
      .filter((m) => m.supportedGenerationMethods?.includes("generateContent") && /gemini/i.test(m.name))
      .map((m) => m.name.replace(/^models\//, ""))
  } else if (provider === "openai") {
    ids = (json.data ?? [])
      .map((m) => m.id)
      .filter((id) => /^(gpt-|o\d|chatgpt-)/.test(id))
      .filter((id) => !/(audio|realtime|transcribe|tts|image|embedding|search|instruct|moderation|whisper|dall-e)/.test(id))
  } else {
    ids = (json.data ?? []).map((m) => m.id)
  }
  return { ok: true, models: [...new Set(ids)].sort() }
}
