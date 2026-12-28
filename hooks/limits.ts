import { atom, read, update } from 'claude-code'
import type { EngineInterface, SessionRateLimit } from 'claude-code'

/**
 * How much of the plan's limits is used. Claude Code itself only knows once Claude has answered in this chat, so
 * the bar also asks the desktop app for what its usage card shows. That request goes to no model and uses no limit.
 */
const APP = { server: 'ccd_session_mgmt', tool: 'get_usage' }
const LABELS = [
  { kind: 'five_hour', label: /^5-hour/i },
  { kind: 'seven_day', label: /^weekly\b.*\ball models/i },
]
const LOOK_EVERY_MS = 5 * 60_000
/** While the app is still connecting, the next tries come sooner. */
const RETRIES = 6

const limits = atom({ plugin: 'prompt-bar', key: 'limits' } as const, null as SessionRateLimit[] | null)

/** The newest reading, whoever gave it; `null` before the first. */
export async function readLimits($: EngineInterface): Promise<SessionRateLimit[] | null> {
  return read($, limits)
}

export async function keepLimits($: EngineInterface, next: readonly SessionRateLimit[]): Promise<void> {
  if (next.length > 0) {
    await update($, limits, () => [...next])
  }
}

/** Reads the windows out of the app's answer. What it does not name stays out. */
export function toLimits(answer: string): SessionRateLimit[] {
  const { plan } = JSON.parse(answer) as {
    plan?: { status?: string; windows?: { label?: string; percentUsed?: number; resetsAt?: string }[] }
  }
  const windows = plan?.status === 'ok' ? (plan.windows ?? []) : []

  return LABELS.flatMap(({ kind, label }) => {
    const found = windows.find(w => label.test(w.label ?? ''))

    return typeof found?.percentUsed === 'number'
      ? [{ kind, percentUsed: found.percentUsed, ...(found.resetsAt ? { resetsAt: found.resetsAt } : {}) }]
      : []
  })
}

async function askApp($: EngineInterface): Promise<boolean> {
  try {
    const { content, isError } = await $.mcp.call(APP.server, APP.tool)
    const text = content.map(block => ('text' in block && typeof block.text === 'string' ? block.text : '')).join('')
    const found = isError ? [] : toLimits(text)
    await keepLimits($, found)

    return found.length > 0
  } catch {
    return false // a terminal has no such app: Claude Code's own reading stands
  }
}

/** When the app is asked next, and how many quick tries are left while it does not answer. */
export type Schedule = { nextAt: number; retries: number }

export const atOnce = (): Schedule => ({ nextAt: 0, retries: RETRIES })

/** Asks the app if it is time to: call it as often as you like. */
export async function lookUpLimits($: EngineInterface, schedule: Schedule): Promise<void> {
  const now = await $.clock.now()

  if (now < schedule.nextAt) {
    return
  }

  schedule.nextAt = now + LOOK_EVERY_MS

  if (await askApp($)) {
    schedule.retries = RETRIES
  } else if (schedule.retries > 0) {
    schedule.retries--
    schedule.nextAt = now
  }
}
