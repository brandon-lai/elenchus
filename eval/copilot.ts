import { existsSync, mkdtempSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"

import type { DesktopBridge, TurnEvent } from "@/lib/bridge"

import { createTutor, prepareEnvironment, type Tutor } from "../desktop/src/tutor"

/*
 * The eval's Copilot targets run on the Mac app's own Copilot code
 * (desktop/src/tutor.ts): the same client in "empty" mode, the same session
 * (the adapter and SKILL.md as the whole system prompt, the five tools and
 * nothing else, every permission refused) and the GitHub account the `gh`
 * CLI is signed in to. The runner reaches it the way the app's window does,
 * through window.elenchusDesktop.
 */

const RUNTIME_BIN = path.resolve(
  import.meta.dirname,
  "../desktop/node_modules/@microsoft/copilot-sdk-darwin-arm64/prebuilds/darwin-arm64/copilot-runtime",
)

export interface CopilotHarness {
  tutor: Tutor
  /** Stops the runtime, removes the bridge and deletes the throwaway Copilot home. */
  close(): Promise<void>
}

export function startCopilot(log: (line: string) => void): CopilotHarness {
  if (!existsSync(RUNTIME_BIN)) throw new Error("The Copilot runtime isn't installed. Run `npm ci` in desktop/ first.")
  prepareEnvironment()
  const home = mkdtempSync(path.join(os.tmpdir(), "elenchus-eval-"))
  const tutor = createTutor({
    runtimeBin: RUNTIME_BIN,
    home: path.join(home, "copilot"),
    workspace: path.join(home, "workspace"),
    log: (...parts) => log(parts.map(String).join(" ")),
  })

  const listeners = new Set<(e: TurnEvent) => void>()
  const bridge: DesktopBridge = {
    appVersion: "eval",
    authStatus: (opts) => tutor.authStatus(opts?.refresh === true),
    listModels: (opts) => tutor.listModels(opts?.refresh === true),
    startTurn: async (req) => {
      void tutor.runTurn(req, (e) => {
        for (const l of listeners) l(e)
      })
      return { ok: true }
    },
    abortTurn: (turnId) => tutor.abortTurn(turnId),
    onTurnEvent: (l) => {
      listeners.add(l)
      return () => void listeners.delete(l)
    },
    onMenu: () => () => {},
  }
  // An EventTarget, since the app's modules also listen on window for storage and key changes.
  Object.defineProperty(globalThis, "window", {
    value: Object.assign(new EventTarget(), { elenchusDesktop: bridge }),
    configurable: true,
    writable: true,
  })

  return {
    tutor,
    close: async () => {
      await tutor.stop()
      delete (globalThis as { window?: unknown }).window
      rmSync(home, { recursive: true, force: true })
    },
  }
}
