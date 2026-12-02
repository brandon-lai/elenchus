import { tool } from "ai"
import { z } from "zod"

import type { SourcedEvent } from "./types"

// The adapter's tool definitions. They load with the model code on the first
// turn, so the start page never downloads the AI SDK or zod.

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
      .array(z.object({ id: z.string().min(1), name: z.string().min(1), level }))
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

const recorded = async () => "recorded"

export const tutorTools = {
  set_phase: tool({
    description: "Report a phase change. During placement and the final, call with every question, with its number and the total.",
    inputSchema: toolSchemas.set_phase,
    execute: recorded,
  }),
  update_skill_map: tool({
    description: "Send the whole skill map whenever the skill says to render it. Ids must stay the same for the whole course.",
    inputSchema: toolSchemas.update_skill_map,
    execute: recorded,
  }),
  level_change: tool({
    description: "Report one subskill level moving up or down, with one plain line of evidence.",
    inputSchema: toolSchemas.level_change,
    execute: recorded,
  }),
  note_misconception: tool({
    description: "Record a specific misconception the learner showed, in one sentence.",
    inputSchema: toolSchemas.note_misconception,
    execute: recorded,
  }),
  save_state: tool({
    description: "Send the skill's compact save-state block, exactly as it would be printed for \"save state\".",
    inputSchema: toolSchemas.save_state,
    execute: recorded,
  }),
}

/** A validated tool call as an event, or nothing when the input doesn't fit the schema. */
export function toSourced(toolName: string, input: unknown): SourcedEvent | undefined {
  if (!(toolName in toolSchemas)) return undefined
  const r = toolSchemas[toolName as ToolName].safeParse(input)
  if (!r.success) return undefined
  return { name: toolName, input: r.data, source: "tool" } as SourcedEvent
}
