// The whole surface the page gets: the sign-in status, the models, and one
// turn at a time. Everything else, the Copilot client and the tutor's prompt
// and tools included, stays in the main process.

import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron"

import type { DesktopBridge, TurnEvent } from "../../src/lib/bridge"

const bridge: DesktopBridge = {
  appVersion: __APP_VERSION__,
  authStatus: (opts) => ipcRenderer.invoke("elenchus:auth", { refresh: opts?.refresh === true }),
  listModels: (opts) => ipcRenderer.invoke("elenchus:models", { refresh: opts?.refresh === true }),
  startTurn: (req) => ipcRenderer.invoke("elenchus:start", req),
  abortTurn: (turnId) => ipcRenderer.invoke("elenchus:abort", String(turnId)),
  onTurnEvent: (listener) => {
    const handler = (_e: IpcRendererEvent, event: TurnEvent) => listener(event)
    ipcRenderer.on("elenchus:turn", handler)
    return () => void ipcRenderer.removeListener("elenchus:turn", handler)
  },
  onMenu: (listener) => {
    const handler = (_e: IpcRendererEvent, command: unknown) => {
      if (command === "settings") listener(command)
    }
    ipcRenderer.on("elenchus:menu", handler)
    return () => void ipcRenderer.removeListener("elenchus:menu", handler)
  },
}

contextBridge.exposeInMainWorld("elenchusDesktop", bridge)
