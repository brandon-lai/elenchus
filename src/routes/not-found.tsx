import { isRouteErrorResponse, Link, useRouteError } from "react-router"

import { Page } from "@/components/app-shell"
import { buttonVariants } from "@/components/ui/button"
import { useDocumentTitle } from "@/lib/hooks"

export default function NotFoundRoute() {
  useDocumentTitle("Page not found")
  return (
    <Page>
      <h1 className="font-heading text-title-sm leading-tight font-semibold text-foreground">There’s no page at this address</h1>
      <p className="mt-3 max-w-prose text-[0.9375rem] text-foreground-2">
        Check the link, or go back to your courses. A course link only opens in the browser that started the course.
      </p>
      <div className="mt-6 flex flex-wrap gap-2">
        <Link to="/" className={buttonVariants()}>
          Start a course
        </Link>
        <Link to="/library" className={buttonVariants({ variant: "outline" })}>
          Open the library
        </Link>
      </div>
    </Page>
  )
}

export function RouteError() {
  const error = useRouteError()
  useDocumentTitle("Something broke")
  if (isRouteErrorResponse(error) && error.status === 404) return <NotFoundRoute />
  return (
    <main id="main" className="mx-auto w-full max-w-column px-6 pt-16 pb-24">
      <h1 className="font-heading text-title-sm leading-tight font-semibold text-foreground">This screen broke</h1>
      <p className="mt-3 max-w-prose text-[0.9375rem] text-foreground-2">
        Your courses are saved in this browser and weren’t touched. Reload to try again.
      </p>
      <p className="mt-2 font-mono text-[0.8125rem] text-muted-foreground">
        {error instanceof Error ? error.message : String(error ?? "")}
      </p>
      <div className="mt-6 flex flex-wrap gap-2">
        <button type="button" className={buttonVariants()} onClick={() => location.reload()}>
          Reload
        </button>
        <a href="/library" className={buttonVariants({ variant: "outline" })}>
          Open the library
        </a>
      </div>
    </main>
  )
}
