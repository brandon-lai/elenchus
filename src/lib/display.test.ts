import { describe, expect, it } from "vitest"

import { layoutTutorText, splitSentences } from "./display"
import { weakAreas } from "./format"
import type { Course, LevelEvent } from "./types"

const MAP = `\`\`\`
Topic: Indexes            overall: ███░░░░░░░ 30%
-------------------------------------------
B-tree lookups   [██████░░░░]  3/5
Composite        [██░░░░░░░░]  1/5  <- current focus
-------------------------------------------
\`\`\``

describe("layoutTutorText", () => {
  it("swaps the ASCII map for a map block and splits off the question", () => {
    const text = `That's the diagnostic. Here is where you stand:\n\n${MAP}\n\nI suggest composite indexes first. Start there, or pick another?`
    const { preamble, question, hasMap } = layoutTutorText(text)
    expect(hasMap).toBe(true)
    expect(preamble.map((b) => b.type)).toEqual(["paragraph", "map", "paragraph"])
    expect(preamble.at(-1)?.text).toBe("I suggest composite indexes first.")
    expect(question.map((b) => b.text)).toEqual(["Start there, or pick another?"])
  })

  it("finds bare and indented maps too", () => {
    const bare = "Progress:\n\nTopic: X   overall: ##........ 20%\nAlpha [####......] 2/5\nBeta  [..........] 0/5 <- current focus\n\nReady?"
    expect(layoutTutorText(bare).preamble.map((b) => b.type)).toEqual(["paragraph", "map"])
    const indented = "Map:\n\n    Alpha [####......] 2/5\n    Beta  [..........] 0/5\n\nReady?"
    expect(layoutTutorText(indented).hasMap).toBe(true)
  })

  it("keeps a code block that belongs to the question with the question", () => {
    const text = "Which of these can use the index?\n\n```sql\nSELECT 1;\n```"
    const { preamble, question } = layoutTutorText(text)
    expect(preamble).toEqual([])
    expect(question.map((b) => b.type)).toEqual(["paragraph", "code"])
  })

  it("ignores question marks inside inline code when finding the question", () => {
    const { question } = layoutTutorText("Run `SELECT ?` first. Now, what does it print?")
    expect(question[0].text).toBe("Now, what does it print?")
  })

  it("has no question when the message asks nothing", () => {
    expect(layoutTutorText("Course complete.").question).toEqual([])
  })

  it("starts the question at the tutor's Question: label, set-up included", () => {
    const apart = layoutTutorText("Right.\n\n**Question:** Suppose the rows are packed.\n\nHow does the scan change?")
    expect(apart.preamble.map((b) => b.text)).toEqual(["Right."])
    expect(apart.question.map((b) => b.text)).toEqual(["**Question:** Suppose the rows are packed.", "How does the scan change?"])
    const inline = layoutTutorText("Right. **Question 2 of 4:** Suppose the rows are packed. How does the scan change?")
    expect(inline.preamble.map((b) => b.text)).toEqual(["Right."])
    expect(inline.question.map((b) => b.text)).toEqual(["**Question 2 of 4:** Suppose the rows are packed. How does the scan change?"])
    expect(layoutTutorText("Quick check: rows are packed. Which scan wins?").question.map((b) => b.text)).toEqual(["Which scan wins?"])
  })
})

describe("streaming", () => {
  it("opens the question at its label before the question mark arrives", () => {
    const early = layoutTutorText("Right.\n\n**Question:** Suppose the rows are packed. How does the sc", true)
    expect(early.question.map((b) => b.text)).toEqual(["**Question:** Suppose the rows are packed. "])
    const later = layoutTutorText("Right.\n\n**Question:** Suppose the rows are packed. How does the scan change? ", true)
    expect(later.question[0].key).toBe(early.question[0].key)
  })

  it("shows only finished sentences of the paragraph being written", () => {
    const { preamble, question } = layoutTutorText("First sentence. Second sente", true)
    expect([...preamble, ...question].flatMap((b) => b.sentences ?? [])).toEqual(["First sentence. "])
  })

  it("holds back an unclosed code fence and a half-drawn map", () => {
    const code = layoutTutorText("Look at this.\n\n```sql\nSELECT *", true)
    expect(code.preamble.map((b) => b.type)).toEqual(["paragraph"])
    const map = layoutTutorText("Here you are.\n\nTopic: X   overall: ##........ 20%\nAlpha [####......] 2/5", true)
    expect(map.hasMap).toBe(false)
    expect(map.preamble.map((b) => b.text)).toEqual(["Here you are."])
  })

  it("keeps keys stable as a paragraph grows, so sentences don't re-animate", () => {
    const a = layoutTutorText("One. Two. Thr", true)
    const b = layoutTutorText("One. Two. Three is here. Fo", true)
    expect(a.preamble[0].key).toBe(b.preamble[0].key)
    expect(b.preamble[0].sentences?.slice(0, 2)).toEqual(a.preamble[0].sentences)
  })
})

describe("splitSentences", () => {
  it("doesn't split inside inline code or math", () => {
    const { sentences, rest } = splitSentences("Use `a.b. c` here. Then $x. y$ too. End")
    expect(sentences).toEqual(["Use `a.b. c` here. ", "Then $x. y$ too. "])
    expect(rest).toBe("End")
  })
})

describe("weakAreas", () => {
  const course = (levels: Record<string, number>, levelEvents: LevelEvent[] = []) =>
    ({
      target: 4,
      map: { subskills: Object.entries(levels).map(([id, level]) => ({ id, name: id, level })), focus: null, overall: 0 },
      levelEvents,
    }) as unknown as Course

  it("lists subskills below the target, then ones that reached it after slipping", () => {
    const slip = { subskillId: "b", name: "b", from: 3, to: 2, at: 1 }
    expect(weakAreas(course({ a: 3, b: 4, c: 5 }, [slip])).map((w) => `${w.name}: ${w.detail}`)).toEqual([
      "a: Finished at 3/5, below your 4/5 target.",
      "b: Dropped from 3 to 2 during the course, then reached 4/5.",
    ])
  })

  it("is empty when every subskill rose to the target without slipping", () => {
    expect(weakAreas(course({ a: 4, b: 5 }, [{ subskillId: "a", name: "a", from: 2, to: 4, at: 1 }]))).toEqual([])
  })
})
