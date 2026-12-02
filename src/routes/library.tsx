import { Link, useNavigate } from "react-router"

import { Page } from "@/components/app-shell"
import { CourseRow } from "@/components/course-row"
import { Button, buttonVariants } from "@/components/ui/button"
import { Empty, EmptyContent, EmptyDescription, EmptyTitle } from "@/components/ui/empty"
import { useCourses, useDocumentTitle } from "@/lib/hooks"
import { HERE } from "@/lib/platform"
import { startDemo } from "@/routes/start"

export default function LibraryRoute() {
  const courses = useCourses()
  const navigate = useNavigate()
  useDocumentTitle("Library")

  return (
    <Page>
      <div className="flex items-center justify-between gap-4">
        <h1 className="font-heading text-title-sm leading-tight font-semibold text-foreground">Library</h1>
        {courses && courses.length > 0 && (
          <Link to="/" className={buttonVariants({ variant: "outline", size: "sm" })}>
            New course
          </Link>
        )}
      </div>

      {courses === undefined ? null : courses.length === 0 ? (
        <Empty className="mt-8">
          <EmptyTitle>No courses yet.</EmptyTitle>
          <EmptyDescription>
            Each course you start is kept here, {HERE}, with its map and every turn. Open one to pick up at its
            pending question.
          </EmptyDescription>
          <EmptyContent>
            <Link to="/" className={buttonVariants()}>
              Start a course
            </Link>
            <Button variant="outline" onClick={() => void startDemo(navigate)}>
              Try the scripted demo
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <>
          <p className="mt-2 text-label text-muted-foreground">
            {courses.length === 1 ? "1 course" : `${courses.length} courses`}, most recent first.
            Stored {HERE} only.
          </p>
          <ul className="mt-4 divide-y divide-rule border-y border-rule">
            {courses.map((c) => (
              <CourseRow key={c.id} course={c} withMenu />
            ))}
          </ul>
        </>
      )}
    </Page>
  )
}
