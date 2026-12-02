import { APICallError, type LanguageModelV4, type LanguageModelV4StreamPart } from "@ai-sdk/provider"

import { parseMap, renderAsciiMap } from "./mapParser"
import type { Course, Subskill, ToolEvent, Turn } from "./types"

/**
 * The scripted demo. It plays a pre-written Postgres course so every screen can
 * be tried without an API key. It does not read the learner's answers: it moves
 * one step per answer, and the UI says so on every screen it appears on.
 */

export const DEMO_TOPIC = "How Postgres uses indexes"
export const DEMO_MODEL = "scripted-demo"

/** One-shot failures for trying the error states: set sessionStorage "elenchus:fault" before sending. */
export type Fault = "rate-limit" | "mid-turn" | "model-error"
export const FAULT_KEY = "elenchus:fault"

export function takeFault(): Fault | undefined {
  try {
    const f = sessionStorage.getItem(FAULT_KEY)
    sessionStorage.removeItem(FAULT_KEY)
    return f === "rate-limit" || f === "mid-turn" || f === "model-error" ? f : undefined
  } catch {
    return undefined
  }
}

const SUBSKILLS: Subskill[] = [
  { id: "btree", name: "B-tree lookups", level: 3 },
  { id: "planner", name: "Planner choices", level: 2 },
  { id: "composite", name: "Composite indexes", level: 1 },
  { id: "index-only", name: "Index-only scans", level: 0 },
  { id: "partial", name: "Partial indexes", level: 1 },
  { id: "explain", name: "Reading EXPLAIN", level: 2 },
]

function asciiMap(subskills: Subskill[], focus: string | null, topic = DEMO_TOPIC): string {
  return ["```", renderAsciiMap(topic, { subskills, focus, overall: overallOf(subskills) }), "```"].join("\n")
}

function overallOf(subskills: Subskill[]) {
  return Math.round((subskills.reduce((n, s) => n + s.level, 0) / (subskills.length * 5)) * 100)
}

function withLevels(levels: Partial<Record<string, number>>): Subskill[] {
  return SUBSKILLS.map((s) => ({ ...s, level: levels[s.id] ?? s.level }))
}

function mapEvent(subskills: Subskill[], focus: string | null): ToolEvent {
  return { name: "update_skill_map", input: { topic: DEMO_TOPIC, subskills, focus, overall: overallOf(subskills) } }
}

function saveEvent(subskills: Subskill[], focus: string | null, notes: string): ToolEvent {
  const lines = subskills.map((s) => `${s.name}: ${s.level}/5${s.id === focus ? " (focus)" : ""}`)
  return {
    name: "save_state",
    input: { block: [`Topic: ${DEMO_TOPIC}`, "Target: 4/5", ...lines, `Notes: ${notes}`].join("\n") },
  }
}

const placement = (n: number): ToolEvent => ({ name: "set_phase", input: { phase: "placement", question_number: n, question_count: 4 } })
const final = (n: number): ToolEvent => ({ name: "set_phase", input: { phase: "final", question_number: n, question_count: 3 } })

interface Step {
  text: string
  events: ToolEvent[]
}

// Levels as the course moves along, for maps and save blocks.
const AFTER_REVEAL = withLevels({})
const AFTER_T2 = withLevels({ composite: 2 })
const AFTER_T4 = withLevels({ composite: 3 })
const AFTER_T5 = withLevels({ composite: 3, btree: 2 })
const AFTER_T7 = withLevels({ composite: 4, btree: 2 })
const AFTER_T8 = withLevels({ composite: 4, btree: 2, "index-only": 1 })
const atTarget = (target: number) => SUBSKILLS.map((s) => ({ ...s, level: target }))
const finalMap = (target: number) =>
  target === 5 ? atTarget(5) : withLevels({ btree: 4, planner: 4, composite: 5, "index-only": 4, partial: 4, explain: 4 })

const STEPS: Step[] = [
  {
    text: `I'll start with a few questions, one at a time, to see what you already know. "Not sure" is a useful answer too.

A table \`users\` has a primary key on \`id\` and a million rows. When you run \`SELECT * FROM users WHERE id = 42;\`, how does Postgres find that row, and roughly how many pages does it read to get there?`,
    events: [placement(1)],
  },
  {
    text: `An \`orders\` table has one index, on \`(customer_id, created_at)\`. Which of these queries can use it to find their rows, and why?

\`\`\`sql
-- A
SELECT * FROM orders WHERE customer_id = 7;

-- B
SELECT * FROM orders WHERE created_at > now() - interval '1 day';

-- C
SELECT * FROM orders WHERE customer_id = 7
ORDER BY created_at DESC LIMIT 10;
\`\`\``,
    events: [placement(2)],
  },
  {
    text: "You run `EXPLAIN` on a slow query, then `EXPLAIN ANALYZE` on the same query. What does the second tell you that the first can't, and what is the risk of running it on an `UPDATE`?",
    events: [placement(3)],
  },
  {
    text: "What is an index-only scan, and why might Postgres still read the table itself during one?",
    events: [placement(4)],
  },
  {
    text: `That's the diagnostic. Here is where you stand:

${asciiMap(AFTER_REVEAL, "composite")}

I suggest starting with composite indexes: column order decides which queries an index can serve, and index-only scans and partial indexes build on that. Start there, or pick another?`,
    events: [
      { name: "set_phase", input: { phase: "teaching" } },
      mapEvent(AFTER_REVEAL, "composite"),
      saveEvent(AFTER_REVEAL, "composite", "Placement done. Unsure whether query B can use (customer_id, created_at)."),
    ],
  },
  {
    text: `Picture the index on \`(customer_id, created_at)\` as a phone book sorted by surname, then by first name within each surname.

Query B wants every order from the last day, whoever the customer. In the phone book, where would you look for everyone whose first name is Ana?`,
    events: [],
  },
  {
    text: `The Anas are spread across every surname, so the sort order can't take you to them. That is query B against this index.

Now query C: \`WHERE customer_id = 7 ORDER BY created_at DESC LIMIT 10\`. Why can Postgres return those ten rows without sorting anything?`,
    events: [
      { name: "level_change", input: { subskill_id: "composite", from: 1, to: 2, evidence: "explained why the second column can't be searched on its own" } },
      mapEvent(AFTER_T2, "composite"),
      saveEvent(AFTER_T2, "composite", "Composite: has the leftmost-prefix idea. Next: sort order from the index."),
    ],
  },
  {
    text: "Suppose that instead of one index on `(customer_id, created_at)` you had two: one on `customer_id` and one on `created_at`. Could query C still skip the sort, and why?",
    events: [
      {
        name: "note_misconception",
        input: { subskill_id: "composite", text: "Treats a composite index as if it were separate single-column indexes on each column." },
      },
    ],
  },
  {
    text: "A different question. The `users` table has a B-tree on `email`. Why does `WHERE lower(email) = 'ana@example.com'` read the whole table instead of using that index?",
    events: [
      { name: "level_change", input: { subskill_id: "composite", from: 2, to: 3, evidence: "predicted that two single-column indexes can't give the sort for free" } },
      mapEvent(AFTER_T4, "composite"),
      saveEvent(AFTER_T4, "composite", "Composite at 3. Misconception: composite = separate indexes. Review B-tree next."),
      { name: "set_phase", input: { phase: "review" } },
    ],
  },
  {
    text: "The index stores `email` exactly as written. What would the index have to store for `lower(email) = '…'` to find its row by walking the tree?",
    events: [
      { name: "level_change", input: { subskill_id: "btree", from: 3, to: 2, evidence: "missed an unannounced review on what the tree stores" } },
      { name: "set_phase", input: { phase: "teaching" } },
      mapEvent(AFTER_T5, "composite"),
      saveEvent(AFTER_T5, "composite", "B-tree dropped to 2 on review (expression vs stored value). Composite at 3."),
    ],
  },
  {
    text: "Back to composite indexes, with nothing to look at this time. You add an index on `(status, created_at)` to `orders`. Write one query this index serves well and one it can't help, and say why for each.",
    events: [],
  },
  {
    text: `Composite indexes are at your target. Next on the map: index-only scans.

Postgres keeps a visibility map for every table. What do you think it records, and why would an index scan care?`,
    events: [
      { name: "level_change", input: { subskill_id: "composite", from: 3, to: 4, evidence: "recalled column order without a prompt" } },
      mapEvent(AFTER_T7, "index-only"),
      saveEvent(AFTER_T7, "index-only", "Composite at target (4). Starting index-only scans. B-tree at 2 needs a revisit."),
    ],
  },
  {
    text: "An index on `(customer_id) INCLUDE (total)` exists. Which of these needs the table, and which can be answered from the index alone: `SELECT total FROM orders WHERE customer_id = 7` or `SELECT total, status FROM orders WHERE customer_id = 7`?",
    events: [
      { name: "level_change", input: { subskill_id: "index-only", from: 0, to: 1, evidence: "described what the visibility map records" } },
      mapEvent(AFTER_T8, "index-only"),
      saveEvent(AFTER_T8, "index-only", "Index-only at 1. Covered: visibility map. Next: INCLUDE columns."),
    ],
  },
  {
    text: "A table gets thousands of updates a minute and autovacuum falls behind. What happens to its index-only scans, and why?",
    events: [],
  },
]

/** The scripted course loops here once it runs out of steps. */
const LOOP = [
  "Run `EXPLAIN (ANALYZE, BUFFERS)` on an index-only scan. Which number tells you how often Postgres had to visit the table anyway?",
  "You could add `status` to the index with `INCLUDE`, or add it as a second key column. When does the difference matter?",
]

const finalSteps = (target: number): Step[] => [
  {
    text: `(Scripted demo: every subskill is set to the target here so the final assessment can start. In a real course the levels are earned.)

${asciiMap(atTarget(target), null)}

Every subskill is at your target, so here is the final assessment: mixed questions with no hints, shortened to three for the demo.

A query filters on \`customer_id = 7 AND status = 'open'\` and sorts by \`created_at\`. Which index would you create, with columns in which order, and why?`,
    events: [mapEvent(atTarget(target), null), final(1), saveEvent(atTarget(target), null, "All subskills at target. Final assessment started.")],
  },
  {
    text: "The planner picks a sequential scan even though a matching index exists. Give two different reasons it might be right to.",
    events: [final(2)],
  },
  {
    text: `Last question. Here is a plan from a slow report:

\`\`\`text
Index Scan using orders_created_at_idx on orders  (cost=0.43..91204.12 rows=48211 width=64)
  Index Cond: (created_at > (now() - '30 days'::interval))
  Filter: (status = 'refunded'::text)
  Rows Removed by Filter: 47960
\`\`\`

Explain what is slow about it, and design an index that fixes it. Say which kind of index you chose and why.`,
    events: [final(3)],
  },
  {
    text: `You passed the final assessment.

${asciiMap(finalMap(target), null)}

Your weakest areas:

- **B-tree lookups.** You recovered after the review, but expression lookups (\`lower(email)\`) are the place to revisit first.
- **Partial indexes.** You reached the target late; check when the planner can prove a query matches the index predicate.
- **Composite indexes.** Earlier you treated a composite index as two separate ones. That is fixed, but watch for it when an index has three or more columns.`,
    events: [
      { name: "set_phase", input: { phase: "complete" } },
      mapEvent(finalMap(target), null),
      saveEvent(finalMap(target), null, "Course complete. Weakest: B-tree expression lookups, partial index predicates."),
    ],
  },
]

/** After resuming from a pasted block, the demo can't know the topic, so it asks topic-free questions. */
const GENERIC = [
  "(Scripted demo.) What is one case where the answer you just gave would fail?",
  "(Scripted demo.) Explain the same idea to someone who has never met it, in three sentences.",
]

const HARDER: Step = {
  text: "Harder, then. An index on `(a, b, c)` exists and a query filters on `a = 1 AND c = 3`. Which part of the index does Postgres use, how does it treat the condition on `c`, and when would a separate index on `(a, c)` be worth its cost?",
  events: [],
}

const EASIER: Step = {
  text: "Easier, then. An index on `(customer_id, created_at)` is sorted by `customer_id` first. If you want every order for customer 7, does the index help? Yes or no, and one sentence why.",
  events: [],
}

const JUST_TELL_ME: Step = {
  text: `Here it is directly.

A composite index is sorted by its first column, then by the second within each value of the first, and so on. Postgres can walk it efficiently only for conditions on a leading run of columns:

\`\`\`sql
CREATE INDEX orders_customer_created ON orders (customer_id, created_at);

-- Uses the index: equality on the first column, range on the second.
SELECT * FROM orders
WHERE customer_id = 7
  AND created_at > now() - interval '30 days';

-- Uses the index and skips the sort: the rows for one customer
-- are already in created_at order inside the index.
SELECT * FROM orders WHERE customer_id = 7
ORDER BY created_at DESC LIMIT 10;

-- Can't jump to its rows: created_at isn't the leading column.
SELECT * FROM orders WHERE created_at > now() - interval '1 day';
\`\`\`

For the last query Postgres would have to read the whole index. Postgres 18's skip scan narrows that gap only when \`customer_id\` has few distinct values, which is rarely true of customers.

\`EXPLAIN\` shows the difference. The first query's conditions both land in \`Index Cond\`; the last query gets a sequential scan instead:

\`\`\`text
Index Scan using orders_customer_created on orders  (cost=0.43..8.46 rows=3 width=64)
  Index Cond: ((customer_id = 7) AND (created_at > (now() - '30 days'::interval)))

Seq Scan on orders  (cost=0.00..25483.00 rows=4112 width=64)
  Filter: (created_at > (now() - '1 day'::interval))
\`\`\`

Same idea from another angle: an index on \`(country, city)\` exists. Which of \`WHERE city = 'Lyon'\` and \`WHERE country = 'FR' AND city = 'Lyon'\` can use it to go straight to its rows?`,
  events: [],
}

export interface ScriptReply extends Step {
  nextStep: number
}

/**
 * The scripted reply to the learner's latest turn. Like a faithful tutor, it
 * draws the ASCII map whenever the map changes, so the demo also works with
 * tools off (Settings), where the app reads the map from the text.
 */
export function scriptReply(course: Course, turns: Turn[]): ScriptReply {
  const r = pickReply(course, turns)
  return { ...withMapText(r, course.topic), nextStep: r.nextStep }
}

function withMapText(step: Step, topic: string): Step {
  const ev = step.events.find((e) => e.name === "update_skill_map")
  if (!ev || ev.name !== "update_skill_map" || parseMap(step.text)) return step
  const paras = step.text.split("\n\n")
  // Before the closing question, so the message still ends on it.
  paras.splice(Math.max(0, paras.length - 1), 0, asciiMap(ev.input.subskills, ev.input.focus, ev.input.topic ?? topic))
  return { ...step, text: paras.join("\n\n") }
}

function pickReply(course: Course, turns: Turn[]): ScriptReply {
  const step = course.scriptStep ?? 0
  const last = [...turns].reverse().find((t) => t.role === "user")
  const kind = last?.kind ?? "answer"

  if (kind === "harder") return { ...HARDER, nextStep: step }
  if (kind === "easier") return { ...EASIER, nextStep: step }
  if (kind === "just-tell-me") return { ...JUST_TELL_ME, nextStep: step }
  if (kind === "skip-final") return { ...finalSteps(course.target)[0], nextStep: 101 }
  if (kind === "resume" && last) return { ...resumeReply(last.text), nextStep: 200 }

  if (step >= 200) return { text: GENERIC[(step - 200) % GENERIC.length], events: [], nextStep: step + 1 }
  if (step >= 100) {
    const steps = finalSteps(course.target)
    return { ...steps[Math.min(step - 100, steps.length - 1)], nextStep: step + 1 }
  }
  if (step < STEPS.length) {
    const s = STEPS[step]
    if (step === 5 && last && !/composite/i.test(last.text)) {
      return {
        text: `(Scripted demo: this script only teaches composite indexes, so it starts there. A real tutor starts where you choose.)\n\n${s.text}`,
        events: [{ name: "update_skill_map", input: { topic: DEMO_TOPIC, subskills: AFTER_REVEAL, focus: "composite", overall: overallOf(AFTER_REVEAL) } }],
        nextStep: step + 1,
      }
    }
    return { ...s, nextStep: step + 1 }
  }
  const loop = LOOP[(step - STEPS.length) % LOOP.length]
  return { text: loop, events: [], nextStep: step + 1 }
}

function resumeReply(text: string): Step {
  const block = text.replace(/^resume from:\s*/i, "")
  const parsed = parseMap(block)
  const subskills = parsed?.map.subskills ?? linesAsSubskills(block)
  if (subskills.length === 0) {
    return {
      text: "(Scripted demo.) I couldn't find a skill map in that block. Paste the whole block the tutor gave you, from the topic line to the end.",
      events: [],
    }
  }
  const focus = parsed?.map.focus ?? subskills.reduce((a, b) => (b.level < a.level ? b : a)).id
  const name = subskills.find((s) => s.id === focus)?.name ?? subskills[0].name
  return {
    text: `(Scripted demo: the map comes from your block, but the questions are generic.)

Picking up where you left off, with ${name}. Before we go on, what was the last idea you worked on there, and where did it stop making sense?`,
    events: [
      { name: "set_phase", input: { phase: "teaching" } },
      { name: "update_skill_map", input: { topic: parsed?.topic, subskills, focus, overall: parsed?.map.overall ?? overallOf(subskills) } },
    ],
  }
}

/** Save blocks often list "Name: 3/5" instead of drawing bars. */
function linesAsSubskills(block: string): Subskill[] {
  const out: Subskill[] = []
  for (const line of block.split("\n")) {
    const m = /^\s*[-*]?\s*([^:\n]{2,60}?)\s*[:\-–]\s*(\d)\s*\/\s*5/.exec(line)
    if (m && !/^(target|overall)$/i.test(m[1].trim())) {
      const name = m[1].trim()
      out.push({ id: name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""), name, level: Number(m[2]) })
    }
  }
  return out
}

function sleep(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason ?? new DOMException("Aborted", "AbortError"))
    const t = setTimeout(resolve, ms)
    signal?.addEventListener("abort", () => {
      clearTimeout(t)
      reject(signal.reason ?? new DOMException("Aborted", "AbortError"))
    }, { once: true })
  })
}

/** Split text into small chunks that look like model tokens: a word and its trailing space. */
function chunks(text: string): string[] {
  return text.match(/\S+\s*|\s+/g) ?? []
}

/**
 * Where a mid-turn fault breaks the stream: 40% into the text after the last
 * drawn map, so the broken reply leaves words to read, as a live model's
 * usually would. In the demo only maps use a bare ``` fence.
 */
function faultCut(parts: string[], text: string): number {
  let from = 0
  let pos = 0
  let fence: string | undefined
  for (const line of text.split("\n")) {
    if (line.startsWith("```")) {
      if (fence === undefined) fence = line.slice(3).trim()
      else {
        if (!fence) from = pos + line.length
        fence = undefined
      }
    }
    pos += line.length + 1
  }
  const at = from + Math.floor((text.length - from) * 0.4)
  let n = 0
  for (let i = 0; i < parts.length; i++) {
    n += parts[i].length
    if (n > at) return Math.min(i + 1, parts.length - 1)
  }
  return Math.max(0, parts.length - 1)
}

export interface ScriptedOptions {
  fault?: Fault
  /** Milliseconds per chunk. 0 streams instantly (tests). */
  pace?: number
  /** Delay before the first token. */
  firstTokenMs?: number
  /** Off: no tool calls, so the app has to read the ASCII map itself, like a model without tool use. */
  tools?: boolean
}

const estimateTokens = (s: string) => Math.ceil(s.length / 4)

/** A LanguageModelV4 that streams one scripted reply, with its tool calls after the text. */
export function createScriptedModel(reply: Step, opts: ScriptedOptions = {}): LanguageModelV4 {
  const pace = opts.pace ?? 22
  const firstTokenMs = opts.firstTokenMs ?? (pace ? 700 : 0)
  return {
    specificationVersion: "v4",
    provider: "elenchus.scripted",
    modelId: DEMO_MODEL,
    supportedUrls: {},
    async doGenerate() {
      throw new Error("The scripted demo only streams.")
    },
    async doStream(options) {
      const promptChars = JSON.stringify(options.prompt).length
      if (opts.fault === "rate-limit") {
        await sleep(firstTokenMs, options.abortSignal)
        throw new APICallError({
          message: "Rate limit reached (scripted demo)",
          url: "scripted://demo",
          requestBodyValues: {},
          statusCode: 429,
          responseHeaders: { "retry-after": "20" },
          isRetryable: false,
        })
      }
      if (opts.fault === "model-error") {
        await sleep(firstTokenMs, options.abortSignal)
        throw new APICallError({
          message: "Internal server error (scripted demo)",
          url: "scripted://demo",
          requestBodyValues: {},
          statusCode: 500,
          isRetryable: false,
        })
      }
      // Tool calls go out only on the first step. After their results come
      // back, the SDK may ask again, and a second step must be empty.
      const firstStep = !options.prompt.some((m) => m.role === "tool")
      const parts = chunks(firstStep ? reply.text : "")
      const cut = opts.fault === "mid-turn" ? faultCut(parts, firstStep ? reply.text : "") : parts.length
      const signal = options.abortSignal
      const stream = new ReadableStream<LanguageModelV4StreamPart>({
        async start(controller) {
          try {
            controller.enqueue({ type: "stream-start", warnings: [] })
            await sleep(firstTokenMs, signal)
            if (parts.length) controller.enqueue({ type: "text-start", id: "t0" })
            for (let i = 0; i < Math.min(cut, parts.length); i++) {
              controller.enqueue({ type: "text-delta", id: "t0", delta: parts[i] })
              if (pace) await sleep(pace, signal)
            }
            if (cut < parts.length) {
              controller.enqueue({
                type: "error",
                error: new APICallError({
                  message: "Overloaded (scripted demo)",
                  url: "scripted://demo",
                  requestBodyValues: {},
                  statusCode: 529,
                  isRetryable: false,
                }),
              })
              controller.close()
              return
            }
            if (parts.length) controller.enqueue({ type: "text-end", id: "t0" })
            const calls = firstStep && opts.tools !== false ? reply.events : []
            calls.forEach((e, i) => {
              controller.enqueue({ type: "tool-call", toolCallId: `call_${i}`, toolName: e.name, input: JSON.stringify(e.input) })
            })
            const output = estimateTokens(reply.text) + calls.length * 40
            controller.enqueue({
              type: "finish",
              usage: {
                inputTokens: { total: Math.ceil(promptChars / 4), noCache: Math.ceil(promptChars / 4), cacheRead: 0, cacheWrite: 0 },
                outputTokens: { total: firstStep ? output : 0, text: firstStep ? output : 0, reasoning: 0 },
              },
              finishReason: { unified: calls.length ? "tool-calls" : "stop", raw: calls.length ? "tool_use" : "end_turn" },
            })
            controller.close()
          } catch (e) {
            controller.error(e)
          }
        },
      })
      return { stream }
    },
  }
}
