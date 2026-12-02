export type ProviderId = "anthropic" | "openai" | "google" | "copilot" | "scripted"

export type Phase = "placement" | "teaching" | "review" | "final" | "complete"

export type Target = 4 | 5

export interface Subskill {
  id: string
  name: string
  level: number
}

export interface SkillMap {
  subskills: Subskill[]
  focus: string | null
  overall: number
}

export interface LevelEvent {
  subskillId: string
  name: string
  from: number
  to: number
  evidence?: string
  at: number
}

export interface Misconception {
  subskillId: string
  text: string
  at: number
}

export interface Usage {
  /** All input tokens, cached or not. */
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
  /** Study time attributed to this model, for cost per hour. */
  ms: number
  turns: number
  /** AI Credits GitHub Copilot reported, for models used through the Mac app. */
  credits?: number
}

export type ToolEvent =
  | { name: "set_phase"; input: { phase: Phase; question_number?: number; question_count?: number } }
  | { name: "update_skill_map"; input: { topic?: string; subskills: Subskill[]; focus: string | null; overall: number } }
  | { name: "level_change"; input: { subskill_id: string; from: number; to: number; evidence: string } }
  | { name: "note_misconception"; input: { subskill_id: string; text: string } }
  | { name: "save_state"; input: { block: string } }

/** Where an event came from: the model's own tool call, or the ASCII-map fallback parser. */
export type EventSource = "tool" | "parsed"

export type SourcedEvent = ToolEvent & { source: EventSource }

export type TurnKind =
  | "start"
  | "answer"
  | "pick-start"
  | "harder"
  | "easier"
  | "just-tell-me"
  | "resume"
  | "skip-final"

export interface Turn {
  id: string
  courseId: string
  index: number
  role: "user" | "assistant"
  text: string
  kind?: TurnKind
  phase: Phase
  events?: SourcedEvent[]
  model?: string
  at: number
  /** The stream broke before the reply finished. Shown with "Retry this turn". */
  interrupted?: boolean
}

export interface Course {
  id: string
  topic: string
  target: Target
  provider: ProviderId
  model: string
  phase: Phase
  /** Question n of m during placement and the final. `of` is unknown when the model didn't say. */
  progress?: { n: number; of?: number }
  map?: SkillMap
  /** The first map arrived and the learner hasn't chosen where to start yet. */
  revealPending: boolean
  misconceptions: Misconception[]
  levelEvents: LevelEvent[]
  /** The skill's compact save-state block, as last emitted by the tutor. */
  saveBlock?: string
  /** "just tell me" was sent for the current question; cleared when a new question is answered. */
  justTellMeLock: boolean
  usage: Record<string, Usage>
  studyMs: number
  lastActiveAt: number
  createdAt: number
  updatedAt: number
  completedAt?: number
  /** Position in the scripted demo. */
  scriptStep?: number
}

export interface Settings {
  /** The web app's provider, used with the learner's own key. */
  provider: Exclude<ProviderId, "scripted" | "copilot">
  models: Record<Exclude<ProviderId, "scripted" | "copilot">, string>
  /** The Mac app's model on GitHub Copilot. Empty: the app's default for the account. */
  copilotModel: string
  /** Use tool calls for structured events. Off: the app reads the ASCII map only. */
  tools: boolean
}
