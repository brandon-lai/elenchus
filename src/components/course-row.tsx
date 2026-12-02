import { Link } from "react-router"

import { CourseMenu } from "@/components/course-menu"
import { courseProgress, percent, PHASE_LABEL, relativeTime } from "@/lib/format"
import type { Course } from "@/lib/types"
import { cn } from "@/lib/utils"

/** Progress toward the target: pencil until it's reached, then ink. */
export function ProgressBar({ value, className }: { value: number; className?: string }) {
  const v = Math.max(0, Math.min(1, value))
  return (
    <span aria-hidden className={cn("relative block h-1 overflow-hidden rounded-[1px] bg-level-track", className)}>
      <span
        className={cn("absolute inset-0 origin-left", v >= 1 ? "bg-level-ink" : "bg-level-pencil")}
        style={{ scale: `${v} 1` }}
      />
    </span>
  )
}

/** One course in a list. The whole row opens it; the menu sits above the link. */
export function CourseRow({ course, withMenu = false }: { course: Course; withMenu?: boolean }) {
  const progress = courseProgress(course)
  const status = course.phase === "complete" ? "Complete" : PHASE_LABEL[course.phase]
  return (
    <li className="relative flex items-start gap-4 py-4">
      <div className="min-w-0 flex-1">
        <Link
          to={`/c/${course.id}`}
          className="font-heading text-[1.0625rem] font-medium text-foreground outline-none after:absolute after:inset-0 after:rounded-md after:content-[''] focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-ring hover:underline"
        >
          {course.topic}
        </Link>
        <p className="mt-1 flex flex-wrap gap-x-3 text-label text-muted-foreground">
          <span>{status}</span>
          <span className="tabular-nums">
            {percent(progress)} toward {course.target}/5
          </span>
          <span>Last studied {relativeTime(course.lastActiveAt)}</span>
          {course.provider === "scripted" && <span>Scripted demo</span>}
        </p>
        <ProgressBar value={progress} className="mt-3 max-w-60" />
      </div>
      {withMenu && <CourseMenu variant="row" course={course} className="relative z-10 -mr-2 shrink-0" />}
    </li>
  )
}
