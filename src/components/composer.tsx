import { useEffect, useId, useRef } from "react"

import { Button } from "@/components/ui/button"
import { Kbd } from "@/components/ui/kbd"
import { Textarea } from "@/components/ui/textarea"
import { hasMod, MOD_LABEL } from "@/lib/hooks"
import { cn } from "@/lib/utils"

interface ComposerProps {
  draft: string
  setDraft: (v: string) => void
  /** False while a reply streams, offline, or while an answer waits on a retry. */
  canSend: boolean
  running: boolean
  onSend: () => void
  onStop: () => void
  /** Shown under the field instead of the shortcut hint, when sending is blocked. */
  note?: string
  textareaRef?: React.RefObject<HTMLTextAreaElement | null>
  placeholder?: string
}

/** The answer field. Enter adds a line; ⌘/Ctrl+Enter sends. Typing is always allowed. */
export function Composer({ draft, setDraft, canSend, running, onSend, onStop, note, textareaRef, placeholder = "Your answer" }: ComposerProps) {
  const id = useId()
  const hintId = `${id}-hint`
  const empty = !draft.trim()
  const submit = () => {
    if (!canSend || empty || running) return
    onSend()
  }
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      <label htmlFor={id} className="sr-only">
        Your answer
      </label>
      <Textarea
        id={id}
        ref={textareaRef}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && hasMod(e)) {
            e.preventDefault()
            submit()
          }
        }}
        placeholder={placeholder}
        rows={3}
        spellCheck
        aria-describedby={hintId}
        className="max-h-[50dvh] min-h-24 overflow-y-auto leading-relaxed"
      />
      <div className="flex min-h-9 items-center justify-between gap-4">
        <p id={hintId} className={cn("text-label text-muted-foreground", !note && "pointer-coarse:sr-only")}>
          {note ?? (
            <>
              <Kbd aria-hidden className="mr-1">
                {MOD_LABEL}
              </Kbd>
              <Kbd aria-hidden className="mr-1.5">
                Enter
              </Kbd>
              <span className="sr-only">{MOD_LABEL === "⌘" ? "Command" : "Control"} Enter </span>
              to send
            </>
          )}
        </p>
        {running ? (
          <Button type="button" variant="outline" onClick={onStop} className="ms-auto">
            Stop
          </Button>
        ) : (
          <Button
            type="submit"
            disabled={!canSend || empty}
            aria-keyshortcuts={MOD_LABEL === "⌘" ? "Meta+Enter" : "Control+Enter"}
            className="ms-auto"
          >
            Send
          </Button>
        )}
      </div>
    </form>
  )
}

export type Command = "harder" | "easier" | "just-tell-me"

interface CommandRowProps {
  /** Placement and the final keep only "Show progress", or nothing before there is a map. */
  mode: "full" | "progress-only"
  running: boolean
  locked: boolean
  confirming: boolean
  setConfirming: (v: boolean) => void
  onCommand: (c: Command) => void
  onShowProgress: () => void
  /** False until there's a map to show. */
  canShowProgress?: boolean
}

/** The skill's commands as controls. "Just tell me" asks first, since the skill allows it once per question. */
export function CommandRow({
  mode,
  running,
  locked,
  confirming,
  setConfirming,
  onCommand,
  onShowProgress,
  canShowProgress = true,
}: CommandRowProps) {
  const id = useId()
  const tellRef = useRef<HTMLButtonElement>(null)
  const askRef = useRef<HTMLButtonElement>(null)
  const opener = useRef<HTMLElement | null>(null)
  const wasOpen = useRef(false)

  // The confirm replaces the row, so closing it (cancel or send) unmounts the
  // focused button. Hand focus back to what opened it: the composer when ⌘J
  // was pressed there, otherwise the Just tell me button.
  useEffect(() => {
    if (confirming) {
      const prev = document.activeElement
      opener.current = prev instanceof HTMLElement && prev !== document.body ? prev : null
      wasOpen.current = true
      tellRef.current?.focus()
    } else if (wasOpen.current) {
      wasOpen.current = false
      const active = document.activeElement
      if (active && active !== document.body) return
      const back = opener.current?.isConnected ? opener.current : askRef.current
      opener.current = null
      back?.focus()
    }
  }, [confirming])

  const cancel = () => setConfirming(false)

  if (confirming) {
    return (
      <div
        role="group"
        aria-labelledby={`${id}-q`}
        className="note-in flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg bg-muted py-2 pr-2 pl-4"
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault()
            e.stopPropagation()
            cancel()
          }
        }}
      >
        <p id={`${id}-q`} className="text-sm text-foreground">
          Get the answer, then a similar question to check it?
          <span className="text-muted-foreground"> Once per question.</span>
        </p>
        <div className="flex gap-1">
          <Button ref={tellRef} size="sm" onClick={() => onCommand("just-tell-me")}>
            Tell me
          </Button>
          <Button size="sm" variant="quiet" onClick={cancel}>
            Keep trying
          </Button>
        </div>
      </div>
    )
  }

  const kbd = "max-sm:hidden"
  if (mode === "progress-only" && !canShowProgress) return null
  return (
    <div role="group" aria-label="Tutor commands" className="-ml-2.5 flex flex-wrap items-center gap-x-1 gap-y-1">
      {canShowProgress && (
        <Button variant="quiet" size="sm" onClick={onShowProgress} aria-keyshortcuts="M">
          Show progress
          <Kbd className={kbd}>M</Kbd>
        </Button>
      )}
      {mode === "full" && (
        <>
          <Button
            variant="quiet"
            size="sm"
            disabled={running}
            focusableWhenDisabled
            onClick={() => onCommand("harder")}
            aria-keyshortcuts="]"
          >
            Harder
            <Kbd className={kbd}>]</Kbd>
          </Button>
          <Button
            variant="quiet"
            size="sm"
            disabled={running}
            focusableWhenDisabled
            onClick={() => onCommand("easier")}
            aria-keyshortcuts="["
          >
            Easier
            <Kbd className={kbd}>[</Kbd>
          </Button>
          <Button
            ref={askRef}
            variant="quiet"
            size="sm"
            disabled={running || locked}
            focusableWhenDisabled
            onClick={() => setConfirming(true)}
            aria-describedby={locked ? `${id}-lock` : undefined}
            aria-keyshortcuts={MOD_LABEL === "⌘" ? "Meta+J" : "Control+J"}
          >
            Just tell me
            <Kbd className={kbd}>{MOD_LABEL === "⌘" ? "⌘J" : "Ctrl J"}</Kbd>
          </Button>
          {locked && (
            <span id={`${id}-lock`} className="pl-2.5 text-label text-muted-foreground">
              Already used for this question
            </span>
          )}
        </>
      )}
    </div>
  )
}
