import { useMemo, useState } from "react"
import { Map as MapIcon } from "lucide-react"

import { CodeBlock, Markdown } from "@/components/markdown"
import { Button } from "@/components/ui/button"
import { Kbd } from "@/components/ui/kbd"
import { layoutTutorText, type ViewBlock } from "@/lib/display"
import type { Turn } from "@/lib/types"
import { cn } from "@/lib/utils"

/** What the tutor's ASCII map turns into: a pointer to the drawer, the raw text, or nothing. */
export type MapMode = "button" | "raw" | "hide"

interface TutorMessageProps {
  text: string
  streaming?: boolean
  maps: MapMode
  onOpenMap?: () => void
  /** The reveal and the summary: everything at reading size, with no separate question. */
  flat?: boolean
}

/**
 * The current tutor message. The question is set large at full contrast; what
 * comes before it is set smaller in the second ink. While streaming, text
 * arrives a sentence at a time, and each sentence keeps its key so it fades in
 * once and never again.
 */
export function TutorMessage({ text, streaming = false, maps, onOpenMap, flat = false }: TutorMessageProps) {
  const layout = useMemo(() => layoutTutorText(text, streaming), [text, streaming])
  const keep = (bs: ViewBlock[]) => (maps === "hide" ? bs.filter((b) => b.type !== "map") : bs)
  const preamble = keep(flat ? [...layout.preamble, ...layout.question] : layout.preamble)
  const question = keep(flat ? [] : layout.question)
  // A finished message with no question (a summary, a closing note) is the focal text itself.
  const focal = flat || (!streaming && question.length === 0)
  const render = (b: ViewBlock) => <BlockView key={b.key} block={b} maps={maps} onOpenMap={onOpenMap} />

  return (
    <div className="flex flex-col gap-6">
      {preamble.length > 0 && (
        <div
          className={cn(
            "tutor-text text-preamble transition-colors duration-200 ease-out",
            focal && !flat ? "text-foreground" : "text-foreground-2"
          )}
        >
          {preamble.map(render)}
        </div>
      )}
      {question.length > 0 && (
        <div data-slot="question" className="tutor-text text-question text-foreground sm:text-question-lg">
          {question.map(render)}
        </div>
      )}
    </div>
  )
}

function BlockView({ block, maps, onOpenMap }: { block: ViewBlock; maps: MapMode; onOpenMap?: () => void }) {
  if (block.type === "map") {
    if (maps === "hide") return null
    if (maps === "raw") return <CodeBlock code={block.text} lang="text" />
    return (
      <div>
        <Button variant="outline" size="sm" className="font-sans" onClick={onOpenMap} aria-keyshortcuts="M">
          <MapIcon aria-hidden />
          Open the skill map
          <Kbd>M</Kbd>
        </Button>
      </div>
    )
  }
  if (block.sentences) {
    const offset = block.sentenceOffset ?? 0
    return (
      <p>
        {block.sentences.map((s, i) => (
          <span key={`${block.key}:${offset + i}`} className="sentence-in">
            <Markdown inline text={s} />
          </span>
        ))}
      </p>
    )
  }
  return <Markdown text={block.text} />
}

/** How a learner's command reads in the history, instead of the raw command text. */
export function commandLabel(t: Turn): string | undefined {
  switch (t.kind) {
    case "start": {
      const target = /5\/5/.test(t.text) ? 5 : 4
      return `Started the course, target ${target}/5`
    }
    case "harder":
      return "Asked for a harder question"
    case "easier":
      return "Asked for an easier question"
    case "just-tell-me":
      return "Asked for the answer"
    case "pick-start": {
      const m = /^Let's start with (.+?)( instead)?\.$/.exec(t.text.trim())
      return m ? `Chose to start with ${m[1]}` : "Chose where to start"
    }
    case "resume":
      return "Resumed from a save block"
    case "skip-final":
      return "Skipped to the final (demo)"
    default:
      return undefined
  }
}

/** Earlier turns, in the muted ink. The last three show; the rest fold away. */
export function History({ turns, keepVisible = 3 }: { turns: Turn[]; keepVisible?: number }) {
  const [expanded, setExpanded] = useState(false)
  if (!turns.length) return null
  const shown = expanded ? turns : turns.slice(-keepVisible)
  const hidden = turns.length - shown.length
  return (
    <section aria-label="Earlier in this course" className="flex flex-col gap-6">
      {(hidden > 0 || expanded) && turns.length > keepVisible && (
        <Button
          variant="quiet"
          size="sm"
          className="-ml-2.5 self-start"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
        >
          {expanded ? "Hide earlier turns" : `Show ${hidden} earlier ${hidden === 1 ? "turn" : "turns"}`}
        </Button>
      )}
      {shown.map((t) => (
        <HistoryTurn key={t.id} turn={t} />
      ))}
    </section>
  )
}

function HistoryTurn({ turn }: { turn: Turn }) {
  if (turn.role === "user") {
    const label = commandLabel(turn)
    if (label) {
      return (
        <p className="text-label text-muted-foreground">
          <span className="sr-only">You: </span>
          {label}
        </p>
      )
    }
    return (
      <div className="border-l-2 border-rule pl-4">
        <p className="text-[0.9375rem] whitespace-pre-wrap text-muted-foreground">
          <span className="sr-only">You: </span>
          {turn.text}
        </p>
      </div>
    )
  }
  return <HistoryTutor text={turn.text} interrupted={turn.interrupted} />
}

/** A tutor reply in the muted ink: earlier turns, and a reply that broke off. Maps stay in the drawer. */
export function HistoryTutor({ text, interrupted }: { text: string; interrupted?: boolean }) {
  const blocks = useMemo(() => {
    const { preamble, question } = layoutTutorText(text)
    return [...preamble, ...question].filter((b) => b.type !== "map")
  }, [text])
  if (!blocks.length && !interrupted) return null
  return (
    <div>
      <span className="sr-only">Tutor: </span>
      <div className="tutor-text text-base text-muted-foreground">
        {blocks.map((b) => (
          <Markdown key={b.key} text={b.text} />
        ))}
        {interrupted && <p className="font-sans text-label">This reply broke off.</p>}
      </div>
    </div>
  )
}
