import { X } from "lucide-react"

import { SubskillRow, trimStop } from "@/components/level"
import { Button } from "@/components/ui/button"
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { levelMove, relativeTime } from "@/lib/format"
import { useMediaQuery } from "@/lib/hooks"
import type { Course } from "@/lib/types"

interface MapDrawerProps {
  course: Course
  open: boolean
  onOpenChange: (open: boolean) => void
}

/** The full skill map, from the right on wide screens and from the bottom on phones. */
export function MapDrawer({ course, open, onOpenChange }: MapDrawerProps) {
  const wide = useMediaQuery("(min-width: 640px)")
  const map = course.map
  const changes = [...course.levelEvents].reverse().slice(0, 8)
  const nameOf = (id: string) => map?.subskills.find((s) => s.id === id)?.name ?? id

  return (
    <Sheet open={open} onOpenChange={(o) => onOpenChange(o)}>
      <SheetContent side={wide ? "right" : "bottom"}>
        <SheetHeader className="sticky top-0 z-10 bg-popover">
          <div className="min-w-0">
            <SheetTitle>Skill map</SheetTitle>
            <SheetDescription className="mt-1">
              {course.topic}. Target {course.target}/5.
              {map ? ` Overall ${map.overall}%.` : ""}
            </SheetDescription>
          </div>
          <SheetClose render={<Button variant="quiet" size="icon-sm" className="-mt-1 -mr-2" aria-label="Close the skill map" />}>
            <X aria-hidden />
          </SheetClose>
        </SheetHeader>

        <div className="flex flex-col gap-8 px-6 pb-8">
          {map ? (
            <ul className="divide-y divide-rule">
              {map.subskills.map((s) => (
                <li key={s.id}>
                  <SubskillRow s={s} focus={s.id === map.focus} target={course.target} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">The map appears when placement ends.</p>
          )}

          {changes.length > 0 && (
            <section aria-labelledby="drawer-changes">
              <h3 id="drawer-changes" className="mb-2 text-sm font-semibold text-foreground">
                Level changes
              </h3>
              <ol className="flex flex-col gap-3">
                {changes.map((e, i) => (
                  <li key={`${e.subskillId}-${e.at}-${i}`} className="text-sm">
                    <div className="flex items-baseline justify-between gap-4">
                      <span className="font-medium text-foreground">{e.name}</span>
                      <span className="shrink-0 text-label text-muted-foreground">{relativeTime(e.at)}</span>
                    </div>
                    <p className="text-mark tabular-nums">
                      {levelMove(e.from, e.to)}
                      {e.evidence ? <span className="text-foreground-2">: {trimStop(e.evidence)}.</span> : null}
                    </p>
                  </li>
                ))}
              </ol>
            </section>
          )}

          {course.misconceptions.length > 0 && (
            <section aria-labelledby="drawer-misconceptions">
              <h3 id="drawer-misconceptions" className="mb-2 text-sm font-semibold text-foreground">
                Misconceptions noted
              </h3>
              <ul className="flex flex-col gap-3">
                {course.misconceptions.map((m, i) => (
                  <li key={`${m.subskillId}-${m.at}-${i}`} className="text-sm">
                    <span className="font-medium text-foreground">{nameOf(m.subskillId)}</span>
                    <p className="text-foreground-2">{m.text}</p>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </SheetContent>
    </Sheet>
  )
}
