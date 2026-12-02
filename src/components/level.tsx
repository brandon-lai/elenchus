import { cn } from "@/lib/utils"
import { levelMove } from "@/lib/format"
import type { LevelEvent, SkillMap, Subskill } from "@/lib/types"

/** The skill's own scale, word for word where it fits. */
export const LEVEL_LABEL = [
  "Unaware",
  "Heard of it",
  "Can follow along",
  "Can do with help",
  "Can do independently",
  "Can teach it",
] as const

export function levelLabel(level: number): string {
  return LEVEL_LABEL[Math.max(0, Math.min(5, Math.round(level)))]
}

/**
 * Five segments: pencil grey for levels 1 to 3, ink at 4, and at 5 the gaps
 * close into one solid bar. Marks are inked, not awarded.
 */
export function LevelBar({ level, className }: { level: number; className?: string }) {
  if (level >= 5) {
    return <span aria-hidden data-level={5} className={cn("segment block h-1.5 rounded-[1px] bg-level-ink", className)} />
  }
  const fill = level >= 4 ? "bg-level-ink" : "bg-level-pencil"
  return (
    <span aria-hidden data-level={level} className={cn("flex h-1.5 gap-0.5", className)}>
      {[0, 1, 2, 3, 4].map((i) => (
        <span key={i} className={cn("segment flex-1 rounded-[1px]", i < level ? fill : "bg-level-track")} />
      ))}
    </span>
  )
}

export function LevelNumber({ level, className }: { level: number; className?: string }) {
  return (
    <span className={cn("text-sm text-foreground-2 tabular-nums", className)}>
      <span className="sr-only">Level </span>
      {level}
      <span aria-hidden>/5</span>
      <span className="sr-only"> of 5, {levelLabel(level).toLowerCase()}</span>
    </span>
  )
}

export function focusOf(map: SkillMap | undefined): Subskill | undefined {
  return map?.focus ? map.subskills.find((s) => s.id === map.focus) : undefined
}

/**
 * The thin strip at the top of a session: one 4px bar per subskill, the
 * current focus underlined in the accent. The whole strip opens the drawer.
 */
export function MapStrip({ map, onOpen, shortcut }: { map: SkillMap; onOpen: () => void; shortcut?: string }) {
  const focus = focusOf(map)
  const label = `Skill map: ${map.subskills.length} subskills, overall ${map.overall}%.${
    focus ? ` Current focus: ${focus.name}, level ${focus.level} of 5.` : ""
  } Show the map.`
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={label}
      aria-keyshortcuts={shortcut}
      className="group -mx-2 block w-[calc(100%+1rem)] rounded-md px-2 pt-2 pb-1.5 outline-none focus-ring transition-colors duration-150 ease-out hover:bg-muted"
    >
      <span className="flex gap-1">
        {map.subskills.map((s) => (
          <span key={s.id} className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="relative h-1 overflow-hidden rounded-[1px] bg-level-track">
              <span
                className={cn(
                  "absolute inset-0 origin-left transition-[background-color] duration-250 ease-out motion-safe:transition-[scale,background-color]",
                  s.level >= 4 ? "bg-level-ink" : "bg-level-pencil"
                )}
                style={{ scale: `${Math.max(0, Math.min(5, s.level)) / 5} 1` }}
              />
            </span>
            <span className={cn("h-0.5 rounded-full", s.id === map.focus ? "bg-mark" : "bg-transparent")} />
          </span>
        ))}
      </span>
    </button>
  )
}

/** "Composite indexes  Level 3 → 4: recalled without a prompt." A drop reads the same way. */
export function ReasonLine({ events, className }: { events: LevelEvent[]; className?: string }) {
  const [first, ...rest] = events
  if (!first) return null
  // Below 640 px the line stays one line, so the sticky course bar can't eat
  // the question's room; the drawer lists every change in full.
  return (
    <p className={cn("note-in text-label text-mark max-sm:line-clamp-1", className)}>
      <span className="max-sm:whitespace-nowrap">
        <span className="font-semibold">{first.name}</span>{" "}
        <span className="ml-1">{levelMove(first.from, first.to)}</span>
      </span>
      {first.evidence ? `: ${trimStop(first.evidence)}.` : "."}
      {rest.length > 0 && (
        <>
          {" "}
          <span className="ml-1 text-muted-foreground">{rest.length === 1 ? "1 more change" : `${rest.length} more changes`}</span>
        </>
      )}
    </p>
  )
}

export function trimStop(s: string): string {
  return s.trim().replace(/[.\s]+$/, "")
}

/** For screen readers: "Composite indexes: level 3 to 4. Recalled without a prompt." */
export function spokenLevelChange(e: LevelEvent): string {
  return `${e.name}: level ${e.from} to ${e.to}.${e.evidence ? ` ${e.evidence.trim().replace(/\.?$/, ".")}` : ""}`
}

/** One row per subskill: name, level label, bar and number, the focus marked. */
export function SubskillRow({ s, focus, target }: { s: Subskill; focus?: boolean; target?: number }) {
  return (
    <div className="py-3">
      <div className="flex items-baseline justify-between gap-4">
        <span className="min-w-0 text-[0.9375rem] font-medium text-foreground">{s.name}</span>
        <LevelNumber level={s.level} className="shrink-0" />
      </div>
      <LevelBar level={s.level} className="mt-2" />
      <div className="mt-1.5 flex items-baseline justify-between gap-4 text-label text-muted-foreground">
        <span>{levelLabel(s.level)}</span>
        {focus ? (
          <span className="font-semibold text-mark">Current focus</span>
        ) : target !== undefined && s.level < target ? (
          <span>Below target</span>
        ) : null}
      </div>
    </div>
  )
}
