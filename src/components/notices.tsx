import { useEffect, useState } from "react"
import { Link } from "react-router"
import { Check, CircleAlert, Copy, WifiOff } from "lucide-react"

import { Alert, AlertActions, AlertDescription } from "@/components/ui/alert"
import { Button, buttonVariants } from "@/components/ui/button"
import { useCopilot } from "@/lib/copilot"
import type { TurnError } from "@/lib/errors"
import { DESKTOP } from "@/lib/platform"
import { cn } from "@/lib/utils"

/** Errors fixed in Settings: a key on the web, the account or model in the Mac app. */
const KEY_KINDS = new Set(["missing-key", "invalid-key", "model-unavailable", "signed-out", "no-access"])

/** A Terminal command to run, with a way to copy it. */
export function CommandLine({ command, className }: { command: string; className?: string }) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const t = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(t)
  }, [copied])
  return (
    <div className={cn("flex flex-wrap items-center gap-1", className)}>
      <code className="rounded-sm bg-background px-2 py-1 font-mono text-[0.8125rem] text-foreground select-all">{command}</code>
      <Button
        size="sm"
        variant="quiet"
        aria-label={copied ? "Copied" : `Copy ${command}`}
        onClick={() => void navigator.clipboard?.writeText(command).then(() => setCopied(true), () => {})}
      >
        {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
        <span aria-hidden>{copied ? "Copied" : "Copy"}</span>
      </Button>
    </div>
  )
}

/**
 * A reply that failed or broke off. Only that turn is retried; the learner's
 * answer stays where it is, and "Edit answer" puts it back in the field.
 */
export function TurnErrorNotice({
  error,
  onRetry,
  onEdit,
  editLabel,
  disabled,
}: {
  error?: TurnError
  onRetry: () => void
  onEdit: () => void
  /** "Edit answer" for an answer, "Never mind" for a command; none for a start. */
  editLabel?: string
  disabled?: boolean
}) {
  const settingsFirst = !!error && KEY_KINDS.has(error.kind)
  return (
    <Alert variant="destructive" role={error ? "alert" : undefined} data-error-kind={error?.kind ?? "unfinished"}>
      <CircleAlert aria-hidden />
      <AlertDescription className="text-foreground">
        {error?.message ?? "The last reply didn’t finish. Retry to ask again."}
      </AlertDescription>
      {error?.command && <CommandLine command={error.command} className="mt-1 group-has-[>svg]/alert:col-start-2" />}
      <AlertActions>
        {settingsFirst && (
          <Link to="/settings" className={buttonVariants({ size: "sm" })}>
            Open Settings
          </Link>
        )}
        <Button size="sm" variant={settingsFirst ? "outline" : "default"} onClick={onRetry} disabled={disabled}>
          Retry
        </Button>
        {editLabel && (
          <Button size="sm" variant="quiet" onClick={onEdit} disabled={disabled}>
            {editLabel}
          </Button>
        )}
      </AlertActions>
    </Alert>
  )
}

export function DemoBanner() {
  const copilot = useCopilot()
  const next = !DESKTOP ? (
    <>
      <Link to="/settings">Use your own key</Link> for the real tutor.
    </>
  ) : copilot.auth?.state === "signed-in" ? (
    <>
      <Link to="/">Start a course</Link> for the real tutor, on GitHub Copilot.
    </>
  ) : (
    <>
      <Link to="/settings">Sign in to GitHub Copilot</Link> for the real tutor.
    </>
  )
  return (
    <Alert data-demo-banner>
      <AlertDescription>
        <span className="font-semibold text-foreground">Scripted demo.</span> Replies are pre-written and don’t read
        your answers. {next}
      </AlertDescription>
    </Alert>
  )
}

export function OfflineNotice() {
  return (
    <Alert role="status">
      <WifiOff aria-hidden />
      <AlertDescription>You’re offline. You can keep writing; send when you’re back online.</AlertDescription>
    </Alert>
  )
}
