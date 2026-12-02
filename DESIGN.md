---
version: alpha
name: Elenchus
description: >-
  An examination paper under a daylight lamp. Cool graphite paper, pencil
  marks for provisional levels, and examiner's green ink for the marks that
  stand. One accent, used only for the current focus and level changes.
colors:
  primary: "#1b1e21"
  primary-hover: "#2f3338"
  on-primary: "#f7f9fc"
  surface: "#f7f9fc"
  surface-raised: "#fafdff"
  surface-muted: "#f0f3f6"
  surface-secondary: "#e7ebee"
  on-surface: "#1b1e21"
  on-surface-2: "#454b51"
  on-surface-muted: "#5a6168"
  faint: "#697179"
  border: "#d1d5da"
  rule: "#dee2e6"
  input: "#858d95"
  mark: "#165e3c"
  mark-hover: "#0c4c2f"
  level-track: "#d1d5da"
  level-pencil: "#697179"
  level-ink: "#165e3c"
  error: "#b6322d"
  code: "#f0f3f6"
  primary-dark: "#e7ebee"
  on-primary-dark: "#101214"
  surface-dark: "#101214"
  surface-raised-dark: "#171a1c"
  surface-secondary-dark: "#212428"
  on-surface-dark: "#e7ebee"
  on-surface-2-dark: "#bfc5cb"
  on-surface-muted-dark: "#9ea5ad"
  border-dark: "#2f3338"
  input-dark: "#626a71"
  mark-dark: "#88c8a3"
  level-track-dark: "#2f3338"
  level-pencil-dark: "#7f878f"
  level-ink-dark: "#88c8a3"
  error-dark: "#eb8278"
typography:
  question:
    fontFamily: Source Serif 4
    fontSize: 23px
    fontWeight: 400
    lineHeight: 1.45
  question-lg:
    fontFamily: Source Serif 4
    fontSize: 24px
    fontWeight: 400
    lineHeight: 1.45
  preamble:
    fontFamily: Source Serif 4
    fontSize: 18px
    fontWeight: 400
    lineHeight: 1.55
  title:
    fontFamily: Source Serif 4
    fontSize: 32px
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: -0.015em
  title-sm:
    fontFamily: Source Serif 4
    fontSize: 28px
    fontWeight: 600
    lineHeight: 1.2
  heading:
    fontFamily: Source Serif 4
    fontSize: 22px
    fontWeight: 600
    lineHeight: 1.3
  body:
    fontFamily: Atkinson Hyperlegible Next
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
  body-medium:
    fontFamily: Atkinson Hyperlegible Next
    fontSize: 14px
    fontWeight: 500
    lineHeight: 20px
  label:
    fontFamily: Atkinson Hyperlegible Next
    fontSize: 13px
    fontWeight: 400
    lineHeight: 16px
  code:
    fontFamily: Atkinson Hyperlegible Mono
    fontSize: 14px
    fontWeight: 400
    lineHeight: 1.6
rounded:
  segment: 1px
  sm: 4px
  md: 6px
  lg: 8px
  xl: 12px
  full: 9999px
spacing:
  half: 4px
  unit: 8px
  sm: 8px
  md: 16px
  lg: 24px
  xl: 32px
  above-question: 48px
  column: 680px
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    typography: "{typography.body-medium}"
    rounded: "{rounded.md}"
    height: 36px
    padding: 12px
  button-primary-hover:
    backgroundColor: "{colors.primary-hover}"
  button-quiet:
    textColor: "{colors.on-surface-muted}"
    typography: "{typography.body-medium}"
    rounded: "{rounded.md}"
    height: 32px
    padding: 10px
  button-quiet-hover:
    backgroundColor: "{colors.surface-secondary}"
    textColor: "{colors.on-surface}"
  input:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.on-surface}"
    rounded: "{rounded.md}"
    height: 36px
  level-segment-pencil:
    backgroundColor: "{colors.level-pencil}"
    rounded: "{rounded.segment}"
    height: 6px
  level-segment-ink:
    backgroundColor: "{colors.level-ink}"
    rounded: "{rounded.segment}"
    height: 6px
  level-segment-empty:
    backgroundColor: "{colors.level-track}"
    rounded: "{rounded.segment}"
    height: 6px
  map-strip-focus:
    backgroundColor: "{colors.mark}"
    height: 2px
  question:
    textColor: "{colors.on-surface}"
    typography: "{typography.question}"
    width: 680px
  code-block:
    backgroundColor: "{colors.code}"
    textColor: "{colors.on-surface}"
    typography: "{typography.code}"
    rounded: "{rounded.md}"
    padding: 16px
---

# Elenchus design

## Overview

Elenchus runs Jane Street's socratic-tutor skill unmodified and turns its text
artifacts (the ASCII skill map, the commands, the save state) into interface.
The PRD sets the mood: "an exam room with good light: quiet, focused, and
honest about where you stand."

**Mode.** Every route is *Operate*: a tool for a long, focused session, with
the tutor's text read in a *Read* column. There is no landing page; the start
screen is one input, because the PRD's activation target is the first
placement question in under 30 seconds.

**Scene.** A learner at a desk for 20 to 60 minutes, often in the evening
under a lamp, sometimes on a phone in transit. Long reading in mixed light, so
both themes are full themes and the app follows the OS until the learner picks
one. Density is low: one question on screen at a time.

**World: the examination paper.** The skill's mechanism is that the tutor
asks one question, judges the answer, and moves a level only on evidence. In
the learner's world that is an exam script: a question in print, a
provisional mark in pencil, and a mark in ink once the examiner is sure.
Candidates considered, from the audience's world rather than the tool's:

- graphite pencil in the margin of an exam script (graphite, paper)
- the examiner's green pen (ink)
- the blue exam booklet (paper, print)
- flashcards in a shoebox (card)
- a library carrel and its lamp (wood, light)
- the chalkboard after a lecture (slate)

The exam script wins because pencil-then-ink *is* the level ramp the PRD
asks for: grey for levels 1 to 3, the accent at 4, solid at 5.

**Signature: marks are inked, not awarded.** Each subskill's level is five
short pencil strokes. At level 4 ("can do it independently") they turn to
green ink. At 5 the gaps close and they become one solid bar. A level change
redraws the bar over 250 ms and prints the move as "Level 3 → 4" with the
tutor's one-line reason. Nothing else celebrates: no badges, streaks or
praise, following the skill's no-flattery rule.

### Mirror test

The PRD's starting proposal (warm off-white, near-black ink, serif questions,
one accent) is the first of craft.md §12's four stock looks: cream paper, a
serif face and a warm accent. A neighbouring "AI tutor" PRD would land on
exactly that. Three decisions changed, and the PRD's hard rules stayed:

1. **Paper temperature.** The neutral ramp is cool graphite (OKLCH hue 248,
   chroma 0.004 to 0.015), not warm cream. Pencil lead is cool, and the page
   reads as exam paper under a daylight lamp rather than a café menu.
2. **Accent.** Examiner's green ink (hue 158), the colour teachers mark in
   when red would feel punitive, rather than terracotta or rust. It never
   fills a button, link or focus ring.
3. **UI face.** Atkinson Hyperlegible Next, drawn by the Braille Institute
   for legibility, instead of the proposal's Inter or Geist, with its mono
   sibling for code. The serif stays for questions, as the PRD requires, and
   is never used as a display flourish: no italic headlines and no tracked
   caps.

Cool graphite, green ink, Atkinson and a pencil-to-ink ramp: nobody would
guess that combination from the category "AI tutor".

## Colors

Restrained posture: tinted neutrals do all the work, and one accent appears
only where the PRD allows it. Ramps are OKLCH, built with culori in
`scripts/tokens.mjs`, which writes `src/styles/tokens.css`. Primitives are
named by hue (`--graphite-*`, `--ink-*`, `--red-*`); components only read
semantic tokens. Every hex above is the sRGB rendering of the shipped OKLCH
value.

- **Graphite paper (`surface`, #f7f9fc / #101214).** No pure white or black
  anywhere. Raised surfaces (popovers, the drawer) are one step lighter in
  light mode and one step lighter in dark mode, never a different hue.
- **Pencil lead (`primary`, #1b1e21 / #e7ebee).** Body text, and the fill of
  the one primary button per screen. Buttons are ink-black, never the
  accent. On the start screen that button is Start; "Add a key" beside the
  no-key notice is outlined.
- **Muted graphite (`on-surface-muted`, #5a6168 / #9ea5ad).** Labels, earlier
  turns, the command row at rest.
- **Examiner's green (`mark`, #165e3c / #88c8a3).** Only two jobs: the current
  focus (the underline under the focused subskill in the strip, its row in
  the drawer) and level changes (the "Level 3 → 4" line and segments at 4
  and 5). Focus rings use pencil, not the accent, so the accent keeps those
  two meanings.
- **Red (`error`, #b6322d / #eb8278).** Errors and destructive actions only.
- **Code.** A quiet grey block. Tokens differ by weight and italics, not hue,
  so code never competes with the accent.

**Contrast.** Measured on every rendered text run in all 6 variants (3 widths
× 2 schemes) with the build skill's `contrast.mjs` composite method: 0
failures. The lowest passing pairs are both the unselected "Mastery 5/5"
segment on the start screen:

- light: #5a6168 on #e7ebee, **5.23:1**
- dark: #9ea6ad on #212428, **6.31:1**

Input borders (`input`) clear 3:1 against the page in both schemes.

## Typography

- **Questions** are Source Serif 4 with its optical-size axis, 23 px (24 px
  from 640 px up), line height 1.45, in a 680 px column. The serif marks what
  the tutor is asking; everything else is UI type.
- **Preamble** (the tutor's feedback above a question) is the same serif at
  18 px, so the question stays the largest text on screen.
- **UI** is Atkinson Hyperlegible Next at a 14 px base with 13 px labels,
  weights 400 and 500 only. Its slashed zero and distinct I/l/1 are font
  traits, kept on purpose for a tool that shows numbers and code.
- **Code** is Atkinson Hyperlegible Mono at 14 px in blocks and 0.84 em inline.
- Numbers that change (levels, percentages, usage) use tabular figures.
- Headings balance, paragraphs use `text-wrap: pretty`, and nothing is
  tracked in caps.

## Layout

- One 680 px column on every route. The course screen stacks: header, the map
  strip, earlier turns (collapsed behind "Show N earlier turns"), the current
  question, the composer, the command row.
- An 8 px grid for layout: sections, blocks and the column sit on 8 px steps
  (8, 16, 24, 32, 48). Inside a block, a 4 px half step sets the finer rhythm:
  icon gaps, segment gutters, and 12 px between a heading or label and its
  lines. Control insets keep shadcn's 6 and 10 px, which centre 13 to 14 px
  text in 32 to 44 px controls. 48 px above the current question whenever
  earlier turns sit above it.
- The skill-map drawer opens from the right at 640 px and wider (26 rem), and
  as a bottom sheet below that, capped at 85 % of the viewport height. The
  break sits at 640 rather than 768 so a phone held sideways gets the side
  drawer instead of a sheet squeezed into a short screen.
- On touch, the course header sits 4 px lower, so the 44 px menu button's
  focus ring isn't cut off by the top of the viewport.
- At 390 px the shortcut hints in the command row hide; the commands keep
  their labels.

## Elevation & Depth

The page is flat paper. Depth exists only for things that float over it:

- **Popovers and menus**: `--shadow-pop`, a 1 px ring at 10 % ink plus two soft
  shadows, over `border: 1px solid transparent`.
- **Drawer and dialogs**: `--shadow-panel`, the same ring plus one longer
  shadow, over a scrim.
- Real borders appear only on inputs, dividers (`rule`) and selected states.
  Cards are not used as layout.

## Shapes

Concentric radii: a 4 px item inside a 4 px-padded popup makes an 8 px popup,
and a 6 px segment inside a 2 px-padded group makes an 8 px group. Buttons
inputs and the composer are 6 px, the drawer's bottom sheet and dialogs
12 px. Level segments have
1 px corners because pencil strokes have square ends; the fused level-5 bar
keeps the same corners.

## Components

- **Map strip**: one 4 px bar per subskill at the top of the session. Its fill
  length is the level out of 5, pencil below 4 and ink from 4. The focus
  subskill gets a 2 px green underline. The whole strip is one button that
  opens the drawer, and its accessible name reads out the overall percentage
  and the focus level.
- **Level bar** (drawer, map reveal, complete screen): five segments with the
  level number beside it ("3/5", read as "Level 3 of 5, can follow along").
- **Command row**: quiet buttons with their shortcut shown (M, ], [, ⌘J). It
  hides during placement. During the final assessment only "Show progress"
  remains. "Just tell me" asks for confirmation inline, not in a modal, and
  locks after one use per question with the reason shown.
- **Composer**: a textarea labelled "Your answer" (a visually hidden label plus
  the same placeholder). ⌘Enter sends. Send and Stop sit at the right edge
  whether or not the shortcut hint shows.
- **Fields** focus with the 2 px pencil outline alone. The border keeps its
  rest colour, so the ring is never doubled.
- **Code blocks**: SQL wraps, so a query reads whole in a 390 px column. A
  wrapped line continues 2 characters past its own indent, so an indented
  `AND` keeps reading as part of its clause. Other code (query plans, output)
  keeps its columns and scrolls sideways. When it does, the block's header
  says "Scrolls sideways" and the hidden edge fades into the block.
- **Library rows**: progress toward the target is a thin bar in pencil at
  every value, including 100 %. The level ramp and the accent stay on the
  map, where they mean a level.
- **Start without a key**: the notice names the topic it blocked and focus
  moves to "Add a key", whose description reads the notice. Pressing Start
  again replays the notice's fade, so a repeat press still visibly answers.
- **Errors**: inline where the failed reply would be. Retry is always there;
  key problems lead with "Open Settings"; a failed answer offers "Edit
  answer" and a failed command "Never mind". Never a toast or a pop-up.
- **Scripted demo banner**: every scripted course opens with "Scripted demo.
  Replies are pre-written and don't read your answers. Use your own key for
  the real tutor." A scripted tutor is never presented as a live one.
- **Buttons**: rest, hover (one step on the same ramp, solid), focus-visible
  (2 px pencil outline, instant), active (scale 0.96 over 150 ms, motion-safe
  only, never while disabled), disabled (50 % opacity but still focusable
  where a reason is shown), loading (the turn reads "Waiting for the tutor's
  reply." and the composer's Send becomes Stop), error and selected.

## Do's and Don'ts

- Do use the green only for the current focus and level changes.
- Do show every level as a number as well as a bar length.
- Do announce level changes in the polite live region.
- Do keep one question on screen; earlier turns recede to muted ink.
- Don't praise. "Level 3 → 4", never "Great job!"
- Don't add anything the learner did not ask for: no tour, no pop-ups, no
  toasts, no upsell.
- Don't colour code tokens; weight and italics carry syntax.
- Don't use cards as layout or a visible border plus a shadow.
- Don't add motion to keyboard-driven actions. Shortcuts act at once; only
  the drawer slides (250 ms).

## Motion

One curve: `cubic-bezier(0.23, 1, 0.32, 1)` (ease-out). Exits are faster than
enters.

| What | Duration |
| --- | --- |
| Hover, press, colour changes | 150 ms |
| Menu and model select, enter and exit (from the trigger) | 150 ms |
| Sentence fade while streaming, inline notes, dialog enter | 200 ms |
| Level change (segment fill), drawer enter | 250 ms |
| Drawer and dialog exit | 150 ms |
| Map reveal, the one authored moment | 300 ms per row, rows 100 ms apart |

The CSS durations are tokens in `src/index.css` (`--duration-fast`,
`--duration-fade`, `--duration-enter`, `--duration-reveal`,
`--stagger-reveal`). Component classes use Tailwind's matching
`duration-150`, `duration-200` and `duration-250` steps.

The map reveal is the only staged entrance: each subskill row rises 12 px out
of a 4 px blur. It runs longer than the PRD's 150 to 250 ms because the PRD's
range covers level changes and the drawer, and the reveal happens once per
course.

Switching the theme pauses every transition for one frame, so all colours
change at once instead of each control fading on its own clock.

**Reduced motion.** Movement, scale and blur turn off. Opacity cross-fades
stay at the same durations, so nothing pops or vanishes. This is a deliberate
reading of the PRD's "off when the OS asks for reduced motion": a fade moves
nothing.

## Accessibility

- WCAG 2.2 AA contrast, measured on rendered stacks, 0 failures.
- A full keyboard path with a skip link. Every stop has a visible 2 px ring and
  a name. Escape closes the drawer, menus, dialogs and the "Just tell me"
  confirmation. When that confirmation closes, focus returns to what opened it.
- Shortcuts never fire while typing (except ⌘J and ⌘Enter, which use a
  modifier) and never inside menus or dialogs.
- Targets are 44 px on coarse pointers, per the PRD, and at least 32 px on
  fine pointers.
- Level changes are announced in a polite live region ("B-tree lookups:
  level 2 to 3." followed by the tutor's evidence), and placement progress is
  read as "Placement 2 of 4".

## Deviations from the PRD's starting proposal

- Cool graphite paper, green-ink accent and Atkinson Hyperlegible instead of
  warm off-white and Inter or Geist (see Mirror test).
- "Placement · 2 of 4" renders as "Placement 2 of 4". The middle dot reads
  poorly in screen readers and adds nothing.
- Earlier turns use the muted ink rather than reduced opacity, so they stay AA,
  and collapse behind "Show N earlier turns".
- Streaming text fades in a sentence at a time. While the model has not
  started, the turn reads "Waiting for the tutor's reply."
- The complete screen keeps the tutor's own summary first. Below the final
  map it adds two sections the app derives itself: "Below target or dropped a
  level" (from the map and level events) and "Misconceptions the tutor noted".
  They are titled for what they contain, so they never compete with the
  tutor's "weakest areas".
- Reduced motion keeps opacity fades (see Motion).

## The Mac app

The Mac app (`desktop/`, Electron) is the same React UI in a native window, so
the world, tokens and signature carry over unchanged. Only the surroundings
differ:

- **Window.** It opens at 1200 × 860 and stops shrinking at 400 × 600, so the
  narrowest window gets the phone layout. Every desktop state was checked at
  both sizes. The 680 px column stays. Before the page loads, the window is
  painted in the system theme's paper colour, so a dark Mac doesn't flash
  white.
- **Menus.** A standard macOS menu bar:
  - Elenchus › Settings… (⌘,)
  - Edit, for text editing
  - View, for zoom and full screen
  - Window
  - Help, with links that open in the browser

  None of them takes a key from the tutor's command table
  (`]`, `[`, `M`, ⌘J, ⌘Enter, Escape). A page opened from the menu starts
  focus at its main region, because the control that had focus is gone.
- **Copilot states.** Each state uses the same notice as the web app's key
  notice:
  - signed out
  - no Copilot access, or no model that can run the tutor
  - allowance used up
  - rate-limited
  - offline
  - the runtime didn't start

  The notice says what's wrong and the next step in plain words. Where a
  command exists, it gives the exact command (`gh auth login`, with Copy).
  "Check again" and the scripted demo are the ways out. Start never
  pretends: it stays on the start screen and hands focus to "Check again".
  Failures in the middle of a turn use the same inline notice and Retry as the
  web app, and the learner's answer is kept.
- **Busy controls stay focusable.** While they work, Start, Resume and Save
  key mark themselves disabled with Base UI's `focusableWhenDisabled`. The
  `disabled` attribute would drop keyboard focus to the page mid-action. The
  fault pass caught this when an offline check took about 2 s.
- **Model picker.** Settings lists the account's Copilot models that can make
  tool calls. Each shows GitHub's price where the SDK reports one: a premium
  request multiplier, or AI Credits per million tokens. The hint under the
  picker explains the default, and the last choice is remembered.
- **Contrast.** It was measured in every captured desktop state, at 1200 and
  400 wide, in light and dark: 0 failures. The lowest pairs are the same as the
  web app's: 5.23:1 light and 6.31:1 dark.

## Checks

Measured on the final build, 2 December 2026.

- `npx @google/design.md lint DESIGN.md`: 0 errors. 22 warnings, all
  `orphaned-tokens`: the ramp primitives are recorded in full, and the
  components reference the semantic tokens built from them.
- `sloplint.mjs src --scope app`: 1 FAIL, 0 WARN, 0 REFLEX. The FAIL is gate
  20 (no Hallmark stamp), which is hallmark bookkeeping, not a defect. Gate 62
  doesn't fire. The map reveal hides a row only in its `from` keyframe, and
  the popups' hidden states sit on Base UI's `[data-starting-style]` and
  `[data-ending-style]`, which exist only while a popup animates. The code
  blocks' edge fades rest at opacity 0, but they are decorative
  pseudo-elements that hold no content. Seven F1 warnings (straight quotes in
  copy) were fixed.
- Motion scan (`transitions-agent` 0.11.2): 76/100, scanned without
  `desktop/renderer`. That folder is the Mac app's gitignored build output,
  and its minified CSS would add four notes about literal durations. The three remaining
  "major" findings are false positives. The drawer backdrop, the course menu
  and the drawer get their transitions from `components/ui` (`overlayClass`,
  `popClass`, the sheet), which the scanner does not follow. Its "info"
  suggestions (sliding tabs, toggle recipes) would add motion the PRD did not
  ask for.
- Contrast (`contrast.mjs`'s measure, run in every captured state): 27 states
  × 1440, 768 and 390 × light and dark, 0 failures, 0 unmeasured. The lowest
  pairs are both the "Mastery 5/5" level chip on the start page: light
  5.23:1 (`#5a6168` on `#e7ebee`), dark 6.31:1 (`#9ea6ad` on `#212428`).
- Keyboard: a real Tab walk through a teaching turn gives every stop a name
  and a visible ring, and reaches the map strip, the four commands and the
  answer field. Escape closes the drawer, menus and dialogs.
- The capture harness passes 75 of 75 checks, with 0 layout spills and 0
  console errors. Those checks cover every command-table shortcut, "Just tell
  me" locking after one use per question, and the command row hidden during
  placement and the final assessment. Since the design review they also
  cover:
  - SQL wrapping at 390 and 1440, with an indented line's continuation 2
    characters past its own indent
  - Start with no key, by pointer and by Enter: the notice names the topic and
    focus moves to "Add a key", with its ring showing after Enter
  - a wide plan block saying it scrolls, with its fade following the scroll
  - a broken-off reply keeping the words that arrived
  - the menu button's focus ring staying on screen while the bar is pinned at
    390 on touch
  - start, library, settings and a course reflowing at 320 px with nothing
    pushed sideways
- The production bundle, served with `vercel.json`'s headers, passes a
  DOM-only smoke test (17/17) with no CSP violations, including a theme
  switch. That needed
  `z.config({ jitless: true })`: without it, Zod's `new Function` probe is
  reported as a `script-src` eval violation.
- The Mac app, installed in Applications and driven over the Chrome DevTools
  Protocol at 1200 × 860 and 400 × 600, in light and dark:
  - the main pass, 19/19: the security probes, start, library, settings, the
    model picker, the live course and its drawer, not-found, and keyboard
    walks
  - the scripted course, 31/31, with the same command-table, "Just tell me"
    and hidden-command-row checks as the web harness
  - a level change, 3/3: below 640 px its reason stays on one line, and the
    drawer lists it in full
  - each failure state from its own launch: signed out 9/9, runtime failed
    8/8, offline through a dead proxy 8/8, no access, allowance used up, rate
    limit and offline 5/5 each, and an error mid-reply 6/6
  - the stdio runtime fallback, 2/2
  - the menus, export and import, 10/10 (on the development build, which can
    reach the native menu)
  - View-menu zoom, as the viewport it produces: 150% and 200% on the default
    window and 125% on the minimum (320 px), 36/36 with nothing scrolling
    sideways or spilling. VoiceOver hasn't been tested.

  0 contrast failures and 0 layout spills in every state.
- The second design review found that `cn` (shadcn's class merger) read the
  theme's own font sizes (`text-preamble`, `text-heading`, `text-label` and
  the rest) as text colours. It dropped them whenever a colour class sat
  beside them, so the tutor's feedback rendered at 14 px and dialog titles at
  body size, in both apps. `src/lib/utils.ts` now registers every theme size
  and shadow with the merger. A unit test checks those lists against the
  stylesheet, and the passes above measure the rendered sizes: feedback 18 px,
  questions 24 px, labels 13 px, dialog and drawer titles 22 px.
- That review's second round returned "ship". Its two optional notes were
  fixed afterwards and haven't been re-reviewed: the demo summary's subject,
  and error messages that promised a saved answer by default. The main,
  scripted, level-change, failure and stdio passes above ran again on the
  rebuilt app.
