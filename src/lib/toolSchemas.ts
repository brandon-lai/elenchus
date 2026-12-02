import { z } from "zod"

import type { SourcedEvent } from "./types"

// The adapter's five tools: their input schemas and descriptions. Shared by the
// browser engine (tools.ts wraps them for the AI SDK) and the desktop app's
// main process (which registers them with the Copilot SDK), so both runtimes
// offer the model exactly the same tools.

const phase = z.enum(["placement", "teaching", "review", "final", "complete"])
const level = z.number().int().min(0).max(5)

export const toolSchemas = {
  set_phase: z.object({
    phase,
    question_number: z.number().int().min(1).optional(),
    question_count: z.number().int().min(1).optional(),
  }),
  update_skill_map: z.object({
    topic: z.string().optional(),
    subskills: z
      .array(
        z.object({
          id: z.string().min(1).describe('A short stable id, such as "scan-types".'),
          name: z.string().min(1).describe('The name the learner reads, such as "Scan types". Not the id.'),
          level,
        }),
      )
      .min(1)
      .max(16),
    focus: z.string().nullable(),
    overall: z.number().min(0).max(100),
  }),
  level_change: z.object({
    subskill_id: z.string().min(1),
    from: level,
    to: level,
    evidence: z.string(),
  }),
  note_misconception: z.object({
    subskill_id: z.string().min(1),
    text: z.string().min(1),
  }),
  save_state: z.object({
    block: z.string().min(1),
  }),
}

export type ToolName = keyof typeof toolSchemas

export const TOOL_NAMES = Object.keys(toolSchemas) as ToolName[]

/**
 * Model calls allowed in one turn. Some models call tools one per call before
 * writing (GPT-6 Luna spends a call each on set_phase, update_skill_map and
 * the rest when it reveals the map), so every tool gets a call and the reply
 * one more.
 */
export const MAX_MODEL_CALLS = TOOL_NAMES.length + 1

export const toolDescriptions: Record<ToolName, string> = {
  set_phase: "Report a phase change. During placement and the final, call with every question, with its number and the total.",
  update_skill_map: "Send the whole skill map whenever the skill says to render it. Ids must stay the same for the whole course.",
  level_change: "Report one subskill level moving up or down, with one plain line of evidence.",
  note_misconception: "Record a specific misconception the learner showed, in one sentence.",
  save_state: "Send the skill's compact save-state block, exactly as it would be printed for \"save state\".",
}

/** A validated tool call as an event, or nothing when the input doesn't fit the schema. */
export function toSourced(toolName: string, input: unknown): SourcedEvent | undefined {
  if (!(toolName in toolSchemas)) return undefined
  const r = toolSchemas[toolName as ToolName].safeParse(input)
  if (!r.success) return undefined
  return { name: toolName, input: r.data, source: "tool" } as SourcedEvent
}
