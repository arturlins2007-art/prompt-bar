import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, Timer } from 'claude-code'

import type { ClawdProps, Figures, Job, SavedCache } from '../types'
import { rainbow, ring, STAR } from './art'
import { toFigures } from './figures'
import { atOnce, keepLimits, lookUpLimits, readLimits } from './limits'
import { isSecurityWork, namedBy, projectNamed, sceneOfPath, sceneOfPrompt } from './projects'
import { forget, press, readRewrite } from './rewrite'
import { readSavedCache } from './saved-cache'

const REFRESH_MS = 10_000
const FIRST_LOOK_MS = 300

const BLUE = '#a9c8f5'
const ORANGE = '#ff9a6c'
const STRONG = '#fffffb'
const QUIET = '#aeaca9'

// The app draws a grey card behind a band row, 12px wider at the sides and 14px
// taller above and below. PAGE is the app's own page color, in light and dark:
// painted over that card, it leaves the row with no background.
// Sizes count in the app's cells: 1 across is a digit's width, 1 down is 20px.
const PAGE = 'userMessageBackground'
const SIDE = 1.43
const EDGE = 0.7
const CONTENT_ROWS = 0.6

// The empty new-chat page draws the row by its own rules: no pictures inside a
// button and nothing that moves. Its backdrop can move, so a cover would show.
const NEW_CHAT = 'above-prompt-draft'
const STAR_WIDTH = 1.907
const STAR_LEFT = 0.82

// Columns the row needs with the grey labels and with the button's words, beside
// those for the mascot. As the window narrows the labels go first, then the
// words, and the mascot only where nothing but the figures would fit.
const FOR_CLAWD = 12
const WITH_LABELS = 67
const WITH_BUTTON_TEXT = 50
const WITH_CLAWD = 45

const figures = atom(
  { plugin: 'prompt-bar', key: 'figures' } as const,
  null as Figures | null,
)

const savedCache = atom(
  { plugin: 'prompt-bar', key: 'savedCache' } as const,
  null as SavedCache | null,
)

const finished = atom({ plugin: 'prompt-bar', key: 'finished' } as const, 0)
const job = atom(
  { plugin: 'prompt-bar', key: 'job' } as const,
  { scene: 'laptop', isSecurity: false } as Job,
)

/** Writes the job only when it changed, so that the bar is not redrawn for nothing. */
async function setJob($: EngineInterface, scene: Job['scene'] | null, isSecurity: boolean): Promise<void> {
  const last = await read($, job)
  const next = {
    ...last,
    scene: scene ?? last.scene,
    isSecurity: isSecurity || isSecurityWork(last.project ?? ''),
  }

  if (next.scene !== last.scene || next.isSecurity !== last.isSecurity) {
    await update($, job, () => next)
  }
}

/** Takes in the Project's name once: after that, the files Claude opens say more. */
async function setProject($: EngineInterface, project: string): Promise<void> {
  if ((await read($, job)).project !== project) {
    await update($, job, last => ({ ...last, project }))
    await setJob($, sceneOfPrompt(project), isSecurityWork(project))
  }
}

/**
 * Reads every figure. A `summary` breakdown is worked out on this computer and
 * sends no request (`full` would), so this costs nothing.
 */
async function readAll($: EngineInterface): Promise<Figures> {
  return toFigures(
    await $.session.usage({ breakdown: 'summary' }),
    await $.clock.now(),
    await readLimits($),
    await read($, savedCache),
  )
}

/** The timer's reading: limits and countdown, the context figure kept. */
async function readQuick($: EngineInterface): Promise<Figures> {
  const last = await read($, figures)

  return last === null
    ? readAll($)
    : toFigures(await $.session.usage(), await $.clock.now(), await readLimits($), await read($, savedCache), last.context)
}

async function show($: EngineInterface, next: Figures): Promise<void> {
  const last = await read($, figures)

  if (JSON.stringify(next) !== JSON.stringify(last)) {
    await update($, figures, () => next)
  }
}

const percent = (value: number | null) => (value === null ? '–' : `${value}%`)

function cacheState(cache: Figures['cache']): ClawdProps['cache'] {
  if (cache === null) {
    return 'unknown'
  }

  return cache.minutes === 0 ? 'cold' : 'warm'
}

function cacheWord(cache: Figures['cache']): string {
  if (cache === null) {
    return '–'
  }

  return cache.minutes === 0 ? 'cold' : `warm ${cache.minutes}m`
}

const BUTTON = { idle: 'Master prompt', working: 'Rewriting…', done: 'Undo rewrite' }

export const register: Register = on => {
  let timers: Timer[] = []

  on('session.start', async ($, e, next) => {
    const result = await next(e)
    await setJob($, sceneOfPath(e.cwd), false)
    const saved = await readSavedCache($)
    await update($, savedCache, () => saved)
    await show($, await readAll($))
    const schedule = atOnce()
    const refresh = async () => {
      await lookUpLimits($, schedule)
      await show($, await readQuick($))
    }
    timers.forEach(timer => timer.cancel())
    // The first look waits until the chat has started, so that it holds nothing up.
    timers = [$.clock.after(FIRST_LOOK_MS, refresh), $.clock.every(REFRESH_MS, refresh)]

    return result
  })

  on('session.measure', async ($, e, next) => {
    const hasMoved = e.changed.includes('context')
    if (e.changed.includes('rateLimits')) {
      await keepLimits($, e.rateLimits)
    }
    await show($, hasMoved ? await readAll($) : await readQuick($))

    return next(e)
  })

  on('prompt.submit', async ($, e, next) => {
    // Only what the person typed counts, not a notice the engine sends.
    if (!e.isMeta) {
      const { isSecurity } = await read($, job)
      const isAddedToTurn = e.turnId !== undefined
      await forget($)
      await setJob($, sceneOfPrompt(e.text), (isAddedToTurn && isSecurity) || isSecurityWork(e.text))
    }

    return next(e)
  }).catch(($, e, next) => next(e)) // never stand between a prompt and Claude

  // Reads the one line that names the Project, and passes everything on as it is.
  on('prompt.compose', async ($, e, next) => {
    const result = await next(e)
    const project = projectNamed(result.sections.map(s => s.text).join('\n'))

    if (project !== null) {
      await setProject($, project)
    }

    return result
  }).catch(($, e, next) => next(e))

  on('tool.call', async ($, e, next) => {
    const named = namedBy(e)
    const { isSecurity } = await read($, job)
    await setJob($, sceneOfPath(named), isSecurity || isSecurityWork(named))

    return next(e)
  }).catch(($, e, next) => next(e)) // nor between Claude and a tool

  on('turn.complete', async ($, e, next) => {
    // A subagent's turn is not the end of Claude's own.
    if (e.agentId === undefined) {
      await update($, finished, n => n + 1)
    }

    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) {
      return next(e)
    }

    const shown = (await read($, figures)) ?? (await readAll($))
    const { phase } = await readRewrite($)
    const label = BUTTON[phase]
    const items = [
      { word: percent(shown.context), label: 'context', share: (shown.context ?? 0) / 100, color: BLUE },
      { word: percent(shown.fiveHour), label: '5h', share: (shown.fiveHour ?? 0) / 100, color: BLUE },
      { word: percent(shown.sevenDay), label: '7d', share: (shown.sevenDay ?? 0) / 100, color: BLUE },
      { word: cacheWord(shown.cache), label: 'cache', share: shown.cache?.share ?? 0, color: ORANGE },
    ]

    if (e.surface !== 'desktop') {
      const { Box, Button, Text } = $.ui.resolve(e)

      return (
        <Box columnGap={2} flexWrap="wrap">
          <Text>{items.map(i => `${i.word} ${i.label}`).join(' · ')}</Text>
          <Button key="master" plain label={label} onPress={() => press($)} />
        </Box>
      )
    }

    const { Box, Button, Client, Svg, Text } = $.ui.resolve(e)
    const { scene, isSecurity } = await read($, job)
    const clawd: ClawdProps = {
      isWorking: e.props.isWorking,
      cache: cacheState(shown.cache),
      context: shown.context,
      finished: await read($, finished),
      scene: isSecurity ? 'security' : scene,
    }
    const isNewChat = e.requestId === NEW_CHAT
    const hasClawd = !isNewChat && e.props.bodyColumns >= WITH_CLAWD
    const columns = e.props.bodyColumns - (hasClawd ? FOR_CLAWD : 0)
    const hasLabels = columns >= WITH_LABELS
    const hasButtonText = columns >= WITH_BUTTON_TEXT

    const star = <Svg source={STAR} alt="" width={16} height={16} />

    return (
      <Box width="100%" height={CONTENT_ROWS}>
        {isNewChat ? null : (
          <Box position="absolute" left={-SIDE} right={-SIDE} top={-EDGE} bottom={-EDGE} backgroundColor={PAGE} />
        )}
        <Box position="absolute" left={0} right={0} top={-EDGE} bottom={-EDGE} alignItems="center" columnGap={hasLabels ? 2 : 1.5}>
          {items.map(item => (
            <Box key={item.label} flexShrink={0} alignItems="center" columnGap={0.7}>
              <Svg source={ring(item.share, item.color)} alt={`${item.word} ${item.label}`} width={16} height={16} />
              <Text size="caption" wrap="clip" tabular>
                <Text weight="bold" color={STRONG}>{item.word}</Text>
                {hasLabels ? <Text color={QUIET}>{` ${item.label}`}</Text> : null}
              </Text>
            </Box>
          ))}
          <Box flexShrink={0}>
          <Button key="master" plain label={label} onPress={() => press($)}>
            <Box borderStyle="single" borderColor="#504f4d" backgroundColor="#343331" alignItems="center" columnGap={0.7} paddingX={0.7} paddingY={0.3}>
              {isNewChat ? <Box width={STAR_WIDTH} height={0.8} /> : star}
              {hasButtonText ? (
                <Text size="caption" weight="semibold" wrap="clip">
                  {rainbow(label).map(l => <Text color={l.color}>{l.letter}</Text>)}
                </Text>
              ) : null}
            </Box>
          </Button>
          {isNewChat ? (
            <Box position="absolute" left={STAR_LEFT} top={0} bottom={0} alignItems="center">
              {star}
            </Box>
          ) : null}
          </Box>
          {hasClawd ? (
            <Box flexGrow={1} flexShrink={1} width={0}>
              <Client key="clawd" module="./clawd.tsx" props={clawd} width="100%" height={2} />
            </Box>
          ) : null}
        </Box>
      </Box>
    )
  })
}
