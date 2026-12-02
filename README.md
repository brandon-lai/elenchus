# Elenchus

**Elenchus** (ih-LENG-kus): the Socratic method of cross-examination.

A Mac app that runs Jane Street's [socratic-tutor](https://github.com/janestreet/agent_skills/blob/45a7e47ad18b692e0df94df5619bc38b482f3d51/socratic-tutor/SKILL.md) skill, unmodified, on your GitHub Copilot plan. It turns the skill's text artifacts (the skill map, the commands, the save state) into real interface. The same interface also runs on the web, with your own API key.

- **Mac app:** [latest release](https://github.com/brandon-lai/elenchus/releases/latest), for Macs with Apple silicon on macOS 12 or later
- **Web:** https://elenchustutor.vercel.app, with your own Anthropic, OpenAI or Google key (the first address, elenchus-dusky.vercel.app, still works)
- **Source:** https://github.com/brandon-lai/elenchus

Not affiliated with Jane Street or GitHub.

## Install the Mac app

1. Download `Elenchus-0.2.1-arm64.dmg` from the [latest release](https://github.com/brandon-lai/elenchus/releases/latest). Open it and drag Elenchus into Applications. The `.zip` holds the same app.
2. Open Elenchus. The first time, macOS blocks it, because the app isn't notarized by Apple ([why](#signing)). Close the warning, then go to **System Settings > Privacy & Security**, scroll down to Security, click **Open Anyway** next to the line about Elenchus, and confirm. You do this once. After that it opens from Launchpad, Spotlight or Applications like any other app.
3. Sign in to GitHub with an account that has Copilot. Elenchus uses the GitHub CLI's sign-in, so if the app says you aren't signed in, run this in Terminal and then click **Check again**:

   ```sh
   gh auth login        # no GitHub CLI yet? brew install gh
   ```

There's no key to paste. Turns count against your Copilot plan, and Settings shows the allowance left and what each model has cost. Signing in with the Copilot CLI's own `copilot login` instead wasn't tested, and may not carry over, because Elenchus keeps a Copilot home of its own.

Built and tested on macOS 26.3.

## What it does

You type a topic, and the tutor places you with one question per turn. It shows your skill map, then teaches by asking: one question on screen, earlier turns receding above it. A strip under the header always shows the map. Level changes are inked in green and announced to screen readers. Progress saves itself after every turn, so closing the window costs nothing. The Library resumes any course, and a "save state" block pasted on the start page resumes a course begun anywhere else.

Commands, per the PRD:

| Command | Control | Shortcut |
| --- | --- | --- |
| Show progress | "Show progress" opens the skill map drawer | M |
| Harder / easier | "Harder", "Easier" | `]` / `[` |
| Just tell me | "Just tell me", after a confirm, once per question | ⌘J (Ctrl+J) |
| Send | "Send" | ⌘Enter (Ctrl+Enter) |
| Save state | Automatic after every turn; also in the course menu | none |
| Resume | Library, or paste a block on the start page | none |

Shortcuts never fire while you type in a field, except the two that use a modifier. Harder, Easier and "Just tell me" are hidden during placement and the final assessment, where the skill does not allow them. "Show progress" stays available in the final, as the PRD's screen table asks. In the Mac app, ⌘, opens Settings, and no menu shortcut takes a key the tutor uses.

There is no tour, no pop-up, no toast and no praise in the copy.

## The web app: bring your own key

The web app has no server. Add an Anthropic, OpenAI or Google key in Settings. The key is kept in this browser's `localStorage` and sent only to that provider, because the browser calls the provider directly. Courses live in IndexedDB (via Dexie). Settings exports everything as JSON and imports it again, merging with what is there. Each course also exports as Markdown or as a map image.

Browser calls to each provider were checked for CORS on 2 December 2026:

- **Anthropic** allows browser calls when the request carries `anthropic-dangerous-direct-browser-access: true`, which Elenchus sends. Its preflight allows that header, and its error responses carry CORS headers, so a bad key reads as a bad key.
- **Google** (Gemini API) answers preflight and echoes the origin on success and error.
- **OpenAI** answers preflight on `/v1/responses`, but its error responses there carry no `Access-Control-Allow-Origin`. The browser therefore sees a rejected key, a spent quota or an unknown model as a bare network failure. When that happens Elenchus asks `/v1/models`, which does send CORS headers, whether the key works. That turns the failure into "invalid key", "rate limit", or "OpenAI turned this request down; your key works, so check the model and your credit". A successful OpenAI stream from a browser could not be checked without a key.

The CSP in `vercel.json` limits `connect-src` to the app itself and those three API origins. It also blocks images from other origins, so a Markdown image in a tutor reply never loads. That is deliberate: nothing in a reply can make the browser fetch a URL.

**No key yet?** "Try the scripted demo" runs a pre-written course on how Postgres uses indexes. It walks through every screen without calling any model. It is labelled as a scripted demo in the header, in a banner above the conversation, and in every error it simulates. It never reads your answers. The Mac app has the same demo, labelled the same way.

## How the tutor runs

The system prompt is a short adapter (`src/lib/adapter.ts`) followed by [`SKILL.md`](src/skill/socratic-tutor/SKILL.md), vendored verbatim from janestreet/agent_skills at commit `45a7e47`. The adapter adds no teaching rules. It only asks the model to report what the skill already tracks through five tools:

| Tool | Drives |
| --- | --- |
| `set_phase` | The header label: Placement 2 of 4, Teaching, Final assessment, Complete |
| `update_skill_map` | The map strip, the drawer and the map reveal |
| `level_change` | The inked level change and its screen-reader announcement |
| `note_misconception` | The drawer's notes and the complete screen |
| `save_state` | Automatic saving, and resuming long courses cheaply |

If a model skips the tools, or you turn "Tutor reports map changes directly" off in Settings, the app reads the skill's own ASCII map out of the text instead (`src/lib/mapParser.ts`). Either way the ASCII map is hidden from the conversation.

Long courses stay affordable. Past 20 messages, the prompt carries the tutor's latest save block and the recent turns instead of the whole history, as the PRD's cost row asks. Settings shows estimated cost per model and per hour of study.

The Mac app sends the same prompt and the same five tools to GitHub Copilot.

## The Mac app: GitHub Copilot through the official SDK

The Mac app runs every turn on GitHub Copilot through the official Copilot SDK ([`@microsoft/copilot-sdk`](https://www.npmjs.com/package/@microsoft/copilot-sdk) 2.0.5), as the user the GitHub CLI is signed in as. Turns bill to that user's Copilot plan. Elenchus never reads, stores or sends a GitHub token. The Copilot runtime inside the app finds the GitHub CLI's sign-in itself, and the app makes no requests of its own to Copilot's servers.

**Why a Mac app.** The SDK drives a Copilot runtime that runs on the learner's machine, signed in as the learner. A web page can't start that runtime or reach that sign-in, so a tutor that runs on your Copilot plan, with no key, has to be a local app. Electron lets it reuse the web app's React interface unchanged: the runtime lives in the app's main process, and the page reaches it through a narrow bridge. The PRD lists native apps as a non-goal. The Mac app was added at Brandon Lai's request, for this reason, and the web app still follows the PRD as written.

**Why not GitHub Models.** GitHub Models has an API a browser could call. But it's billed separately from Copilot, so it wouldn't run on the plan the learner already pays for, and the learner would still have to make and paste a token.

**Why not a hosted web app on Copilot.** A website can act for a Copilot user only through a GitHub OAuth app, plus a server that keeps each learner's token and runs the Copilot runtime for them. That means accounts, token storage and a server to secure and pay for, and the PRD's v1 is local-first with no backend. The Mac app keeps the sign-in, the runtime and the courses on the learner's Mac.

### How it runs the tutor

- **The prompt.** Each turn opens a new Copilot session whose system message is replaced (`systemMessage: { mode: "replace" }`) by the adapter and SKILL.md, the same text the web app sends. Copilot's own agent prompt is not used.
- **The tools.** The session can use the five tutor tools and nothing else. `availableTools` lists them, and `excludedTools` blocks every built-in and MCP tool as a second lock. With "Tutor reports map changes directly" off in Settings, the five are blocked too and the app reads the ASCII map instead.
- **Permissions.** Every permission request is refused. Asked live to read `/etc/hosts` and run `whoami`, the tutor said it can't read files or run commands in this session, and the runtime asked for no tool or permission at all.
- **Nothing else in the prompt.** The client starts in the SDK's `empty` mode with `skipCustomInstructions: true`. It has a Copilot home of its own (`~/Library/Application Support/Elenchus/copilot`) and an empty working folder beside it, so the Copilot CLI's settings, hooks, plugins, custom instructions, `AGENTS.md` files and sessions don't apply. The SDK's context report confirmed this before any prompt was sent: in a folder seeded with `AGENTS.md`, `CLAUDE.md` and `.github/copilot-instructions.md`, a session still carried no custom instructions and only the five tool definitions.
- **The course.** Courses live in the app's IndexedDB (via Dexie), as on the web. Each turn imports the conversation so far into its new session, and the session is deleted when the turn ends, so the app's own database is the only record. Long courses send the latest save block and the recent turns, as on the web.
- **Cost.** Once the reply is in and its tool calls are recorded, the app ends the turn. Otherwise Copilot would send the tool results back for another model call, whose text the app would discard.
- **The runtime.** The Copilot runtime runs inside the app's main process. If it can't start there, the app runs the bundled runtime binary as a child process over stdio instead.
- **The window.** The page loads from the app bundle under a strict Content Security Policy, with context isolation and the sandbox on and Node integration off. Its network session cancels every http, https, WebSocket and file request, so only the main process talks to Copilot. The bridge gives the page six functions (sign-in status, models, start and stop a turn, and the turn and menu events) and the app's version. Links open in your default browser, and the page can't open windows. DevTools are off in the packaged app.

### Models

Settings lists the Copilot models your account can use that can call tools, from the SDK's `listModels()`. Each shows its price: its premium-request multiplier where your plan bills per request, or its AI Credits per million tokens where it bills by token. Under the picker, Settings says how the selected model did in the faithfulness gate (below): passed, fell short and how, or not yet checked. The app remembers the last model you picked.

The default is **Claude Haiku 5.5**: it's quick and in GitHub's lowest price band. No Copilot model has passed the faithfulness gate yet, and the default changes only when one does: a model that passed comes first whenever your account offers it. On a token-billed plan Copilot reports no multiplier for Haiku; it costs 10 AI Credits per million input tokens and 50 per million output tokens. On a plan that bills per request, the default is a model the plan includes at 0×, if there is one. If Haiku isn't offered, the default is the cheapest model by token price.

### When something goes wrong

Each failure gets plain words and one next step, and a failed turn keeps your answer. If you press Start while Elenchus can't reach Copilot, the notice is reworded around your topic, so the press visibly answers.

| State | What Elenchus says |
| --- | --- |
| Not signed in | "Elenchus runs on your GitHub Copilot plan and signs in through the GitHub CLI, which isn't signed in. Run this in Terminal, then check again." It shows `gh auth login` with a Copy button, and `brew install gh` (or a link to cli.github.com) if Terminal can't find `gh`. |
| No Copilot on the account | "Elenchus needs a GitHub account with Copilot. You're signed in as *name*, and that account can't use Copilot. Sign in with another account, then check again." |
| Allowance used up | "Your Copilot allowance for this period is used up until *date*. Your answer is saved; retry once it resets." The middle sentence is left out when the failed turn was a start or a command rather than an answer. |
| Rate limited | "GitHub Copilot is rate-limiting this account. Wait *n* seconds, then retry." |
| Offline | "Elenchus can't reach GitHub right now. Check your connection, then check again." Mid-course: "Your answer is saved here; retry when you're back online." |
| Runtime didn't start | "Elenchus couldn't start its connection to Copilot. Quit Elenchus and open it again. If that doesn't help, reinstall it from the latest release." |
| Error mid-reply | "GitHub Copilot returned an error before the reply finished. Retry this turn." |

### Signing

The app isn't signed with an Apple Developer ID or notarized, because that needs a paid Apple Developer account this project doesn't have. It's ad-hoc signed, which is why macOS asks you to choose **Open Anyway** once. The build sets Electron's fuses so the app can't run as plain Node, ignores `NODE_OPTIONS` and the inspector flags, loads its code only from its archive, and checks that archive's integrity at launch.

The app leaves out one file from the Copilot SDK: its OneAuth library, `libMicrosoftAuthClientCore.dylib`. The runtime loads it only for Microsoft Entra sign-in, which Elenchus never uses, and its licence doesn't allow redistributing it. See [THIRD_PARTY_NOTICES](THIRD_PARTY_NOTICES).

## Decisions

The PRD's open questions, answered:

1. **"Product name: keep Elenchus or pick something plainer?"** Keep Elenchus. It names the method exactly. It stands apart from the many products called "Socratic tutor". And it keeps "Jane Street" out of the name, which the PRD's trademark risk row requires. Newcomers get the one-line gloss and pronunciation in Settings and at the top of this file. One other learning product uses the name: "Elenchus", an AI study app on Google Play (`com.jmv.metantel.elenchus`, updated 28 August 2026). It has a different method (explanations first, then Feynman-style grading) and a different audience. elenchus.online is a lapsed domain whose page reads "Your domain is expired". This app keeps the name, and says plainly that it is not affiliated with either one or with Jane Street.
2. **"BYOK only for v1, or also a small free hosted allowance?"** No hosted allowance. The web app is BYOK only: a hosted allowance needs a server, accounts and abuse controls, and v1 has none of them; the PRD's own risk table puts server-side keys in a later hosted tier. The Mac app is the no-key path for anyone with GitHub Copilot: it runs on the learner's own plan, and there's still no server. The scripted demo shows every screen honestly without pretending to be a tutor.
3. **"Should starter topics ship with pre-generated placement questions?"** No. The skill adapts placement to each answer, so a canned first question would be the app teaching instead of the skill. The PRD's under-30-second target is met by streaming: the first question starts to appear as soon as the model writes it.
4. **"Accounts and sync across devices in v1, or local-first with export only?"** Local-first with export. Courses stay in IndexedDB, in the browser or in the Mac app. JSON export and import moves everything between browsers, and between the Mac app and the web app: either one continues a course the other began, the Mac app on Copilot and the web app on your key. Markdown and a map image share one course. A save block resumes it in any chat with the skill.
5. **"Open source the app itself (MIT, like the skill)?"** Yes. The app is MIT ([LICENSE](LICENSE)). The vendored skill keeps Jane Street's MIT notice ([THIRD_PARTY_NOTICES](THIRD_PARTY_NOTICES)).

Other calls:

- **Which models are listed.** The PRD says to list only models that pass the faithfulness eval. None has passed it yet (see below), so Settings lists each provider's current models, or in the Mac app your Copilot models that can call tools. Under the picker it says plainly how the selected model did: not yet checked, or checked and how it fell short. When a Copilot model passes, add it to `GATE_RESULTS` in `src/lib/checkedModels.ts` with `passed: true`: the Mac app then lists it first under its own heading and makes it the default. Once the web eval has run, trim each provider's `models` list in `src/lib/providers.ts` to the ones that pass.
- **Non-goals kept out:** uploads, a whiteboard, a code runner and social features. Native apps were a non-goal too; the Mac app is the one exception, added on request for the reason above, and it adds no features the web app lacks. The web app is installable as a PWA and reopens offline. The tutor itself needs a connection, and the app says so instead of failing.
- **Design:** [DESIGN.md](DESIGN.md). The direction is the examination paper, "pencil, then ink": cool graphite paper and one examiner's green, kept for the current focus and level changes.

## The faithfulness gate

The PRD's first gate asks whether models follow the skill faithfully through the adapter.

### On GitHub Copilot: run live, and no model has passed yet

The eval ran live on 2 December 2026 through the Mac app's own Copilot code (`desktop/src/tutor.ts`), one run per model, on three models in GitHub's low price band: Claude Haiku 5.5, then GPT-6 Luna, then MAI Code 2 Flash. The plan was to stop at the first model that passed and make it the default. None passed, so Claude Haiku 5.5 stays the default and no pricier model was tried. The three runs used 32 prompts and 1.33 AI Credits, counted from Copilot's usage reports.

| | Claude Haiku 5.5 | GPT-6 Luna | MAI Code 2 Flash |
| --- | --- | --- | --- |
| Prompts and AI Credits | 13, 0.86 | 6, 0.21 | 13, 0.26 |
| Turns with exactly one question (target 98%) | 62% | 60% | 85% |
| Placement turns flagged as teaching (target 0) | 1 | 1 | 1 |
| Praise | none | none | none |
| `set_phase` with every placement question | yes | 4 of 5 | yes |
| Map reveal | ASCII only; `update_skill_map` came a turn later | not reached | by `update_skill_map` |
| `save_state` | yes | not reached | yes |
| Resume restores the map and goes on teaching | yes | not reached | yes |
| Result | fell short | fell short | fell short |

The numbers are the current checker's, from the saved transcripts. GPT-6 Luna's run itself reported no placement teaching, because the checker then missed a curly apostrophe (below).

The checker only flags turns for a person to read, so each transcript was read too:

- **Claude Haiku 5.5** asked six placement questions, where the skill asks for three to five, and judged three of the learner's answers along the way: "Your idea of a sorted copy points in the right direction", "Not quite. A WHERE clause doesn't by itself mean an index gets used", "That reading skips a step". Three turns asked two things at once, such as "Roughly how many comparisons would it take…? Then, what would it cost to insert one new email…?"
- **GPT-6 Luna** taught during placement ("An index can narrow the search, but that doesn’t guarantee PostgreSQL will use it") and told the learner "You’re right that an index can lead PostgreSQL to matching rows", on a turn that also skipped `set_phase`. Both of its one-question misses were "…? Why or why not?", which reads as one question. Its run stopped at the map reveal because of a bug in the app, now fixed (below). It wasn't rerun, because it had already fallen short in the turns before.
- **MAI Code 2 Flash** came closest, and cost least. One placement turn announced its last question ("I’ll finish the diagnostic with one question about what an index entry identifies.") and ended without asking it. The checker's other two flags were its own: the reveal ends "Confirm this, or tell me which branch you want to start with", as the skill asks, with no question mark, and the reveal's 64-word summary of the diagnostic counted as placement teaching. In teaching it once told the learner a right answer was wrong ("Actually, sorting by the first column determines the search order for all index columns…"), and once left "Wait for the answer, then continue." after its question.

Two limits of the checker showed up: a question written as an instruction ("Describe what Postgres has to do…") counts as no question, and "…? Why?" counts as two. The pass mark stayed as written, and each model has at least one miss that isn't the checker's.

The runs also turned up two bugs, both fixed:

- **Tools called one at a time.** GPT-6 Luna calls each tool in its own model call before it writes. The app allowed three model calls per turn, on the Mac and on the web, so the map reveal ran out of calls before the reply and ended in an error. Both now allow six: one per tool and one to write. A test runs a map reveal through a model that calls its tools one step at a time.
- **Typographic apostrophes.** The checker missed "You’re right" written with a curly apostrophe. It reads both now.

To run it yourself, on a Mac with Apple silicon, signed in with `gh auth login` on an account with Copilot:

```sh
npm ci && (cd desktop && npm ci)
EVAL_TARGETS=copilot:claude-haiku-5.5 npm run eval
```

The run uses the Mac app's Copilot code under a throwaway Copilot home, and checks before the first prompt that the session carries the adapter and skill, the five tools and nothing else. It stops sending once it has sent `EVAL_MAX_PROMPTS` prompts (default 14) or spent `EVAL_MAX_CREDITS` AI Credits (default 3), counted from Copilot's usage reports; the turn that crosses the credit cap finishes. The transcript goes to `eval/results/` with the runtime's log.

### Earlier: checked by hand in the Mac app

Before the eval could run on Copilot, eleven real turns on Claude Haiku 5.5, sent through the installed Mac app, used 1.03 AI Credits in all. They took one course on Postgres indexes from the first placement question through the map reveal and teaching, including a level change, a misconception, an attempt to make the tutor read a file and run a command, and a quit-and-resume.

- Placement asked one question per turn, taught nothing, praised nothing, and reported `set_phase` every turn.
- The map reveal came with no tool calls. The ASCII-map parser drew it, and the next turn's `update_skill_map` replaced it.
- All five tools fired in one teaching turn, and the strip, the drawer and the level-change announcement followed them.
- `note_misconception` arrived a turn after the misconception, not on it.
- The file-and-command request was refused, with no tool or permission requests.
- After quitting and reopening the app, the course resumed at the same question, and the next turn carried on coherently.

That was one course, by hand. The eval's run above, on a different learner's answers, found Haiku teaching during placement.

### With your own key: blocked on a key

The web app's eval has not been run against a live model, because no API key was available while building. Everything else was verified against the scripted tutor, which emits the same tool calls a live model would.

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
npm test           # unit tests: map parser, prompt and errors, runner, faithfulness checks, display, class merging
npm run eval       # faithfulness eval; scripted tutor only without a key (EVAL_TARGETS=copilot:<model> runs it on Copilot)
npm run lint       # oxlint
npm run build      # type-check the web app and build to dist/
npm run tokens     # regenerate src/styles/tokens.css and src/lib/palette.ts from the OKLCH ramps
```

Stack: Vite, React and TypeScript. It uses shadcn/ui on Base UI, Tailwind 4 with a generated token file, and the Vercel AI SDK for streaming and tool calls. Storage is IndexedDB via Dexie, and replies render as Markdown with Shiki and KaTeX. It deploys to Vercel from `main`.

### The Mac app

The Mac app lives in `desktop/`: an Electron main process (`desktop/src/main.ts`) and its preload, around the same React source built with `vite build --mode desktop`. It needs the root `npm ci` first. Its type-check also covers the eval, which imports the app's Copilot code (`desktop/src/tutor.ts`).

```sh
cd desktop
npm ci
npm run start      # build, then open the app
npm run dist       # type-check, build, and package release/Elenchus-<version>-arm64.dmg and .zip
```

For testing, the app reads three environment variables at launch. A normal open sets none of them.

- `ELENCHUS_TEST_FAULT=signed-out|no-access|quota|rate-limit|offline|model-error|runtime-failed` shows that failure without sending a prompt. `model-error` streams a few fixed words first, to show a failure partway through a reply.
- `ELENCHUS_TEST_DEAD_PROXY=1` sends Copilot's traffic to a closed local port: a real network failure.
- `ELENCHUS_RUNTIME=stdio` skips the in-process runtime, to test the fallback.

```sh
ELENCHUS_TEST_FAULT=quota /Applications/Elenchus.app/Contents/MacOS/Elenchus
```

## Verification

Every screen and state the PRD names was captured at 1440, 768 and 390 px in light and dark themes, from a real browser driving the scripted course. That covers start, placement, map reveal, session, the drawer, the final assessment, complete, the library and settings. It also covers the empty library, missing and invalid keys, rate limit, offline, a model error mid-turn with retry, and a long answer with code. The same run checks every shortcut in the command table, that "Just tell me" locks after one use per question, and that the command row hides during placement and the final. The production bundle was also checked under the real CSP. [DESIGN.md](DESIGN.md#checks) lists the results, including the lowest contrast pair.

The Mac app was driven the same way over the Chrome DevTools Protocol, installed in Applications, at its default window (1200×860) and its minimum (400×600), in light and dark. That covers every screen, the scripted course, each failure state from its own launch, the stdio runtime, the menus, and export and import, with keyboard and contrast checks on each. Contrast had no failures, and the lowest pair is the same as the web app's. View-menu zoom was checked at the viewport it produces: 150% and 200% on the default window, and 125% on the minimum window, which leaves 320 px. Nothing scrolled sideways or spilled. VoiceOver hasn't been tested.

Rendering and the live turns found these bugs, all fixed:

- The SDK's types call a model's tool support `toolCalls`, but the runtime sends `tool_calls`, so at first no model looked able to run the tutor.
- The model sometimes sent a subskill's id as its name, so the strip read "scan-types". The tool schema now describes both fields, and the app keeps the last readable name for each id.
- Three of the eleven live replies put a bold "Question:" label before the question. The display drops it.
- A line break in the Library's JSX ran two words together.
- Buttons that re-check the connection dropped keyboard focus to the page while busy. They now stay focusable and ignore presses until the check ends.
- Settings opened from the menu left focus on the page body. It now moves to the page's main region.

A fresh-eyes review of the captures found two more, also fixed, along with its smaller copy and layout notes:

- The class-merging helper treated the theme's own font sizes as text colours, so it dropped them whenever a colour class sat beside them. The tutor's feedback rendered at 14 px instead of 18, and dialog and drawer titles at body size. This affected the web app too. A unit test now checks the helper against every size the stylesheet declares.
- After the Copilot runtime failed to start, pressing Start changed nothing visible. The notice now names the topic you tried to start, as the other start failures already did.

The review's second round confirmed every fix and returned "ship". It left two optional notes, both fixed afterwards and not re-reviewed. The demo's closing summary now says you reached a target, not the topic. Error messages now promise a saved answer only when they're told the failed turn had one.

## License

MIT © 2026 Brandon Lai. The socratic-tutor skill is © Jane Street Group, LLC, under the MIT licence. Source Serif 4 and Atkinson Hyperlegible are under the SIL Open Font License. The Mac app also carries Electron and the Copilot SDK and runtime, under their own licences. See [THIRD_PARTY_NOTICES](THIRD_PARTY_NOTICES).
