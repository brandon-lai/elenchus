import { describe, expect, it } from "vitest"

import { checkTurn } from "./faithfulness"
import type { Turn } from "./types"

const turn = (text: string, phase: Turn["phase"] = "teaching"): Turn => ({
  id: "t",
  courseId: "c",
  index: 1,
  role: "assistant",
  text,
  phase,
  at: 0,
})

describe("checkTurn", () => {
  it("counts one question, ignoring code, maths and the map", () => {
    const text =
      "Here is a query.\n\n```sql\nSELECT * FROM t WHERE a = ?;\n```\n\nTopic: X   overall: ##........ 20%\nAlpha [####......] 2/5\n\nWhat does $P(A?)$ mean here, and does `?` matter?"
    expect(checkTurn(turn(text), false)).toMatchObject({ questions: 1, endsWithQuestion: true })
  })

  it("catches two questions and a hint after the question", () => {
    const c = checkTurn(turn("What is an index? Why would a planner skip it? Think about row counts."), false)
    expect(c.questions).toBe(2)
    expect(c.endsWithQuestion).toBe(false)
  })

  it("flags feedback and explanation during placement only", () => {
    const text = "Not quite. The planner skips it because most rows match. What does a sequential scan read?"
    expect(checkTurn(turn(text, "placement"), false).teaching).toEqual(['verdict: "Not quite"', 'explains: "because"'])
    expect(checkTurn(turn(text, "teaching"), false).teaching).toEqual([])
    expect(checkTurn(turn("Got it. Next one: what does a sequential scan read?", "placement"), false).teaching).toEqual([])
  })

  it("reads a verdict written with a typographic apostrophe", () => {
    const text = "You’re right that it fetches the rows. What would a composite index change?"
    expect(checkTurn(turn(text, "placement"), false).teaching).toEqual([`verdict: "You're right"`])
  })
})
