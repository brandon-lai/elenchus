# Elenchus

**Elenchus** (ih-LENG-kus): the Socratic method of cross-examination.

A web app that runs Jane Street's [socratic-tutor](https://github.com/janestreet/agent_skills/blob/45a7e47ad18b692e0df94df5619bc38b482f3d51/socratic-tutor/SKILL.md) skill, unmodified, against a model the learner chooses. It turns the skill's text artifacts (the skill map, the commands, the save state) into real interface.

- **Live:** https://elenchus-dusky.vercel.app
- **Source:** https://github.com/brandon-lai/elenchus

Not affiliated with Jane Street.

## What it does

You type a topic, and the tutor places you with one question per turn. It shows your skill map, then teaches by asking: one question on screen, earlier turns receding above it. A strip under the header always shows the map. Level changes are inked in green and announced to screen readers. Progress saves itself after every turn, so closing the tab costs nothing. The Library resumes any course, and a "save state" block pasted on the start page resumes a course begun anywhere else.

Commands, per the PRD:

| Command | Control | Shortcut |
| --- | --- | --- |
| Show progress | "Show progress" opens the skill map drawer | M |
| Harder / easier | "Harder", "Easier" | `]` / `[` |
| Just tell me | "Just tell me", after a confirm, once per question | ⌘J (Ctrl+J) |
| Send | "Send" | ⌘Enter (Ctrl+Enter) |
| Save state | Automatic after every turn; also in the course menu | none |
| Resume | Library, or paste a block on the start page | none |

Shortcuts never fire while you type in a field, except the two that use a modifier. Harder, Easier and "Just tell me" are hidden during placement and the final assessment, where the skill does not allow them. "Show progress" stays available in the final, as the PRD's screen table asks.

There is no tour, no pop-up, no toast and no praise in the copy.

## Bring your own key

Elenchus has no server. Add an Anthropic, OpenAI or Google key in Settings. The key is kept in this browser's `localStorage` and sent only to that provider, because the browser calls the provider directly. Courses live in IndexedDB (via Dexie). Settings exports everything as JSON and imports it again, merging with what is there. Each course also exports as Markdown or as a map image.

Browser calls to each provider were checked for CORS on 2 December 2026:

- **Anthropic** allows browser calls when the request carries `anthropic-dangerous-direct-browser-access: true`, which Elenchus sends. Its preflight allows that header, and its error responses carry CORS headers, so a bad key reads as a bad key.
- **Google** (Gemini API) answers preflight and echoes the origin on success and error.
- **OpenAI** answers preflight on `/v1/responses`, but its error responses there carry no `Access-Control-Allow-Origin`. The browser therefore sees a rejected key, a spent quota or an unknown model as a bare network failure. When that happens Elenchus asks `/v1/models`, which does send CORS headers, whether the key works. That turns the failure into "invalid key", "rate limit", or "OpenAI turned this request down; your key works, so check the model and your credit". A successful OpenAI stream from a browser could not be checked without a key.

The CSP in `vercel.json` limits `connect-src` to the app itself and those three API origins. It also blocks images from other origins, so a Markdown image in a tutor reply never loads. That is deliberate: nothing in a reply can make the browser fetch a URL.

**No key yet?** "Try the scripted demo" runs a pre-written course on how Postgres uses indexes. It walks through every screen without calling any model. It is labelled as a scripted demo in the header, in a banner above the conversation, and in every error it simulates. It never reads your answers.

## How the tutor runs

The system prompt is a short adapter (`src/lib/adapter.ts`) followed by [`SKILL.md`](src/skill/socratic-tutor/SKILL.md), vendored verbatim from janestreet/agent_skills at commit `45a7e47`. The adapter adds no teaching rules. It only asks the model to report what the skill already tracks through five tools:

| Tool | Drives |
| --- | --- |
| `set_phase` | The header label: Placement 2 of 4, Teaching, Final assessment, Complete |
| `update_skill_map` | The map strip, the drawer and the map reveal |
| `level_change` | The inked level change and its screen-reader announcement |
| `note_misconception` | The drawer's notes and the complete screen |
| `save_state` | Automatic saving, and resuming long courses cheaply |

If a model skips the tools, or you turn "Report progress as tool calls" off in Settings, the app reads the skill's own ASCII map out of the text instead (`src/lib/mapParser.ts`). Either way the ASCII map is hidden from the conversation.

Long courses stay affordable. Past 20 messages, the prompt carries the tutor's latest save block and the recent turns instead of the whole history, as the PRD's cost row asks. Settings shows estimated cost per model and per hour of study.

## Decisions

The PRD's open questions, answered:

1. **"Product name: keep Elenchus or pick something plainer?"** Keep Elenchus. It names the method exactly. It stands apart from the many products called "Socratic tutor". And it keeps "Jane Street" out of the name, which the PRD's trademark risk row requires. Newcomers get the one-line gloss and pronunciation in Settings and at the top of this file. One other learning product uses the name: "Elenchus", an AI study app on Google Play (`com.jmv.metantel.elenchus`, updated 28 August 2026). It has a different method (explanations first, then Feynman-style grading) and a different audience. elenchus.online is a lapsed domain whose page reads "Your domain is expired". This app keeps the name, and says plainly that it is not affiliated with either one or with Jane Street.
2. **"BYOK only for v1, or also a small free hosted allowance?"** BYOK only. A hosted allowance needs a server, accounts and abuse controls, and v1 has none of them; the PRD's own risk table puts server-side keys in a later hosted tier. The scripted demo is the no-key path: it shows every screen honestly without pretending to be a tutor.
3. **"Should starter topics ship with pre-generated placement questions?"** No. The skill adapts placement to each answer, so a canned first question would be the app teaching instead of the skill. The PRD's under-30-second target is met by streaming: the first question starts to appear as soon as the model writes it.
4. **"Accounts and sync across devices in v1, or local-first with export only?"** Local-first with export. Courses stay in IndexedDB. JSON export and import moves everything between browsers. Markdown and a map image share one course. A save block resumes it in any chat with the skill.
5. **"Open source the app itself (MIT, like the skill)?"** Yes. The app is MIT ([LICENSE](LICENSE)). The vendored skill keeps Jane Street's MIT notice ([THIRD_PARTY_NOTICES](THIRD_PARTY_NOTICES)).

Other calls:

- **Which models are listed.** The PRD says to list only models that pass the faithfulness eval. None has been run yet (see below), so Settings lists each provider's current models and says plainly that none is proven. Once the eval has run, trim each provider's `models` list in `src/lib/providers.ts` to the ones that pass.
- **Non-goals kept out:** uploads, a whiteboard, a code runner, social features and native apps. It is installable as a PWA and reopens offline. The tutor itself needs a connection, and the app says so instead of failing.
- **Design:** [DESIGN.md](DESIGN.md). The direction is the examination paper, "pencil, then ink": cool graphite paper and one examiner's green, kept for the current focus and level changes.

## The faithfulness gate: blocked on a key

The PRD's first gate asks whether models follow the skill faithfully through the adapter. That has not been run against a live model, because no API key was available while building. Everything else was verified against the scripted tutor, which emits the same tool calls a live model would.

To run it, with each run's estimated spend capped by `EVAL_BUDGET_USD` (default 0.5). A run is at most 14 tutor turns. The cap is estimated from list prices, so it cannot stop a model that Settings shows no price for (Claude Haiku 5.5 and the Gemini models); those runs are bounded only by the 14 turns.

```sh
npm ci
ANTHROPIC_API_KEY=... EVAL_BUDGET_USD=1 npm run eval
OPENAI_API_KEY=... EVAL_TARGETS=openai:gpt-6.2-sol EVAL_BUDGET_USD=1 npm run eval
GEMINI_API_KEY=... EVAL_TARGETS=google:gemini-4-neon EVAL_BUDGET_USD=1 npm run eval
# A/B the adapter against the raw skill, as the PRD's adapter risk row asks:
ANTHROPIC_API_KEY=... EVAL_MODE=both EVAL_BUDGET_USD=1 npm run eval
```

The eval plays a recorded learner through placement, the map reveal, a few teaching turns and a resume, with the app's own runner. It checks the PRD's targets: exactly one question per turn (98%), no teaching during placement (0 turns), and the tool events the interface depends on. Keys are read from the environment and never printed, and transcripts go to `eval/results/`, which git ignores.

To check by hand instead, open the live site, add a key in Settings and start a course. Confirm that placement asks one question per turn and teaches nothing. Confirm that the map strip and the drawer move as the tutor reports levels. Then close the tab, reopen the course from the Library, and confirm it resumes where you left off.

## Develop

```sh
npm ci
npm run dev        # http://localhost:5173
npm test           # unit tests: map parser, prompt and errors, runner, faithfulness checks, display
npm run eval       # faithfulness eval; scripted tutor only without a key
npm run lint       # oxlint
npm run build      # type-check and build to dist/
npm run tokens     # regenerate src/styles/tokens.css and src/lib/palette.ts from the OKLCH ramps
```

Stack: Vite, React and TypeScript. It uses shadcn/ui on Base UI, Tailwind 4 with a generated token file, and the Vercel AI SDK for streaming and tool calls. Storage is IndexedDB via Dexie, and replies render as Markdown with Shiki and KaTeX. It deploys to Vercel from `main`.

## Verification

Every screen and state the PRD names was captured at 1440, 768 and 390 px in light and dark themes, from a real browser driving the scripted course. That covers start, placement, map reveal, session, the drawer, the final assessment, complete, the library and settings. It also covers the empty library, missing and invalid keys, rate limit, offline, a model error mid-turn with retry, and a long answer with code. The same run checks every shortcut in the command table, that "Just tell me" locks after one use per question, and that the command row hides during placement and the final. The production bundle was also checked under the real CSP. [DESIGN.md](DESIGN.md#checks) lists the results, including the lowest contrast pair.

## License

MIT © 2026 Brandon Lai. The socratic-tutor skill is © Jane Street Group, LLC, under the MIT licence. Source Serif 4 and Atkinson Hyperlegible are under the SIL Open Font License. See [THIRD_PARTY_NOTICES](THIRD_PARTY_NOTICES).
