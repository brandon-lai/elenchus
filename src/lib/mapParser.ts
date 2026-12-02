import type { Course, SkillMap, Subskill } from "./types"

/**
 * Fallback reader for the skill's ASCII map, for models that don't call tools.
 * The skill draws bars with █ and ░ (or # and . in its own example), one
 * subskill per line, with "n/5" after the bar and "<- current focus" on the
 * focus row.
 */

const BAR_CHARS = "█░▓▒#.=\\- "
const ROW = new RegExp(`^\\s*(?:[-*]\\s+)?(.+?)\\s*\\[([${BAR_CHARS}]+)\\]\\s*(\\d)\\s*/\\s*5\\b(.*)$`)
const TOPIC = /^\s*Topic:\s*(.+?)(?:\s{2,}|\t+|\s+overall:|$)/i
const OVERALL = /overall:\s*[█░▓▒#.=\- ]*?\s*(\d{1,3})\s*%/i
const RULE = /^\s*[-=─━_]{6,}\s*$/

export interface ParsedMap {
  topic?: string
  map: SkillMap
}

export function slugify(name: string): string {
  return (
    name
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "subskill"
  )
}

/** A name that is only an id ("scan-types"), not words a learner reads. */
export function isIdLike(name: string): boolean {
  return /^[a-z0-9]+(?:[-_][a-z0-9]+)*$/.test(name.trim())
}

/**
 * The name to show for a subskill. The skill draws its map rows by id, and
 * models sometimes send the id as the name too; then the last readable name
 * for that id stands, or failing that the id in words ("scan-types" → "Scan types").
 */
export function displayName(name: string, id: string, previous?: SkillMap): string {
  const n = name.trim()
  if (!isIdLike(n)) return n
  const before = previous?.subskills.find((s) => s.id === id)?.name
  if (before && !isIdLike(before)) return before
  const words = n.replace(/[-_]+/g, " ")
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** A saved course with every subskill and level change named in words, for courses saved before names were checked. */
export function readableNames(course: Course): Course {
  if (!course.map && !course.levelEvents?.length) return course
  const map = course.map && {
    ...course.map,
    subskills: course.map.subskills.map((s) => ({ ...s, name: displayName(s.name, s.id) })),
  }
  const levelEvents = course.levelEvents?.map((e) =>
    isIdLike(e.name) ? { ...e, name: displayName(e.name, e.subskillId, map) } : e,
  )
  return { ...course, map, levelEvents }
}

export function isMapRow(line: string): boolean {
  return ROW.test(line)
}

export function isTopicLine(line: string): boolean {
  return TOPIC.test(line) && /overall:/i.test(line)
}

/** Parse the last ASCII map in a message. Returns null when there isn't one. */
export function parseMap(text: string, previous?: SkillMap): ParsedMap | null {
  const lines = text.split("\n")
  // Find the last run of map rows (a message may quote an old map before a new one).
  let end = -1
  for (let i = lines.length - 1; i >= 0; i--) {
    if (ROW.test(lines[i])) {
      end = i
      break
    }
  }
  if (end < 0) return null
  let start = end
  while (start > 0 && (ROW.test(lines[start - 1]) || RULE.test(lines[start - 1]))) start--

  const subskills: Subskill[] = []
  let focus: string | null = null
  const byName = new Map(previous?.subskills.map((s) => [s.name.toLowerCase(), s.id]))
  const usedIds = new Set<string>()
  for (let i = start; i <= end; i++) {
    const m = ROW.exec(lines[i])
    if (!m) continue
    const name = m[1].replace(/\s+/g, " ").trim()
    const level = Math.max(0, Math.min(5, Number(m[3])))
    let id = byName.get(name.toLowerCase()) ?? slugify(name)
    while (usedIds.has(id)) id = `${id}-2`
    usedIds.add(id)
    subskills.push({ id, name: displayName(name, id, previous), level })
    if (/<-|current focus|←/i.test(m[4])) focus = id
  }
  if (subskills.length === 0) return null

  // Topic and overall sit on the header line above the rows.
  let topic: string | undefined
  let overall: number | undefined
  for (let i = start; i >= Math.max(0, start - 4); i--) {
    const t = TOPIC.exec(lines[i])
    if (t) {
      topic = t[1].trim()
      const o = OVERALL.exec(lines[i])
      if (o) overall = Math.min(100, Number(o[1]))
      break
    }
  }
  if (overall === undefined) overall = overallPercent(subskills)

  return { topic, map: { subskills, focus: focus ?? previous?.focus ?? null, overall } }
}

export function overallPercent(subskills: Subskill[]): number {
  if (subskills.length === 0) return 0
  const sum = subskills.reduce((n, s) => n + s.level, 0)
  return Math.round((sum / (subskills.length * 5)) * 100)
}

export interface LevelDiff {
  subskillId: string
  name: string
  from: number
  to: number
}

/** Level moves between two maps, for synthesising level_change when tools are off. */
export function diffMaps(prev: SkillMap | undefined, next: SkillMap): LevelDiff[] {
  if (!prev) return []
  const before = new Map(prev.subskills.map((s) => [s.id, s.level]))
  const out: LevelDiff[] = []
  for (const s of next.subskills) {
    const from = before.get(s.id)
    if (from !== undefined && from !== s.level) out.push({ subskillId: s.id, name: s.name, from, to: s.level })
  }
  return out
}

/** Render a map in the skill's own ASCII format, for save blocks and exports. */
export function renderAsciiMap(topic: string, map: SkillMap): string {
  const bar = (level: number) => "█".repeat(level * 2) + "░".repeat(10 - level * 2)
  const width = Math.max(20, ...map.subskills.map((s) => s.name.length)) + 2
  const overallBar = "█".repeat(Math.round(map.overall / 10)) + "░".repeat(10 - Math.round(map.overall / 10))
  const rule = "-".repeat(width + 24)
  const rows = map.subskills.map((s) => {
    const tag = s.id === map.focus ? "  <- current focus" : s.level >= 4 ? "  * independent" : ""
    return `${s.name.padEnd(width)}[${bar(s.level)}]  ${s.level}/5${tag}`
  })
  const head = `Topic: ${topic}`
  return [head.padEnd(Math.max(width + 6, head.length + 4)) + `overall: ${overallBar} ${map.overall}%`, rule, ...rows, rule].join("\n")
}
