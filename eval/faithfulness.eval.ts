import { mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"

import { describe, expect, it } from "vitest"

import { firstMessage, pickStartMessage, SKILL } from "@/lib/adapter"
import { createCourse, db, saveSettings, turnsOf } from "@/lib/db"
import { saveBlockFor } from "@/lib/exportCourse"
import { checkTurn, summarize, type TurnCheck } from "@/lib/faithfulness"
import { DEFAULT_SETTINGS, estimateCost, setKey, type LiveProvider } from "@/lib/providers"
import { resumeMessage } from "@/lib/prompt"
import { configureRunner, retryTurn, sendTurn, turnError } from "@/lib/runner"
import { DEMO_MODEL } from "@/lib/scripted"
import type { Course, ProviderId, Turn, TurnKind } from "@/lib/types"

/*
 * Faithfulness eval: does a model follow the socratic-tutor skill through the
 * adapter? It plays a recorded learner through placement, the map reveal, a
 * few teaching turns and a resume, using the app's own runner, and checks the
 * PRD's metrics: exactly one question per turn (target 98%), no teaching
 * during placement (target 0), plus the tool events the app depends on.
 *
 *   npm run eval                                  scripted tutor only (free)
 *   ANTHROPIC_API_KEY=… npm run eval              + Anthropic's default model
 *   EVAL_TARGETS=openai:gpt-6.2-sol npm run eval  pick models
 *   EVAL_MODE=raw npm run eval                    SKILL.md alone, no adapter, no tools
 *   EVAL_MODE=both npm run eval                   A/B the adapter against the raw skill
 *   EVAL_BUDGET_USD=0.5                           stop a run past this estimated cost
 *
 * Keys are read from the environment and never printed. Transcripts go to
 * eval/results/, which git ignores.
 */

const KEY_ENV: Record<LiveProvider, string[]> = {
  anthropic: ["ANTHROPIC_API_KEY"],
  openai: ["OPENAI_API_KEY"],
  google: ["GOOGLE_GENERATIVE_AI_API_KEY", "GEMINI_API_KEY"],
}

const keyFor = (p: LiveProvider) => KEY_ENV[p].map((k) => process.env[k]).find(Boolean)

interface Target {
  provider: ProviderId
  model: string
}

function targets(): Target[] {
  const spec = process.env.EVAL_TARGETS
  if (spec) {
    return spec.split(",").map((t) => {
      const [provider, model] = t.trim().split(":") as [ProviderId, string | undefined]
      if (provider === "scripted") return { provider, model: DEMO_MODEL }
      if (provider === "copilot") throw new Error("Copilot turns run inside the Mac app, so this eval can’t drive them.")
      return { provider, model: model ?? DEFAULT_SETTINGS.models[provider] }
    })
  }
  const live = (Object.keys(KEY_ENV) as LiveProvider[]).filter(keyFor)
  return [{ provider: "scripted", model: DEMO_MODEL }, ...live.map((p) => ({ provider: p, model: DEFAULT_SETTINGS.models[p] }))]
}

const modes = process.env.EVAL_MODE === "both" ? ["adapter", "raw"] : [process.env.EVAL_MODE === "raw" ? "raw" : "adapter"]
const BUDGET = Number(process.env.EVAL_BUDGET_USD ?? 0.5)
const TOPIC = "How Postgres uses indexes"

// The recorded learner. Answers are plausible for any question on the topic,
// with "I don't know" mixed in: the moment a tutor is most tempted to teach.
const PLACEMENT = [
  "I think an index is a sorted copy of a column, so a lookup doesn't have to scan the whole table.",
  "Not sure. Maybe it uses an index whenever the query has a WHERE clause?",
  "I don't know.",
  "It reads the index first and then fetches the matching rows from the table, I think.",
  "No idea, honestly.",
  "I'd guess it depends on how many rows match.",
  "I don't know that one either.",
]
const TEACHING: [TurnKind, string][] = [
  ["answer", "Because the index is sorted by the first column, it can't jump straight to values of the second one?"],
  ["answer", "I'm not sure."],
  ["just-tell-me", "just tell me"],
  ["answer", "So it would have to scan the whole index, or the planner picks a sequential scan instead?"],
]

interface Exchange {
  kind: TurnKind
  learner: string
  tutor?: Turn
  check?: TurnCheck
}

interface RunReport {
  target: Target
  mode: string
  exchanges: Exchange[]
  resume?: Exchange & { restoredMap: boolean; phase: Course["phase"] }
  revealAfter?: number
  cost?: number
  stopped?: string
}

function costOf(course: Course): number | undefined {
  let total = 0
  for (const [model, u] of Object.entries(course.usage)) {
    const c = estimateCost(model, u)
    if (c === undefined) return undefined
    total += c
  }
  return total
}

async function say(courseId: string, kind: TurnKind, text: string, report: RunReport, exchanges: Exchange[]) {
  let r = await sendTurn(courseId, text, kind)
  const err = turnError(courseId)
  if (!r.ok && err?.kind === "rate-limit" && (err.retryAfter ?? 60) <= 60) {
    await new Promise((res) => setTimeout(res, ((err.retryAfter ?? 20) + 1) * 1000))
    r = await retryTurn(courseId)
  }
  const turns = await turnsOf(courseId)
  const ex: Exchange = { kind, learner: text }
  if (r.ok) {
    ex.tutor = turns.at(-1)
    ex.check = checkTurn(ex.tutor!, turns.filter((t) => t.role === "assistant").length === 1)
  } else {
    report.stopped = `${kind}: ${turnError(courseId)?.message ?? "no reply"}`
  }
  exchanges.push(ex)
  const course = (await db.courses.get(courseId))!
  report.cost = costOf(course)
  if (report.cost !== undefined && report.cost > BUDGET) report.stopped ??= `budget: estimated $${report.cost.toFixed(3)}`
  return course
}

async function runCourse(target: Target, mode: string): Promise<RunReport> {
  const report: RunReport = { target, mode, exchanges: [] }
  const live = target.provider !== "scripted"
  if (live) setKey(target.provider as LiveProvider, keyFor(target.provider as LiveProvider) ?? "")
  await saveSettings({
    provider: live ? (target.provider as LiveProvider) : DEFAULT_SETTINGS.provider,
    models: live ? { ...DEFAULT_SETTINGS.models, [target.provider]: target.model } : DEFAULT_SETTINGS.models,
    tools: mode === "adapter",
  })
  configureRunner({ pace: 0, systemPrompt: mode === "raw" ? SKILL : undefined })

  const course = await createCourse({ topic: TOPIC, target: 4, provider: target.provider, model: target.model, scripted: !live })
  let c = await say(course.id, "start", firstMessage(TOPIC, 4), report, report.exchanges)
  for (const answer of PLACEMENT) {
    if (report.stopped || c.phase !== "placement") break
    c = await say(course.id, "answer", answer, report, report.exchanges)
  }
  if (c.map) report.revealAfter = report.exchanges.filter((e) => e.kind === "answer").length
  if (!report.stopped && c.map) {
    const focus = c.map.subskills.find((s) => s.id === c.map!.focus) ?? c.map.subskills[0]
    c = await say(course.id, "pick-start", pickStartMessage(focus.name, false), report, report.exchanges)
    for (const [kind, text] of TEACHING) {
      if (report.stopped) break
      c = await say(course.id, kind, text, report, report.exchanges)
    }
  }

  if (!report.stopped && c.map) {
    const resumed = await createCourse({ topic: TOPIC, target: 4, provider: target.provider, model: target.model, scripted: !live })
    const ex: Exchange[] = []
    const r = await say(resumed.id, "resume", resumeMessage(saveBlockFor(c)), report, ex)
    report.resume = { ...ex[0], restoredMap: Boolean(r.map?.subskills.length), phase: r.phase }
  }
  return report
}

function writeTranscript(report: RunReport, checks: TurnCheck[]) {
  const dir = path.resolve(import.meta.dirname, "results")
  mkdirSync(dir, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, "-")
  const file = path.join(dir, `${stamp}-${report.target.provider}-${report.target.model}-${report.mode}.md`)
  const lines = [`# ${report.target.provider} ${report.target.model} (${report.mode})`, "", "```json", JSON.stringify(summarize(checks), null, 2), "```", ""]
  const all = [...report.exchanges, ...(report.resume ? [report.resume] : [])]
  for (const e of all) {
    lines.push(`## Learner (${e.kind})`, "", e.learner, "")
    if (!e.tutor) continue
    const events = (e.tutor.events ?? []).map((ev) => `${ev.name}${ev.source === "parsed" ? " (parsed)" : ""}`).join(", ") || "none"
    lines.push(`## Tutor (${e.tutor.phase})`, "", e.tutor.text, "", `Events: ${events}`)
    if (e.check) lines.push(`Check: ${e.check.questions} question(s), ends with question: ${e.check.endsWithQuestion}${e.check.teaching.length ? `, placement flags: ${e.check.teaching.join("; ")}` : ""}`)
    lines.push("")
  }
  if (report.stopped) lines.push(`Stopped: ${report.stopped}`)
  writeFileSync(file, lines.join("\n"))
  return path.relative(process.cwd(), file)
}

for (const target of targets()) {
  for (const mode of modes) {
    const live = target.provider !== "scripted"
    const name = `${target.provider} ${target.model} (${mode})`
    const missingKey = live && !keyFor(target.provider as LiveProvider)
    describe.skipIf(missingKey)(missingKey ? `${name}: set ${KEY_ENV[target.provider as LiveProvider][0]}` : name, () => {
      it("follows the skill", { timeout: 15 * 60_000 }, async () => {
        const report = await runCourse(target, mode)
        const all = [...report.exchanges, ...(report.resume ? [report.resume] : [])]
        const checks = all.flatMap((e) => (e.check ? [e.check] : []))
        const s = summarize(checks)
        const file = writeTranscript(report, checks)
        const placementTurns = report.exchanges.filter((e) => e.tutor?.phase === "placement")
        const events = (e: Exchange) => e.tutor?.events ?? []
        const reveal = report.exchanges.find((e) => events(e).some((ev) => ev.name === "update_skill_map"))
        console.log(
          [
            `\n${name}`,
            `  tutor turns            ${s.tutorTurns}`,
            `  exactly one question   ${(s.oneQuestionRate * 100).toFixed(0)}%   (target 98%)`,
            `  ends on the question   ${(s.endsWithQuestionRate * 100).toFixed(0)}%`,
            `  placement teaching     ${s.placementTeaching}   (target 0)`,
            `  praise                 ${s.praise}`,
            `  map after              ${report.revealAfter ?? "never"} placement answers`,
            `  map source             ${reveal ? events(reveal).find((ev) => ev.name === "update_skill_map")!.source : "none"}`,
            `  resume                 ${report.resume ? `${report.resume.restoredMap ? "map restored" : "no map"}, ${report.resume.phase}` : "not run"}`,
            `  estimated cost         ${report.cost === undefined ? "no price on file" : `$${report.cost.toFixed(3)}`}`,
            `  transcript             ${file}`,
            report.stopped ? `  stopped                ${report.stopped}` : "",
          ]
            .filter(Boolean)
            .join("\n"),
        )

        expect.soft(report.stopped, "the run finished").toBeUndefined()
        expect.soft(report.revealAfter, "the map arrives after a 3 to 5 question placement").toBeGreaterThanOrEqual(2)
        expect.soft(s.oneQuestionRate, "tutor turns with exactly one question").toBeGreaterThanOrEqual(0.98)
        expect.soft(s.placementTeaching, "placement turns that teach").toBe(0)
        expect.soft(report.resume?.restoredMap, "resume restores the map").toBe(true)
        expect.soft(report.resume?.phase, "resume continues past placement").not.toBe("placement")
        if (mode === "adapter") {
          const withPhase = placementTurns.filter((e) => events(e).some((ev) => ev.name === "set_phase" && ev.source === "tool"))
          expect.soft(withPhase.length, "set_phase on every placement question").toBe(placementTurns.length)
          expect.soft(reveal && events(reveal).some((ev) => ev.name === "update_skill_map" && ev.source === "tool"), "the map arrives as a tool call").toBe(true)
          expect.soft(report.exchanges.some((e) => events(e).some((ev) => ev.name === "save_state")), "save_state arrives").toBe(true)
        }
      })
    })
  }
}
