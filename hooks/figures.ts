import type { SessionPromptCache, SessionRateLimit, SessionUsage } from 'claude-code'

import type { Figures } from '../types'

const TTL_MS = { '5m': 300_000, '1h': 3_600_000 } as const

/**
 * Turns Claude Code's own usage figures into what the bar shows. Anything it
 * does not report stays `null`.
 *
 * The context figure is the one /context shows, counted against the window the
 * chat compacts at, which can be far smaller than the model's own. It comes
 * only with a breakdown, but then from the start, before Claude has answered;
 * without one, `lastContext` stands. `limits` is a newer reading of the limits,
 * and `savedCache` stands in until Claude Code times the cache itself.
 */
export function toFigures(
  usage: SessionUsage,
  now: number,
  limits: readonly SessionRateLimit[] | null,
  savedCache: SessionPromptCache | null,
  lastContext: number | null = null,
): Figures {
  const { context } = usage
  const promptCache = usage.promptCache ?? savedCache
  const rateLimits = limits ?? usage.rateLimits

  function limit(kind: string): number | null {
    const window = rateLimits.find(w => w.kind === kind)

    // Past its reset time the last reading is about a window that is over.
    const isOver =
      window?.resetsAt !== undefined && Date.parse(window.resetsAt) <= now

    return window === undefined || isOver ? null : Math.round(window.percentUsed)
  }

  function cache(): Figures['cache'] {
    if (promptCache === null) {
      return null
    }

    const left = (promptCache.expiresAt ?? now) - now

    if (!promptCache.isWarm || left <= 0) {
      return { minutes: 0, share: 0 }
    }

    const share = Math.min(1, left / TTL_MS[promptCache.ttl])

    return {
      minutes: Math.ceil(left / 60_000),
      share: Math.round(share * 100) / 100,
    }
  }

  return {
    context: context.breakdown?.percentage ?? lastContext,
    fiveHour: limit('five_hour'),
    sevenDay: limit('seven_day'),
    cache: cache(),
  }
}
