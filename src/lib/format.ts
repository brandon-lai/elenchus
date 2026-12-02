import type { Course, Phase } from "./types"

export const PHASE_LABEL: Record<Phase, string> = {
  placement: "Placement",
  teaching: "Teaching",
  // Spaced review is unannounced in the skill, so the app doesn't announce it either.
  review: "Teaching",
  final: "Final assessment",
  complete: "Complete",
}

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

const dateFmt = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" })
const dateYearFmt = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" })

export function formatDate(ts: number, now = Date.now()): string {
  const sameYear = new Date(ts).getFullYear() === new Date(now).getFullYear()
  return (sameYear ? dateFmt : dateYearFmt).format(ts)
}

export function relativeTime(ts: number, now = Date.now()): string {
  const d = now - ts
  if (d < MINUTE) return "just now"
  if (d < HOUR) return `${Math.floor(d / MINUTE)} min ago`
  if (d < DAY) return `${Math.floor(d / HOUR)} h ago`
  const days = Math.floor(d / DAY)
  if (days === 1) return "yesterday"
  if (days < 7) return `${days} days ago`
  return formatDate(ts, now)
}

export function duration(ms: number): string {
  if (ms < MINUTE) return "under a minute"
  const total = Math.round(ms / MINUTE)
  const h = Math.floor(total / 60)
  const m = total % 60
  if (!h) return `${m} min`
  return m ? `${h} h ${m} min` : `${h} h`
}

export function money(usd: number): string {
  if (usd > 0 && usd < 0.01) return "under $0.01"
  return `$${usd.toFixed(2)}`
}

/** Progress toward the course's target: each subskill counts up to the target level. */
export function courseProgress(course: Course): number {
  if (course.completedAt || course.phase === "complete") return 1
  const subs = course.map?.subskills
  if (!subs?.length) return 0
  const sum = subs.reduce((a, s) => a + Math.min(s.level, course.target), 0)
  return sum / (subs.length * course.target)
}

export function percent(fraction: number): string {
  return `${Math.round(fraction * 100)}%`
}

export function fileSlug(topic: string): string {
  return (
    topic
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^\w\s-]/g, "")
      .trim()
      .replace(/[\s_-]+/g, "-")
      .slice(0, 48) || "course"
  )
}

/** "Level 3 → 4", the skill's own way of saying it. */
export function levelMove(from: number, to: number): string {
  return `Level ${from} → ${to}`
}

export interface WeakArea {
  id: string
  name: string
  /** One sentence on what happened, such as "Finished at 3/5, below your 4/5 target." */
  detail: string
}

/**
 * Where to review once a course is complete: subskills that finished below the
 * target, then ones that reached it but dropped a level along the way.
 */
export function weakAreas(course: Course): WeakArea[] {
  const subs = course.map?.subskills ?? []
  const below = subs
    .filter((s) => s.level < course.target)
    .map((s) => ({ id: s.id, name: s.name, detail: `Finished at ${s.level}/5, below your ${course.target}/5 target.` }))
  const slipped = subs.flatMap((s) => {
    if (s.level < course.target) return []
    const drop = course.levelEvents.findLast((e) => e.subskillId === s.id && e.to < e.from)
    if (!drop) return []
    return [{ id: s.id, name: s.name, detail: `Dropped from ${drop.from} to ${drop.to} during the course, then reached ${s.level}/5.` }]
  })
  return [...below, ...slipped]
}

/**
 * The app's own record, titled by its rule so it reads as a check rather than a
 * second opinion beside the tutor's "weakest areas" summary.
 */
export const WEAK_AREAS_TITLE = "Below target or dropped a level"

export function noWeakAreas(target: number): string {
  return `None. Every subskill finished at ${target}/5 or above without dropping a level.`
}
