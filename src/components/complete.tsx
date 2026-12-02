import { Link } from "react-router"

import { exportMapImage, exportMarkdown } from "@/components/course-menu"
import { SubskillRow } from "@/components/level"
import { TutorMessage } from "@/components/tutor-message"
import { Button, buttonVariants } from "@/components/ui/button"
import { duration, formatDate, noWeakAreas, WEAK_AREAS_TITLE, weakAreas } from "@/lib/format"
import type { Course } from "@/lib/types"

/** Proof of mastery: the final map, what's still below the target, and the exports. */
export function Complete({ course, text }: { course: Course; text?: string }) {
  const map = course.map
  const weak = weakAreas(course)
  const nameOf = (id: string) => map?.subskills.find((s) => s.id === id)?.name ?? id

  return (
    <section aria-labelledby="complete-title" className="flex flex-col gap-10">
      <div>
        <h2 id="complete-title" className="font-heading text-title-sm leading-tight font-semibold text-foreground sm:text-title">
          Course complete
        </h2>
        <p className="mt-2 text-label text-muted-foreground">
          {course.completedAt ? `Finished ${formatDate(course.completedAt)}. ` : ""}Target {course.target}/5. Study time{" "}
          {duration(course.studyMs)}.
        </p>
      </div>

      {text?.trim() && <TutorMessage text={text} maps="hide" flat />}

      {map && (
        <section aria-labelledby="complete-map">
          <h3 id="complete-map" className="text-sm font-semibold text-foreground">
            Final map
          </h3>
          <ul className="mt-1 divide-y divide-rule">
            {map.subskills.map((s) => (
              <li key={s.id}>
                <SubskillRow s={s} target={course.target} />
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="complete-weak">
        <h3 id="complete-weak" className="text-sm font-semibold text-foreground">
          {WEAK_AREAS_TITLE}
        </h3>
        {weak.length > 0 ? (
          <ul className="mt-2 flex flex-col gap-2 text-[0.9375rem] text-foreground-2">
            {weak.map((w) => (
              <li key={w.id}>
                <span className="font-medium text-foreground">{w.name}.</span> {w.detail}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-[0.9375rem] text-foreground-2">{noWeakAreas(course.target)}</p>
        )}
      </section>

      {course.misconceptions.length > 0 && (
        <section aria-labelledby="complete-misconceptions">
          <h3 id="complete-misconceptions" className="text-sm font-semibold text-foreground">
            Misconceptions the tutor noted
          </h3>
          <ul className="mt-2 flex flex-col gap-2 text-[0.9375rem]">
            {course.misconceptions.map((m, i) => (
              <li key={`${m.subskillId}-${i}`} className="text-foreground-2">
                <span className="font-medium text-foreground">{nameOf(m.subskillId)}.</span> {m.text}
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="flex flex-wrap gap-2">
        <Button onClick={() => void exportMarkdown(course)}>Export as Markdown</Button>
        {map && (
          <Button variant="outline" onClick={() => void exportMapImage(course)}>
            Export map image
          </Button>
        )}
        <Link to="/" className={buttonVariants({ variant: "quiet" })}>
          Start another course
        </Link>
      </div>
    </section>
  )
}
