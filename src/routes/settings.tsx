import { Fragment, useId, useRef, useState } from "react"
import { Eye, EyeOff } from "lucide-react"

import { Page } from "@/components/app-shell"
import { CopilotProblemBody, copilotProblem } from "@/components/copilot-notice"
import { Alert } from "@/components/ui/alert"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Segmented, SegmentedItem } from "@/components/ui/segmented"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { SKILL_COMMIT, SKILL_URL } from "@/lib/adapter"
import type { CopilotAllowance, CopilotModel, CopilotModels } from "@/lib/bridge"
import { gateResult, passedOn, PREFERRED_MODEL } from "@/lib/checkedModels"
import { credits, priceOf, refreshCopilot, resolveModel, shortPriceOf, useCopilot, type CopilotState } from "@/lib/copilot"
import { deleteEverything, exportAll, importAll, saveSettings } from "@/lib/db"
import { shortDate } from "@/lib/errors"
import { download } from "@/lib/exportCourse"
import { duration, money } from "@/lib/format"
import { useCourses, useDocumentTitle, useKeys, useSettings } from "@/lib/hooks"
import {
  aName,
  DEFAULT_SETTINGS,
  estimateCost,
  getKey,
  LIVE_PROVIDERS,
  listModels,
  modelLabel,
  parseUsageKey,
  PRICES_AS_OF,
  PROVIDERS,
  setKey,
  type KeyCheck,
  type LiveProvider,
} from "@/lib/providers"
import { desktopBridge, DESKTOP, PLACE } from "@/lib/platform"
import { GLOSS, PRONUNCIATION, REPO_URL, SITE_URL } from "@/lib/site"
import { setThemePref, useThemePref, type ThemePref } from "@/lib/theme"
import type { Course, Usage } from "@/lib/types"
import { cn } from "@/lib/utils"

export default function SettingsRoute() {
  useDocumentTitle("Settings")
  const settings = useSettings() ?? DEFAULT_SETTINGS
  const provider = settings.provider
  const info = PROVIDERS[provider]
  const id = useId()

  const models = info.models.some((m) => m.id === settings.models[provider])
    ? info.models
    : [...info.models, { id: settings.models[provider], label: settings.models[provider] }]

  return (
    <Page className="flex flex-col gap-16">
      <h1 className="font-heading text-title-sm leading-tight font-semibold text-foreground">Settings</h1>

      {DESKTOP ? (
        <CopilotSettings sectionId={`${id}-model`} />
      ) : (
        <Section title="Tutor model" id={`${id}-model`}>
          <Row label="Provider" labelId={`${id}-provider`}>
            <Segmented
              aria-labelledby={`${id}-provider`}
              value={provider}
              onValueChange={(v) => void saveSettings({ provider: v as LiveProvider })}
            >
              {LIVE_PROVIDERS.map((p) => (
                <SegmentedItem key={p} value={p}>
                  {PROVIDERS[p].name}
                </SegmentedItem>
              ))}
            </Segmented>
          </Row>

          <KeyField key={provider} provider={provider} />

          <Row label="Model" labelId={`${id}-model-label`}>
            <Select
              value={settings.models[provider]}
              onValueChange={(v) => {
                if (typeof v === "string") void saveSettings({ models: { ...settings.models, [provider]: v } })
              }}
              items={models.map((m) => ({ value: m.id, label: m.label }))}
            >
              <SelectTrigger aria-labelledby={`${id}-model-label`} aria-describedby={`${id}-model-hint`} className="sm:max-w-80">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {models.map((m) => (
                  <SelectItem key={m.id} value={m.id}>
                    {m.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p id={`${id}-model-hint`} className="mt-2 text-label text-muted-foreground">
              Not yet checked against the tutor’s method. The README says how to run the check.
            </p>
          </Row>

          <ToolsSwitch />

          <p className="text-label text-muted-foreground">
            Your key is kept in this browser’s storage and sent only to {info.name}, straight from this page. Elenchus has
            no server.
          </p>
        </Section>
      )}

      <Section title="Appearance" id={`${id}-appearance`}>
        <ThemeRow />
      </Section>

      <Section title="Usage" id={`${id}-usage`}>
        <UsageTable />
      </Section>

      <Section title="Your data" id={`${id}-data`}>
        <DataControls />
      </Section>

      <Section title="About" id={`${id}-about`}>
        <div className="flex flex-col gap-3 text-sm text-foreground-2">
          <p>
            <dfn className="font-heading font-semibold text-foreground not-italic">Elenchus</dfn> ({PRONUNCIATION}): {GLOSS}.
          </p>
          <p>
            The tutor is{" "}
            <a href={SKILL_URL} target="_blank" rel="noreferrer" className="underline hover:text-foreground">
              socratic-tutor/SKILL.md
            </a>{" "}
            from janestreet/agent_skills at commit <code className="font-mono text-[0.8125rem]">{SKILL_COMMIT.slice(0, 7)}</code>,
            used unmodified under the MIT licence. Elenchus puts a short adapter before it, so the model reports its map
            and level changes to the app directly.
          </p>
          <p>
            {DESKTOP && (
              <>
                This is Elenchus {desktopBridge()?.appVersion} for Mac. It also runs{" "}
                <a href={SITE_URL} target="_blank" rel="noreferrer" className="underline hover:text-foreground">
                  on the web
                </a>
                , with your own API key.{" "}
              </>
            )}
            Elenchus is MIT licensed.{" "}
            <a href={REPO_URL} target="_blank" rel="noreferrer" className="underline hover:text-foreground">
              Source code
            </a>
            . Not affiliated with Jane Street{DESKTOP && " or GitHub"}.
          </p>
        </div>
      </Section>
    </Page>
  )
}

function Section({ title, id, children }: { title: string; id: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-6">
      <h2 id={id} className="border-b border-rule pb-2 font-heading text-heading font-semibold text-foreground">
        {title}
      </h2>
      {children}
    </section>
  )
}

function Row({ label, labelId, children }: { label: string; labelId: string; children: React.ReactNode }) {
  return (
    <div>
      <p id={labelId} className="mb-2 text-sm font-medium text-foreground">
        {label}
      </p>
      {children}
    </div>
  )
}

function ToolsSwitch() {
  const settings = useSettings() ?? DEFAULT_SETTINGS
  const id = useId()
  return (
    <div className="flex items-start justify-between gap-6">
      <div>
        <label htmlFor={`${id}-tools`} className="text-sm font-medium text-foreground">
          Tutor reports map changes directly
        </label>
        <p id={`${id}-tools-hint`} className="mt-1 text-label text-muted-foreground">
          Off: Elenchus reads them from the reply instead.
        </p>
      </div>
      <Switch
        id={`${id}-tools`}
        checked={settings.tools}
        onCheckedChange={(v) => void saveSettings({ tools: v })}
        aria-describedby={`${id}-tools-hint`}
        className="mt-0.5"
      />
    </div>
  )
}

// Gate dates are calendar days, so read them in UTC or they slip a day west of Greenwich.
const GATE_DATE = new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" })

/** How a model did in the faithfulness gate, in words. */
function gateText(id: string): string {
  const result = gateResult(id)
  if (!result) return "Not yet checked against the tutor’s method."
  const on = GATE_DATE.format(new Date(result.on))
  return result.passed
    ? `Passed the check against the tutor’s method on ${on}.`
    : `Didn’t pass the check against the tutor’s method on ${on}: it ${result.missed ?? "fell short"}.`
}

/** Why the account's default model is the default; mirrors pickDefault in desktop/src/tutor.ts. */
function defaultReason(list: CopilotModels, selected: string): string {
  const m = list.models.find((x) => x.id === list.defaultModel)
  const it = selected === list.defaultModel ? "It’s the default" : `The default is ${m?.name ?? list.defaultModel}`
  // A default that passed means pickDefault chose among the models that passed only.
  const passed = passedOn(list.defaultModel) !== undefined
  if (list.billing === "per-prompt" && m?.multiplier === 0) {
    return `${it}: ${passed ? "it passed, and " : ""}your plan includes it, so turns don’t use premium requests.`
  }
  if (list.defaultModel === PREFERRED_MODEL) return `${it}: ${passed ? "it passed, it’s " : ""}quick, and in GitHub’s lowest price band.`
  if (m?.tokenPrice) return `${it}: ${passed ? "the cheapest of the models that passed" : "the lowest token price on your plan"}.`
  return passed ? `${it}: it passed.` : `${it}.`
}

/** One model in the picker, with its price on the right. */
function modelItem(m: CopilotModel, billing: CopilotModels["billing"]) {
  const short = shortPriceOf(m, billing)
  return (
    <SelectItem key={m.id} value={m.id} label={m.name}>
      <span className="flex items-baseline justify-between gap-4">
        <span className="truncate">{m.name}</span>
        {short && <span className="shrink-0 text-label text-muted-foreground">{short}</span>}
      </span>
    </SelectItem>
  )
}

/** Why there's no model to pick, in the same terms as the notice above it. */
function noModelsText(c: CopilotState): string {
  const auth = c.auth
  if (!auth || (auth.state === "signed-in" && c.checking)) return "Loading Copilot’s models…"
  if (auth.state === "offline" || c.modelsError?.kind === "offline") return "Copilot’s models appear here once Elenchus can reach GitHub."
  if (auth.state === "runtime-failed" || c.modelsError?.kind === "runtime-failed") {
    return "Copilot’s models appear here once Elenchus connects to Copilot."
  }
  if (c.modelsError?.kind === "no-access" || c.modelsError?.kind === "signed-out") {
    return "Copilot’s models appear here once you sign in with an account that has Copilot."
  }
  if (auth.state === "signed-in") {
    return c.modelsError ? "Copilot’s models appear here once the list loads." : "No Copilot model on this account can run the tutor."
  }
  return "Copilot’s models appear here once Elenchus is signed in."
}

function allowanceText(a: CopilotAllowance): string {
  if (a.unlimited) return "Your plan’s Copilot allowance is unlimited."
  const left = a.percentLeft > 0 && a.percentLeft < 1 ? "under 1%" : `${Math.floor(a.percentLeft)}%`
  const until = shortDate(a.resetsAt)
  return `${left[0].toUpperCase()}${left.slice(1)} of your Copilot allowance is left${until ? `. It resets ${until}` : ""}.`
}

/** The Mac app's tutor settings: the GitHub account, Copilot's models and the allowance. */
function CopilotSettings({ sectionId }: { sectionId: string }) {
  const settings = useSettings() ?? DEFAULT_SETTINGS
  const copilot = useCopilot()
  const id = useId()
  const [announce, setAnnounce] = useState("")
  const problem = copilotProblem(copilot)
  const auth = copilot.auth
  const list = copilot.models
  const models = list?.models ?? []
  const value = list ? resolveModel(list, settings.copilotModel) : ""
  const selected = models.find((m) => m.id === value)
  const price = selected && list ? priceOf(selected, list.billing) : undefined
  const promo = selected?.promo
    ? `${selected.promo.discountPercent}% off${shortDate(selected.promo.endsAt) ? ` until ${shortDate(selected.promo.endsAt)}` : ""}.`
    : ""
  // With no model passed, one plain list; the hint below says how the selected one did.
  const groups = [
    { label: "Passed the method check", models: models.filter((m) => passedOn(m.id)) },
    { label: "Other models", models: models.filter((m) => !passedOn(m.id)) },
  ].filter((g) => g.models.length)

  const check = async () => {
    setAnnounce("")
    const next = await refreshCopilot({ force: true })
    const p = copilotProblem(next)
    setAnnounce(
      p
        ? `Checked again. ${p.text}`
        : next.auth?.state === "signed-in" && next.auth.login
          ? `Checked again. Signed in as ${next.auth.login}.`
          : "Checked again. Signed in."
    )
  }

  return (
    <Section title="Tutor model" id={sectionId}>
      <Row label="GitHub Copilot" labelId={`${id}-account`}>
        {problem ? (
          <Alert>
            <CopilotProblemBody problem={problem} />
          </Alert>
        ) : auth?.state === "signed-in" ? (
          <p className="text-sm text-foreground-2">
            Signed in as <span className="font-medium text-foreground">{auth.login ?? "your GitHub account"}</span>
            {auth.via === "gh-cli" ? " through the GitHub CLI" : ""}. Turns are billed to this account’s Copilot plan.
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">Checking GitHub Copilot…</p>
        )}
        <Button
          size="sm"
          variant="outline"
          className="mt-3"
          onClick={() => void check()}
          aria-busy={copilot.checking || undefined}
          aria-describedby={`${id}-check-status`}
        >
          {copilot.checking ? "Checking…" : "Check again"}
        </Button>
        <p id={`${id}-check-status`} role="status" className="sr-only">
          {announce}
        </p>
      </Row>

      <Row label="Model" labelId={`${id}-model-label`}>
        {list && models.length ? (
          <>
            <Select
              value={value}
              onValueChange={(v) => {
                if (typeof v === "string") void saveSettings({ copilotModel: v })
              }}
              items={models.map((m) => ({ value: m.id, label: m.name }))}
            >
              <SelectTrigger aria-labelledby={`${id}-model-label`} aria-describedby={`${id}-model-hint`} className="sm:max-w-80">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {groups.length > 1
                  ? groups.map((g, i) => (
                      <Fragment key={g.label}>
                        {i > 0 && <SelectSeparator />}
                        <SelectGroup>
                          <SelectLabel>{g.label}</SelectLabel>
                          {g.models.map((m) => modelItem(m, list.billing))}
                        </SelectGroup>
                      </Fragment>
                    ))
                  : models.map((m) => modelItem(m, list.billing))}
              </SelectContent>
            </Select>
            <p id={`${id}-model-hint`} className="mt-2 text-label text-muted-foreground">
              {price && <>{price}. {promo} </>}
              {gateText(value)} {defaultReason(list, value)}
            </p>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">{noModelsText(copilot)}</p>
        )}
        {list?.allowance && <p className="mt-2 text-label text-muted-foreground">{allowanceText(list.allowance)}</p>}
      </Row>

      <ToolsSwitch />

      <p className="text-label text-muted-foreground">
        Turns go from this Mac to GitHub Copilot, on your plan. Courses stay on this Mac. Elenchus has no server.
      </p>
    </Section>
  )
}

type Status = { tone: "ok" | "error" | "info"; text: string }

function KeyField({ provider }: { provider: LiveProvider }) {
  const info = PROVIDERS[provider]
  const saved = useKeys()[provider]
  const [value, setValue] = useState("")
  const [show, setShow] = useState(false)
  const [status, setStatus] = useState<Status | null>(null)
  const [checking, setChecking] = useState(false)
  const id = useId()
  const tail = saved ? getKey(provider).slice(-4) : ""

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    if (checking) return
    const k = value.trim()
    if (!k) {
      setStatus({ tone: "error", text: `Paste ${aName(info.name)} API key first.` })
      return
    }
    setKey(provider, k)
    setValue("")
    setShow(false)
    setChecking(true)
    setStatus({ tone: "info", text: `Saved. Checking it with ${info.name}.` })
    const r: KeyCheck = await listModels(provider, k).catch(() => ({ ok: false, reason: "error" }))
    setChecking(false)
    if (r.ok) setStatus({ tone: "ok", text: `Saved. ${info.name} accepted the key.` })
    else if (r.reason === "invalid")
      setStatus({ tone: "error", text: `${info.name} rejected this key. Turns will fail until you replace it.` })
    else if (r.reason === "offline")
      setStatus({ tone: "info", text: `Saved, but ${info.name} couldn’t be reached to check it.` })
    else setStatus({ tone: "info", text: `Saved. ${info.name} couldn’t check it just now${r.status ? ` (${r.status})` : ""}.` })
  }

  return (
    <form onSubmit={save} noValidate>
      <label htmlFor={id} className="mb-2 block text-sm font-medium text-foreground">
        {info.name} API key
      </label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Input
            id={id}
            type={show ? "text" : "password"}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={saved ? `Saved key ending ${tail}` : info.keyPlaceholder}
            autoComplete="off"
            spellCheck={false}
            aria-describedby={`${id}-status ${id}-hint`}
            aria-invalid={status?.tone === "error" || undefined}
            className="pr-11 font-mono md:text-[0.8125rem]"
          />
          <Button
            type="button"
            variant="quiet"
            size="icon-sm"
            className="absolute top-1/2 right-0.5 -translate-y-1/2"
            aria-label={show ? "Hide key" : "Show key"}
            aria-pressed={show}
            onClick={() => setShow((v) => !v)}
          >
            {show ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
          </Button>
        </div>
        <div className="flex gap-2">
          <Button type="submit" disabled={checking} focusableWhenDisabled>
            Save key
          </Button>
          {saved && (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setKey(provider, "")
                setStatus({ tone: "info", text: `Removed the ${info.name} key from this browser.` })
              }}
            >
              Remove
            </Button>
          )}
        </div>
      </div>
      <p
        id={`${id}-status`}
        aria-live="polite"
        className={cn(
          "mt-2 min-h-5 text-label",
          status?.tone === "error" ? "text-destructive" : status?.tone === "ok" ? "text-foreground-2" : "text-muted-foreground"
        )}
      >
        {status?.text ?? (saved ? `${aName(info.name, { capital: true })} key ending ${tail} is saved in this browser. Paste a new one to replace it.` : "")}
      </p>
      <p id={`${id}-hint`} className="text-label text-muted-foreground">
        No key yet?{" "}
        <a href={info.keyUrl} target="_blank" rel="noreferrer" className="underline hover:text-foreground">
          Get one from {info.name}
        </a>
        . Usage is billed to your {info.name} account.
      </p>
    </form>
  )
}

function ThemeRow() {
  const pref = useThemePref()
  const id = useId()
  return (
    <Row label="Theme" labelId={id}>
      <Segmented aria-labelledby={id} value={pref} onValueChange={(v) => setThemePref(v as ThemePref)}>
        <SegmentedItem value="system">System</SegmentedItem>
        <SegmentedItem value="light">Light</SegmentedItem>
        <SegmentedItem value="dark">Dark</SegmentedItem>
      </Segmented>
    </Row>
  )
}

function sumUsage(courses: Course[]): [string, Usage][] {
  const by = new Map<string, Usage>()
  for (const c of courses) {
    for (const [model, u] of Object.entries(c.usage ?? {})) {
      const p = by.get(model) ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, ms: 0, turns: 0 }
      const credits = p.credits != null || u.credits != null ? (p.credits ?? 0) + (u.credits ?? 0) : undefined
      by.set(model, {
        input: p.input + u.input,
        output: p.output + u.output,
        cacheRead: p.cacheRead + u.cacheRead,
        cacheWrite: p.cacheWrite + u.cacheWrite,
        ms: p.ms + u.ms,
        turns: p.turns + u.turns,
        ...(credits != null && { credits }),
      })
    }
  }
  return [...by.entries()].filter(([, u]) => u.turns > 0 || u.ms > 0).sort((a, b) => b[1].turns - a[1].turns)
}

const tokens = (n: number) => (n >= 10_000 ? `${Math.round(n / 1000)}k` : n.toLocaleString("en-US"))

function usageCells(key: string, u: Usage) {
  const { provider, model } = parseUsageKey(key)
  const hours = u.ms / 3_600_000
  const base = {
    label: provider === "copilot" && !DESKTOP ? `${model} on GitHub Copilot` : modelLabel(provider, model),
    turns: String(u.turns),
    time: duration(u.ms),
    tokens: `${tokens(u.input)} / ${tokens(u.output)}`,
  }
  // Copilot reports what each turn cost in AI Credits; nothing is estimated.
  if (provider === "copilot") {
    return {
      ...base,
      cost: u.credits == null ? "Not reported" : credits(u.credits),
      perHour: u.credits == null || hours < 1 / 60 ? "–" : credits(u.credits / hours),
    }
  }
  const scripted = provider === "scripted"
  const cost = scripted ? 0 : estimateCost(model, u)
  return {
    ...base,
    cost: cost === undefined ? "No list price" : scripted ? "Free" : money(cost),
    perHour: cost === undefined || scripted || hours < 1 / 60 ? "–" : money(cost / hours),
  }
}

const USAGE_COLUMNS = [
  ["turns", "Turns"],
  ["time", "Study time"],
  ["tokens", "Tokens in / out"],
  ["cost", DESKTOP ? "Cost" : "Est. cost"],
  ["perHour", "Per hour"],
] as const

function UsageTable() {
  const courses = useCourses()
  if (!courses) return null
  const sums = sumUsage(courses)
  const rows = sums.map(([model, u]) => ({ model, ...usageCells(model, u) }))
  const kinds = new Set(sums.map(([key]) => parseUsageKey(key).provider))
  const estimated = [...kinds].some((k) => k !== "copilot" && k !== "scripted")
  if (!rows.length) {
    return <p className="text-sm text-muted-foreground">Nothing yet. Time, tokens and cost appear here after your first turn.</p>
  }
  return (
    <div className="flex flex-col gap-3">
      {/* Phones get one block per model: six columns don't fit 390px without hiding cost off-screen. */}
      <ul className="divide-y divide-rule border-y border-rule sm:hidden">
        {rows.map((r) => (
          <li key={r.model} className="py-3">
            <p className="text-sm font-medium text-foreground">{r.label}</p>
            <dl className="mt-1.5 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm tabular-nums">
              {USAGE_COLUMNS.map(([key, name]) => (
                <div key={key} className="contents">
                  <dt className="text-muted-foreground">{name}</dt>
                  <dd className="text-right text-foreground-2">{r[key]}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
      <div className="-mx-6 overflow-x-auto px-6 max-sm:hidden">
        <table className="w-full min-w-[32rem] text-left text-sm tabular-nums">
          <thead className="text-label text-muted-foreground">
            <tr className="border-b border-rule">
              <th scope="col" className="py-2 pr-4 font-medium">Model</th>
              {USAGE_COLUMNS.map(([key, name], i) => (
                <th key={key} scope="col" className={cn("py-2 text-right font-medium", i < USAGE_COLUMNS.length - 1 && "pr-4")}>
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-rule text-foreground-2">
            {rows.map((r) => (
              <tr key={r.model}>
                <th scope="row" className="py-2 pr-4 font-medium text-foreground">
                  {r.label}
                </th>
                {USAGE_COLUMNS.map(([key], i) => (
                  <td key={key} className={cn("py-2 text-right", i < USAGE_COLUMNS.length - 1 && "pr-4")}>
                    {r[key]}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-label text-muted-foreground">
        {kinds.has("copilot") && "GitHub Copilot rows show the AI Credits GitHub reported for each turn. "}
        {estimated &&
          `${kinds.has("copilot") ? "Other rows are e" : "E"}stimates at list prices read on ${PRICES_AS_OF}, counting cached tokens at full price, so your bill should be lower. `}
        Study time stops counting after five idle minutes.
      </p>
    </div>
  )
}

function DataControls() {
  const fileRef = useRef<HTMLInputElement>(null)
  const [status, setStatus] = useState<Status | null>(null)
  const [confirm, setConfirm] = useState(false)

  const exportEverything = async () => {
    const file = await exportAll()
    const day = new Date().toISOString().slice(0, 10)
    download(JSON.stringify(file, null, 2), `elenchus-${day}.json`, "application/json")
    setStatus({
      tone: "ok",
      text: `Exported ${file.courses.length === 1 ? "1 course" : `${file.courses.length} courses`}.${DESKTOP ? "" : " Keys are never included."}`,
    })
  }

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]
    e.target.value = ""
    if (!f) return
    try {
      const r = await importAll(await f.text())
      setStatus({
        tone: "ok",
        text: `Imported ${r.courses === 1 ? "1 course" : `${r.courses} courses`} and ${r.turns === 1 ? "1 turn" : `${r.turns} turns`}.`,
      })
    } catch (err) {
      setStatus({ tone: "error", text: (err as Error).message })
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-foreground-2">
        {DESKTOP
          ? "Courses live on this Mac, in Elenchus’s own storage. Export them to keep a copy or to open them in the web version; importing a file merges it with what’s here."
          : "Courses live in this browser’s storage. Export them to keep a copy or move to another browser; importing a file merges it with what’s here."}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => void exportEverything()}>
          Export all data
        </Button>
        <Button variant="outline" onClick={() => fileRef.current?.click()}>
          Import a file
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="sr-only"
          tabIndex={-1}
          aria-hidden
          onChange={(e) => void onFile(e)}
        />
      </div>
      <p
        aria-live="polite"
        className={cn("min-h-5 text-label", status?.tone === "error" ? "text-destructive" : "text-foreground-2")}
      >
        {status?.text}
      </p>
      <Button variant="quiet" className="-ml-3 self-start text-destructive hover:text-destructive" onClick={() => setConfirm(true)}>
        Delete everything…
      </Button>

      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete everything?</AlertDialogTitle>
            <AlertDialogDescription>
              {DESKTOP
                ? "Every course, its history and your settings will be removed from this Mac. Your GitHub sign-in isn’t touched. Export first if you want a copy. This can’t be undone."
                : "Every course, its history, your settings and your API keys will be removed from this browser. Export first if you want a copy. This can’t be undone."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep everything</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={async () => {
                await deleteEverything()
                setConfirm(false)
                setStatus({ tone: "ok", text: `Everything Elenchus kept in ${PLACE} is deleted.` })
              }}
            >
              Delete everything
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
