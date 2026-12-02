import { useEffect } from "react"
import { Link, NavLink, Outlet, ScrollRestoration, useLocation, useNavigate } from "react-router"

import { SKILL_URL } from "@/lib/adapter"
import { DESKTOP, desktopBridge, RELEASES_URL } from "@/lib/platform"
import { GLOSS, PRONUNCIATION, REPO_URL } from "@/lib/site"
import { cn } from "@/lib/utils"

const navLink =
  "inline-flex h-11 items-center rounded-md px-2.5 text-sm text-muted-foreground outline-none focus-ring transition-colors duration-150 ease-out hover:text-foreground aria-[current=page]:font-medium aria-[current=page]:text-foreground"

export function AppShell() {
  const navigate = useNavigate()
  const location = useLocation()
  // The Mac app's menu: Elenchus > Settings… (⌘,).
  useEffect(
    () =>
      desktopBridge()?.onMenu((command) => {
        if (command === "settings")
          void navigate("/settings", { state: { fromMenu: true }, replace: window.location.pathname === "/settings" })
      }),
    [navigate]
  )
  // A page opened from the native menu has no link to keep focus on, and the
  // control that had it is gone: start at the page instead of the body.
  useEffect(() => {
    if ((location.state as { fromMenu?: boolean } | null)?.fromMenu)
      document.getElementById("main")?.focus({ preventScroll: true })
  }, [location])
  return (
    <>
      <a
        href="#main"
        onClick={(e) => {
          e.preventDefault()
          document.getElementById("main")?.focus()
        }}
        className="fixed top-2 left-2 z-[60] -translate-y-16 rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground outline-none focus-ring focus-visible:translate-y-0"
      >
        Skip to content
      </a>
      <header className="mx-auto flex h-14 w-full max-w-column items-center justify-between px-6">
        <Link
          to="/"
          className="-ml-1 rounded-md px-1 py-1 font-heading text-[1.1875rem] font-semibold tracking-[-0.01em] text-foreground outline-none focus-ring"
        >
          Elenchus
        </Link>
        <nav aria-label="Main" className="-mr-2.5 flex items-center">
          <NavLink to="/library" className={navLink}>
            Library
          </NavLink>
          <NavLink to="/settings" className={navLink}>
            Settings
          </NavLink>
        </nav>
      </header>
      <Outlet />
      <ScrollRestoration />
    </>
  )
}

/** The column every route sits in. */
export function Page({ className, children, ...props }: React.ComponentProps<"main">) {
  return (
    <main
      id="main"
      tabIndex={-1}
      className={cn("mx-auto w-full max-w-column px-6 pt-10 pb-24 outline-none sm:pt-16", className)}
      {...props}
    >
      {children}
    </main>
  )
}

const footLink = "underline hover:text-foreground"

export function SiteFooter({ className }: { className?: string }) {
  return (
    <footer className={cn("text-label text-muted-foreground", className)}>
      <div className="flex flex-col gap-1.5 border-t border-rule pt-6">
        <p>
          <dfn className="font-heading text-[0.875rem] font-semibold text-foreground-2 not-italic">Elenchus</dfn> (
          {PRONUNCIATION}): {GLOSS}.
        </p>
        <p>
          The tutor is Jane Street’s{" "}
          <a href={SKILL_URL} target="_blank" rel="noreferrer" className={footLink}>
            socratic-tutor skill
          </a>{" "}
          (MIT), run unmodified.{" "}
          <a href={REPO_URL} target="_blank" rel="noreferrer" className={footLink}>
            Source code
          </a>
          . Not affiliated with Jane Street.
        </p>
        {!DESKTOP && (
          <p>
            <a href={RELEASES_URL} target="_blank" rel="noreferrer" className={footLink}>
              Elenchus for Mac
            </a>{" "}
            runs the same tutor on your GitHub Copilot plan, with no API key.
          </p>
        )}
      </div>
    </footer>
  )
}
