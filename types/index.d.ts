/** One of the plan's limits, as Claude Code and the desktop app report it. */
export type Limit = { kind: string; percentUsed: number; resetsAt?: string }

/** What the bar shows. `null` means Claude Code has no reading: drawn as "–". */
export type Figures = {
  context: number | null
  fiveHour: number | null
  sevenDay: number | null
  /** `minutes` is 0 once the cache is cold; `share` is what is left, 0 to 1. */
  cache: { minutes: number; share: number } | null
}

/** The prompt cache as a reopened chat's file tells it. */
export type SavedCache = { isWarm: boolean; ttl: '5m' | '1h'; expiresAt?: number }

/** Where the Master prompt button stands, and the draft it can put back. */
export type Rewrite =
  | { phase: 'idle' }
  | { phase: 'working' }
  | { phase: 'done'; before: string; after: string }

/** What the mascot does while Claude works. */
export type SceneName = 'laptop' | 'carpentry' | 'security' | 'press' | 'sword' | 'website' | 'checklist' | 'hologram' | 'book' | 'mail'

/**
 * The project Claude is working on, and whether this turn is about security, which comes first.
 * `project` is the name of the Project in the app that the chat belongs to, if any.
 */
export type Job = { scene: SceneName; isSecurity: boolean; project?: string }

/** What the mascot at the end of the bar reacts to. */
export type ClawdProps = {
  isWorking: boolean
  cache: 'warm' | 'cold' | 'unknown'
  context: number | null
  /** Goes up by one each time Claude finishes a turn. */
  finished: number
  /** What it does while Claude works. */
  scene: SceneName
}

declare module 'claude-code' {
  interface PluginState {
    'prompt-bar': { figures: Figures | null; rewrite: Rewrite; finished: number; job: Job; limits: Limit[] | null; savedCache: SavedCache | null }
  }
}
