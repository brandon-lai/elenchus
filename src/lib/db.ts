import Dexie, { type Table } from "dexie"

import { readableNames } from "./mapParser"
import { DEFAULT_SETTINGS, clearKeys } from "./providers"
import type { Course, ProviderId, Settings, Target, Turn } from "./types"

interface SettingRow {
  key: string
  value: unknown
}

class ElenchusDB extends Dexie {
  courses!: Table<Course, string>
  turns!: Table<Turn, string>
  settings!: Table<SettingRow, string>

  constructor() {
    super("elenchus")
    this.version(1).stores({
      courses: "id, updatedAt, completedAt",
      turns: "id, courseId, [courseId+index]",
      settings: "key",
    })
    this.courses.hook("reading", readableNames)
  }
}

export const db = new ElenchusDB()

export function newId(): string {
  return crypto.randomUUID()
}

export async function getSettings(): Promise<Settings> {
  const row = await db.settings.get("app")
  const saved = (row?.value ?? {}) as Partial<Settings>
  return { ...DEFAULT_SETTINGS, ...saved, models: { ...DEFAULT_SETTINGS.models, ...saved.models } }
}

export async function saveSettings(patch: Partial<Settings>): Promise<Settings> {
  const next = { ...(await getSettings()), ...patch }
  await db.settings.put({ key: "app", value: next })
  return next
}

export async function createCourse(input: {
  topic: string
  target: Target
  provider: ProviderId
  model: string
  scripted?: boolean
}): Promise<Course> {
  const now = Date.now()
  const course: Course = {
    id: newId(),
    topic: input.topic.trim(),
    target: input.target,
    provider: input.provider,
    model: input.model,
    phase: "placement",
    revealPending: false,
    misconceptions: [],
    levelEvents: [],
    justTellMeLock: false,
    usage: {},
    studyMs: 0,
    lastActiveAt: now,
    createdAt: now,
    updatedAt: now,
    scriptStep: input.scripted ? 0 : undefined,
  }
  await db.courses.add(course)
  return course
}

export function turnsOf(courseId: string): Promise<Turn[]> {
  return db.turns.where("[courseId+index]").between([courseId, Dexie.minKey], [courseId, Dexie.maxKey]).toArray()
}

export function lastTurn(courseId: string): Promise<Turn | undefined> {
  return db.turns.where("[courseId+index]").between([courseId, Dexie.minKey], [courseId, Dexie.maxKey]).last()
}

export async function listCourses(): Promise<Course[]> {
  return db.courses.orderBy("updatedAt").reverse().toArray()
}

/** The course to reopen when the app starts: the most recent one not yet complete. */
export async function lastOpenCourse(): Promise<Course | undefined> {
  const all = await listCourses()
  return all.find((c) => c.phase !== "complete")
}

export async function deleteCourse(id: string): Promise<void> {
  await db.transaction("rw", db.courses, db.turns, async () => {
    await db.turns.where("courseId").equals(id).delete()
    await db.courses.delete(id)
  })
}

// Export and import. Keys are never in the database, so they can't leak into a file.

export const EXPORT_APP = "elenchus"
export const EXPORT_VERSION = 1

export interface ExportFile {
  app: typeof EXPORT_APP
  version: number
  exportedAt: string
  settings: Settings
  courses: Course[]
  turns: Turn[]
}

export async function exportAll(): Promise<ExportFile> {
  const [settings, courses, turns] = await Promise.all([getSettings(), db.courses.toArray(), db.turns.toArray()])
  return { app: EXPORT_APP, version: EXPORT_VERSION, exportedAt: new Date().toISOString(), settings, courses, turns }
}

export interface ImportResult {
  courses: number
  turns: number
}

/** Merge an export into this browser or Mac app. A course with the same id is replaced along with its turns. */
export async function importAll(text: string): Promise<ImportResult> {
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    throw new Error("This file isn’t valid JSON. Choose a file exported from Elenchus.")
  }
  const { fileSchema } = await import("./importSchema")
  const parsed = fileSchema.safeParse(json)
  if (!parsed.success) throw new Error("This file isn’t an Elenchus export. Choose a file exported from Settings.")
  if (parsed.data.version > EXPORT_VERSION) throw new Error("This file comes from a newer version of Elenchus. Reload the app and try again.")

  const ids = new Set(parsed.data.courses.map((c) => c.id))
  const courses = parsed.data.courses.map((c) => {
    const raw = c as unknown as Partial<Course>
    return {
      ...raw,
      revealPending: raw.revealPending ?? false,
      misconceptions: raw.misconceptions ?? [],
      levelEvents: raw.levelEvents ?? [],
      justTellMeLock: raw.justTellMeLock ?? false,
      usage: raw.usage ?? {},
      studyMs: raw.studyMs ?? 0,
      lastActiveAt: raw.lastActiveAt ?? c.updatedAt,
    } as Course
  })
  const turns = parsed.data.turns.filter((t) => ids.has(t.courseId)) as unknown as Turn[]
  await db.transaction("rw", db.courses, db.turns, async () => {
    for (const id of ids) await db.turns.where("courseId").equals(id).delete()
    await db.courses.bulkPut(courses)
    await db.turns.bulkPut(turns)
  })
  return { courses: courses.length, turns: turns.length }
}

/** Remove everything Elenchus keeps here: courses, settings and (on the web) API keys. */
export async function deleteEverything(): Promise<void> {
  await db.transaction("rw", db.courses, db.turns, db.settings, async () => {
    await Promise.all([db.courses.clear(), db.turns.clear(), db.settings.clear()])
  })
  clearKeys()
}
