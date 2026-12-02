import { useId, useState } from "react"
import { Radio } from "@base-ui/react/radio"
import { RadioGroup } from "@base-ui/react/radio-group"

import { LevelBar, LevelNumber, levelLabel } from "@/components/level"
import { TutorMessage } from "@/components/tutor-message"
import { Button } from "@/components/ui/button"
import type { Course, SkillMap } from "@/lib/types"
import { cn } from "@/lib/utils"

function proposedStart(map: SkillMap): string | undefined {
  if (map.focus) return map.focus
  return [...map.subskills].sort((a, b) => a.level - b.level)[0]?.id
}

interface RevealProps {
  course: Course & { map: SkillMap }
  text: string
  disabled?: boolean
  onPick: (name: string, proposed: boolean) => void
  replying: boolean
  onReply: () => void
}

/**
 * The first map, once placement ends: every subskill with its level, the
 * tutor's proposed start marked, and a choice of where to begin.
 */
export function Reveal({ course, text, disabled, onPick, replying, onReply }: RevealProps) {
  const id = useId()
  const map = course.map
  const [pick, setPick] = useState(() => proposedStart(map) ?? "")
  const chosen = map.subskills.find((s) => s.id === pick)
  const isProposed = !map.focus || pick === map.focus

  return (
    <section aria-labelledby={`${id}-title`} className="flex flex-col gap-8">
      <div>
        <h2 id={`${id}-title`} className="font-heading text-title-sm leading-tight font-semibold text-foreground">
          Your skill map
        </h2>
        <p className="mt-2 text-label text-muted-foreground">
          {map.subskills.length} subskills. Overall {map.overall}%. Target {course.target}/5.
        </p>
      </div>

      {text.trim() && <TutorMessage text={text} maps="hide" flat />}

      <div>
        <p id={`${id}-pick`} className="mb-2 text-sm font-medium text-foreground">
          Where to start
        </p>
        <RadioGroup
          aria-labelledby={`${id}-pick`}
          value={pick}
          onValueChange={(v) => setPick(String(v))}
          className="-mx-3 flex flex-col"
        >
          {map.subskills.map((s, i) => {
            const proposed = s.id === map.focus
            return (
              <Radio.Root
                key={s.id}
                value={s.id}
                disabled={disabled}
                style={{ "--i": i } as React.CSSProperties}
                className={cn(
                  "reveal-in group/row grid w-full grid-cols-[1rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 rounded-md px-3 py-3 text-left outline-none focus-ring transition-colors duration-150 ease-out hover:bg-secondary data-checked:bg-secondary data-disabled:opacity-50"
                )}
              >
                <span
                  aria-hidden
                  className="flex size-4 items-center justify-center rounded-full border border-input bg-background transition-colors duration-150 ease-out group-data-checked/row:border-primary group-data-checked/row:bg-primary"
                >
                  <span className="size-1.5 rounded-full bg-primary-foreground opacity-0 group-data-checked/row:opacity-100" />
                </span>
                <span className="min-w-0">
                  <span className="text-[0.9375rem] font-medium text-foreground">{s.name}</span>
                  {proposed && (
                    <>
                      {" "}
                      <span className="ml-1 text-label font-semibold whitespace-nowrap text-mark">Proposed start</span>
                    </>
                  )}
                </span>
                <LevelNumber level={s.level} />
                <LevelBar level={s.level} className="col-span-2 col-start-2" />
                <span aria-hidden className="col-span-2 col-start-2 -mt-1 text-label text-muted-foreground">
                  {levelLabel(s.level)}
                </span>
              </Radio.Root>
            )
          })}
        </RadioGroup>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button size="lg" disabled={disabled || !chosen} onClick={() => chosen && onPick(chosen.name, isProposed)}>
          {pick === map.focus || !chosen ? "Start here" : `Start with ${chosen.name}`}
        </Button>
        {!replying && (
          <Button variant="link" onClick={onReply} disabled={disabled}>
            Reply in your own words
          </Button>
        )}
      </div>
    </section>
  )
}
