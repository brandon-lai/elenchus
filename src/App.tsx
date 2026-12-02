import { createBrowserRouter, RouterProvider } from "react-router"

import { AppShell } from "@/components/app-shell"
import LibraryRoute from "@/routes/library"
import NotFoundRoute, { RouteError } from "@/routes/not-found"
import StartRoute from "@/routes/start"

// The course screen carries Markdown, Shiki and the turn engine, so it loads on
// demand; the start page asks for it as soon as the browser is idle.
export const loadCourseRoute = () => import("@/routes/course")

const router = createBrowserRouter([
  {
    element: <AppShell />,
    errorElement: <RouteError />,
    hydrateFallbackElement: <></>,
    children: [
      { index: true, element: <StartRoute /> },
      { path: "library", element: <LibraryRoute /> },
      { path: "settings", lazy: async () => ({ Component: (await import("@/routes/settings")).default }) },
      { path: "c/:id", lazy: async () => ({ Component: (await loadCourseRoute()).default }) },
      { path: "*", element: <NotFoundRoute /> },
    ],
  },
])

export default function App() {
  return <RouterProvider router={router} />
}
