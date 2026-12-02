import { mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"

import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { firstMessage, pickStartMessage, SKILL } from "@/lib/adapter"
import { createCourse, db, saveSettings, turnsOf } from "@/lib/db"
import { saveBlockFor } from "@/lib/exportCourse"
import { checkTurn, summarize, type TurnCheck } from "@/lib/faithfulness"
import { DESKTOP } from "@/lib/platform"
import { DEFAULT_SETTINGS, estimateCost, setKey, type LiveProvider } from "@/lib/providers"
import { resumeMessage } from "@/lib/prompt"
import { configureRunner, retryTurn, sendTurn, turnError } from "@/lib/runner"
import { DEMO_MODEL } from "@/lib/scripted"
import { TOOL_NAMES } from "@/lib/toolSchemas"
import type { Course, ProviderId, Turn, TurnKind } from "@/lib/types"

import type { SessionInspection } from "../desktop/src/tutor"
import { startCopilot, type CopilotHarness } from "./copilot"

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
 *   EVAL_TARGETS=copilot:claude-haiku-5.5 npm run eval
 *                                                 the Mac app's own Copilot path (eval/copilot.ts),
 *                                                 billed to the account `gh` is signed in to
 *   EVAL_MAX_PROMPTS=14                           stop a Copilot target after this many prompts;
 *                                                 0 builds and measures the session only (free)
 *   EVAL_MAX_CREDITS=3                            stop a Copilot target once its turns have
 *                                                 reported this many AI Credits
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
    const list = spec.split(",").map((t): Target => {
      const [provider, model] = t.trim().split(":") as [ProviderId, string | undefined]
      if (provider === "scripted") return { provider, model: DEMO_MODEL }
      if (provider === "copilot") {
        if (!model) throw new Error("Name the Copilot model, as in EVAL_TARGETS=copilot:claude-haiku-5.5")
        return { provider, model }
      }
      return { provider, model: model ?? DEFAULT_SETTINGS.models[provider] }
    })
    if (list.some((t) => t.provider === "copilot")) {
      // In the Mac app's build every live course runs on Copilot, whatever its provider.
      if (list.some((t) => t.provider !== "copilot" && t.provider !== "scripted"))
        throw new Error("Run copilot: targets on their own, without anthropic:, openai: or google: ones.")
      if (!DESKTOP) throw new Error("copilot: targets need the desktop mode that `npm run eval` sets.")
    }
    return list
  }
  const live = (Object.keys(KEY_ENV) as LiveProvider[]).filter(keyFor)
  return [{ provider: "scripted", model: DEMO_MODEL }, ...live.map((p) => ({ provider: p, model: DEFAULT_SETTINGS.models[p] }))]
}

const TARGETS = targets()

const modes = process.env.EVAL_MODE === "both" ? ["adapter", "raw"] : [process.env.EVAL_MODE === "raw" ? "raw" : "adapter"]
const BUDGET = Number(process.env.EVAL_BUDGET_USD ?? 0.5)
/** Per Copilot target: prompts it may send (a full course takes 8 to 14), and AI Credits it may spend. */
const MAX_PROMPTS = Number(process.env.EVAL_MAX_PROMPTS ?? 14)
const MAX_CREDITS = Number(process.env.EVAL_MAX_CREDITS ?? 3)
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
  /** Every course the run used: the course itself and the one it resumes into. */
  courses: string[]
  exchanges: Exchange[]
  resume?: Exchange & { restoredMap: boolean; phase: Course["phase"] }
  revealAfter?: number
  cost?: number
  /** Copilot only: AI Credits its usage events reported, and prompts sent. */
  credits?: number
  prompts?: number
  promptsAtStart: number
  /** Copilot only: the session, measured before any prompt. */
  session?: SessionInspection
  stopped?: string
}

let copilot: CopilotHarness | undefined
const copilotLog: string[] = []

async function tally(report: RunReport) {
  let usd = 0
  let priced = true
  let credits = 0
  for (const id of report.courses) {
    for (const [model, u] of Object.entries((await db.courses.get(id))?.usage ?? {})) {
      credits += u.credits ?? 0
      const c = estimateCost(model, u)
      if (c === undefined) priced = false
      else usd += c
    }
  }
  report.cost = priced ? usd : undefined
  report.credits = credits || undefined
}

/** Why a Copilot target may not send another prompt, checked before each one. */
function capped(report: RunReport): string | undefined {
  if (!copilot) return undefined
  const sent = copilot.tutor.promptsSent - report.promptsAtStart
  if (sent >= MAX_PROMPTS) return `prompt cap: ${sent} prompts sent (EVAL_MAX_PROMPTS=${MAX_PROMPTS})`
  if ((report.credits ?? 0) >= MAX_CREDITS) return `credit cap: ${report.credits!.toFixed(3)} AI Credits (EVAL_MAX_CREDITS=${MAX_CREDITS})`
}

async function say(courseId: string, kind: TurnKind, text: string, report: RunReport, exchanges: Exchange[]) {
  const cap = capped(report)
  if (cap) {
    report.stopped ??= cap
    return (await db.courses.get(courseId))!
  }
  let r = await sendTurn(courseId, text, kind)
  const err = turnError(courseId)
  if (!r.ok && err?.kind === "rate-limit" && (err.retryAfter ?? 60) <= 60) {
    await tally(report)
    const cap = capped(report)
    if (cap) {
      report.stopped ??= cap
      return (await db.courses.get(courseId))!
    }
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
  await tally(report)
  if (report.cost !== undefined && report.cost > BUDGET) report.stopped ??= `budget: estimated $${report.cost.toFixed(3)}`
  return (await db.courses.get(courseId))!
}

async function runCourse(target: Target, mode: string): Promise<RunReport> {
  const report: RunReport = { target, mode, courses: [], exchanges: [], promptsAtStart: copilot?.tutor.promptsSent ?? 0 }
  const live = target.provider !== "scripted"
  const byKey = live && target.provider !== "copilot"
  if (byKey) setKey(target.provider as LiveProvider, keyFor(target.provider as LiveProvider) ?? "")
  await saveSettings({
    provider: byKey ? (target.provider as LiveProvider) : DEFAULT_SETTINGS.provider,
    models: byKey ? { ...DEFAULT_SETTINGS.models, [target.provider]: target.model } : DEFAULT_SETTINGS.models,
    copilotModel: target.provider === "copilot" ? target.model : DEFAULT_SETTINGS.copilotModel,
    tools: mode === "adapter",
  })
  configureRunner({ pace: 0, systemPrompt: mode === "raw" ? SKILL : undefined })

  const course = await createCourse({ topic: TOPIC, target: 4, provider: target.provider, model: target.model, scripted: !live })
  report.courses.push(course.id)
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
    report.courses.push(resumed.id)
    const ex: Exchange[] = []
    const r = await say(resumed.id, "resume", resumeMessage(saveBlockFor(c)), report, ex)
    if (ex[0]) report.resume = { ...ex[0], restoredMap: Boolean(r.map?.subskills.length), phase: r.phase }
  }
  if (copilot) report.prompts = copilot.tutor.promptsSent - report.promptsAtStart
  return report
}

/** Free: the session a Copilot turn runs in, built and measured without a prompt. */
async function checkCopilotSession(target: Target): Promise<SessionInspection> {
  const tutor = copilot!.tutor
  const auth = await tutor.authStatus(true)
  expect(auth.state, "signed in to GitHub (gh auth status)").toBe("signed-in")
  const list = await tutor.listModels(true)
  if ("error" in list) throw new Error(`Copilot's model list didn't load: ${list.error.kind}`)
  expect(list.models.map((m) => m.id), `the account offers ${target.model} with tool calls`).toContain(target.model)
  const s = await tutor.inspect(target.model)
  expect([...s.tools].sort(), "the session's tools are the tutor's five").toEqual([...TOOL_NAMES].sort())
  expect(s.customInstructions, "no custom instructions in the session").toBe(0)
  expect(s.mcpTools, "no MCP tools in the session").toBe(0)
  expect(s.systemPrompt, "the adapter and SKILL.md are the system prompt").toBeGreaterThan(1000)
  return s
}

function writeTranscript(report: RunReport, checks: TurnCheck[]) {
  const dir = path.resolve(import.meta.dirname, "results")
  mkdirSync(dir, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, "-")
  const file = path.join(dir, `${stamp}-${report.target.provider}-${report.target.model}-${report.mode}.md`)
  const lines = [`# ${report.target.provider} ${report.target.model} (${report.mode})`, "", "```json", JSON.stringify(summarize(checks), null, 2), "```", ""]
  if (report.session) {
    const s = report.session
    lines.push(
      `Session before the first prompt: system prompt ${s.systemPrompt} tokens, custom instructions ${s.customInstructions}, MCP tools ${s.mcpTools}, tool definitions ${s.toolDefinitions} tokens (${s.tools.join(", ")}).`,
      "",
    )
  }
  if (report.prompts !== undefined) lines.push(`Copilot: ${report.prompts} prompts, ${report.credits?.toFixed(3) ?? "no"} AI Credits reported.`, "")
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
  if (copilotLog.length) lines.push("", "## Runtime log", "", "```", ...copilotLog, "```")
  writeFileSync(file, lines.join("\n"))
  return path.relative(process.cwd(), file)
}

if (TARGETS.some((t) => t.provider === "copilot")) {
  beforeAll(() => {
    copilot = startCopilot((line) => {
      copilotLog.push(line)
      console.log(`  copilot: ${line}`)
    })
  })
  afterAll(async () => {
    await copilot?.close()
  })
}

for (const target of TARGETS) {
  for (const mode of modes) {
    const onCopilot = target.provider === "copilot"
    const byKey = target.provider !== "scripted" && !onCopilot
    const name = `${target.provider} ${target.model} (${mode})`
    const skip = byKey && !keyFor(target.provider as LiveProvider)
      ? `set ${KEY_ENV[target.provider as LiveProvider][0]}`
      : onCopilot && mode === "raw"
        ? "the Mac app always sends the adapter"
        : undefined
    describe.skipIf(!!skip)(skip ? `${name}: ${skip}` : name, () => {
      it("follows the skill", { timeout: 15 * 60_000 }, async () => {
        copilotLog.length = 0
        const session = onCopilot ? await checkCopilotSession(target) : undefined
        if (session) {
          console.log(
            `\n${name}: session holds a ${session.systemPrompt}-token system prompt, ${session.customInstructions} custom instructions, tools ${session.tools.join(", ")}`,
          )
          if (MAX_PROMPTS === 0) return
        }
        const report = await runCourse(target, mode)
        report.session = session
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
            report.prompts !== undefined
              ? `  copilot                ${report.prompts} prompts, ${report.credits?.toFixed(3) ?? "no"} AI Credits`
              : `  estimated cost         ${report.cost === undefined ? "no price on file" : `$${report.cost.toFixed(3)}`}`,
            `  transcript             ${file}`,
            report.stopped ? `  stopped                ${report.stopped}` : "",
          ]
            .filter(Boolean)
            .join("\n"),
        )

        if (onCopilot) {
          // Copilot falls back to the account's default when a model is missing, so make sure it didn't.
          const ran = new Set(all.flatMap((e) => (e.tutor?.model ? [e.tutor.model] : [])))
          expect([...ran], "every turn ran on the model under test").toEqual([target.model])
        }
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
