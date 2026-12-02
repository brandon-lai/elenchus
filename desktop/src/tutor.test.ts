import { describe, expect, it, vi } from "vitest"

import type { CopilotModel } from "../../src/lib/bridge"
import { pickDefault } from "./tutor"

vi.mock("../../src/lib/checkedModels", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/lib/checkedModels")>()),
  passedOn: (id: string) => (id === "gpt-6-luna" || id === "mai-code-2-flash" ? "2026-01-01" : undefined),
}))

const model = (id: string, input: number, output: number): CopilotModel => ({
  id,
  name: id,
  toolCalls: true,
  priceBand: "low",
  tokenPrice: { input, output },
})
const haiku = model("claude-haiku-5.5", 10, 50)
const luna = model("gpt-6-luna", 25, 100)
const flash = model("mai-code-2-flash", 20, 80)
const sol = model("gpt-6-sol", 5, 20)

describe("pickDefault", () => {
  it("prefers a model that passed the faithfulness gate over the preferred and the cheapest", () => {
    expect(pickDefault([sol, haiku, luna], "per-token")).toBe("gpt-6-luna")
  })

  it("picks the cheapest of several models that passed", () => {
    expect(pickDefault([haiku, luna, flash], "per-token")).toBe("mai-code-2-flash")
  })

  it("keeps the old order when the account offers no model that passed", () => {
    expect(pickDefault([sol, haiku], "per-token")).toBe("claude-haiku-5.5")
    expect(pickDefault([sol], "per-token")).toBe("gpt-6-sol")
  })
})
