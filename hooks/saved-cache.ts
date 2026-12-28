import type { EngineInterface, SessionPromptCache } from 'claude-code'

/**
 * The prompt cache of a chat that was closed and opened again. Claude Code times it only from the first answer after
 * that, but the chat's own file says when the last request was and how long its cache lives, so the time still holds.
 */
const TTL_MS = { '5m': 300_000, '1h': 3_600_000 } as const
/** The last answer is close to the end: this much is read of a file that can be far larger, then the most allowed. */
const TAILS = [512 * 1024, 4 * 1024 * 1024]

type Row = {
  type?: string
  subtype?: string
  isSidechain?: boolean
  timestamp?: string
  message?: {
    usage?: {
      cache_read_input_tokens?: number
      cache_creation?: { ephemeral_5m_input_tokens?: number; ephemeral_1h_input_tokens?: number }
    }
  }
}

function toRow(line: string): Row {
  try {
    return JSON.parse(line) as Row
  } catch {
    return {} // the first line of a tail is cut
  }
}

/** Reads the end of a chat's file. `null` when it does not say, or when nothing was cached. */
export function toSavedCache(tail: string): SessionPromptCache | null {
  let answeredAt: number | null = null
  let askedAt: number | null = null
  let ttl: SessionPromptCache['ttl'] | null = null

  for (const line of tail.split('\n').reverse()) {
    // Some rows are very long: only those that can matter are worth parsing.
    if (!/"type":"user"|"usage"|"compact_boundary"/.test(line)) {
      continue
    }

    const { type, subtype, isSidechain, timestamp = '', message } = toRow(line)

    // Compacting rewrote the chat: what was cached before is of no use to it.
    if (subtype === 'compact_boundary' && answeredAt === null) {
      return null
    }

    if (isSidechain) {
      continue
    }

    // The time runs from the request, so from the row that came before its answer.
    if (type === 'user' && answeredAt !== null) {
      askedAt ??= Date.parse(timestamp)
    }

    if (type === 'assistant' && message?.usage) {
      const { cache_creation: written, cache_read_input_tokens: read = 0 } = message.usage
      const lives = written?.ephemeral_1h_input_tokens ? '1h' : written?.ephemeral_5m_input_tokens ? '5m' : null

      if (lives !== null || read > 0) {
        answeredAt ??= Date.parse(timestamp)
      }

      // An answer that only read the cache does not say how long it lives: an earlier one does.
      ttl ??= lives
    }

    if (ttl !== null && askedAt !== null) {
      break
    }
  }

  const usedAt = askedAt ?? answeredAt

  return ttl === null || usedAt === null ? null : { isWarm: true, ttl, expiresAt: usedAt + TTL_MS[ttl] }
}

export async function readSavedCache($: EngineInterface): Promise<SessionPromptCache | null> {
  try {
    const { transcriptPath } = await $.session.info()

    if (transcriptPath === '') {
      return null
    }

    const { size } = await $.fs.stat(transcriptPath)

    for (const length of TAILS) {
      const found = toSavedCache(await $.fs.read(transcriptPath, { offset: Math.max(0, size - length), length }))

      if (found !== null || length >= size) {
        return found
      }
    }
  } catch {
    // no file yet: a new chat has nothing cached
  }

  return null
}
