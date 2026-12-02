import { useLiveQuery } from "dexie-react-hooks"
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react"

import { db, getSettings, listCourses, turnsOf } from "./db"
import { getKey, LIVE_PROVIDERS, type LiveProvider } from "./providers"
import type { Course, Settings, Turn } from "./types"

/** undefined while loading, null when the course doesn't exist. */
export function useCourse(id: string | undefined): Course | null | undefined {
  return useLiveQuery(async () => (id ? ((await db.courses.get(id)) ?? null) : null), [id])
}

export function useTurns(id: string | undefined): Turn[] | undefined {
  return useLiveQuery(() => (id ? turnsOf(id) : Promise.resolve([] as Turn[])), [id])
}

export function useCourses(): Course[] | undefined {
  return useLiveQuery(listCourses, [])
}

export function useSettings(): Settings | undefined {
  return useLiveQuery(getSettings, [])
}

function subscribeOnline(cb: () => void) {
  window.addEventListener("online", cb)
  window.addEventListener("offline", cb)
  return () => {
    window.removeEventListener("online", cb)
    window.removeEventListener("offline", cb)
  }
}

export function useOnline(): boolean {
  return useSyncExternalStore(subscribeOnline, () => navigator.onLine)
}

function subscribeKeys(cb: () => void) {
  const onStorage = (e: StorageEvent) => {
    if (!e.key || e.key.startsWith("elenchus:key:")) cb()
  }
  window.addEventListener("elenchus:keys", cb)
  window.addEventListener("storage", onStorage)
  return () => {
    window.removeEventListener("elenchus:keys", cb)
    window.removeEventListener("storage", onStorage)
  }
}

const keySnapshot = () => LIVE_PROVIDERS.map((p) => (getKey(p) ? "1" : "0")).join("")

/** Which providers have a key saved in this browser. Re-renders when keys change, in any tab. */
export function useKeys(): Record<LiveProvider, boolean> {
  const snap = useSyncExternalStore(subscribeKeys, keySnapshot)
  return Object.fromEntries(LIVE_PROVIDERS.map((p, i) => [p, snap[i] === "1"])) as Record<LiveProvider, boolean>
}

export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (cb: () => void) => {
      const m = matchMedia(query)
      m.addEventListener("change", cb)
      return () => m.removeEventListener("change", cb)
    },
    [query]
  )
  return useSyncExternalStore(subscribe, () => matchMedia(query).matches)
}

export function useReducedMotion(): boolean {
  return useMediaQuery("(prefers-reduced-motion: reduce)")
}

function readDraft(key: string | undefined): string {
  if (!key) return ""
  try {
    return localStorage.getItem(key) ?? ""
  } catch {
    return ""
  }
}

/** A draft answer per course, kept in this browser so a reload doesn't lose it. */
export function useDraft(courseId: string | undefined): [string, (v: string) => void] {
  const key = courseId ? `elenchus:draft:${courseId}` : undefined
  const [state, setState] = useState(() => ({ key, value: readDraft(key) }))
  if (state.key !== key) setState({ key, value: readDraft(key) })
  const set = useCallback(
    (v: string) => {
      setState({ key, value: v })
      if (!key) return
      try {
        if (v) localStorage.setItem(key, v)
        else localStorage.removeItem(key)
      } catch {
        // Storage full or blocked: the draft lives in memory only.
      }
    },
    [key]
  )
  return [state.key === key ? state.value : readDraft(key), set]
}

export function clearDraft(courseId: string) {
  try {
    localStorage.removeItem(`elenchus:draft:${courseId}`)
  } catch {
    // Nothing to clear.
  }
}

/** True when a keystroke is going into a text field, where single-key shortcuts must not fire. */
export function isTypingTarget(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false
  if (t.isContentEditable) return true
  if (t instanceof HTMLTextAreaElement) return true
  if (t instanceof HTMLSelectElement) return true
  if (t instanceof HTMLInputElement) {
    return !["button", "checkbox", "radio", "range", "submit", "reset", "file", "color"].includes(t.type)
  }
  return false
}

export const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)

/** ⌘ on Apple keyboards, Ctrl elsewhere. */
export function hasMod(e: KeyboardEvent | React.KeyboardEvent): boolean {
  return isMac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey
}

export const MOD_LABEL = isMac ? "⌘" : "Ctrl"

/** A window keydown listener that always sees the latest handler. */
export function useKeydown(handler: (e: KeyboardEvent) => void) {
  const ref = useRef(handler)
  ref.current = handler
  useEffect(() => {
    const on = (e: KeyboardEvent) => ref.current(e)
    window.addEventListener("keydown", on)
    return () => window.removeEventListener("keydown", on)
  }, [])
}

/** "Library – Elenchus"; the start page is just "Elenchus". */
export function useDocumentTitle(title: string | undefined) {
  useEffect(() => {
    document.title = title ? `${title} – Elenchus` : "Elenchus"
  }, [title])
}
