import { afterEach, beforeAll, describe, expect, it, vi } from "vitest"

import { createCourse, db, saveSettings, turnsOf } from "./db"
import { layoutTutorText } from "./display"
import { DEMO_TOPIC, FAULT_KEY } from "./scripted"
import { applyEvents, retryTurn, sendTurn, configureRunner, turnError, isRunning, stopTurn } from "./runner"
import type { Course, Turn } from "./types"

// The runner against the scripted model: the real AI SDK stream loop, tool
// calls, and Dexie commits, with no network.

// Off by default. On, the scripted tutor calls its tools one per step with no
// text and writes only after the last, as GPT-6 Luna does when it reveals a map.
const stepwise = vi.hoisted(() => ({ on: false }))
vi.mock("./scripted", async (importOriginal) => {
  const real = await importOriginal<typeof import("./scripted")>()
  const createScriptedModel: typeof real.createScriptedModel = (reply, opts) => {
    const model = real.createScriptedModel(reply, opts)
    if (!stepwise.on) return model
    return {
      ...model,
      async doStream(options) {
        const done = options.prompt.filter((m) => m.role === "tool").length
        const step = done < reply.events.length ? { text: "", events: [reply.events[done]] } : { ...reply, events: [] }
        // The scripted model only speaks on a first step, so it doesn't see the tool results.
        const prompt = options.prompt.filter((m) => m.role !== "tool")
        return real.createScriptedModel(step, opts).doStream({ ...options, prompt })
      },
    }
  }
  return { ...real, createScriptedModel }
})

beforeAll(() => configureRunner({ pace: 0 }))
afterEach(async () => {
  await db.courses.clear()
  await db.turns.clear()
  await db.settings.clear()
  sessionStorage.clear()
})

async function demoCourse() {
  return createCourse({ topic: DEMO_TOPIC, target: 4, provider: "scripted", model: "scripted-demo", scripted: true })
}

async function course(id: string): Promise<Course> {
  return (await db.courses.get(id))!
}

async function answer(id: string, n: number) {
  for (let i = 0; i < n; i++) expect((await sendTurn(id, `answer ${i}`, "answer")).ok).toBe(true)
}

describe("runner with the scripted tutor", () => {
  it("runs placement one question at a time, then reveals the map", async () => {
    const c = await demoCourse()
    expect((await sendTurn(c.id, "Teach me how Postgres uses indexes. Target level: 4/5.", "start")).ok).toBe(true)
    let now = await course(c.id)
    expect(now.phase).toBe("placement")
    expect(now.progress).toEqual({ n: 1, of: 4 })
    expect(now.map).toBeUndefined()

    await answer(c.id, 3)
    now = await course(c.id)
    expect(now.progress).toEqual({ n: 4, of: 4 })

    await answer(c.id, 1)
    now = await course(c.id)
    expect(now.phase).toBe("teaching")
    expect(now.revealPending).toBe(true)
    expect(now.map?.subskills).toHaveLength(6)
    expect(now.map?.focus).toBe("composite")
    expect(now.saveBlock).toContain("Topic: How Postgres uses indexes")

    const turns = await turnsOf(c.id)
    expect(turns.map((t) => t.role)).toEqual(["user", "assistant", "user", "assistant", "user", "assistant", "user", "assistant", "user", "assistant"])
    expect(turns.at(-1)?.events?.map((e) => `${e.source}:${e.name}`)).toEqual(["tool:set_phase", "tool:update_skill_map", "tool:save_state"])
  })

  it("lets a model call its tools one step at a time and still write the reply", async () => {
    stepwise.on = true
    try {
      const c = await demoCourse()
      await sendTurn(c.id, "start", "start")
      await answer(c.id, 4)
      const now = await course(c.id)
      expect(now.phase).toBe("teaching")
      expect(now.map?.subskills).toHaveLength(6)
      const last = (await turnsOf(c.id)).at(-1)
      expect(last?.role).toBe("assistant")
      expect(last?.text.trim()).not.toBe("")
      expect(last?.events?.map((e) => `${e.source}:${e.name}`)).toEqual(["tool:set_phase", "tool:update_skill_map", "tool:save_state"])
    } finally {
      stepwise.on = false
    }
  })

  it("records level changes with evidence, misconceptions and the just-tell-me lock", async () => {
    const c = await demoCourse()
    await sendTurn(c.id, "start", "start")
    await answer(c.id, 4)
    await sendTurn(c.id, "Let's start with Composite indexes.", "pick-start")
    expect((await course(c.id)).revealPending).toBe(false)

    await answer(c.id, 1)
    let now = await course(c.id)
    expect(now.levelEvents.at(-1)).toMatchObject({ subskillId: "composite", from: 1, to: 2, name: "Composite indexes" })
    expect(now.levelEvents.at(-1)?.evidence).toMatch(/second column/)
    expect(now.map?.subskills.find((s) => s.id === "composite")?.level).toBe(2)

    await sendTurn(c.id, "just tell me", "just-tell-me")
    now = await course(c.id)
    expect(now.justTellMeLock).toBe(true)
    expect((await turnsOf(c.id)).at(-1)?.text).toContain("```sql")

    await answer(c.id, 1)
    now = await course(c.id)
    expect(now.justTellMeLock).toBe(false)
    expect(now.misconceptions).toHaveLength(1)
  })

  it("keeps a broken-off reply as interrupted, and retry replaces it", async () => {
    const c = await demoCourse()
    await sendTurn(c.id, "start", "start")
    sessionStorage.setItem(FAULT_KEY, "mid-turn")
    expect((await sendTurn(c.id, "my answer", "answer")).ok).toBe(false)

    let turns = await turnsOf(c.id)
    expect(turns.at(-1)).toMatchObject({ role: "assistant", interrupted: true })
    expect(turns.at(-1)?.events).toBeUndefined()
    expect(turnError(c.id)?.kind).toBe("model-error")
    // An interrupted reply changes nothing: still on question 1.
    expect((await course(c.id)).progress).toEqual({ n: 1, of: 4 })

    expect((await retryTurn(c.id)).ok).toBe(true)
    turns = await turnsOf(c.id)
    expect(turns.filter((t) => t.interrupted)).toHaveLength(0)
    expect(turns.map((t) => t.role)).toEqual(["user", "assistant", "user", "assistant"])
    expect((await course(c.id)).progress).toEqual({ n: 2, of: 4 })
  })

  it("breaks a reply off in its prose, not inside the map drawn above it", async () => {
    const c = await demoCourse()
    await sendTurn(c.id, "start", "start")
    await answer(c.id, 8)
    // The next reply is one paragraph with the map drawn first.
    sessionStorage.setItem(FAULT_KEY, "mid-turn")
    expect((await sendTurn(c.id, "my answer", "answer")).ok).toBe(false)
    const broken = (await turnsOf(c.id)).at(-1)!
    expect(broken.interrupted).toBe(true)
    const { preamble, question } = layoutTutorText(broken.text)
    expect([...preamble, ...question].filter((b) => b.type !== "map").map((b) => b.text).join(" ")).toMatch(/^The index stores/)
  })

  it("reports a rate limit with the provider's wait", async () => {
    const c = await demoCourse()
    sessionStorage.setItem(FAULT_KEY, "rate-limit")
    expect((await sendTurn(c.id, "start", "start")).ok).toBe(false)
    expect(turnError(c.id)).toMatchObject({ kind: "rate-limit", retryAfter: 20 })
    // The learner's turn is kept, waiting for a retry.
    expect((await turnsOf(c.id)).map((t) => t.role)).toEqual(["user"])
  })

  it("holds the turn until the reply is saved, so a second send can't slip in first", async () => {
    const c = await demoCourse()
    const runningAtSave: boolean[] = []
    const onCreate = (_key: unknown, t: Turn) => {
      if (t.role === "assistant") runningAtSave.push(isRunning(c.id))
    }
    db.turns.hook("creating", onCreate)
    try {
      await sendTurn(c.id, "start", "start")
    } finally {
      db.turns.hook("creating").unsubscribe(onCreate)
    }
    expect(runningAtSave).toEqual([true])
    expect(isRunning(c.id)).toBe(false)
  })

  it("restores the draft when a reply is stopped before any text", async () => {
    const c = await demoCourse()
    await sendTurn(c.id, "start", "start")
    configureRunner({ pace: 50 })
    try {
      const pending = sendTurn(c.id, "my answer", "answer")
      await vi.waitFor(() => expect(isRunning(c.id)).toBe(true))
      stopTurn(c.id)
      expect(await pending).toEqual({ ok: false, restore: "my answer" })
    } finally {
      configureRunner({ pace: 0 })
    }
    expect((await turnsOf(c.id)).map((t) => t.role)).toEqual(["user", "assistant"])
    expect(isRunning(c.id)).toBe(false)
  })

  it("falls back to reading the ASCII map when the model doesn't call tools", async () => {
    await saveSettings({ tools: false })
    const c = await demoCourse()
    await sendTurn(c.id, "start", "start")
    await answer(c.id, 4)
    const now = await course(c.id)
    expect(now.phase).toBe("teaching")
    expect(now.revealPending).toBe(true)
    expect(now.map?.subskills.map((s) => s.level)).toEqual([3, 2, 1, 0, 1, 2])
    expect(now.map?.focus).toBe("composite-indexes")
    expect((await turnsOf(c.id)).at(-1)?.events?.map((e) => e.source)).toEqual(["parsed"])
  })
})

describe("applyEvents", () => {
  it("records a level move that arrived only as a new map", () => {
    const base = {
      id: "c",
      map: { subskills: [{ id: "a", name: "A", level: 2 }], focus: "a", overall: 40 },
      phase: "teaching",
      misconceptions: [],
      levelEvents: [],
    } as unknown as Course
    const next = applyEvents(
      base,
      [{ name: "update_skill_map", source: "tool", input: { subskills: [{ id: "a", name: "A", level: 3 }], focus: "a", overall: 60 } }],
      { at: 1, kind: "answer", assistantTurns: 5 },
    )
    expect(next.levelEvents).toEqual([{ subskillId: "a", name: "A", from: 2, to: 3, at: 1 }])
  })

  it("keeps readable names when a map sends ids as names", () => {
    const base = {
      id: "c",
      map: { subskills: [{ id: "scan-types", name: "Scan types", level: 1 }], focus: "scan-types", overall: 20 },
      phase: "teaching",
      misconceptions: [],
      levelEvents: [],
    } as unknown as Course
    const next = applyEvents(
      base,
      [
        {
          name: "update_skill_map",
          source: "tool",
          input: {
            subskills: [
              { id: "scan-types", name: "scan-types", level: 2 },
              { id: "cost-model", name: "cost-model", level: 1 },
            ],
            focus: "scan-types",
            overall: 30,
          },
        },
      ],
      { at: 1, kind: "answer", assistantTurns: 9 },
    )
    expect(next.map?.subskills.map((s) => s.name)).toEqual(["Scan types", "Cost model"])
    expect(next.levelEvents[0]?.name).toBe("Scan types")
  })

  it("names level changes from the turn's final map, in words", () => {
    const base = {
      id: "c",
      map: {
        subskills: [
          { id: "btree", name: "btree", level: 1 },
          { id: "scan-types", name: "scan-types", level: 2 },
        ],
        focus: "scan-types",
        overall: 30,
      },
      phase: "teaching",
      misconceptions: [],
      levelEvents: [],
    } as unknown as Course
    const next = applyEvents(
      base,
      [
        { name: "level_change", source: "tool", input: { subskill_id: "btree", from: 1, to: 2, evidence: "Traced a lookup." } },
        { name: "level_change", source: "tool", input: { subskill_id: "scan-types", from: 2, to: 3, evidence: "Applied it unprompted." } },
        {
          name: "update_skill_map",
          source: "tool",
          input: {
            subskills: [
              { id: "btree", name: "B-tree lookups", level: 2 },
              { id: "scan-types", name: "scan-types", level: 3 },
            ],
            focus: "scan-types",
            overall: 50,
          },
        },
      ],
      { at: 1, kind: "answer", assistantTurns: 10 },
    )
    expect(next.levelEvents.map((e) => e.name)).toEqual(["B-tree lookups", "Scan types"])
  })
})
