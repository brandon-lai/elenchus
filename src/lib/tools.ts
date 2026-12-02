import { tool } from "ai"

import { toolDescriptions, toolSchemas, toSourced } from "./toolSchemas"

// The adapter's tools wrapped for the AI SDK. They load with the model code on
// the first turn, so the start page never downloads the AI SDK or zod.

export { toolSchemas, toSourced }
export type { ToolName } from "./toolSchemas"

const recorded = async () => "recorded"

export const tutorTools = {
  set_phase: tool({ description: toolDescriptions.set_phase, inputSchema: toolSchemas.set_phase, execute: recorded }),
  update_skill_map: tool({
    description: toolDescriptions.update_skill_map,
    inputSchema: toolSchemas.update_skill_map,
    execute: recorded,
  }),
  level_change: tool({ description: toolDescriptions.level_change, inputSchema: toolSchemas.level_change, execute: recorded }),
  note_misconception: tool({
    description: toolDescriptions.note_misconception,
    inputSchema: toolSchemas.note_misconception,
    execute: recorded,
  }),
  save_state: tool({ description: toolDescriptions.save_state, inputSchema: toolSchemas.save_state, execute: recorded }),
}
