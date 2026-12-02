import { isMapRow, isTopicLine } from "./mapParser"

/**
 * Turns a tutor message (Markdown, possibly still streaming) into what the
 * session view draws: the ASCII map swapped for a pointer to the drawer, the
 * question separated from what comes before it, and, while streaming, only
 * whole sentences, with unclosed code fences and maps held back until they close.
 */

export type BlockType = "paragraph" | "list" | "heading" | "quote" | "table" | "rule" | "code" | "math" | "map"

export interface Block {
  type: BlockType
  text: string
  closed: boolean
}

export interface ViewBlock extends Block {
  key: string
  /** Streaming paragraph shown sentence by sentence. */
  sentences?: string[]
  /** Index of sentences[0] within the original paragraph, so keys stay stable when a paragraph is split. */
  sentenceOffset?: number
}

export interface TutorLayout {
  preamble: ViewBlock[]
  question: ViewBlock[]
  hasMap: boolean
}

const FENCE = /^ {0,3}(`{3,}|~{3,})/
const INDENTED = /^( {4}|\t)/
const LIST = /^\s*(?:[-*+]|\d+[.)])\s+/
const STRUCTURE = /^\s*(?:[-*+]\s|\d+[.)]\s|>|\||#{1,6}\s)/
const RULE_LINE = /^\s*[-=─━_]{6,}\s*$/
const THEMATIC = /^\s*([-*_])(?:\s*\1){2,}\s*$/

function textBlock(lines: string[]): Block {
  const first = lines[0]
  let type: BlockType = "paragraph"
  if (/^\s*#{1,6}\s/.test(first)) type = "heading"
  else if (/^\s*>/.test(first)) type = "quote"
  else if (LIST.test(first)) type = "list"
  else if (/^\s*\|/.test(first)) type = "table"
  else if (lines.length === 1 && THEMATIC.test(first)) type = "rule"
  return { type, text: lines.join("\n"), closed: true }
}

export function splitBlocks(input: string): Block[] {
  const lines = input.replace(/\r\n?/g, "\n").split("\n")
  const blocks: Block[] = []
  let buf: string[] = []
  const flush = () => {
    if (buf.length) blocks.push(textBlock(buf))
    buf = []
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const fence = FENCE.exec(line)
    if (fence) {
      flush()
      const marker = fence[1]
      const close = new RegExp(`^ {0,3}${marker[0] === "`" ? "`" : "~"}{${marker.length},}\\s*$`)
      const body = [line]
      let closed = false
      while (++i < lines.length) {
        body.push(lines[i])
        if (close.test(lines[i])) {
          closed = true
          break
        }
      }
      blocks.push({ type: "code", text: body.join("\n"), closed })
      continue
    }
    if (/^\s*\$\$/.test(line) && buf.length === 0) {
      const body = [line]
      let closed = /^\s*\$\$[\s\S]*\S[\s\S]*\$\$\s*$/.test(line)
      while (!closed && ++i < lines.length) {
        body.push(lines[i])
        if (/\$\$\s*$/.test(lines[i])) closed = true
      }
      blocks.push({ type: "math", text: body.join("\n"), closed })
      continue
    }
    if (line.trim() === "") {
      flush()
      continue
    }
    if (buf.length === 0 && INDENTED.test(line) && !LIST.test(line)) {
      const body = [line]
      while (
        i + 1 < lines.length &&
        (INDENTED.test(lines[i + 1]) || (lines[i + 1].trim() === "" && INDENTED.test(lines[i + 2] ?? "")))
      ) {
        body.push(lines[++i])
      }
      blocks.push({ type: "code", text: body.join("\n"), closed: true })
      continue
    }
    buf.push(line)
  }
  flush()
  return blocks
}

const isMapLine = (l: string) => isMapRow(l) || isTopicLine(l) || RULE_LINE.test(l)
const rowCount = (lines: string[]) => lines.filter(isMapRow).length

function codeBody(b: Block): string[] {
  const lines = b.text.split("\n")
  return FENCE.test(lines[0]) ? lines.slice(1, b.closed ? -1 : undefined) : lines
}

/** Replace every ASCII skill map (fenced, indented or bare) with a single "map" block. */
export function stripMaps(blocks: Block[]): Block[] {
  const out: Block[] = []
  const pushMap = (b: Block) => {
    const prev = out[out.length - 1]
    if (prev?.type === "map") prev.text += "\n" + b.text
    else out.push({ ...b, type: "map" })
  }
  for (const b of blocks) {
    if (b.type === "code") {
      if (rowCount(codeBody(b)) >= 2 || (rowCount(codeBody(b)) >= 1 && codeBody(b).some(isTopicLine))) pushMap(b)
      else out.push(b)
      continue
    }
    if (b.type === "math") {
      out.push(b)
      continue
    }
    const lines = b.text.split("\n")
    // A lone header or rule next to a map belongs to it.
    if (lines.every(isMapLine) && (lines.some(isTopicLine) || rowCount(lines) >= 1)) {
      pushMap(b)
      continue
    }
    let start = lines.findIndex(isMapLine)
    if (start < 0 || rowCount(lines) < 2) {
      out.push(b)
      continue
    }
    while (start >= 0) {
      let end = start
      while (end + 1 < lines.length && isMapLine(lines[end + 1])) end++
      const run = lines.slice(start, end + 1)
      if (rowCount(run) >= 2) {
        if (start > 0) out.push(textBlock(lines.slice(0, start)))
        pushMap({ type: "map", text: run.join("\n"), closed: true })
        lines.splice(0, end + 1)
        start = lines.findIndex(isMapLine)
      } else {
        const next = lines.slice(end + 1).findIndex(isMapLine)
        start = next < 0 ? -1 : end + 1 + next
      }
    }
    if (lines.length) out.push(textBlock(lines))
  }
  return out
}

/**
 * Split a paragraph into sentences. A sentence ends at . ! or ? followed by
 * whitespace, or at a line break. Inline code and $math$ never split. The
 * unfinished tail (no terminator yet) comes back as `rest`.
 */
export function splitSentences(text: string): { sentences: string[]; rest: string } {
  const sentences: string[] = []
  let start = 0
  let inCode = false
  let inMath = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === "`") inCode = !inCode
    else if (c === "$" && !inCode && text[i - 1] !== "\\") inMath = !inMath
    else if (inCode || inMath) continue
    else if (c === "\n") {
      sentences.push(text.slice(start, i + 1))
      start = i + 1
    } else if (c === "." || c === "!" || c === "?") {
      let j = i + 1
      while (j < text.length && /[.!?"'”’)\]*_]/.test(text[j])) j++
      if (j < text.length && /\s/.test(text[j])) {
        while (j < text.length && text[j] === " ") j++
        sentences.push(text.slice(start, j))
        start = j
        i = j - 1
      }
    }
  }
  return { sentences, rest: text.slice(start) }
}

export function hasQuestion(text: string): boolean {
  return /\?/.test(text.replace(/`[^`]*`/g, ""))
}

function canSplitSentences(b: Block): boolean {
  return b.type === "paragraph" && !b.text.split("\n").slice(1).some((l) => STRUCTURE.test(l))
}

/**
 * Lay out a tutor message. While `streaming`, the last block is only shown up
 * to its last finished sentence (or line, for lists and tables), and unclosed
 * fences, math and maps are held back.
 */
export function layoutTutorText(text: string, streaming = false): TutorLayout {
  const raw = splitBlocks(text)
  const endsClean = /\n[ \t]*\n\s*$/.test(text)
  const visible: (Block & { rawIndex: number; sentences?: string[] })[] = []

  raw.forEach((b, i) => {
    const last = i === raw.length - 1
    const inProgress = streaming && last && !(b.type === "code" || b.type === "math" ? b.closed : endsClean)
    if (!inProgress) {
      visible.push({ ...b, rawIndex: i })
      return
    }
    if (b.type === "code" || b.type === "math") return
    const lines = b.text.split("\n")
    if (lines.some((l) => isMapRow(l) || isTopicLine(l))) return
    if (canSplitSentences(b)) {
      const { sentences } = splitSentences(b.text)
      if (sentences.length) visible.push({ ...b, text: sentences.join(""), rawIndex: i, sentences, closed: false })
      return
    }
    const done = lines.slice(0, -1)
    if (done.length) visible.push({ ...textBlock(done), rawIndex: i, closed: false })
  })

  // Strip maps block by block so keys stay tied to the raw block index.
  const blocks: ViewBlock[] = []
  let hasMap = false
  for (const v of visible) {
    const parts = v.sentences ? [v as Block] : stripMaps([v])
    parts.forEach((p, j) => {
      if (p.type === "map") {
        hasMap = true
        const prev = blocks[blocks.length - 1]
        if (prev?.type === "map") return
      }
      blocks.push({
        ...p,
        key: j === 0 ? String(v.rawIndex) : `${v.rawIndex}.${j}`,
        sentences: v.sentences,
        sentenceOffset: v.sentences ? 0 : undefined,
      })
    })
  }

  // The question starts at the tutor's own "Question:" label when it writes one,
  // so the set-up it labels is set with the ask; otherwise at the first sentence
  // with "?" in the last block that has one.
  let qi = -1
  let k = 0
  for (let i = blocks.length - 1; i >= 0 && qi < 0; i--) {
    const s = canSplitSentences(blocks[i]) ? sentencesOf(blocks[i]).findLastIndex((x) => QUESTION_LABEL.test(x)) : -1
    if (s >= 0) [qi, k] = [i, s]
  }
  for (let i = blocks.length - 1; i >= 0 && qi < 0; i--) {
    const b = blocks[i]
    if (b.type !== "code" && b.type !== "map" && b.type !== "math" && hasQuestion(b.text)) {
      qi = i
      k = canSplitSentences(b) ? Math.max(0, sentencesOf(b).findIndex(hasQuestion)) : 0
    }
  }
  if (qi < 0) return { preamble: blocks, question: [], hasMap }

  const qb = blocks[qi]
  const preamble = blocks.slice(0, qi)
  const question = blocks.slice(qi + 1)
  if (k > 0) {
    const all = sentencesOf(qb)
    const lead = all.slice(0, k)
    const tail = all.slice(k)
    preamble.push({ ...qb, text: lead.join("").trimEnd(), sentences: qb.sentences ? lead : undefined, sentenceOffset: 0 })
    question.unshift({ ...qb, key: `${qb.key}q`, text: tail.join(""), sentences: qb.sentences ? tail : undefined, sentenceOffset: k })
    return { preamble, question, hasMap }
  }
  question.unshift(qb)
  return { preamble, question, hasMap }
}

/** "**Question:**", "Question 2 of 4:", "Q:": where the tutor marks its question. */
const QUESTION_LABEL = /^\s*(?:\*\*|__)?\s*(?:question(?:\s+for\s+you)?|q)(?:\s*\d+(?:\s+of\s+\d+)?)?\s*(?:\*\*|__)?\s*:/i

function sentencesOf(b: ViewBlock): string[] {
  if (b.sentences) return b.sentences
  const s = splitSentences(b.text)
  return s.rest ? [...s.sentences, s.rest] : s.sentences
}

/** Markdown to plain text, for screen-reader announcements and titles. */
export function plainText(md: string): string {
  return md
    .replace(/```[\s\S]*?(```|$)/g, " (code block) ")
    .replace(/\$\$[\s\S]*?\$\$/g, " (formula) ")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__|\*|_|~~)(.+?)\1/g, "$2")
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+[.)])\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim()
}

/** The text of the question in a finished tutor message, as plain text. */
export function questionOf(text: string): string {
  const { question } = layoutTutorText(text)
  return plainText(question.filter((b) => b.type !== "code" && b.type !== "map").map((b) => b.text).join("\n\n"))
}
