import { describe, expect, it } from "vitest"

import { diffMaps, parseMap, readableNames, renderAsciiMap } from "./mapParser"
import type { Course } from "./types"

const SKILL_EXAMPLE = `Topic: Linear algebra                          overall: ######.... 58%
-----------------------------------------------------------------
subskill A            [########..]  4/5  * independent
subskill B            [######....]  3/5  <- current focus
subskill C            [##........]  1/5
-----------------------------------------------------------------`

describe("parseMap", () => {
  it("reads the skill's own example format", () => {
    const r = parseMap(SKILL_EXAMPLE)
    expect(r?.topic).toBe("Linear algebra")
    expect(r?.map.overall).toBe(58)
    expect(r?.map.subskills).toEqual([
      { id: "subskill-a", name: "subskill A", level: 4 },
      { id: "subskill-b", name: "subskill B", level: 3 },
      { id: "subskill-c", name: "subskill C", level: 1 },
    ])
    expect(r?.map.focus).toBe("subskill-b")
  })

  it("reads block-character bars inside a fenced block among prose", () => {
    const text = `Here is where you stand:

\`\`\`
Topic: Bayes' rule        overall: ███░░░░░░░ 30%
---------------------------------------------
Conditional probability [██████░░░░]  3/5
Base rates              [██░░░░░░░░]  1/5  <- current focus
\`\`\`

Start there?`
    const r = parseMap(text)
    expect(r?.map.subskills.map((s) => s.level)).toEqual([3, 1])
    expect(r?.map.focus).toBe("base-rates")
    expect(r?.map.overall).toBe(30)
  })

  it("keeps ids stable by matching names against the previous map", () => {
    const prev = { subskills: [{ id: "cond", name: "Conditional probability", level: 3 }], focus: "cond", overall: 30 }
    const r = parseMap("Conditional probability [████████░░]  4/5\nBase rates [░░░░░░░░░░] 0/5", prev)
    expect(r?.map.subskills[0].id).toBe("cond")
    // No focus marker in the new map: keep the old focus.
    expect(r?.map.focus).toBe("cond")
  })

  it("returns null for text with no map", () => {
    expect(parseMap("What does `EXPLAIN` print for this query?")).toBeNull()
  })

  it("shows rows drawn by id as words, keeping a readable name it already has", () => {
    const prev = { subskills: [{ id: "btree-structure", name: "B-tree structure", level: 2 }], focus: null, overall: 30 }
    const r = parseMap("btree-structure   [████░░░░░░]  2/5\nscan-types        [██░░░░░░░░]  1/5  <- current focus", prev)
    expect(r?.map.subskills.map((s) => [s.id, s.name])).toEqual([
      ["btree-structure", "B-tree structure"],
      ["scan-types", "Scan types"],
    ])
  })

  it("round-trips its own rendering", () => {
    const map = { subskills: [{ id: "a", name: "Alpha", level: 2 }, { id: "b", name: "Beta", level: 5 }], focus: "a", overall: 70 }
    const r = parseMap(renderAsciiMap("Greek", map))
    expect(r?.topic).toBe("Greek")
    expect(r?.map.subskills.map((s) => [s.name, s.level])).toEqual([["Alpha", 2], ["Beta", 5]])
    expect(r?.map.focus).toBe("alpha")
  })
})

describe("diffMaps", () => {
  it("lists level moves both ways and ignores new subskills", () => {
    const a = { subskills: [{ id: "x", name: "X", level: 3 }, { id: "y", name: "Y", level: 1 }], focus: null, overall: 0 }
    const b = {
      subskills: [{ id: "x", name: "X", level: 2 }, { id: "y", name: "Y", level: 2 }, { id: "z", name: "Z", level: 4 }],
      focus: null,
      overall: 0,
    }
    expect(diffMaps(a, b)).toEqual([
      { subskillId: "x", name: "X", from: 3, to: 2 },
      { subskillId: "y", name: "Y", from: 1, to: 2 },
    ])
  })
})

describe("readableNames", () => {
  it("names a saved course's subskills and level changes in words, keeping real names", () => {
    const course = {
      id: "c",
      map: {
        subskills: [
          { id: "scan-types", name: "scan-types", level: 3 },
          { id: "btree", name: "B-tree structure", level: 2 },
        ],
        focus: "scan-types",
        overall: 40,
      },
      levelEvents: [
        { subskillId: "scan-types", name: "scan-types", from: 2, to: 3, at: 2 },
        { subskillId: "btree", name: "btree", from: 1, to: 2, at: 1 },
        { subskillId: "btree", name: "B-trees", from: 0, to: 1, at: 0 },
      ],
    } as unknown as Course
    const out = readableNames(course)
    expect(out.map?.subskills.map((s) => s.name)).toEqual(["Scan types", "B-tree structure"])
    expect(out.levelEvents.map((e) => e.name)).toEqual(["Scan types", "B-tree structure", "B-trees"])
  })
})
