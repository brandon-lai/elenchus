const KEY = "elenchus:launched"
let resumePending = false

/**
 * Daily return: when a tab opens the app at "/", the start page reopens the
 * last course instead. Only once per tab, so "/" stays reachable afterwards.
 */
export function initLaunch() {
  try {
    resumePending = location.pathname === "/" && !sessionStorage.getItem(KEY)
    sessionStorage.setItem(KEY, "1")
  } catch {
    resumePending = false
  }
}

export function resumeOnStart(): boolean {
  return resumePending
}

export function clearResumeOnStart() {
  resumePending = false
}
