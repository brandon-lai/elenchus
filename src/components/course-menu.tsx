import { useEffect, useRef, useState } from "react"
import { useNavigate } from "react-router"
import { Ellipsis } from "lucide-react"

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { deleteCourse, turnsOf } from "@/lib/db"
import { courseMarkdown, download, mapImage, saveBlockFor } from "@/lib/exportCourse"
import { fileSlug } from "@/lib/format"
import { PLACE } from "@/lib/platform"
import { currentScheme } from "@/lib/theme"
import type { Course } from "@/lib/types"
import { cn } from "@/lib/utils"

export async function exportMarkdown(course: Course) {
  const turns = await turnsOf(course.id)
  download(courseMarkdown(course, turns), `${fileSlug(course.topic)}.md`)
}

export async function exportMapImage(course: Course) {
  const blob = await mapImage(course, currentScheme())
  download(blob, `${fileSlug(course.topic)}-skill-map.png`, "image/png")
}

interface CourseMenuProps {
  course: Course
  /** The session menu has everything; a library row has export and delete. */
  variant?: "session" | "row"
  onShowMap?: () => void
  onSkipFinal?: () => void
  className?: string
}

export function CourseMenu({ course, variant = "session", onShowMap, onSkipFinal, className }: CourseMenuProps) {
  const navigate = useNavigate()
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [copied, setCopied] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])

  const session = variant === "session"
  const canSkip =
    session && course.provider === "scripted" && (course.phase === "teaching" || course.phase === "review") && onSkipFinal

  const copySaveBlock = async () => {
    try {
      await navigator.clipboard.writeText(saveBlockFor(course))
      setCopied(true)
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => setCopied(false), 1500)
    } catch {
      download(saveBlockFor(course), `${fileSlug(course.topic)}-save-block.txt`, "text/plain;charset=utf-8")
    }
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="quiet"
              size="icon-sm"
              aria-label={session ? "Course options" : `Options for ${course.topic}`}
              className={cn(className)}
            />
          }
        >
          <Ellipsis aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent className="min-w-56">
          {session && course.map && onShowMap && (
            <DropdownMenuItem onClick={onShowMap}>
              Show skill map
              <DropdownMenuShortcut aria-hidden>M</DropdownMenuShortcut>
            </DropdownMenuItem>
          )}
          {session && (
            <DropdownMenuItem closeOnClick={false} onClick={copySaveBlock}>
              <span aria-live="polite">{copied ? "Copied save block" : "Copy save block"}</span>
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onClick={() => void exportMarkdown(course)}>Export as Markdown</DropdownMenuItem>
          {session && course.map && (
            <DropdownMenuItem onClick={() => void exportMapImage(course)}>Export map image</DropdownMenuItem>
          )}
          {canSkip && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={onSkipFinal}>Skip to the final (demo)</DropdownMenuItem>
            </>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onClick={() => setConfirmDelete(true)}>
            Delete course…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this course?</AlertDialogTitle>
            <AlertDialogDescription>
              “{course.topic}”, with its map and every turn, will be removed from {PLACE}. This can’t be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={async () => {
                await deleteCourse(course.id)
                setConfirmDelete(false)
                if (session) navigate("/library")
              }}
            >
              Delete course
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
