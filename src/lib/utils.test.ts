import { describe, expect, it } from "vitest"

import css from "../index.css?raw"
import { cn, THEME_SHADOWS, THEME_TEXT_SIZES } from "./utils"

const declared = (prefix: string) =>
  [...css.matchAll(new RegExp(`^\\s*--${prefix}-([a-z0-9-]+?):`, "gm"))]
    .map((m) => m[1])
    .filter((name) => !name.includes("--"))

describe("cn", () => {
  it("keeps a theme font size beside a text colour", () => {
    expect(cn("font-serif text-preamble text-foreground")).toBe("font-serif text-preamble text-foreground")
    expect(cn("text-heading text-muted-foreground", "text-label")).toBe("text-muted-foreground text-label")
  })

  it("treats the theme shadows as shadows", () => {
    expect(cn("shadow-xs", "shadow-ring")).toBe("shadow-ring")
  })

  it("registers every size and shadow the theme declares", () => {
    expect(css).toContain("@theme")
    expect(new Set(THEME_TEXT_SIZES)).toEqual(new Set(declared("text")))
    expect(new Set(THEME_SHADOWS)).toEqual(new Set(declared("shadow")))
  })
})
