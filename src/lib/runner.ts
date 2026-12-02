import type { LanguageModelUsage } from "ai"
import { useSyncExternalStore } from "react"

import { buildSystemPrompt } from "./adapter"
import { db, getSettings, lastTurn, newId, turnsOf } from "./db"
import { classifyError, errorFor, isAbort, refineNetworkError, type TurnError } from "./errors"
import { diffMaps, parseMap, slugify } from "./mapParser"
import { buildMessages, systemMessage } from "./prompt"
import { getKey, loadModel, providerOptionsFor, type LiveProvider } from "./providers"
import { createScriptedModel, DEMO_MODEL, scriptReply, takeFault } from "./scripted"
import type { Course, LevelEvent, SkillMap, SourcedEvent, Turn, TurnKind, Usage } from "./types"

/** Gaps longer than this between two actions count as a break, not study time. */
export const IDLE_CAP_MS = 5 * 60 * 1000

// Live state for the turn being generated, per course. Kept outside React so a
// turn keeps streaming when the learner opens the drawer or another screen.

export type LiveTurn =
  | { status: "waiting"; model: string; provider: Course["provider"] }
  | { status: "streaming"; model: string; provider: Course["provider"]; text: string }
  /**
   * The reply is written to the database as `turnId`. Kept until the UI's query
   * has caught up, so the finished question never flickers back to the last one.
   */
  | { status: "settled"; model: string; provider: Course["provider"]; text: string; turnId: string }

const live = new Map<string, LiveTurn>()
const errors = new Map<string, TurnError>()
const controllers = new Map<string, AbortController>()
const sessionMarks = new Map<string, number>()
const listeners = new Set<() => void>()
let version = 0

function emit() {
  version++
  for (const l of listeners) l()
}

let frame = 0
function emitSoon() {
  if (frame) return
  const raf = typeof requestAnimationFrame === "function" ? requestAnimationFrame : (cb: () => void) => setTimeout(cb, 16)
  frame = raf(() => {
    frame = 0
    emit()
  }) as unknown as number
}

function subscribe(l: () => void) {
  listeners.add(l)
  return () => listeners.delete(l)
}

export function useLiveTurn(courseId: string | undefined) {
  useSyncExternalStore(subscribe, () => version)
  return {
    live: courseId ? live.get(courseId) : undefined,
    error: courseId ? errors.get(courseId) : undefined,
  }
}

/** The error left by a course's last turn, for code outside React. */
export function turnError(courseId: string): TurnError | undefined {
  return errors.get(courseId)
}

export function isRunning(courseId: string) {
  return controllers.has(courseId)
}

export function clearError(courseId: string) {
  if (errors.delete(courseId)) emit()
}

/** Call when a course opens, so a long absence doesn't count as study time. */
export function markSession(courseId: string) {
  sessionMarks.set(courseId, Date.now())
}

function studyDelta(course: Course, now: number) {
  const since = Math.max(course.lastActiveAt, sessionMarks.get(course.id) ?? 0)
  return Math.max(0, Math.min(now - since, IDLE_CAP_MS))
}

const emptyUsage = (): Usage => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0, ms: 0, turns: 0 })

function addUsage(course: Course, model: string, u: Partial<Usage>): Record<string, Usage> {
  const prev = course.usage[model] ?? emptyUsage()
  return {
    ...course.usage,
    [model]: {
      input: prev.input + (u.input ?? 0),
      output: prev.output + (u.output ?? 0),
      cacheRead: prev.cacheRead + (u.cacheRead ?? 0),
      cacheWrite: prev.cacheWrite + (u.cacheWrite ?? 0),
      ms: prev.ms + (u.ms ?? 0),
      turns: prev.turns + (u.turns ?? 0),
    },
  }
}

function usageFrom(u: LanguageModelUsage | undefined): Partial<Usage> {
  if (!u) return {}
  return {
    input: u.inputTokens ?? 0,
    output: u.outputTokens ?? 0,
    cacheRead: u.inputTokenDetails?.cacheReadTokens ?? 0,
    cacheWrite: u.inputTokenDetails?.cacheWriteTokens ?? 0,
  }
}

// Applying events to a course. Pure, so it's tested directly.

function resolveId(map: SkillMap | undefined, id: string): string {
  if (!map) return id
  if (map.subskills.some((s) => s.id === id)) return id
  const slug = slugify(id)
  return map.subskills.find((s) => s.id === slug || slugify(s.name) === slug)?.id ?? id
}

export interface ApplyContext {
  at: number
  /** The kind of the learner turn this reply answers. */
  kind: TurnKind
  /** Assistant turns already in this course, for counting placement questions when the model doesn't say. */
  assistantTurns: number
}

export function applyEvents(course: Course, events: SourcedEvent[], ctx: ApplyContext): Course {
  const prevMap = course.map
  const prevPhase = course.phase
  const next: Course = {
    ...course,
    misconceptions: [...course.misconceptions],
    levelEvents: [...course.levelEvents],
    map: course.map ? { ...course.map, subskills: course.map.subskills.map((s) => ({ ...s })) } : undefined,
  }
  const changed = new Set<string>()
  let sawPhase = false
  let sawProgress = false

  for (const e of events) {
    switch (e.name) {
      case "set_phase": {
        sawPhase = true
        next.phase = e.input.phase
        if ((e.input.phase === "placement" || e.input.phase === "final") && e.input.question_number) {
          next.progress = { n: e.input.question_number, of: e.input.question_count }
          sawProgress = true
        } else if (e.input.phase !== "placement" && e.input.phase !== "final") {
          next.progress = undefined
        }
        break
      }
      case "update_skill_map": {
        const used = new Set<string>()
        const subskills = e.input.subskills.map((s) => {
          let id = prevMap ? resolveId(prevMap, s.id) : slugify(s.id) || slugify(s.name)
          while (used.has(id)) id = `${id}-2`
          used.add(id)
          return { id, name: s.name.trim(), level: Math.max(0, Math.min(5, Math.round(s.level))) }
        })
        const focusId = e.input.focus ? resolveId({ subskills, focus: null, overall: 0 }, e.input.focus) : null
        next.map = {
          subskills,
          focus: focusId && subskills.some((s) => s.id === focusId) ? focusId : null,
          overall: Math.max(0, Math.min(100, Math.round(e.input.overall))),
        }
        break
      }
      case "level_change": {
        const id = resolveId(next.map, e.input.subskill_id)
        const sub = next.map?.subskills.find((s) => s.id === id)
        const to = Math.max(0, Math.min(5, e.input.to))
        if (sub) sub.level = to
        changed.add(id)
        next.levelEvents.push({
          subskillId: id,
          name: sub?.name ?? e.input.subskill_id,
          from: e.input.from,
          to,
          evidence: e.input.evidence.trim() || undefined,
          at: ctx.at,
        })
        break
      }
      case "note_misconception": {
        const id = resolveId(next.map, e.input.subskill_id)
        const text = e.input.text.trim()
        if (!next.misconceptions.some((m) => m.subskillId === id && m.text === text)) {
          next.misconceptions.push({ subskillId: id, text, at: ctx.at })
        }
        break
      }
      case "save_state":
        next.saveBlock = e.input.block.trim()
        break
    }
  }

  // A map that moved a level without a level_change still moved it: record it, without evidence.
  if (prevMap && next.map) {
    for (const d of diffMaps(prevMap, next.map)) {
      if (!changed.has(d.subskillId)) {
        next.levelEvents.push({ subskillId: d.subskillId, name: d.name, from: d.from, to: d.to, at: ctx.at })
      }
    }
  }

  // Without set_phase, follow the skill's order: placement until the first map.
  if (!sawPhase && prevPhase === "placement" && next.map) next.phase = "teaching"
  if (next.phase === "placement" && !sawProgress) next.progress = { n: ctx.assistantTurns + 1, of: course.progress?.of }

  if (!prevMap && next.map && prevPhase === "placement" && ctx.kind !== "resume") next.revealPending = true
  if (next.phase === "complete" && !next.completedAt) next.completedAt = ctx.at
  next.justTellMeLock = ctx.kind === "just-tell-me"
  return next
}

/** Events for a reply from a model that didn't use tools: read the ASCII map. */
export function parsedEvents(text: string, course: Course): SourcedEvent[] {
  const parsed = parseMap(text, course.map)
  if (!parsed) return []
  return [{ name: "update_skill_map", source: "parsed", input: { topic: parsed.topic, ...parsed.map } }]
}

/** The AI SDK and the tool schemas, fetched on the first turn rather than with the page. */
export function loadEngine() {
  return Promise.all([import("ai"), import("./tools")])
}

// Sending and generating.

export interface SendResult {
  ok: boolean
  /** Text to put back in the composer when the turn was withdrawn. */
  restore?: string
}

export async function sendTurn(courseId: string, text: string, kind: TurnKind): Promise<SendResult> {
  if (controllers.has(courseId)) return { ok: false }
  const body = text.trim()
  if (!body) return { ok: false }
  const now = Date.now()
  await db.transaction("rw", db.courses, db.turns, async () => {
    const course = await db.courses.get(courseId)
    if (!course) throw new Error("Course not found")
    const last = await lastTurn(courseId)
    const delta = studyDelta(course, now)
    await db.turns.add({
      id: newId(),
      courseId,
      index: (last?.index ?? -1) + 1,
      role: "user",
      text: body,
      kind,
      phase: course.phase,
      at: now,
    })
    await db.courses.update(courseId, {
      updatedAt: now,
      lastActiveAt: now,
      studyMs: course.studyMs + delta,
      usage: addUsage(course, course.model, { ms: delta }),
      revealPending: false,
      justTellMeLock: kind === "just-tell-me" ? true : course.justTellMeLock,
    })
  })
  errors.delete(courseId)
  return generate(courseId, { kind, text: body })
}

/** Drop the reply that broke off (if any) and ask again for the same learner turn. */
export async function retryTurn(courseId: string): Promise<SendResult> {
  if (controllers.has(courseId)) return { ok: false }
  const turns = await turnsOf(courseId)
  const lastUser = turns.findLast((t) => t.role === "user")
  const stale = turns.filter((t) => t.role === "assistant" && t.interrupted && lastUser && t.index > lastUser.index)
  if (stale.length) await db.turns.bulkDelete(stale.map((t) => t.id))
  errors.delete(courseId)
  emit()
  return generate(courseId, { kind: lastUser?.kind ?? "answer", text: lastUser?.text ?? "" })
}

/**
 * Take back an unanswered learner turn, so it can be edited and sent again. A
 * reply that broke off after it goes too, since it answered nothing.
 */
export async function withdrawTurn(courseId: string): Promise<string | undefined> {
  if (controllers.has(courseId)) return undefined
  return withdraw(courseId)
}

/** withdrawTurn without the running check, for the runner's own stopped turn. */
async function withdraw(courseId: string): Promise<string | undefined> {
  const turns = await turnsOf(courseId)
  let i = turns.length - 1
  while (i >= 0 && turns[i].role === "assistant" && turns[i].interrupted) i--
  const last = turns[i]
  if (!last || last.role !== "user") return undefined
  const drop = turns.slice(i).map((t) => t.id)
  await db.transaction("rw", db.courses, db.turns, async () => {
    await db.turns.bulkDelete(drop)
    if (last.kind === "just-tell-me") await db.courses.update(courseId, { justTellMeLock: false })
  })
  errors.delete(courseId)
  if (live.get(courseId)?.status === "settled") live.delete(courseId)
  emit()
  return last.text
}

function settle(courseId: string, entry: Extract<LiveTurn, { status: "settled" }>) {
  live.set(courseId, entry)
  setTimeout(() => {
    const cur = live.get(courseId)
    if (cur?.status === "settled" && cur.turnId === entry.turnId) {
      live.delete(courseId)
      emit()
    }
  }, 2000)
}

export function stopTurn(courseId: string) {
  controllers.get(courseId)?.abort()
}

async function generate(courseId: string, user: { kind: TurnKind; text: string }): Promise<SendResult> {
  const course = await db.courses.get(courseId)
  if (!course) return { ok: false }
  const settings = await getSettings()
  const scripted = course.provider === "scripted"
  const provider = scripted ? "scripted" : settings.provider
  const modelId = scripted ? DEMO_MODEL : settings.models[settings.provider]
  const useTools = scripted || settings.tools

  let model
  let nextStep: number | undefined
  if (scripted) {
    const reply = scriptReply(course, await turnsOf(courseId))
    nextStep = reply.nextStep
    model = createScriptedModel(reply, { fault: takeFault(), pace: overrides.pace, tools: settings.tools })
  } else {
    const key = getKey(provider as LiveProvider)
    if (!key) {
      errors.set(courseId, errorFor("missing-key", provider))
      emit()
      return { ok: false }
    }
    try {
      model = await loadModel(provider as LiveProvider, modelId, key)
    } catch {
      errors.set(courseId, errorFor("offline", provider))
      emit()
      return { ok: false }
    }
  }

  const controller = new AbortController()
  controllers.set(courseId, controller)
  live.set(courseId, { status: "waiting", model: modelId, provider })
  emit()

  let text = ""
  const events: SourcedEvent[] = []
  let failure: unknown
  let aborted = false
  let usage: LanguageModelUsage | undefined

  try {
    const [{ streamText }, { tutorTools, toSourced }] = await loadEngine()
    const turns = await turnsOf(courseId)
    const { messages } = buildMessages(turns, provider)
    const result = streamText({
      model,
      instructions: systemMessage(overrides.systemPrompt ?? buildSystemPrompt(), provider),
      messages,
      tools: useTools ? tutorTools : undefined,
      // Stop once a step has produced visible text; a model that calls tools
      // before writing gets up to two more steps to write.
      stopWhen: [({ steps }) => (steps.at(-1)?.text ?? "").trim().length > 0, ({ steps }) => steps.length >= 3],
      maxRetries: 0,
      abortSignal: controller.signal,
      providerOptions: providerOptionsFor(provider),
      onError: () => {},
    })
    for await (const part of result.fullStream) {
      if (part.type === "text-delta") {
        text += part.text
        live.set(courseId, { status: "streaming", model: modelId, provider, text })
        emitSoon()
      } else if (part.type === "tool-call") {
        if ((part as { invalid?: boolean }).invalid) continue
        const e = toSourced(part.toolName, part.input)
        if (e) events.push(e)
      } else if (part.type === "finish") {
        usage = part.totalUsage
      } else if (part.type === "error") {
        failure = part.error
        break
      } else if (part.type === "abort") {
        aborted = true
      }
    }
  } catch (e) {
    if (isAbort(e) || controller.signal.aborted) aborted = true
    else failure = e
  }

  // Save the reply (or the failure) before letting go of the controller, so
  // isRunning and the send guards cover the write as well as the stream.
  const save = async (): Promise<SendResult> => {
    if (controller.signal.aborted) aborted = true

    const now = Date.now()
    if (aborted && !text.trim()) {
      live.delete(courseId)
      const restore = await withdraw(courseId)
      emit()
      return { ok: false, restore }
    }

    if (failure || aborted || !text.trim()) {
      live.delete(courseId)
      if (text.trim()) {
        const last = await lastTurn(courseId)
        const id = newId()
        await db.turns.add({
          id,
          courseId,
          index: (last?.index ?? -1) + 1,
          role: "assistant",
          text,
          phase: course.phase,
          model: modelId,
          at: now,
          interrupted: true,
        })
        settle(courseId, { status: "settled", model: modelId, provider, text, turnId: id })
      }
      let err: TurnError
      if (aborted) err = { kind: "unknown", message: "You stopped this reply. Retry to ask again." }
      else if (failure) {
        const partial = !!text.trim()
        err = await refineNetworkError(classifyError(failure, provider, { partial }), provider, { partial })
      }
      else err = { kind: "model-error", message: "The reply came back empty. Retry this turn." }
      errors.set(courseId, err)
      emit()
      return { ok: false }
    }

    // Success: write the reply and everything it changed in one transaction.
    const replyId = newId()
    await db.transaction("rw", db.courses, db.turns, async () => {
      const fresh = (await db.courses.get(courseId)) ?? course
      const turns = await turnsOf(courseId)
      const all = [...events]
      if (!all.some((e) => e.name === "update_skill_map")) all.push(...parsedEvents(text, fresh))
      const updated = applyEvents(fresh, all, {
        at: now,
        kind: user.kind,
        assistantTurns: turns.filter((t) => t.role === "assistant" && !t.interrupted && t.phase === "placement").length,
      })
      const delta = studyDelta(fresh, now)
      const last = turns.at(-1)
      await db.turns.add({
        id: replyId,
        courseId,
        index: (last?.index ?? -1) + 1,
        role: "assistant",
        text,
        phase: updated.phase,
        events: all,
        model: modelId,
        at: now,
      })
      await db.courses.put({
        ...updated,
        provider,
        model: modelId,
        scriptStep: nextStep ?? updated.scriptStep,
        studyMs: fresh.studyMs + delta,
        usage: addUsage({ ...updated, usage: fresh.usage }, modelId, { ...usageFrom(usage), ms: delta, turns: 1 }),
        lastActiveAt: now,
        updatedAt: now,
      })
    })
    settle(courseId, { status: "settled", model: modelId, provider, text, turnId: replyId })
    emit()
    return { ok: true }
  }
  try {
    return await save()
  } finally {
    controllers.delete(courseId)
  }
}

const overrides: { pace?: number; systemPrompt?: string } = {}
/**
 * For tests and evals only: `pace` 0 streams the scripted demo instantly, and
 * `systemPrompt` replaces adapter + skill (the eval's raw-skill mode).
 */
export function configureRunner(o: { pace?: number; systemPrompt?: string }) {
  Object.assign(overrides, o)
}

/** The most recent level events from the latest reply, newest last. */
export function latestLevelEvents(course: Course): LevelEvent[] {
  const last = course.levelEvents.at(-1)
  if (!last) return []
  return course.levelEvents.filter((e) => e.at === last.at)
}

/** The turn the composer answers: the latest finished tutor reply. */
export function pendingQuestion(turns: Turn[]): Turn | undefined {
  return turns.findLast((t) => t.role === "assistant" && !t.interrupted)
}
