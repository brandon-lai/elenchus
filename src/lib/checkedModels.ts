/**
 * GitHub Copilot models run through the faithfulness gate
 * (`EVAL_TARGETS=copilot:<model> npm run eval`; README, "The faithfulness
 * gate"), with the calendar day of the run. The Mac app defaults to a model
 * that passed whenever the account offers one, and Settings says how each
 * model did.
 */
export interface GateResult {
  /** The day of the run, YYYY-MM-DD. */
  on: string
  passed: boolean
  /** What a model that didn't pass got wrong, phrased to follow "it". */
  missed?: string
}

export const GATE_RESULTS: Readonly<Record<string, GateResult>> = {
  "claude-haiku-5.5": {
    on: "2026-12-02",
    passed: false,
    missed: "asked two questions in one turn and corrected an answer during placement",
  },
  "gpt-6-luna": { on: "2026-12-02", passed: false, missed: "taught during placement and told the learner an answer was right" },
  "mai-code-2-flash": { on: "2026-12-02", passed: false, missed: "ended a placement turn without asking its question" },
}

/** How a model did in the gate, if it has been run. */
export function gateResult(modelId: string): GateResult | undefined {
  return Object.hasOwn(GATE_RESULTS, modelId) ? GATE_RESULTS[modelId] : undefined
}

/** The day a model passed the gate, if it has. */
export function passedOn(modelId: string): string | undefined {
  const result = gateResult(modelId)
  return result?.passed ? result.on : undefined
}

/**
 * The model a new install starts on when the account offers it and no model
 * that passed outranks it (pickDefault in desktop/src/tutor.ts). See README,
 * "Models".
 */
export const PREFERRED_MODEL = "claude-haiku-5.5"
