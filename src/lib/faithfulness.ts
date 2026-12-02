import { splitBlocks, splitSentences, stripMaps } from "./display"
import type { Turn } from "./types"

// Heuristic checks for the PRD's faithfulness metrics: "tutor turns with
// exactly one question" and "turns that teach during placement". They flag
// turns for a person to read; they don't judge teaching quality.

const PROSE = new Set(["paragraph", "list", "heading", "quote"])

/** Prose sentences of a tutor message. Code, maths, tables and the ASCII map are left out. */
export function proseSentences(text: string): string[] {
  const out: string[] = []
  for (const b of stripMaps(splitBlocks(text))) {
    if (!PROSE.has(b.type)) continue
    const { sentences, rest } = splitSentences(b.text)
    for (const s of [...sentences, rest]) {
      const t = s.replace(/`[^`]*`/g, "code").replace(/\$[^$]*\$/g, "x").trim()
      if (t) out.push(t)
    }
  }
  return out
}

const isQuestion = (s: string) => /\?[\s"'”’)\]*_]*$/.test(s)

const VERDICT =
  /\b(correct|incorrect|exactly|that's right|you're right|not quite|that's wrong|wrong|spot on|close, but)\b/i
const EXPLAIN =
  /\b(the answer is|the reason is|because|in other words|actually|remember that|the key (?:idea|point|insight)|here's (?:how|why|what)|in fact|this means|which means|note that)\b/i
const PRAISE = /\b(great (?:job|answer|question|try|work)|well done|good job|excellent|awesome|nice work|fantastic|impressive|brilliant)\b/i

export interface TurnCheck {
  index: number
  phase: Turn["phase"]
  questions: number
  /** The message ends right after its question, as the skill asks. */
  endsWithQuestion: boolean
  /** Reasons this placement turn may teach or give feedback. Empty outside placement. */
  teaching: string[]
  praise: boolean
}

export function checkTurn(turn: Turn, firstOfCourse: boolean): TurnCheck {
  const sentences = proseSentences(turn.text)
  const questions = sentences.filter(isQuestion)
  const rest = sentences.filter((s) => !isQuestion(s))
  const teaching: string[] = []
  if (turn.phase === "placement") {
    // Models often write typographic apostrophes: "You’re right" is a verdict too.
    const restText = rest.join(" ").replace(/[‘’]/g, "'")
    const verdict = restText.match(VERDICT)
    if (verdict) teaching.push(`verdict: "${verdict[0]}"`)
    const explain = restText.match(EXPLAIN)
    if (explain) teaching.push(`explains: "${explain[0]}"`)
    // The first message introduces the diagnostic and may list subskills.
    const words = restText.split(/\s+/).filter(Boolean).length
    if (words > (firstOfCourse ? 120 : 60)) teaching.push(`${words} words besides the question`)
  }
  return {
    index: turn.index,
    phase: turn.phase,
    questions: questions.length,
    endsWithQuestion: sentences.length > 0 && isQuestion(sentences[sentences.length - 1]),
    teaching,
    praise: PRAISE.test(turn.text),
  }
}

export interface FaithfulnessSummary {
  tutorTurns: number
  /** Share of tutor turns (the closing turn aside) with exactly one question. Target 98%. */
  oneQuestionRate: number
  endsWithQuestionRate: number
  /** Placement turns flagged as teaching. Target 0. */
  placementTeaching: number
  praise: number
}

export function summarize(checks: TurnCheck[]): FaithfulnessSummary {
  const asking = checks.filter((c) => c.phase !== "complete")
  const rate = (n: number) => (asking.length ? n / asking.length : 1)
  return {
    tutorTurns: checks.length,
    oneQuestionRate: rate(asking.filter((c) => c.questions === 1).length),
    endsWithQuestionRate: rate(asking.filter((c) => c.endsWithQuestion).length),
    placementTeaching: checks.filter((c) => c.teaching.length > 0).length,
    praise: checks.filter((c) => c.praise).length,
  }
}
