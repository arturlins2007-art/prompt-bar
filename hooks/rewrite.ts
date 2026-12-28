import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import type { Rewrite } from '../types'
import { findLost, SYSTEM, toRequest, toRewrite } from './rewrite-prompt'

const MODEL = 'sonnet'
const MAX_TOKENS = 4096
/** Rows of the chat to look through for the last few things said: most rows are tool calls. */
const LOOK_BACK = 60

const rewrite = atom({ plugin: 'prompt-bar', key: 'rewrite' } as const, {
  phase: 'idle',
} as Rewrite)

export async function readRewrite($: EngineInterface): Promise<Rewrite> {
  return read($, rewrite)
}

async function set($: EngineInterface, next: Rewrite): Promise<void> {
  await update($, rewrite, () => next)
}

/** Once the prompt is sent there is nothing left to undo. */
export async function forget($: EngineInterface): Promise<void> {
  if ((await read($, rewrite)).phase === 'done') {
    await set($, { phase: 'idle' })
  }
}

/** The Master prompt button: rewrite the draft, or put the old one back. */
export async function press($: EngineInterface): Promise<void> {
  const state = await read($, rewrite)

  if (state.phase === 'working') {
    return
  }

  await (state.phase === 'done' ? undo($, state) : improve($))
}

async function improve($: EngineInterface): Promise<void> {
  const { text: before } = await $.prompt.read()

  if (before.trim() === '') {
    return
  }

  await set($, { phase: 'working' })

  let next: Rewrite = { phase: 'idle' }

  try {
    const after = await ask($, before)
    const { text: now } = await $.prompt.read()

    const lost = after === null ? null : findLost(before, after)

    if (after === null) {
      $.ui.toast('Master prompt got no usable answer. Your draft is unchanged.')
    } else if (lost !== null) {
      $.ui.toast(`Master prompt would have dropped ${lost}. Your draft is unchanged.`)
    } else if (after === before.trim()) {
      $.ui.toast('Nothing to improve: this draft is already clear.')
    } else if (now !== before) {
      $.ui.toast('You changed the draft meanwhile, so Master prompt left it alone.')
    } else if ((await $.prompt.fill({ text: after })).isFilled) {
      // Read back what the box holds: it may tidy the text it was given.
      const { text } = await $.prompt.read()
      next = { phase: 'done', before, after: text }
    } else {
      $.ui.toast('Master prompt could not reach the prompt box.')
    }
  } catch {
    $.ui.toast('Master prompt failed. Your draft is unchanged.')
  } finally {
    await set($, next)
  }
}

async function ask($: EngineInterface, draft: string): Promise<string | null> {
  const read = await $.session.messages({ last: LOOK_BACK }).catch(() => [])
  const recent = 'deny' in read ? [] : read
  const answer = await $.model.complete({
    model: MODEL,
    system: SYSTEM,
    prompt: toRequest(draft, recent),
    maxTokens: MAX_TOKENS,
    effort: 'low',
    timeoutMs: 60_000,
  })

  // A reply that ran into the cap is cut off: worse than the draft.
  if (!answer.isAnswered || answer.usage.output_tokens >= MAX_TOKENS) {
    return null
  }

  return toRewrite(answer.text)
}

async function undo(
  $: EngineInterface,
  { before, after }: Extract<Rewrite, { phase: 'done' }>,
): Promise<void> {
  const { text: now } = await $.prompt.read()

  if (!(await $.prompt.fill({ text: before })).isFilled) {
    $.ui.toast('Undo could not reach the prompt box. Try again.')
    return
  }

  // Edited since the rewrite: keep that text, so one more press brings it back.
  const isEdited = now.trim() !== '' && now !== after
  await set(
    $,
    isEdited ? { phase: 'done', before: now, after: before } : { phase: 'idle' },
  )
}
