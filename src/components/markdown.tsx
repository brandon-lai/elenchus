import { Fragment, memo, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react"
import ReactMarkdown, { type Components } from "react-markdown"
import remarkGfm from "remark-gfm"
import remarkMath from "remark-math"
import type { Element, ElementContent } from "hast"
import { Check, Copy } from "lucide-react"

import { highlight, resolveLang, type CodeToken } from "@/lib/highlight"
import { cn } from "@/lib/utils"

/**
 * Tutor text: GitHub-flavoured Markdown, KaTeX maths and Shiki code. No raw
 * HTML and no images: the tutor writes text, and links open in a new tab.
 */

const remarkPlugins = [remarkGfm, remarkMath]

// KaTeX and its stylesheet are a quarter of a megabyte, so they load the first
// time a reply contains maths. Until then a formula shows as its TeX source.
type RehypePlugins = NonNullable<Parameters<typeof ReactMarkdown>[0]["rehypePlugins"]>
let katexPlugins: RehypePlugins | null = null
let katexLoad: Promise<void> | undefined
const katexListeners = new Set<() => void>()

function loadKatex() {
  katexLoad ??= Promise.all([import("rehype-katex"), import("katex/dist/katex.min.css")]).then(
    ([m]) => {
      katexPlugins = [[m.default, { throwOnError: false, strict: "ignore", output: "htmlAndMathml" }]]
      for (const l of katexListeners) l()
    },
    () => {
      katexLoad = undefined
    }
  )
  return katexLoad
}

function subscribeKatex(l: () => void) {
  katexListeners.add(l)
  return () => katexListeners.delete(l)
}

const NO_PLUGINS: RehypePlugins = []
/** An unescaped dollar sign left after protectCurrency means remark-math will find maths. */
const HAS_MATH = /(^|[^\\])\$/

/**
 * Dollar amounts ("a call struck at $100 costs $5") would otherwise pair up as
 * inline maths. Pandoc's rule decides: a closing $ must follow a non-space and
 * not precede a digit. An opening $ with no valid closer is a literal dollar.
 */
export function protectCurrency(md: string): string {
  return md
    .split(/(`+[^`]*`+)/)
    .map((part, i) => (i % 2 === 1 ? part : protectSegment(part)))
    .join("")
}

function protectSegment(s: string): string {
  let out = ""
  let i = 0
  while (i < s.length) {
    const c = s[i]
    if (c === "\\" && i + 1 < s.length) {
      out += s.slice(i, i + 2)
      i += 2
      continue
    }
    if (c !== "$") {
      out += c
      i++
      continue
    }
    if (s[i + 1] === "$") {
      // Display maths: leave $$…$$ to remark-math.
      const end = s.indexOf("$$", i + 2)
      const stop = end < 0 ? s.length : end + 2
      out += s.slice(i, stop)
      i = stop
      continue
    }
    const opens = i + 1 < s.length && !/\s/.test(s[i + 1])
    let close = -1
    if (opens) {
      for (let j = i + 1; j < s.length; j++) {
        if (s[j] === "\\") {
          j++
          continue
        }
        if (s[j] === "\n" && s[j + 1] === "\n") break
        if (s[j] === "$" && !/\s/.test(s[j - 1]) && !/\d/.test(s[j + 1] ?? "")) {
          close = j
          break
        }
      }
    }
    if (close < 0) {
      out += "\\$"
      i++
      continue
    }
    out += s.slice(i, close + 1)
    i = close + 1
  }
  return out
}

/** A sentence rendered on its own must not turn into a list or heading. */
function escapeLeadingMarkers(s: string): string {
  return s.replace(/^(\s*)(\d+)([.)])(\s)/, "$1$2\\$3$4").replace(/^(\s*)([#>+*-])(\s)/, "$1\\$2$3")
}

function textOf(node: ElementContent | Element): string {
  if (node.type === "text") return node.value
  if (node.type === "element") return node.children.map(textOf).join("")
  return ""
}

const blockComponents: Components = {
  pre({ node }) {
    const code = node?.children.find((c): c is Element => c.type === "element" && c.tagName === "code")
    const cls = code?.properties?.className
    const lang = Array.isArray(cls)
      ? cls.map(String).find((c) => c.startsWith("language-"))?.slice("language-".length)
      : undefined
    const text = code ? textOf(code).replace(/\n$/, "") : ""
    // Display maths before KaTeX has loaded: the TeX source, not a code block.
    if (lang === "math") return <p className="font-mono text-[0.8125rem] text-muted-foreground">{text}</p>
    return <CodeBlock code={text} lang={lang} />
  },
  a({ href, children }) {
    return (
      <a href={href} target="_blank" rel="noreferrer noopener">
        {children}
      </a>
    )
  },
  img() {
    return null
  },
}

const inlineComponents: Components = {
  ...blockComponents,
  p({ children }) {
    return <>{children}</>
  },
}

export const Markdown = memo(function Markdown({ text, inline = false }: { text: string; inline?: boolean }) {
  const source = protectCurrency(inline ? escapeLeadingMarkers(text) : text)
  const katex = useSyncExternalStore(subscribeKatex, () => katexPlugins)
  const needsKatex = !katex && HAS_MATH.test(source)
  useEffect(() => {
    if (needsKatex) void loadKatex()
  }, [needsKatex])
  return (
    <ReactMarkdown
      remarkPlugins={remarkPlugins}
      rehypePlugins={katex ?? NO_PLUGINS}
      components={inline ? inlineComponents : blockComponents}
      skipHtml
    >
      {source}
    </ReactMarkdown>
  )
})

const LANG_LABEL: Record<string, string> = {
  sql: "SQL",
  python: "Python",
  javascript: "JavaScript",
  typescript: "TypeScript",
  jsx: "JSX",
  tsx: "TSX",
  json: "JSON",
  shellscript: "Shell",
  go: "Go",
  rust: "Rust",
  java: "Java",
  c: "C",
  cpp: "C++",
  csharp: "C#",
  ocaml: "OCaml",
  haskell: "Haskell",
  r: "R",
  ruby: "Ruby",
  swift: "Swift",
  kotlin: "Kotlin",
  scala: "Scala",
  yaml: "YAML",
  toml: "TOML",
  diff: "Diff",
  css: "CSS",
  html: "HTML",
  latex: "LaTeX",
}

function langLabel(lang: string | undefined): string | undefined {
  if (!lang) return undefined
  const known = resolveLang(lang)
  if (known) return LANG_LABEL[known]
  return lang === "text" || lang === "plain" || lang === "txt" ? undefined : lang
}

function tokenClass(t: CodeToken): string | undefined {
  const c = t.color ?? ""
  return cn(
    (c.includes("keyword") || (t.fontStyle ?? 0) & 2) && "font-semibold",
    (c.includes("comment") || (t.fontStyle ?? 0) & 1) && "italic",
    (t.fontStyle ?? 0) & 4 && "underline"
  ) || undefined
}

interface Edges {
  overflows: boolean
  /** Content hidden past the left or right edge at the current scroll position. */
  left: boolean
  right: boolean
}

/**
 * Tracks a sideways-scrolling pre, so the block can say it scrolls, fade the
 * edge that hides content, and join the tab order for keyboard scrolling.
 */
function useOverflowX<T extends HTMLElement>(content: unknown) {
  const ref = useRef<T>(null)
  const [edges, setEdges] = useState<Edges>({ overflows: false, left: false, right: false })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    let live = true
    const check = () => {
      if (!live) return
      const max = el.scrollWidth - el.clientWidth
      const overflows = max > 1
      const left = overflows && el.scrollLeft > 1
      const right = overflows && el.scrollLeft < max - 1
      setEdges((p) => (p.overflows === overflows && p.left === left && p.right === right ? p : { overflows, left, right }))
    }
    check()
    const ro = new ResizeObserver(check)
    ro.observe(el)
    el.addEventListener("scroll", check, { passive: true })
    // The mono face can arrive after first layout and change the line widths.
    void document.fonts?.ready.then(check)
    return () => {
      live = false
      ro.disconnect()
      el.removeEventListener("scroll", check)
    }
  }, [content])
  return { ref, ...edges }
}

/** Columns of leading whitespace, with tabs advancing to the next stop of the code block's tab-size: 2. */
function leadColumns(line: string) {
  let col = 0
  for (const ch of line) {
    if (ch === " ") col += 1
    else if (ch === "\t") col = (Math.floor(col / 2) + 1) * 2
    else break
  }
  return col
}

export function CodeBlock({ code, lang }: { code: string; lang?: string }) {
  const [tokens, setTokens] = useState<CodeToken[][]>()
  const [copied, setCopied] = useState(false)
  const { ref, overflows, left, right } = useOverflowX<HTMLPreElement>(tokens ?? code)
  const label = langLabel(lang)
  // SQL ignores line breaks, so long lines wrap with a hanging indent instead
  // of hiding past the edge. Other code (plans, Python, diagrams) keeps its
  // lines and scrolls, because its layout carries meaning.
  const wrap = resolveLang(lang) === "sql"

  useEffect(() => {
    let alive = true
    setTokens(undefined)
    highlight(code, lang)
      .then((t) => alive && setTokens(t))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [code, lang])

  useEffect(() => {
    if (!copied) return
    const t = setTimeout(() => setCopied(false), 1500)
    return () => clearTimeout(t)
  }, [copied])

  const spans = (line: CodeToken[]) =>
    line.map((t, j) => (
      <span key={j} style={{ color: t.color }} className={tokenClass(t)}>
        {t.content}
      </span>
    ))

  let body: ReactNode = code
  if (wrap) {
    // One block per line, so a wrapped line can hang its continuation past
    // the line's own indent (an indented AND reads as part of its clause).
    const lines = tokens ?? code.split("\n").map((l) => [{ content: l }] as CodeToken[])
    body = lines.map((line, i) => {
      const lead = leadColumns(line.map((t) => t.content).join(""))
      return (
        <span key={i} className="code-line" style={lead ? ({ "--code-lead": `${lead}ch` } as CSSProperties) : undefined}>
          {spans(line)}
        </span>
      )
    })
  } else if (tokens) {
    body = tokens.map((line, i) => (
      <Fragment key={i}>
        {spans(line)}
        {i < tokens.length - 1 ? "\n" : null}
      </Fragment>
    ))
  }

  return (
    <div className="code-block" data-slot="code-block">
      <div className="flex h-9 items-center gap-2 border-b border-rule pr-1 pl-4 font-sans text-label text-muted-foreground">
        <span className="min-w-0 flex-1 truncate">{label ?? "Code"}</span>
        {overflows && (
          <span aria-hidden data-slot="code-scroll-hint" className="shrink-0">
            Scrolls sideways
          </span>
        )}
        <button
          type="button"
          onClick={() => {
            navigator.clipboard?.writeText(code).then(() => setCopied(true), () => {})
          }}
          className="inline-flex h-7 items-center gap-1.5 rounded-sm px-2 text-label text-muted-foreground outline-none focus-ring transition-[color,background-color,scale] duration-150 ease-out hover:bg-secondary hover:text-foreground motion-safe:active:scale-[0.96] pointer-coarse:h-11 [&_svg]:size-3.5 [&_svg]:stroke-[1.75]"
          aria-label={copied ? "Copied" : `Copy ${label ?? ""} code`.replace("  ", " ")}
        >
          {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
          <span aria-hidden>{copied ? "Copied" : "Copy"}</span>
        </button>
      </div>
      <div className="code-scroll" data-more-left={left || undefined} data-more-right={right || undefined}>
        <pre
          ref={ref}
          tabIndex={overflows ? 0 : undefined}
          role={overflows ? "group" : undefined}
          aria-label={overflows ? `${label ?? "Code"}, scrolls sideways` : undefined}
          data-wrap={wrap || undefined}
          className="focus-ring"
        >
          <code>{body}</code>
        </pre>
      </div>
    </div>
  )
}
