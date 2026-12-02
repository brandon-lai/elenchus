// Generates src/styles/tokens.css and src/lib/palette.ts from OKLCH ramps,
// and prints WCAG contrast for every pair the UI renders.
// Run: node scripts/tokens.mjs
import { writeFileSync } from 'node:fs'
import { clampChroma, formatHex, wcagContrast } from 'culori'

const ok = (l, c, h) => clampChroma({ mode: 'oklch', l, c, h }, 'oklch')
const css = (c, alpha) =>
  `oklch(${+c.l.toFixed(3)} ${+c.c.toFixed(4)} ${+(c.h ?? 0).toFixed(1)}${alpha != null ? ` / ${alpha}` : ''})`

// Graphite: a cool pencil grey. Chroma peaks mid-ramp and falls off at both ends.
const GRAPHITE_H = 248
const graphiteChroma = (l) => 0.004 + 0.011 * Math.sin(Math.PI * Math.min(1, Math.max(0, (0.985 - l) / 0.83)))
const graphiteSteps = {
  0: 0.982, 25: 0.992, 50: 0.962, 100: 0.938, 150: 0.912, 200: 0.872, 300: 0.78, 400: 0.64,
  450: 0.6, 500: 0.545, 600: 0.49, 700: 0.41, 800: 0.32, 850: 0.27, 870: 0.25, 900: 0.235,
  925: 0.215, 950: 0.18,
}
const graphite = Object.fromEntries(
  Object.entries(graphiteSteps).map(([k, l]) => [k, ok(l, graphiteChroma(l), GRAPHITE_H)]),
)
// Dark-scheme steps that sit between the light ramp's stops.
const gd = (l) => ok(l, graphiteChroma(l), GRAPHITE_H)

// Examiner's ink: a green-black. The only accent.
const INK_H = 158
const ink = {
  light: ok(0.43, 0.09, INK_H),
  lightHover: ok(0.37, 0.08, INK_H),
  dark: ok(0.78, 0.085, INK_H),
  darkHover: ok(0.84, 0.07, INK_H),
}
// Error red, used only for rejected keys and model errors.
const red = { light: ok(0.52, 0.17, 27), lightHover: ok(0.46, 0.155, 27), dark: ok(0.72, 0.13, 27), darkHover: ok(0.78, 0.11, 27) }

const light = {
  background: graphite[0],
  foreground: graphite[900],
  'foreground-2': graphite[700],
  card: graphite[25],
  'card-foreground': graphite[900],
  popover: graphite[25],
  'popover-foreground': graphite[900],
  primary: graphite[900],
  'primary-hover': graphite[800],
  'primary-foreground': graphite[0],
  secondary: graphite[100],
  'secondary-hover': graphite[150],
  'secondary-foreground': graphite[900],
  muted: graphite[50],
  'muted-foreground': graphite[600],
  faint: graphite[500],
  accent: graphite[100],
  'accent-foreground': graphite[900],
  destructive: red.light,
  'destructive-hover': red.lightHover,
  'destructive-foreground': graphite[0],
  border: graphite[200],
  rule: graphite[150],
  input: graphite[400],
  ring: graphite[900],
  mark: ink.light,
  'mark-hover': ink.lightHover,
  'mark-foreground': graphite[0],
  'level-track': graphite[200],
  'level-pencil': graphite[500],
  'level-ink': ink.light,
  code: graphite[50],
  'code-foreground': graphite[900],
  'code-keyword': graphite[900],
  'code-string': graphite[700],
  'code-comment': graphite[600],
  'code-constant': graphite[800],
  'code-punctuation': graphite[600],
  selection: graphite[200],
  scrollbar: graphite[300],
}

const dark = {
  background: graphite[950],
  foreground: graphite[100],
  'foreground-2': gd(0.82),
  card: graphite[925],
  'card-foreground': graphite[100],
  popover: graphite[925],
  'popover-foreground': graphite[100],
  primary: graphite[100],
  'primary-hover': gd(0.86),
  'primary-foreground': graphite[950],
  secondary: gd(0.26),
  'secondary-hover': gd(0.3),
  'secondary-foreground': graphite[100],
  muted: graphite[925],
  'muted-foreground': gd(0.72),
  faint: gd(0.64),
  accent: gd(0.26),
  'accent-foreground': graphite[100],
  destructive: red.dark,
  'destructive-hover': red.darkHover,
  'destructive-foreground': graphite[950],
  border: gd(0.32),
  rule: gd(0.27),
  input: gd(0.52),
  ring: graphite[100],
  mark: ink.dark,
  'mark-hover': ink.darkHover,
  'mark-foreground': graphite[950],
  'level-track': gd(0.32),
  'level-pencil': gd(0.62),
  'level-ink': ink.dark,
  code: graphite[925],
  'code-foreground': graphite[100],
  'code-keyword': graphite[100],
  'code-string': gd(0.84),
  'code-comment': gd(0.72),
  'code-constant': gd(0.9),
  'code-punctuation': gd(0.72),
  selection: gd(0.34),
  scrollbar: gd(0.4),
}

// Shadow and scrim colours: ink-tinted alphas, never pure black.
const shadowInk = graphite[900]
const alphaTokens = {
  light: {
    scrim: css(shadowInk, 0.24),
    'shadow-ring': `0 0 0 1px ${css(shadowInk, 0.1)}`,
    'shadow-pop': `0 0 0 1px ${css(shadowInk, 0.1)}, 0 2px 4px -1px ${css(shadowInk, 0.06)}, 0 12px 24px -6px ${css(shadowInk, 0.12)}`,
    'shadow-panel': `0 0 0 1px ${css(shadowInk, 0.1)}, 0 24px 48px -12px ${css(shadowInk, 0.18)}`,
  },
  dark: {
    scrim: css(graphite[950], 0.6),
    'shadow-ring': `0 0 0 1px ${css(graphite[0], 0.1)}`,
    'shadow-pop': `0 0 0 1px ${css(graphite[0], 0.1)}, 0 2px 4px -1px ${css(graphite[950], 0.5)}, 0 12px 24px -6px ${css(graphite[950], 0.6)}`,
    'shadow-panel': `0 0 0 1px ${css(graphite[0], 0.1)}, 0 24px 48px -12px ${css(graphite[950], 0.7)}`,
  },
}

const block = (sel, obj, alphas, scheme) =>
  `${sel} {\n  color-scheme: ${scheme};\n${Object.entries(obj)
    .map(([k, v]) => `  --${k}: ${css(v)};`)
    .join('\n')}\n${Object.entries(alphas)
    .map(([k, v]) => `  --${k}: ${v};`)
    .join('\n')}\n}\n`

const primitives = `:root {\n${Object.entries(graphite)
  .map(([k, v]) => `  --graphite-${k}: ${css(v)};`)
  .join('\n')}\n  --ink-light: ${css(ink.light)};\n  --ink-dark: ${css(ink.dark)};\n  --red-light: ${css(red.light)};\n  --red-dark: ${css(red.dark)};\n}\n`

const out = `/* Generated by scripts/tokens.mjs. Edit the script, not this file. */
${primitives}
${block(':root', light, alphaTokens.light, 'light')}
${block(':root[data-theme="dark"]', dark, alphaTokens.dark, 'dark')}`
writeFileSync(new URL('../src/styles/tokens.css', import.meta.url), out)

const hexOf = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, formatHex(v)]))
writeFileSync(
  new URL('../src/lib/palette.ts', import.meta.url),
  `// Generated by scripts/tokens.mjs. Hex mirrors of the OKLCH tokens for places that
// cannot read CSS custom properties: the web manifest, theme-color and canvas export.
export const palette = ${JSON.stringify({ light: hexOf(light), dark: hexOf(dark) }, null, 2)} as const
`,
)

// Contrast report.
const pairs = [
  ['foreground', 'background', 4.5], ['foreground-2', 'background', 4.5], ['muted-foreground', 'background', 4.5],
  ['faint', 'background', 4.5], ['muted-foreground', 'card', 4.5], ['muted-foreground', 'muted', 4.5],
  ['muted-foreground', 'secondary', 4.5], ['foreground', 'secondary-hover', 4.5],
  ['primary-foreground', 'primary', 4.5], ['primary-foreground', 'primary-hover', 4.5],
  ['mark', 'background', 4.5], ['mark', 'card', 4.5], ['destructive', 'background', 4.5], ['destructive', 'card', 4.5], ['destructive', 'secondary', 4.5], ['destructive-foreground', 'destructive', 4.5], ['destructive-foreground', 'destructive-hover', 4.5], ['mark', 'muted', 4.5], ['foreground', 'popover', 4.5],
  ['code-foreground', 'code', 4.5], ['code-string', 'code', 4.5], ['code-comment', 'code', 4.5], ['code-punctuation', 'code', 4.5],
  ['foreground', 'selection', 4.5], ['input', 'background', 3], ['ring', 'background', 3],
  ['level-pencil', 'background', 3], ['level-ink', 'background', 3], ['level-pencil', 'level-track', 2],
  ['level-track', 'background', 1.2], ['level-ink', 'level-pencil', 1.5], ['border', 'background', 1.2],
]
for (const [name, scheme] of [['light', light], ['dark', dark]]) {
  console.log(`\n${name}`)
  let min = [Infinity]
  for (const [fg, bg, need] of pairs) {
    const r = wcagContrast(scheme[fg], scheme[bg])
    const flag = r < need ? '  FAIL' : ''
    if (need >= 4.5 && r < min[0]) min = [r, fg, bg]
    console.log(`  ${fg.padEnd(18)} on ${bg.padEnd(16)} ${r.toFixed(2).padStart(6)}  (need ${need})  ${formatHex(scheme[fg])} / ${formatHex(scheme[bg])}${flag}`)
  }
  console.log(`  lowest text pair: ${min[1]} on ${min[2]} = ${min[0].toFixed(2)}`)
}
console.log('\nhex', JSON.stringify({ light: hexOf(light), dark: hexOf(dark) }))
