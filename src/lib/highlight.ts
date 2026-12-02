import type { HighlighterCore, LanguageRegistration, ThemedToken } from "shiki/core"

/**
 * Code highlighting with Shiki, loaded only when a tutor message first
 * contains code, with one grammar per language fetched on demand. Colours are
 * CSS variables (--sh-*) mapped to the code tokens in index.css, so both
 * themes come from the palette and the block switches with the page.
 */

type Loader = () => Promise<{ default: LanguageRegistration[] }>

const LANGS: Record<string, Loader> = {
  sql: () => import("shiki/langs/sql.mjs"),
  python: () => import("shiki/langs/python.mjs"),
  javascript: () => import("shiki/langs/javascript.mjs"),
  typescript: () => import("shiki/langs/typescript.mjs"),
  jsx: () => import("shiki/langs/jsx.mjs"),
  tsx: () => import("shiki/langs/tsx.mjs"),
  json: () => import("shiki/langs/json.mjs"),
  shellscript: () => import("shiki/langs/shellscript.mjs"),
  go: () => import("shiki/langs/go.mjs"),
  rust: () => import("shiki/langs/rust.mjs"),
  java: () => import("shiki/langs/java.mjs"),
  c: () => import("shiki/langs/c.mjs"),
  cpp: () => import("shiki/langs/cpp.mjs"),
  csharp: () => import("shiki/langs/csharp.mjs"),
  ocaml: () => import("shiki/langs/ocaml.mjs"),
  haskell: () => import("shiki/langs/haskell.mjs"),
  r: () => import("shiki/langs/r.mjs"),
  ruby: () => import("shiki/langs/ruby.mjs"),
  swift: () => import("shiki/langs/swift.mjs"),
  kotlin: () => import("shiki/langs/kotlin.mjs"),
  scala: () => import("shiki/langs/scala.mjs"),
  yaml: () => import("shiki/langs/yaml.mjs"),
  toml: () => import("shiki/langs/toml.mjs"),
  diff: () => import("shiki/langs/diff.mjs"),
  css: () => import("shiki/langs/css.mjs"),
  html: () => import("shiki/langs/html.mjs"),
  latex: () => import("shiki/langs/latex.mjs"),
}

const ALIASES: Record<string, string> = {
  js: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  ts: "typescript",
  mts: "typescript",
  py: "python",
  python3: "python",
  sh: "shellscript",
  bash: "shellscript",
  zsh: "shellscript",
  shell: "shellscript",
  console: "shellscript",
  rs: "rust",
  golang: "go",
  "c++": "cpp",
  cc: "cpp",
  hpp: "cpp",
  h: "c",
  cs: "csharp",
  "c#": "csharp",
  ml: "ocaml",
  hs: "haskell",
  rb: "ruby",
  kt: "kotlin",
  yml: "yaml",
  patch: "diff",
  tex: "latex",
  postgres: "sql",
  postgresql: "sql",
  psql: "sql",
  plpgsql: "sql",
  mysql: "sql",
  sqlite: "sql",
}

export function resolveLang(lang: string | undefined): string | undefined {
  if (!lang) return undefined
  const l = lang.toLowerCase().trim()
  const name = ALIASES[l] ?? l
  return name in LANGS ? name : undefined
}

let highlighter: Promise<HighlighterCore> | undefined
const loaded = new Map<string, Promise<void>>()

function getHighlighter(): Promise<HighlighterCore> {
  highlighter ??= (async () => {
    const [{ createHighlighterCore, createCssVariablesTheme }, { createJavaScriptRegexEngine }] = await Promise.all([
      import("shiki/core"),
      import("shiki/engine/javascript"),
    ])
    return createHighlighterCore({
      engine: createJavaScriptRegexEngine(),
      themes: [createCssVariablesTheme({ name: "elenchus", variablePrefix: "--sh-", fontStyle: true })],
      langs: [],
    })
  })()
  return highlighter
}

export interface CodeToken {
  content: string
  color?: string
  /** Shiki's FontStyle bits: 1 italic, 2 bold, 4 underline. */
  fontStyle?: number
}

/** Tokens for a code block, or undefined when the language isn't one we load. */
export async function highlight(code: string, lang: string | undefined): Promise<CodeToken[][] | undefined> {
  const name = resolveLang(lang)
  if (!name) return undefined
  const hl = await getHighlighter()
  let ready = loaded.get(name)
  if (!ready) {
    ready = LANGS[name]().then((m) => hl.loadLanguage(...m.default))
    loaded.set(name, ready)
    ready.catch(() => loaded.delete(name))
  }
  await ready
  const { tokens } = hl.codeToTokens(code, { lang: name, theme: "elenchus" })
  return tokens.map((line: ThemedToken[]) => line.map((t) => ({ content: t.content, color: t.color, fontStyle: t.fontStyle })))
}
