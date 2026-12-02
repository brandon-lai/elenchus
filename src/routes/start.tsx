import { useEffect, useId, useRef, useState } from "react"
import { Link, useNavigate } from "react-router"
import { Collapsible } from "@base-ui/react/collapsible"
import { ChevronRight } from "lucide-react"

import { Page, SiteFooter } from "@/components/app-shell"
import { CopilotNotice, copilotProblem } from "@/components/copilot-notice"
import { CourseRow } from "@/components/course-row"
import { Alert, AlertActions, AlertDescription } from "@/components/ui/alert"
import { Button, buttonVariants } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Segmented, SegmentedItem } from "@/components/ui/segmented"
import { Textarea } from "@/components/ui/textarea"
import { firstMessage } from "@/lib/adapter"
import { copilotModelFor, refreshCopilot, useCopilot } from "@/lib/copilot"
import { createCourse, lastOpenCourse } from "@/lib/db"
import { clearResumeOnStart, resumeOnStart } from "@/lib/launch"
import { useCourses, useDocumentTitle, useKeys, useSettings } from "@/lib/hooks"
import { parseMap } from "@/lib/mapParser"
import { DESKTOP } from "@/lib/platform"
import { resumeMessage } from "@/lib/prompt"
import { DEFAULT_SETTINGS, providerName } from "@/lib/providers"
import { sendTurn } from "@/lib/runner"
import { DEMO_MODEL, DEMO_TOPIC } from "@/lib/scripted"
import type { Target } from "@/lib/types"
import { cn } from "@/lib/utils"

const STARTERS = [
  "How Postgres uses indexes",
  "Options pricing and the Greeks",
  "Bayes' theorem in practice",
  "How TCP controls congestion",
  "Big-O and amortized analysis",
  "The French subjunctive",
]

export async function startDemo(navigate: (to: string) => void) {
  const course = await createCourse({ topic: DEMO_TOPIC, target: 4, provider: "scripted", model: DEMO_MODEL, scripted: true })
  navigate(`/c/${course.id}`)
  void sendTurn(course.id, firstMessage(DEMO_TOPIC, 4), "start")
}

/** The topic a pasted block is about: its map title, a "Topic:" line, or its first line. */
function topicOfBlock(block: string): string {
  const fromMap = parseMap(block)?.topic?.trim()
  if (fromMap) return fromMap
  const line = /^\s*topic:\s*(.+)$/im.exec(block)?.[1]?.trim()
  if (line) return line
  const first = block.split("\n").find((l) => l.trim())?.trim() ?? "Resumed course"
  return first.replace(/^[#*\s=-]+|[#*\s=-]+$/g, "").slice(0, 80) || "Resumed course"
}

export default function StartRoute() {
  const navigate = useNavigate()
  const settings = useSettings()
  const keys = useKeys()
  const copilot = useCopilot()
  const courses = useCourses()
  const [checking, setChecking] = useState(resumeOnStart)
  const [topic, setTopic] = useState("")
  const [target, setTarget] = useState<Target>(4)
  const [emptyTried, setEmptyTried] = useState(false)
  // Each Start pressed without a key (or, in the Mac app, without Copilot): the
  // topic it was for, and a count that replays the notice's fade so a repeat
  // press still visibly answers.
  const [keyTried, setKeyTried] = useState<{ topic: string; n: number }>()
  const keyLinkRef = useRef<HTMLAnchorElement>(null)
  const checkRef = useRef<HTMLButtonElement>(null)
  const [announce, setAnnounce] = useState("")
  const [block, setBlock] = useState("")
  const [busy, setBusy] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const id = useId()
  useDocumentTitle(undefined)

  // Daily return: opening the app lands on the last course, at its pending question.
  useEffect(() => {
    if (!checking) return
    let live = true
    lastOpenCourse().then(
      (c) => {
        if (!live) return
        clearResumeOnStart()
        if (c) navigate(`/c/${c.id}`, { replace: true })
        else setChecking(false)
      },
      () => {
        if (!live) return
        clearResumeOnStart()
        setChecking(false)
      }
    )
    return () => {
      live = false
    }
  }, [checking, navigate])

  const s = settings ?? DEFAULT_SETTINGS
  const hasKey = keys[s.provider]
  const anyKey = Object.values(keys).some(Boolean)
  const recent = (courses ?? []).slice(0, 3)
  // The Mac app runs the tutor on GitHub Copilot instead of a key.
  const problem = DESKTOP ? copilotProblem(copilot, keyTried?.topic) : undefined
  const canRun = DESKTOP ? copilot.auth?.state === "signed-in" && !!copilot.models?.models.length : hasKey
  const firstCheck = DESKTOP && !copilot.auth

  // Start without a key hands focus to the way out; the link's description
  // reads the notice, so a screen reader hears what was blocked and why.
  useEffect(() => {
    if (!keyTried) return
    if (DESKTOP) checkRef.current?.focus()
    else keyLinkRef.current?.focus()
  }, [keyTried])

  const say = (text: string) => {
    setAnnounce("")
    requestAnimationFrame(() => setAnnounce(text))
  }

  const checkAgain = async () => {
    const next = await refreshCopilot({ force: true })
    const still = copilotProblem(next)
    if (still) {
      say(`Checked again. ${still.text}`)
      return
    }
    setKeyTried(undefined)
    inputRef.current?.focus()
    say(next.auth?.state === "signed-in" && next.auth.login ? `Signed in as ${next.auth.login}. Ready to start.` : "Ready to start.")
  }

  const begin = async (e: React.FormEvent) => {
    e.preventDefault()
    if (busy) return
    const t = topic.trim()
    if (!t) {
      setEmptyTried(true)
      inputRef.current?.focus()
      return
    }
    const refuse = () => setKeyTried((k) => ({ topic: t.length > 80 ? `${t.slice(0, 79)}…` : t, n: (k?.n ?? 0) + 1 }))
    if (DESKTOP) {
      setBusy(true)
      const r = await copilotModelFor(s.copilotModel)
      if ("error" in r) {
        setBusy(false)
        refuse()
        return
      }
      const course = await createCourse({ topic: t, target, provider: "copilot", model: r.model })
      navigate(`/c/${course.id}`)
      void sendTurn(course.id, firstMessage(t, target), "start")
      return
    }
    if (!hasKey) {
      refuse()
      return
    }
    setBusy(true)
    const course = await createCourse({ topic: t, target, provider: s.provider, model: s.models[s.provider] })
    navigate(`/c/${course.id}`)
    void sendTurn(course.id, firstMessage(t, target), "start")
  }

  const resume = async () => {
    const text = block.trim()
    if (!text || busy) return
    setBusy(true)
    const live = DESKTOP ? await copilotModelFor(s.copilotModel) : undefined
    const scripted = DESKTOP ? !live || "error" in live : !hasKey
    const course = await createCourse({
      topic: topicOfBlock(text),
      target: /target[^\n]*5\s*\/\s*5/i.test(text) ? 5 : 4,
      provider: scripted ? "scripted" : DESKTOP ? "copilot" : s.provider,
      model: scripted ? DEMO_MODEL : live && "model" in live ? live.model : s.models[s.provider],
      scripted,
    })
    navigate(`/c/${course.id}`)
    void sendTurn(course.id, resumeMessage(text), "resume")
  }

  if (checking) return <Page aria-busy="true" />

  return (
    <Page className="flex min-h-[calc(100dvh-3.5rem)] flex-col">
      <form onSubmit={begin} noValidate>
        <h1 className="font-heading text-title-sm leading-tight font-semibold tracking-[-0.015em] text-foreground sm:text-title">
          <label htmlFor={`${id}-topic`}>What do you want to master?</label>
        </h1>
        <div className="mt-6 flex flex-col gap-2 sm:flex-row">
          <Input
            ref={inputRef}
            id={`${id}-topic`}
            value={topic}
            onChange={(e) => {
              setTopic(e.target.value)
              if (emptyTried) setEmptyTried(false)
            }}
            placeholder="A topic, a skill, a paper"
            autoComplete="off"
            enterKeyHint="go"
            aria-invalid={emptyTried || undefined}
            aria-describedby={emptyTried ? `${id}-empty` : undefined}
            className="h-11 text-base sm:flex-1 md:text-base"
          />
          {/* Focusable while busy: the Mac app may re-check Copilot first, and a
              disabled button would drop keyboard focus to the page. */}
          <Button type="submit" size="lg" disabled={busy} focusableWhenDisabled>
            Start
          </Button>
        </div>
        {emptyTried && (
          <p id={`${id}-empty`} className="mt-2 text-sm text-destructive">
            Type a topic to start.
          </p>
        )}

        <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
          <span id={`${id}-target`} className="text-sm font-medium text-foreground">
            Target
          </span>
          <Segmented
            aria-labelledby={`${id}-target`}
            value={target}
            onValueChange={(v) => setTarget(v as Target)}
          >
            <SegmentedItem value={4}>Solid 4/5</SegmentedItem>
            <SegmentedItem value={5}>Mastery 5/5</SegmentedItem>
          </Segmented>
          <p className="text-label text-muted-foreground">
            {target === 4 ? "You can do it on your own." : "You can teach it and handle the edge cases."}
          </p>
        </div>
      </form>

      {DESKTOP && problem && (
        <CopilotNotice
          key={keyTried?.n ?? 0}
          ref={checkRef}
          problem={problem}
          checking={copilot.checking}
          onCheck={() => void checkAgain()}
          onDemo={() => void startDemo(navigate)}
          descriptionId={`${id}-key`}
          replay={!!keyTried}
          describedByNotice={!!keyTried}
        />
      )}
      {DESKTOP && (
        <p role="status" className="sr-only">
          {announce}
        </p>
      )}

      {!DESKTOP && settings && !hasKey && (
        <Alert key={keyTried?.n ?? 0} className={cn("mt-8", keyTried && "note-in")}>
          <AlertDescription id={`${id}-key`}>
            {keyTried
              ? anyKey
                ? `To start “${keyTried.topic}”, Elenchus needs a ${providerName(s.provider)} key in this browser. Add one, or switch providers in Settings.`
                : `To start “${keyTried.topic}”, add your own API key from Anthropic, OpenAI or Google. The key stays in this browser and goes only to the provider.`
              : anyKey
                ? `Elenchus is set to ${providerName(s.provider)}, and there’s no ${providerName(s.provider)} key in this browser. Add one, or switch providers in Settings.`
                : "Elenchus runs on your own API key from Anthropic, OpenAI or Google. The key stays in this browser and goes only to the provider."}
          </AlertDescription>
          <AlertActions>
            <Link
              ref={keyLinkRef}
              to="/settings"
              aria-describedby={keyTried ? `${id}-key` : undefined}
              className={buttonVariants({ size: "sm", variant: "outline" })}
            >
              Add a key
            </Link>
            <Button size="sm" variant="outline" onClick={() => void startDemo(navigate)}>
              Try the scripted demo
            </Button>
          </AlertActions>
        </Alert>
      )}

      <section aria-labelledby={`${id}-starters`} className="mt-12">
        <h2 id={`${id}-starters`} className="text-sm font-medium text-foreground">
          Or start from one of these
        </h2>
        <ul className="mt-3 flex flex-wrap gap-2">
          {STARTERS.map((t) => (
            <li key={t}>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setTopic(t)
                  setEmptyTried(false)
                  inputRef.current?.focus()
                }}
              >
                {t}
              </Button>
            </li>
          ))}
        </ul>
      </section>

      {recent.length > 0 && (
        <section aria-labelledby={`${id}-recent`} className="mt-12">
          <div className="flex items-baseline justify-between gap-4">
            <h2 id={`${id}-recent`} className="text-sm font-medium text-foreground">
              Recent courses
            </h2>
            {(courses?.length ?? 0) > recent.length && (
              <Link to="/library" className="text-sm text-muted-foreground underline hover:text-foreground">
                All {courses?.length} courses
              </Link>
            )}
          </div>
          <ul className="mt-1 divide-y divide-rule">
            {recent.map((c) => (
              <CourseRow key={c.id} course={c} />
            ))}
          </ul>
        </section>
      )}

      <Collapsible.Root className="mt-12">
        <Collapsible.Trigger className="group -ml-2.5 inline-flex h-9 items-center gap-1.5 rounded-md px-2.5 text-sm font-medium text-foreground outline-none focus-ring transition-colors duration-150 ease-out hover:bg-secondary pointer-coarse:h-11">
          <ChevronRight
            aria-hidden
            className="size-4 stroke-[1.75] transition-transform duration-150 ease-out group-data-[panel-open]:rotate-90"
          />
          Resume from a save block
        </Collapsible.Trigger>
        <Collapsible.Panel className="note-in pt-3">
          <p id={`${id}-block-hint`} className="text-sm text-foreground-2">
            Paste a “save state” block from a chat with the skill, or one you copied from Elenchus. The tutor picks up
            where it left off, with no new placement.
          </p>
          <label htmlFor={`${id}-block`} className="sr-only">
            Save block
          </label>
          <Textarea
            id={`${id}-block`}
            value={block}
            onChange={(e) => setBlock(e.target.value)}
            rows={5}
            spellCheck={false}
            aria-describedby={`${id}-block-hint`}
            placeholder={"Topic: How Postgres uses indexes\nB-tree basics  4/5\n…"}
            className="mt-3 max-h-80 font-mono text-[0.8125rem] leading-relaxed md:text-[0.8125rem]"
          />
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <Button
              size="sm"
              variant="secondary"
              disabled={!block.trim() || busy || firstCheck}
              focusableWhenDisabled={busy}
              onClick={() => void resume()}
            >
              {canRun || firstCheck ? "Resume" : "Resume in the scripted demo"}
            </Button>
            {!canRun && !firstCheck && (
              <span className="text-label text-muted-foreground">
                {DESKTOP
                  ? "Until Elenchus can reach GitHub Copilot, the demo’s pre-written questions continue it."
                  : "Without a key, the demo’s pre-written questions continue it."}
              </span>
            )}
          </div>
        </Collapsible.Panel>
      </Collapsible.Root>

      <SiteFooter className="mt-auto pt-16" />
    </Page>
  )
}
