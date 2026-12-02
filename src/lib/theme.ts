import { useSyncExternalStore } from "react"

import { palette } from "./palette"

/**
 * Theme preference: follow the system, or force light or dark. public/theme.js
 * applies the same rule before first paint, so there is no flash on load.
 */

export type ThemePref = "system" | "light" | "dark"
export type Scheme = "light" | "dark"

const KEY = "elenchus:theme"
const listeners = new Set<() => void>()
const media = typeof matchMedia === "function" ? matchMedia("(prefers-color-scheme: dark)") : undefined

export function getThemePref(): ThemePref {
  try {
    const v = localStorage.getItem(KEY)
    return v === "light" || v === "dark" ? v : "system"
  } catch {
    return "system"
  }
}

function resolve(pref: ThemePref): Scheme {
  if (pref === "system") return media?.matches ? "dark" : "light"
  return pref
}

export function currentScheme(): Scheme {
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light"
}

export function applyTheme() {
  const scheme = resolve(getThemePref())
  const root = document.documentElement
  if (root.dataset.theme !== scheme) withoutTransitions(() => (root.dataset.theme = scheme))
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", palette[scheme].background)
  for (const l of listeners) l()
}

/** Swaps every colour at once: with transitions running, each control would fade on its own clock. */
function withoutTransitions(change: () => void) {
  const pause = document.createElement("style")
  pause.textContent = "*,*::before,*::after{transition:none!important}"
  document.head.appendChild(pause)
  change()
  // Read a style so the new colours apply while transitions are still off.
  void getComputedStyle(document.documentElement).color
  requestAnimationFrame(() => pause.remove())
}

export function setThemePref(pref: ThemePref) {
  try {
    if (pref === "system") localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, pref)
  } catch {
    // Storage blocked: the choice lasts until reload.
  }
  applyTheme()
}

media?.addEventListener("change", () => {
  if (getThemePref() === "system") applyTheme()
})

if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key === KEY) applyTheme()
  })
}

function subscribe(l: () => void) {
  listeners.add(l)
  return () => listeners.delete(l)
}

export function useThemePref(): ThemePref {
  return useSyncExternalStore(subscribe, getThemePref)
}

export function useScheme(): Scheme {
  return useSyncExternalStore(subscribe, currentScheme)
}
