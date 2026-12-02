import type { DesktopBridge } from "./bridge"

declare global {
  interface Window {
    /** Set by the Mac app's preload script; absent on the web. */
    elenchusDesktop?: DesktopBridge
  }
}

/**
 * The Mac app's build (`vite build --mode desktop`). A build-time constant, so
 * the web bundle drops every desktop-only branch, and the Mac app drops the
 * service worker and the API-key screens.
 */
export const DESKTOP = import.meta.env.MODE === "desktop"

export function desktopBridge(): DesktopBridge | undefined {
  return DESKTOP && typeof window !== "undefined" ? window.elenchusDesktop : undefined
}

/** Where courses are kept, for copy: "Stored on this Mac." */
export const HERE = DESKTOP ? "on this Mac" : "in this browser"

/** The same place as a noun: "Courses live in this Mac’s app data." */
export const PLACE = DESKTOP ? "this Mac" : "this browser"

/** The Mac app's downloads, linked from the web app. */
export const RELEASES_URL = "https://github.com/brandon-lai/elenchus/releases/latest"
