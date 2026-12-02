import {
  courseProgress,
  duration,
  formatDate,
  levelMove,
  noWeakAreas,
  PHASE_LABEL,
  percent,
  WEAK_AREAS_TITLE,
  weakAreas,
} from "./format"
import { renderAsciiMap } from "./mapParser"
import { palette } from "./palette"
import type { Course, Turn } from "./types"

/**
 * The block to paste after "resume from:". The tutor's own save-state block
 * when it sent one; otherwise one built from what the app recorded.
 */
export function saveBlockFor(course: Course): string {
  if (course.saveBlock) return course.saveBlock
  const lines = course.map ? [renderAsciiMap(course.topic, course.map)] : [`Topic: ${course.topic}`]
  lines.push(`Target: ${course.target}/5`, `Phase: ${course.phase === "placement" ? "placement (not finished)" : course.phase}`)
  if (course.misconceptions.length) {
    lines.push("Misconceptions:", ...course.misconceptions.map((m) => `- ${m.text}`))
  }
  return lines.join("\n")
}

export function courseMarkdown(course: Course, turns: Turn[], now = Date.now()): string {
  const out = [`# ${course.topic}`, ""]
  out.push(`- Target: ${course.target}/5`)
  out.push(`- Status: ${PHASE_LABEL[course.phase]}${course.completedAt ? `, ${formatDate(course.completedAt, now)}` : ""}`)
  out.push(`- Progress toward target: ${percent(courseProgress(course))}`)
  out.push(`- Study time: ${duration(course.studyMs)}`)
  out.push(`- Started: ${formatDate(course.createdAt, now)}`)
  if (course.provider === "scripted") out.push("- Tutor: scripted demo. The replies were pre-written and did not read the answers.")
  out.push("")
  if (course.map) out.push("## Skill map", "", "```text", renderAsciiMap(course.topic, course.map), "```", "")
  if (course.phase === "complete") {
    const weak = weakAreas(course)
    out.push(`## ${WEAK_AREAS_TITLE}`, "", ...(weak.length ? weak.map((w) => `- ${w.name}. ${w.detail}`) : [noWeakAreas(course.target)]), "")
  }
  if (course.levelEvents.length) {
    out.push("## Level changes", "")
    for (const e of course.levelEvents) {
      out.push(`- ${formatDate(e.at, now)}: ${e.name}, ${levelMove(e.from, e.to)}${e.evidence ? `. ${e.evidence}` : ""}`)
    }
    out.push("")
  }
  if (course.misconceptions.length) {
    out.push("## Misconceptions the tutor noted", "", ...course.misconceptions.map((m) => `- ${m.text}`), "")
  }
  out.push(
    "## Save state",
    "",
    "To continue in any chat that has the socratic-tutor skill, send “resume from:” followed by this block.",
    "",
    "```text",
    saveBlockFor(course),
    "```",
    "",
    "## Transcript",
    "",
  )
  for (const t of turns) {
    if (t.interrupted) continue
    out.push(t.role === "user" ? "### You" : "### Tutor", "", t.text.trim(), "")
  }
  return out.join("\n")
}

// The skill map as an image, drawn in the app's own type and colours.

const SERIF = '"Source Serif 4 Variable", "Source Serif 4", Georgia, serif'
const SANS = '"Atkinson Hyperlegible Next Variable", "Atkinson Hyperlegible Next", system-ui, sans-serif'

function fitText(ctx: CanvasRenderingContext2D, text: string, max: number): string {
  if (ctx.measureText(text).width <= max) return text
  let t = text
  while (t.length > 1 && ctx.measureText(`${t}…`).width > max) t = t.slice(0, -1)
  return `${t.trimEnd()}…`
}

function drawLevel(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, level: number, scheme: "light" | "dark") {
  const p = palette[scheme]
  const fill = level >= 4 ? p["level-ink"] : p["level-pencil"]
  // Level 5 is one solid bar; below that, five segments.
  if (level >= 5) {
    ctx.fillStyle = fill
    ctx.beginPath()
    ctx.roundRect(x, y, w, h, h / 2)
    ctx.fill()
    return
  }
  const gap = 6
  const seg = (w - gap * 4) / 5
  for (let i = 0; i < 5; i++) {
    ctx.fillStyle = i < level ? fill : p["level-track"]
    ctx.beginPath()
    ctx.roundRect(x + i * (seg + gap), y, seg, h, h / 2)
    ctx.fill()
  }
}

export async function mapImage(course: Course, scheme: "light" | "dark"): Promise<Blob> {
  const p = palette[scheme]
  const rows = course.map?.subskills ?? []
  const W = 1200
  const PAD = 72
  const ROW = 56
  const top = PAD + 112
  const H = top + rows.length * ROW + 120
  const scale = 2

  await Promise.all([
    document.fonts.load(`600 40px ${SERIF}`),
    document.fonts.load(`400 20px ${SANS}`),
    document.fonts.load(`700 20px ${SANS}`),
  ]).catch(() => undefined)

  const canvas = document.createElement("canvas")
  canvas.width = W * scale
  canvas.height = H * scale
  const ctx = canvas.getContext("2d")
  if (!ctx) throw new Error("This browser can’t draw images.")
  ctx.scale(scale, scale)
  ctx.fillStyle = p.background
  ctx.fillRect(0, 0, W, H)

  ctx.fillStyle = p.foreground
  ctx.font = `600 40px ${SERIF}`
  ctx.fillText(fitText(ctx, course.topic, W - PAD * 2), PAD, PAD + 32)

  ctx.font = `400 20px ${SANS}`
  ctx.fillStyle = p["muted-foreground"]
  const status = course.completedAt ? `Completed ${formatDate(course.completedAt)}` : `${percent(courseProgress(course))} toward target`
  ctx.fillText(`Target ${course.target}/5`, PAD, PAD + 72)
  ctx.fillText(status, PAD + ctx.measureText(`Target ${course.target}/5`).width + 32, PAD + 72)

  ctx.fillStyle = p.rule
  ctx.fillRect(PAD, top - 24, W - PAD * 2, 1)

  const barX = 640
  const barW = 360
  rows.forEach((s, i) => {
    const y = top + i * ROW
    const focus = course.map?.focus === s.id && !course.completedAt
    ctx.font = `${focus ? 700 : 400} 20px ${SANS}`
    ctx.fillStyle = p.foreground
    ctx.fillText(fitText(ctx, s.name, barX - PAD - 32), PAD, y + 20)
    if (focus) {
      ctx.fillStyle = p.mark
      ctx.fillRect(PAD, y + 28, Math.min(ctx.measureText(s.name).width, barX - PAD - 32), 2)
    }
    drawLevel(ctx, barX, y + 8, barW, 8, s.level, scheme)
    ctx.font = `700 20px ${SANS}`
    ctx.fillStyle = s.level >= 4 ? p.mark : p.foreground
    ctx.textAlign = "right"
    ctx.fillText(`${s.level}/5`, W - PAD, y + 20)
    ctx.textAlign = "left"
  })

  ctx.fillStyle = p.rule
  ctx.fillRect(PAD, H - 88, W - PAD * 2, 1)
  ctx.font = `600 24px ${SERIF}`
  ctx.fillStyle = p.foreground
  ctx.fillText("Elenchus", PAD, H - 44)
  ctx.font = `400 18px ${SANS}`
  ctx.fillStyle = p["muted-foreground"]
  ctx.textAlign = "right"
  ctx.fillText(formatDate(Date.now()), W - PAD, H - 44)

  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("The image couldn’t be made."))), "image/png"),
  )
}

export function download(data: Blob | string, filename: string, type = "text/markdown;charset=utf-8") {
  const blob = typeof data === "string" ? new Blob([data], { type }) : data
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = filename
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
