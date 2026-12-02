import { CommandLine } from "@/components/notices"
import { Alert, AlertActions, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import type { CopilotState } from "@/lib/copilot"
import { SIGN_IN_COMMAND } from "@/lib/errors"
import { RELEASES_URL } from "@/lib/platform"
import { cn } from "@/lib/utils"

export interface CopilotProblem {
  /** Plain sentences: what's wrong and what to do. */
  text: string
  command?: string
  /** Also say how to install the GitHub CLI. */
  install?: boolean
  /** Link RELEASE_PHRASE in the text, for a broken install. */
  release?: boolean
}

const RELEASE_PHRASE = "the latest release"

/**
 * Why the Mac app can't run the tutor right now, or undefined when it can (or
 * hasn't finished checking). `topic` words it for a Start that was just refused.
 */
export function copilotProblem(s: CopilotState, topic?: string): CopilotProblem | undefined {
  const auth = s.auth
  if (!auth) return undefined
  const start = topic ? `To start “${topic}”, ` : ""
  if (auth.state === "signed-out") {
    return {
      text: topic
        ? `${start}sign in to GitHub first. Run this in Terminal, then check again.`
        : "Elenchus runs on your GitHub Copilot plan and signs in through the GitHub CLI, which isn’t signed in. Run this in Terminal, then check again.",
      command: SIGN_IN_COMMAND,
      install: true,
    }
  }
  if (auth.state === "offline" || s.modelsError?.kind === "offline") {
    return {
      text: topic
        ? `${start}Elenchus needs to reach GitHub, and it can’t right now. Check your connection, then check again.`
        : "Elenchus can’t reach GitHub right now. Check your connection, then check again.",
    }
  }
  if (auth.state === "runtime-failed" || s.modelsError?.kind === "runtime-failed") {
    return {
      text: topic
        ? `${start}quit Elenchus and open it again: it couldn’t start its connection to Copilot. If that doesn’t help, reinstall it from ${RELEASE_PHRASE}.`
        : `Elenchus couldn’t start its connection to Copilot. Quit Elenchus and open it again. If that doesn’t help, reinstall it from ${RELEASE_PHRASE}.`,
      release: true,
    }
  }
  const who = auth.login ? `You’re signed in as ${auth.login}` : "You’re signed in to GitHub"
  if (s.modelsError?.kind === "no-access" || s.modelsError?.kind === "signed-out") {
    return {
      text: `${topic ? `${start}you need` : "Elenchus needs"} a GitHub account with Copilot. ${who}, and that account can’t use Copilot. Sign in with another account, then check again.`,
      command: SIGN_IN_COMMAND,
    }
  }
  if (s.modelsError) {
    return {
      text: topic
        ? `${start}Elenchus needs Copilot’s model list, and it didn’t load. Check again in a moment.`
        : `${who}, but Copilot’s model list didn’t load. Check again in a moment.`,
    }
  }
  if (s.models && !s.models.models.length) {
    return {
      text: `${topic ? `${start}you need a Copilot model that can run the tutor, and this account has none.` : `${who}, but none of this account’s Copilot models can run the tutor.`} Check the account’s Copilot model settings on GitHub, then check again.`,
    }
  }
  return undefined
}

/** The problem's words and commands, without the surrounding notice. */
export function CopilotProblemBody({ problem, id }: { problem: CopilotProblem; id?: string }) {
  const [before, after] = problem.release ? problem.text.split(RELEASE_PHRASE) : []
  return (
    <>
      <AlertDescription id={id}>
        {after !== undefined ? (
          <>
            {before}
            <a href={RELEASES_URL} target="_blank" rel="noreferrer">
              {RELEASE_PHRASE}
            </a>
            {after}
          </>
        ) : (
          problem.text
        )}
      </AlertDescription>
      {problem.command && <CommandLine command={problem.command} className="mt-1" />}
      {problem.install && (
        <>
          <p className="mt-2 text-label text-muted-foreground">
            If Terminal can’t find <code className="font-mono">gh</code>, install it with Homebrew first, or download it
            from{" "}
            <a href="https://cli.github.com" target="_blank" rel="noreferrer" className="underline hover:text-foreground">
              cli.github.com
            </a>
            .
          </p>
          <CommandLine command="brew install gh" className="mt-1" />
        </>
      )}
    </>
  )
}

/** The start screen's notice: what blocks the tutor, Check again, and the demo. */
export function CopilotNotice({
  problem,
  checking,
  onCheck,
  onDemo,
  descriptionId,
  replay,
  describedByNotice,
  ref,
}: {
  problem: CopilotProblem
  checking: boolean
  onCheck: () => void
  onDemo: () => void
  descriptionId: string
  replay?: boolean
  describedByNotice?: boolean
  ref?: React.Ref<HTMLButtonElement>
}) {
  return (
    <Alert className={cn("mt-8", replay && "note-in")} data-copilot-notice>
      <CopilotProblemBody problem={problem} id={descriptionId} />
      <AlertActions>
        <Button
          ref={ref}
          size="sm"
          variant="outline"
          onClick={onCheck}
          aria-describedby={describedByNotice ? descriptionId : undefined}
          aria-busy={checking || undefined}
        >
          {checking ? "Checking…" : "Check again"}
        </Button>
        <Button size="sm" variant="outline" onClick={onDemo}>
          Try the scripted demo
        </Button>
      </AlertActions>
    </Alert>
  )
}
