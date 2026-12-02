import { useId, useRef, useState } from "react"
import { Eye, EyeOff } from "lucide-react"

import { Page } from "@/components/app-shell"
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { SKILL_COMMIT, SKILL_URL } from "@/lib/adapter"
import { deleteEverything, exportAll, importAll, saveSettings } from "@/lib/db"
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
  PRICES_AS_OF,
  PROVIDERS,
  setKey,
  type KeyCheck,
  type LiveProvider,
} from "@/lib/providers"
import { GLOSS, PRONUNCIATION, REPO_URL } from "@/lib/site"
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
            No model has passed the faithfulness eval yet, so treat any of them as unproven. The eval and how to run it are
            in the README.
          </p>
        </Row>

        <div className="flex items-start justify-between gap-6">
          <div>
            <label htmlFor={`${id}-tools`} className="text-sm font-medium text-foreground">
              Report progress as tool calls
            </label>
            <p id={`${id}-tools-hint`} className="mt-1 text-label text-muted-foreground">
              The tutor sends map and level changes as structured events. Off: the app reads the map from the tutor’s
              text instead.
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

        <p className="text-label text-muted-foreground">
          Your key is kept in this browser’s storage and sent only to {info.name}, straight from this page. Elenchus has
          no server.
        </p>
      </Section>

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
            used unmodified under the MIT licence. Elenchus puts a short adapter before it, asking the model to report its
            map and level changes as tool calls.
          </p>
          <p>
            Elenchus is MIT licensed.{" "}
            <a href={REPO_URL} target="_blank" rel="noreferrer" className="underline hover:text-foreground">
              Source code
            </a>
            . Not affiliated with Jane Street.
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
          <Button type="submit" disabled={checking}>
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
      by.set(model, {
        input: p.input + u.input,
        output: p.output + u.output,
        cacheRead: p.cacheRead + u.cacheRead,
        cacheWrite: p.cacheWrite + u.cacheWrite,
        ms: p.ms + u.ms,
        turns: p.turns + u.turns,
      })
    }
  }
  return [...by.entries()].filter(([, u]) => u.turns > 0 || u.ms > 0).sort((a, b) => b[1].turns - a[1].turns)
}

const tokens = (n: number) => (n >= 10_000 ? `${Math.round(n / 1000)}k` : n.toLocaleString("en-US"))

function providerOfModel(model: string) {
  if (model === "scripted-demo") return "scripted" as const
  return LIVE_PROVIDERS.find((p) => PROVIDERS[p].models.some((m) => m.id === model)) ?? "anthropic"
}

function usageCells(model: string, u: Usage) {
  const scripted = model === "scripted-demo"
  const cost = scripted ? 0 : estimateCost(model, u)
  const hours = u.ms / 3_600_000
  return {
    label: modelLabel(providerOfModel(model), model),
    turns: String(u.turns),
    time: duration(u.ms),
    tokens: `${tokens(u.input)} / ${tokens(u.output)}`,
    cost: cost === undefined ? "No list price" : scripted ? "Free" : money(cost),
    perHour: cost === undefined || scripted || hours < 1 / 60 ? "–" : money(cost / hours),
  }
}

const USAGE_COLUMNS = [
  ["turns", "Turns"],
  ["time", "Study time"],
  ["tokens", "Tokens in / out"],
  ["cost", "Est. cost"],
  ["perHour", "Per hour"],
] as const

function UsageTable() {
  const courses = useCourses()
  if (!courses) return null
  const rows = sumUsage(courses).map(([model, u]) => ({ model, ...usageCells(model, u) }))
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
        Estimates at list prices read on {PRICES_AS_OF}, counting cached tokens at full price, so your bill should be lower.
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
    setStatus({ tone: "ok", text: `Exported ${file.courses.length === 1 ? "1 course" : `${file.courses.length} courses`}. Keys are never included.` })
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
        Courses live in this browser’s storage. Export them to keep a copy or move to another browser; importing a file
        merges it with what’s here.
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
        <Button variant="quiet" className="text-destructive hover:text-destructive" onClick={() => setConfirm(true)}>
          Delete everything…
        </Button>
      </div>
      <p
        aria-live="polite"
        className={cn("min-h-5 text-label", status?.tone === "error" ? "text-destructive" : "text-foreground-2")}
      >
        {status?.text}
      </p>

      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete everything?</AlertDialogTitle>
            <AlertDialogDescription>
              Every course, its history, your settings and your API keys will be removed from this browser. Export first if
              you want a copy. This can’t be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep everything</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={async () => {
                await deleteEverything()
                setConfirm(false)
                setStatus({ tone: "ok", text: "Everything Elenchus kept in this browser is deleted." })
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
