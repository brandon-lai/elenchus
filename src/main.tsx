import { StrictMode } from "react"
import { createRoot } from "react-dom/client"

import "./index.css"
import App, { loadCourseRoute } from "./App"
import { initLaunch } from "./lib/launch"
import { applyTheme } from "./lib/theme"
import { z } from "zod"

// Zod probes `new Function` to pick a fast parser; under the CSP in vercel.json
// that probe is reported as a violation even though Zod catches it.
z.config({ jitless: true })
applyTheme()
initLaunch()

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>
)

const idle = window.requestIdleCallback ?? ((cb: () => void) => setTimeout(cb, 1500))
idle(() => void loadCourseRoute().catch(() => {}))
