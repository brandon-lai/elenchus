import { Link } from "react-router"
import { CircleAlert, WifiOff } from "lucide-react"

import { Alert, AlertActions, AlertDescription } from "@/components/ui/alert"
import { Button, buttonVariants } from "@/components/ui/button"
import type { TurnError } from "@/lib/errors"

const KEY_KINDS = new Set(["missing-key", "invalid-key", "model-unavailable"])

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
  return (
    <Alert data-demo-banner>
      <AlertDescription>
        <span className="font-semibold text-foreground">Scripted demo.</span> Replies are pre-written and don’t read
        your answers. <Link to="/settings">Use your own key</Link> for the real tutor.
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
