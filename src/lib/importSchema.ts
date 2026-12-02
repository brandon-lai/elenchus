import { z } from "zod"

import { EXPORT_APP } from "./db"

// The shape of an export file, checked on import. It loads only when a file is
// imported, so zod stays out of the first page load.

const phase = z.enum(["placement", "teaching", "review", "final", "complete"])
const provider = z.enum(["anthropic", "openai", "google", "copilot", "scripted"])
const subskill = z.object({ id: z.string(), name: z.string(), level: z.number().min(0).max(5) })
const map = z.object({ subskills: z.array(subskill), focus: z.string().nullable(), overall: z.number() })

const courseSchema = z.looseObject({
  id: z.string().min(1),
  topic: z.string().min(1),
  target: z.union([z.literal(4), z.literal(5)]),
  provider,
  model: z.string(),
  phase,
  map: map.optional(),
  createdAt: z.number(),
  updatedAt: z.number(),
})

const turnSchema = z.looseObject({
  id: z.string().min(1),
  courseId: z.string().min(1),
  index: z.number().int().min(0),
  role: z.enum(["user", "assistant"]),
  text: z.string(),
  phase,
  at: z.number(),
})

export const fileSchema = z.object({
  app: z.literal(EXPORT_APP),
  version: z.number(),
  courses: z.array(courseSchema),
  turns: z.array(turnSchema),
  settings: z.unknown().optional(),
})
