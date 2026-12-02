import { createCn } from "cn/config"

// The size and shadow names from index.css @theme. Unregistered, the merger
// reads `text-preamble` as a colour and drops it beside `text-foreground`.
export const THEME_TEXT_SIZES = ["label", "preamble", "question", "question-lg", "heading", "title", "title-sm"]
export const THEME_SHADOWS = ["ring", "pop", "panel"]

export const cn = createCn({
  extend: { theme: { text: THEME_TEXT_SIZES, shadow: THEME_SHADOWS } },
})
