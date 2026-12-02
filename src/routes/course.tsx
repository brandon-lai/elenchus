import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import { Link, useParams } from "react-router"

import { Page } from "@/components/app-shell"
import { Complete } from "@/components/complete"
import { CommandRow, Composer, type Command } from "@/components/composer"
import { CourseMenu } from "@/components/course-menu"
import { focusOf, MapStrip, ReasonLine, spokenLevelChange } from "@/components/level"
import { MapDrawer } from "@/components/map-drawer"
import { DemoBanner, OfflineNotice, TurnErrorNotice } from "@/components/notices"
import { Reveal } from "@/components/reveal"
import { History, HistoryTutor, TutorMessage, type MapMode } from "@/components/tutor-message"
import { buttonVariants } from "@/components/ui/button"
import { COMMAND_TEXT, pickStartMessage } from "@/lib/adapter"
import { questionOf } from "@/lib/display"
import { PHASE_LABEL } from "@/lib/format"
import {
  hasMod,
  isTypingTarget,
  useCourse,
  useDocumentTitle,
  useDraft,
  useKeydown,
  useOnline,
  useReducedMotion,
  useTurns,
} from "@/lib/hooks"
import { DESKTOP } from "@/lib/platform"
import { markSession, retryTurn, sendTurn, stopTurn, useLiveTurn, withdrawTurn } from "@/lib/runner"
import type { Course, SkillMap, Turn, TurnKind } from "@/lib/types"

export default function CourseRoute() {
  const { id } = useParams()
  const course = useCourse(id)
  const turns = useTurns(id)
  useDocumentTitle(course ? course.topic : course === null ? "Course not found" : undefined)

  if (course === undefined || turns === undefined) return <Page aria-busy="true" />
  if (course === null) return <MissingCourse />
  return <CourseView key={course.id} course={course} turns={turns} />
}

function MissingCourse() {
  return (
    <Page>
      <h1 className="font-heading text-title-sm leading-tight font-semibold text-foreground">
        {DESKTOP ? "This course isn’t on this Mac" : "This course isn’t in this browser"}
      </h1>
      <p className="mt-3 max-w-prose text-[0.9375rem] text-foreground-2">
        {DESKTOP ? "Courses stay in the app that started them." : "Courses live in the browser that started them."} If you exported this one, import the file in Settings, or paste
        its save block on the start page.
      </p>
      <div className="mt-6 flex flex-wrap gap-2">
        <Link to="/library" className={buttonVariants()}>
          Open the library
        </Link>
        <Link to="/" className={buttonVariants({ variant: "outline" })}>
          Start a course
        </Link>
      </div>
    </Page>
  )
}

/** The count beside the phase label. `lead` drops on phones so the course title keeps room. */
function phaseProgress(course: Course): { lead?: string; count: string } | undefined {
  const p = course.progress
  if (!p || (course.phase !== "placement" && course.phase !== "final")) return undefined
  if (!p.of) return { count: `Question ${p.n}` }
  return course.phase === "final" ? { lead: "Question", count: `${p.n} of ${p.of}` } : { count: `${p.n} of ${p.of}` }
}

/** What the screen shows as "now": a reply arriving, a reply that failed, or the question to answer. */
type Mode = "live" | "failed" | "normal"

function CourseView({ course, turns }: { course: Course; turns: Turn[] }) {
  const { live, error } = useLiveTurn(course.id)
  const online = useOnline()
  const reduced = useReducedMotion()
  const [draft, setDraft] = useDraft(course.id)
  const [drawer, setDrawer] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [replying, setReplying] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const barRef = useRef<HTMLDivElement>(null)
  const currentRef = useRef<HTMLElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const draftRef = useRef(draft)
  draftRef.current = draft

  useEffect(() => markSession(course.id), [course.id])

  const scripted = course.provider === "scripted"
  const running = live?.status === "waiting" || live?.status === "streaming"
  const settledPending = live?.status === "settled" && !turns.some((t) => t.id === live.turnId)
  const clean = turns.filter((t) => !t.interrupted)
  const lastClean = clean.at(-1)
  const mode: Mode = running || settledPending ? "live" : lastClean?.role === "user" ? "failed" : "normal"
  const pending = mode === "normal" && lastClean?.role === "assistant" ? lastClean : undefined
  const history = pending ? clean.slice(0, -1) : clean
  const partial =
    mode === "failed" && lastClean ? turns.filter((t) => t.interrupted && t.index > lastClean.index).at(-1) : undefined
  const lastReply = clean.findLast((t) => t.role === "assistant")
  const reasons = lastReply ? course.levelEvents.filter((e) => e.at === lastReply.at) : []

  const phase = course.phase
  const map = course.map
  const reveal = course.revealPending && !!map && mode === "normal" && !!pending
  const complete = phase === "complete" && mode === "normal"
  const teaching = phase === "teaching" || phase === "review"
  const showStrip = !!map && teaching && !reveal
  const commandMode = reveal || complete || phase === "placement" ? undefined : phase === "final" ? "progress-only" : "full"
  const blocked = running || mode !== "normal"
  const locked = course.justTellMeLock
  const canSend = mode === "normal" && !!pending && (online || scripted)
  const failedTurn = mode === "failed" ? lastClean : undefined

  // The sticky bar's height feeds the scroll margin, so the question lands just below it.
  useLayoutEffect(() => {
    const bar = barRef.current
    const root = rootRef.current
    if (!bar || !root) return
    const set = () => root.style.setProperty("--bar-h", `${bar.offsetHeight}px`)
    set()
    const ro = new ResizeObserver(set)
    ro.observe(bar)
    return () => ro.disconnect()
  }, [])

  // Bring the current question up to eye level: on open, and each time an answer goes out.
  const scrollToCurrent = useCallback(
    (smooth: boolean) => {
      const el = currentRef.current
      if (!el) return
      if (el.getBoundingClientRect().top < window.innerHeight * 0.45) return
      el.style.minHeight = "calc(100dvh - var(--bar-h, 0px) - 3rem)"
      el.scrollIntoView({ block: "start", behavior: smooth && !reduced ? "smooth" : "auto" })
    },
    [reduced]
  )
  useEffect(() => {
    const raf = requestAnimationFrame(() => scrollToCurrent(false))
    return () => cancelAnimationFrame(raf)
    // Only on open.
  }, [])
  const waiting = live?.status === "waiting"
  useEffect(() => {
    if (waiting) scrollToCurrent(true)
  }, [waiting, scrollToCurrent])

  const announcement = useAnnouncer(course, pending, map)

  const send = async (text: string, kind: TurnKind) => {
    setConfirming(false)
    const r = await sendTurn(course.id, text, kind)
    if (r.restore && kind === "answer") restoreDraft(r.restore)
  }

  const restoreDraft = (text: string) => {
    const now = draftRef.current.trim()
    setDraft(now ? `${text}\n\n${now}` : text)
    requestAnimationFrame(() => {
      const ta = textareaRef.current
      if (!ta) return
      ta.focus()
      ta.setSelectionRange(text.length, text.length)
    })
  }

  const submitAnswer = () => {
    const text = draft.trim()
    if (!text || !canSend) return
    setDraft("")
    void send(text, "answer")
  }

  const runCommand = (c: Command) => {
    if (blocked) return
    void send(COMMAND_TEXT[c], c)
  }

  const editFailed = async () => {
    const kind = failedTurn?.kind ?? "answer"
    const text = await withdrawTurn(course.id)
    if (text && kind === "answer") restoreDraft(text)
  }

  useKeydown((e) => {
    if (e.defaultPrevented || e.repeat) return
    const target = e.target as HTMLElement | null
    if (target?.closest?.('[role="menu"],[role="listbox"],[role="alertdialog"]')) return
    const key = e.key.toLowerCase()
    if (hasMod(e) && !e.shiftKey && !e.altKey && key === "j") {
      // The course screen owns this shortcut even where the command is off,
      // so Ctrl+J never opens the browser's Downloads mid-placement instead.
      e.preventDefault()
      if (commandMode !== "full" || drawer) return
      if (blocked || locked) return
      if (confirming) runCommand("just-tell-me")
      else setConfirming(true)
      return
    }
    if (e.metaKey || e.ctrlKey || e.altKey || isTypingTarget(e.target)) return
    if (key === "m") {
      if (!map) return
      e.preventDefault()
      setDrawer((o) => !o)
      return
    }
    if (drawer || commandMode !== "full" || confirming) return
    if (e.key === "]" || e.key === "[") {
      e.preventDefault()
      runCommand(e.key === "]" ? "harder" : "easier")
    }
  })

  const phaseLabel = PHASE_LABEL[phase]
  const progressText = phaseProgress(course)
  const focus = focusOf(map)

  return (
    <div ref={rootRef} className="relative">
      <div ref={barRef} className="sticky top-0 z-20 border-b border-rule bg-background">
        {/* On touch the menu button is a full 44 px, as tall as its row. The
            4 px above it keep its focus ring inside the viewport once the bar
            pins to the top. Padding, not a margin on the row, which would
            collapse through to outside the sticky bar. */}
        <div className="mx-auto w-full max-w-column px-6 pointer-coarse:pt-1">
          <div className="flex h-11 items-center gap-3">
            <h1 className="min-w-0 flex-1 truncate text-sm font-medium text-foreground-2">{course.topic}</h1>
            {scripted && (
              <span className="shrink-0 rounded-sm bg-muted px-1.5 py-0.5 text-label font-medium text-foreground-2">
                <span className="sm:hidden">Demo</span>
                <span className="max-sm:hidden">Scripted demo</span>
              </span>
            )}
            <p className="shrink-0 text-label text-muted-foreground" data-phase={phase}>
              {phase === "final" ? (
                <span className="font-medium text-foreground-2">
                  <span className="sm:hidden">Final</span>
                  <span className="max-sm:hidden">{phaseLabel}</span>
                </span>
              ) : (
                <span className="font-medium text-foreground-2">{phaseLabel}</span>
              )}
              {progressText && (
                <>
                  {" "}
                  <span className="ml-1 tabular-nums">
                    {progressText.lead && <span className="max-sm:hidden">{progressText.lead} </span>}
                    {progressText.count}
                  </span>
                </>
              )}
            </p>
            <CourseMenu
              course={course}
              onShowMap={() => setDrawer(true)}
              onSkipFinal={blocked ? undefined : () => void send("Skip to the final assessment.", "skip-final")}
              className="-mr-2"
            />
          </div>
          {showStrip && map && (
            <div className="pb-2.5">
              <MapStrip map={map} onOpen={() => setDrawer(true)} shortcut="M" />
              <div className="mt-1 min-h-5">
                {reasons.length > 0 ? (
                  <ReasonLine key={lastReply?.id} events={reasons} />
                ) : focus ? (
                  <p className="text-label text-muted-foreground">
                    <span className="font-semibold text-mark">Focus</span>{" "}
                    <span className="ml-1 text-foreground-2">{focus.name}</span>{" "}
                    <span className="ml-1 tabular-nums">{focus.level}/5</span>
                  </p>
                ) : null}
              </div>
            </div>
          )}
        </div>
      </div>

      <Page className="pt-6 sm:pt-8">
        {(scripted || (!online && !scripted)) && (
          <div className="mb-8 flex flex-col gap-2">
            {scripted && <DemoBanner />}
            {!online && !scripted && <OfflineNotice />}
          </div>
        )}

        {complete ? (
          <Complete course={course} text={pending?.text} />
        ) : reveal && pending && map ? (
          <>
            <Reveal
              course={course as Course & { map: SkillMap }}
              text={pending.text}
              disabled={!canSend}
              onPick={(name, proposed) => void send(pickStartMessage(name, proposed), "pick-start")}
              replying={replying}
              onReply={() => {
                setReplying(true)
                requestAnimationFrame(() => textareaRef.current?.focus())
              }}
            />
            {replying && (
              <div className="mt-8">
                <Composer
                  draft={draft}
                  setDraft={setDraft}
                  canSend={canSend}
                  running={running}
                  onSend={submitAnswer}
                  onStop={() => stopTurn(course.id)}
                  textareaRef={textareaRef}
                />
              </div>
            )}
          </>
        ) : (
          <>
            <History turns={history} />
            <section
              ref={currentRef}
              aria-label="Current question"
              className="scroll-mt-[calc(var(--bar-h,0px)+3rem)]"
            >
              <div className={history.length ? "pt-12" : undefined}>
                {mode === "live" && live ? (
                  live.status === "waiting" ? (
                    <p role="status" className="text-preamble font-serif text-muted-foreground">
                      Waiting for the tutor’s reply.
                    </p>
                  ) : (
                    <TutorMessage
                      text={live.text}
                      streaming={live.status === "streaming"}
                      maps={mapMode(course)}
                      onOpenMap={() => setDrawer(true)}
                    />
                  )
                ) : mode === "failed" ? (
                  <div className="flex flex-col gap-6">
                    {/* What arrived before the error, muted: it isn't the question to answer. */}
                    {partial && <HistoryTutor text={partial.text} interrupted />}
                    <TurnErrorNotice
                      error={error}
                      onRetry={() => void retryTurn(course.id)}
                      onEdit={() => void editFailed()}
                      editLabel={editLabel(failedTurn?.kind)}
                    />
                  </div>
                ) : pending ? (
                  <TutorMessage text={pending.text} maps={mapMode(course)} onOpenMap={() => setDrawer(true)} />
                ) : (
                  <p role="status" className="text-preamble font-serif text-muted-foreground">
                    Waiting for the tutor’s reply.
                  </p>
                )}
              </div>

              <div className="mt-10 flex flex-col gap-3">
                <Composer
                  draft={draft}
                  setDraft={setDraft}
                  canSend={canSend}
                  running={running}
                  onSend={submitAnswer}
                  onStop={() => stopTurn(course.id)}
                  textareaRef={textareaRef}
                  note={
                    mode === "failed"
                      ? "Retry the reply above first. Your draft stays here."
                      : !online && !scripted
                        ? "Offline. Your draft stays here until you can send it."
                        : undefined
                  }
                />
                {commandMode && (
                  <CommandRow
                    mode={commandMode}
                    running={blocked}
                    locked={locked}
                    confirming={confirming}
                    setConfirming={setConfirming}
                    onCommand={runCommand}
                    onShowProgress={() => setDrawer(true)}
                    canShowProgress={!!map}
                  />
                )}
              </div>
            </section>
          </>
        )}
      </Page>

      <MapDrawer course={course} open={drawer} onOpenChange={setDrawer} />
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </div>
  )
}

/** The tutor's ASCII map: hidden until placement ends, then a link to the drawer (or the raw text, without a parsed map). */
function mapMode(course: Course): MapMode {
  if (course.phase === "placement") return "hide"
  return course.map ? "button" : "raw"
}

function editLabel(kind: TurnKind | undefined): string | undefined {
  if (!kind || kind === "answer") return "Edit answer"
  if (kind === "harder" || kind === "easier" || kind === "just-tell-me") return "Never mind"
  return undefined
}

/**
 * Words for screen readers when a new reply lands: level changes first (the
 * PRD requires them announced), then the phase if it moved, then the question.
 * Nothing on first render.
 */
function useAnnouncer(course: Course, pending: Turn | undefined, map: SkillMap | undefined): string {
  const [message, setMessage] = useState("")
  const seen = useRef<string | null | undefined>(undefined)
  const phaseRef = useRef(course.phase)
  useEffect(() => {
    const id = pending?.id ?? null
    if (seen.current === undefined) {
      seen.current = id
      phaseRef.current = course.phase
      return
    }
    if (id === seen.current || !pending) return
    seen.current = id
    const parts: string[] = []
    for (const e of course.levelEvents.filter((ev) => ev.at === pending.at)) parts.push(spokenLevelChange(e))
    if (course.phase !== phaseRef.current) {
      if (course.revealPending && map) parts.push("Placement is done. Your skill map is ready.")
      else if (course.phase === "final") parts.push("Final assessment.")
      else if (course.phase === "complete") parts.push("Course complete.")
    }
    phaseRef.current = course.phase
    const q = questionOf(pending.text)
    if (q) parts.push(q)
    setMessage(parts.join(" "))
  }, [pending, course, map])
  return message
}
