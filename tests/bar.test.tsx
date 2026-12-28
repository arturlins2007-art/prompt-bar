import { expect, mock, test } from 'claude-code/testing'
import { toLimits } from '../hooks/limits'
import { findLost, toRequest, toRewrite } from '../hooks/rewrite-prompt'
import { toSavedCache } from '../hooks/saved-cache'
import { isSecurityWork, namedBy, projectNamed, sceneOfPath, sceneOfPrompt } from '../hooks/projects'

const NOW = 1_800_000_000_000
const MINUTE = 60_000

const BAND = {
  plugin: 'prompt-bar',
  component: 'AbovePrompt',
  requestId: 'above-prompt',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 10,
    bodyColumns: 100,
    scroll: { offset: 0, bodyRows: 10 },
    view: {},
  },
} as const

const USAGE = {
  startedAt: NOW - MINUTE,
  context: { tokens: 90_000, window: 1_000_000, percent: 4, breakdown: { percentage: 9 } },
  rateLimits: [
    { kind: 'five_hour', percentUsed: 5, resetsAt: new Date(NOW + 60 * MINUTE).toISOString() },
    { kind: 'seven_day', percentUsed: 41.6, resetsAt: new Date(NOW + 900 * MINUTE).toISOString() },
  ],
  promptCache: { isWarm: true, ttl: '1h', expiresAt: NOW + 53 * MINUTE },
}

const EMPTY = { startedAt: NOW, context: { window: 200_000 }, rateLimits: [] }

/** Answers for the engine: usage, the clock, the prompt box and the model. */
function engine(on: any, given: { usage?: unknown; draft?: string; reply?: unknown; typed?: string; messages?: unknown[]; app?: () => unknown; clock?: unknown; file?: string }) {
  const seen = { box: given.draft ?? '', calls: [] as any[], commands: [] as string[], toasts: [] as string[], asked: [] as any[], looks: [] as any[], reads: [] as any[], now: NOW }
  on('session.usage', (_: unknown, e: any) => {
    seen.asked.push(e?.breakdown)
    const usage: any = given.usage ?? USAGE
    const { breakdown, ...context } = usage.context
    return { value: { ...usage, context: e?.breakdown ? { ...context, breakdown } : context } }
  })
  if (!given.clock) on('clock.now', () => ({ value: seen.now }))
  on('session.messages', () => ({ value: given.messages ?? [] }))
  on('session.info', () => ({ value: { transcriptPath: given.file === undefined ? '' : '/chat.jsonl' } }))
  on('fs.stat', () => ({ value: { size: given.file?.length ?? 0, mtimeMs: 0, isFile: true, isDirectory: false } }))
  on('fs.read', (_: unknown, e: any) => {
    seen.reads.push(e)
    return { value: (given.file ?? '').slice(e.offset, e.offset + e.length) }
  })
  on('mcp.call', (_: unknown, e: any) => {
    seen.looks.push(e)
    if (!given.app) throw new Error('No MCP server is named ccd_session_mgmt')
    return { value: { content: [{ type: 'text', text: JSON.stringify(given.app()) }], isError: false } }
  })
  on('prompt.read', () => ({ value: { text: seen.box, cursor: seen.box.length } }))
  on('prompt.fill', (_: unknown, e: any) => {
    seen.box = e.text
    return { isFilled: true }
  })
  on('model.complete', (_: unknown, e: any) => {
    seen.calls.push(e)
    if (given.typed !== undefined) seen.box = given.typed
    return {
      value: given.reply ?? {
        isAnswered: true,
        text: '<rewrite>A clearer prompt</rewrite>',
        usage: { input_tokens: 10, output_tokens: 5, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
      },
    }
  })
  on('command.run', (_: unknown, e: any) => {
    seen.commands.push(e.command)
    return { text: '' }
  })
  on('ui.toast', (_: unknown, e: any) => {
    seen.toasts.push(e.text)
    return { value: undefined }
  })
  return seen
}

const words = async (ui: any) => (await ui.findAll({ type: 'Text' })).map((t: any) => t.text)

test('shows the four real figures', async ($, on) => {
  engine(on, {})
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  const all = await words(ui)
  for (const text of ['9% context', '5% 5h', '42% 7d', 'warm 53m cache']) {
    expect(all.includes(text)).toBe(true)
  }
  await ui.unmount()
})

test('context counts against the window /context uses, with no request sent', async ($, on) => {
  const seen = engine(on, {
    usage: { ...USAGE, context: { tokens: 315_066, window: 1_000_000, percent: 32, breakdown: { percentage: 79 } } },
  })
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect((await words(ui)).includes('79% context')).toBe(true)
  expect(seen.asked.includes('full')).toBe(false)
  await ui.unmount()
})

test('between answers the countdown moves and the context figure stays', async ($, on) => {
  const seen = engine(on, {})
  on('session.measure', (_: unknown, e: any) => ({ changed: e.changed }))
  const { startedAt, ...figures } = USAGE as any
  await ($ as any).session.measure({ ...figures, changed: ['context', 'promptCache'] })
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect((await words(ui)).includes('warm 53m cache')).toBe(true)

  seen.now = NOW + 13 * MINUTE
  await ($ as any).session.measure({ ...figures, changed: ['promptCache'] })
  const later = await words(ui)
  expect(later.includes('warm 40m cache')).toBe(true)
  expect(later.includes('9% context')).toBe(true)
  expect(seen.asked.at(-1)).toBe(undefined)

  seen.now = NOW + 54 * MINUTE
  await ($ as any).session.measure({ ...figures, changed: ['promptCache'] })
  expect((await words(ui)).includes('cold cache')).toBe(true)
  await ui.unmount()
})

test('a missing figure is a dash, never a zero', async ($, on) => {
  engine(on, { usage: EMPTY })
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  const all = await words(ui)
  for (const text of ['– context', '– 5h', '– 7d', '– cache']) {
    expect(all.includes(text)).toBe(true)
  }
  await ui.unmount()
})

test('an expired cache is cold, and a window past its reset is a dash', async ($, on) => {
  engine(on, {
    usage: {
      ...USAGE,
      rateLimits: [{ kind: 'five_hour', percentUsed: 80, resetsAt: new Date(NOW - 1).toISOString() }],
      promptCache: { isWarm: false, ttl: '1h', expiresAt: NOW - 1 },
    },
  })
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  const all = await words(ui)
  expect(all.includes('cold cache')).toBe(true)
  expect(all.includes('– 5h')).toBe(true)
  await ui.unmount()
})

test('a narrow window drops the grey labels first', async ($, on) => {
  engine(on, {})
  const ui = await $.ui.mount({ ...BAND, props: { ...BAND.props, bodyColumns: 64 }, surface: 'desktop' })
  const all = await words(ui)
  expect(all.includes('9%')).toBe(true)
  expect(all.includes('9% context')).toBe(false)
  expect(all.includes('Master prompt')).toBe(true)
  await ui.unmount()
})

test('a very narrow window keeps the star and the numbers', async ($, on) => {
  const seen = engine(on, { draft: 'old' })
  const ui = await $.ui.mount({ ...BAND, props: { ...BAND.props, bodyColumns: 45 }, surface: 'desktop' })
  const all = await words(ui)
  expect(all.includes('9%')).toBe(true)
  expect(all.includes('Master prompt')).toBe(false)
  await ui.press({ key: 'master' })
  expect(seen.box).toBe('A clearer prompt')
  await ui.unmount()
})

test('the terminal gets plain text', async ($, on) => {
  engine(on, {})
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect((await words(ui))[0]).toBe('9% context · 5% 5h · 42% 7d · warm 53m cache')
  await ui.unmount()
})

test('drawing never calls the model', async ($, on) => {
  const seen = engine(on, { draft: 'fix it' })
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(seen.calls.length).toBe(0)
  await ui.unmount()
})

test('Master prompt rewrites, then the same button puts the old draft back', async ($, on) => {
  const seen = engine(on, { draft: 'fix login pls' })
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.press({ key: 'master' })
  expect(seen.box).toBe('A clearer prompt')
  expect(seen.calls.length).toBe(1)
  await ui.press({ key: 'master' })
  expect(seen.box).toBe('fix login pls')
  expect(seen.calls.length).toBe(1)
  await ui.unmount()
})

test('undo after editing the rewrite keeps the edited text one press away', async ($, on) => {
  const seen = engine(on, { draft: 'old' })
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.press({ key: 'master' })
  seen.box = 'edited by hand'
  await ui.press({ key: 'master' })
  expect(seen.box).toBe('old')
  await ui.press({ key: 'master' })
  expect(seen.box).toBe('edited by hand')
  await ui.unmount()
})

test('an empty box does nothing', async ($, on) => {
  const seen = engine(on, { draft: '  \n' })
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.press({ key: 'master' })
  expect(seen.calls.length).toBe(0)
  expect(seen.box).toBe('  \n')
  await ui.unmount()
})

test('text typed during the rewrite is left alone', async ($, on) => {
  const seen = engine(on, { draft: 'old', typed: 'old and more' })
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.press({ key: 'master' })
  expect(seen.box).toBe('old and more')
  expect(seen.toasts.length).toBe(1)
  await ui.unmount()
})

test('a failed or cut-off answer leaves the draft', async ($, on) => {
  const usage = { input_tokens: 1, output_tokens: 4096, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 }
  const seen = engine(on, { draft: 'old', reply: { isAnswered: true, text: 'half a pro', usage } })
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.press({ key: 'master' })
  expect(seen.box).toBe('old')
  await ui.unmount()
})

test('there is no Compact button', async ($, on) => {
  engine(on, {})
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect((await words(ui)).includes('Compact')).toBe(false)
  await ui.unmount()
})

test('Clawd is told what Claude is doing, and stays when the chat gets narrow', async ($, on) => {
  engine(on, {})
  const ui = await $.ui.mount({ ...BAND, props: { ...BAND.props, isWorking: true }, surface: 'desktop' })
  const clawd = await ui.find({ key: 'clawd' })
  expect(clawd?.props.props).toEqual({ isWorking: true, cache: 'warm', context: 9, finished: 0, scene: 'laptop' })
  await ui.unmount()

  const narrow = await $.ui.mount({ ...BAND, props: { ...BAND.props, bodyColumns: 72 }, surface: 'desktop' })
  expect((await narrow.findAll({ key: 'clawd' })).length).toBe(1)
  expect((await words(narrow)).includes('9% context')).toBe(false)
  await narrow.unmount()

  const tight = await $.ui.mount({ ...BAND, props: { ...BAND.props, bodyColumns: 45 }, surface: 'desktop' })
  expect((await tight.findAll({ key: 'clawd' })).length).toBe(1)
  await tight.unmount()
})

test('playing with Clawd sends nothing and leaves the draft alone', async ($, on) => {
  const seen = engine(on, { draft: 'my draft' })
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  for (const type of ['down', 'move', 'up'] as const) {
    await (ui as any).pointer({ key: 'clawd', type, x: type === 'down' ? 9 : 5, y: 1, button: 'left' })
  }
  await (ui as any).advance(3000)
  expect(seen.calls.length + seen.commands.length).toBe(0)
  expect(seen.box).toBe('my draft')
  await ui.unmount()
})

test('a folder or a prompt says which project it is', () => {
  const home = '/Users/someone/Documents'
  expect(sceneOfPath(`${home}/woodwork/app/main.ts`)).toBe('carpentry')
  expect(sceneOfPath(`cd ${home}/my\\ stuff/furniture && ls`)).toBe('carpentry')
  expect(sceneOfPath(`${home}/websites/bakery`)).toBe('website')
  expect(sceneOfPath(`${home}/dashboard/index.html`)).toBe('hologram')
  expect(sceneOfPath(`cd ${home}/dashboard && cp a ${home}/notes/b`)).toBe('book')
  expect(sceneOfPath(`node ${home}/print-shop/node_modules/.bin/tsc`)).toBe(null)
  expect(sceneOfPath(home)).toBe(null)
  expect(sceneOfPrompt('add a drawer to the furniture app')).toBe('carpentry')
  expect(sceneOfPrompt('copy it from the dashboard to the planner')).toBe(null)
  expect(sceneOfPrompt('fix the button')).toBe(null)
})

test('security work is recognised, a script that only mentions it is not', () => {
  expect(isSecurityWork('do a security review')).toBe(true)
  expect(isSecurityWork(namedBy({ tool: 'Bash', command: 'npm audit' }))).toBe(true)
  expect(isSecurityWork(namedBy({ tool: 'Bash', command: "cat > a.md <<'E'\nsecurity\nE" }))).toBe(false)
  expect(isSecurityWork('make the button blue')).toBe(false)
})

test('Clawd changes its work with the project, and guards for a security turn', async ($, on) => {
  engine(on, {})
  on('prompt.submit', (_: unknown, e: any) => ({ text: e.text }))
  on('tool.call', () => ({ result: 'ok' }))
  const ui = await $.ui.mount({ ...BAND, props: { ...BAND.props, isWorking: true }, surface: 'desktop' })
  const scene = async () => ((await ui.find({ key: 'clawd' }))?.props.props as any).scene

  await ($ as any).tool.call({ tool: 'Read', file_path: '/Users/someone/Documents/print-shop/README.md' })
  expect(await scene()).toBe('press')
  await ($ as any).prompt.submit({ text: 'check the security of the furniture app' })
  expect(await scene()).toBe('security')
  await ($ as any).prompt.submit({ text: 'and the login page too', turnId: 't1' })
  expect(await scene()).toBe('security')
  await ($ as any).prompt.submit({ text: 'thanks, go on' })
  expect(await scene()).toBe('carpentry')
  await ui.unmount()
})

test('the new-chat page gets the star outside the button, no cover and no Clawd', async ($, on) => {
  engine(on, {})
  const ui = await $.ui.mount({ ...BAND, requestId: 'above-prompt-draft', surface: 'desktop' })
  const button = JSON.stringify(await ui.find({ key: 'master' }))
  expect(button.includes('<svg')).toBe(false)
  expect((await ui.findAll({ type: 'Svg' })).length).toBe(5)
  expect((await ui.findAll({ type: 'Box' })).some((b: any) => b.props.backgroundColor === 'userMessageBackground')).toBe(false)
  expect(await ui.find({ key: 'clawd' })).toBe(undefined)
  await ui.unmount()
})

const PROJECT_LINE = (name: string) => `## Where you are\n\nProject: "${name}" (id: \`chan_01\`)\nTopic: "Project: \"print shop\""`

test('the name of the Project is read from its own line', () => {
  expect(projectNamed(PROJECT_LINE('security'))).toBe('security')
  expect(projectNamed('Tell me about the Project: "x"')).toBe(null)
})

test('in the security Project Clawd always guards, and the instructions pass unchanged', async ($, on) => {
  engine(on, {})
  const sections = [{ id: 'host', text: PROJECT_LINE('security'), scope: 'session' as const }]
  on('prompt.compose', () => ({ sections }))
  on('prompt.submit', (_: unknown, e: any) => ({ text: e.text }))
  on('tool.call', () => ({ result: 'ok' }))
  const ui = await $.ui.mount({ ...BAND, props: { ...BAND.props, isWorking: true }, surface: 'desktop' })
  const scene = async () => ((await ui.find({ key: 'clawd' }))?.props.props as any).scene

  const facts = { model: 'm', promptModel: 'm', surfaces: ['desktop'], tools: [], outputStyle: null, traits: [] }
  expect(JSON.stringify(await ($ as any).prompt.compose(facts))).toBe(JSON.stringify({ sections }))
  expect(await scene()).toBe('security')
  await ($ as any).prompt.submit({ text: 'make the button blue' })
  await ($ as any).tool.call({ tool: 'Read', file_path: '/Users/someone/Documents/print-shop/README.md' })
  expect(await scene()).toBe('security')
  await ui.unmount()
})

test('Clawd is still there after the chat is compacted', async ($, on) => {
  const usage: any = { ...USAGE }
  engine(on, { usage })
  on('session.start', (_: unknown, e: any) => ({ cwd: e.cwd }))
  on('session.measure', (_: unknown, e: any) => ({ changed: e.changed }))
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  // Compacting empties the context figure for a moment, and the session may announce itself again.
  usage.context = { window: 1_000_000 }
  await ($ as any).session.measure({ ...usage, changed: ['context'] })
  await ($ as any).session.start({ cwd: '/Users/someone', surface: 'desktop', isInteractive: true })
  expect((await ui.findAll({ key: 'clawd' })).length).toBe(1)
  expect((await words(ui)).includes('– context')).toBe(true)
  usage.context = { tokens: 30_000, window: 1_000_000, percent: 3, breakdown: { percentage: 8 } }
  await ($ as any).session.measure({ ...usage, changed: ['context'] })
  expect((await words(ui)).includes('8% context')).toBe(true)
  expect((await ui.findAll({ key: 'clawd' })).length).toBe(1)
  await ui.unmount()
})

const card = (fiveHour: number, weekly: number, resets = NOW + 60 * MINUTE) => ({
  plan: {
    status: 'ok',
    windows: [
      { label: '5-hour limit', percentUsed: fiveHour, resetsAt: new Date(resets).toISOString() },
      { label: 'Weekly · all models', percentUsed: weekly, resetsAt: new Date(NOW + 9000 * MINUTE).toISOString() },
      { label: 'Weekly · Opus', percentUsed: 99 },
    ],
  },
})

test('the limits are read off the usage card, and nothing else is taken for them', () => {
  expect(toLimits(JSON.stringify(card(75, 21))).map(l => [l.kind, l.percentUsed])).toEqual([['five_hour', 75], ['seven_day', 21]])
  expect(toLimits('{"plan":{"status":"unavailable","note":"try later"}}')).toEqual([])
  expect(toLimits('{"plan":{"status":"ok","windows":[{"label":"Weekly · Opus","percentUsed":99}]}}')).toEqual([])
})

test('a chat just opened shows the limits and the context before Claude has answered', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const seen = engine(on, { clock, usage: { ...EMPTY, context: { window: 200_000, breakdown: { percentage: 4 } } }, app: () => card(75, 21) })
  on('session.start', (_: unknown, e: any) => ({ cwd: e.cwd }))
  await ($ as any).session.start({ cwd: '/Users/someone', surface: 'desktop', isInteractive: true })
  await clock.advance(1000)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  const all = await words(ui)
  for (const text of ['4% context', '75% 5h', '21% 7d']) expect(all.includes(text)).toBe(true)
  expect(seen.calls.length).toBe(0)

  // It asks the app now and then, not at every tick.
  await clock.advance(4 * MINUTE)
  expect(seen.looks.length).toBe(1)
  await clock.advance(2 * MINUTE)
  expect(seen.looks.length).toBe(2)
  await ui.unmount()
})

test('an answer in the chat brings a newer reading, and without the app that one stands', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const seen = engine(on, { clock, usage: EMPTY })
  on('session.start', (_: unknown, e: any) => ({ cwd: e.cwd }))
  on('session.measure', (_: unknown, e: any) => ({ changed: e.changed }))
  await ($ as any).session.start({ cwd: '/Users/someone', surface: 'desktop', isInteractive: true })
  await clock.advance(20 * MINUTE)
  expect(seen.looks.length > 1 && seen.looks.length < 15).toBe(true)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect((await words(ui)).includes('– 5h')).toBe(true)
  await ($ as any).session.measure({ context: { window: 200_000 }, rateLimits: USAGE.rateLimits, changed: ['rateLimits'] })
  expect((await words(ui)).includes('5% 5h')).toBe(true)
  expect((await words(ui)).includes('42% 7d')).toBe(true)
  await ui.unmount()
})

test('Master prompt reads the end of the chat, clipped and without notices', async ($, on) => {
  const seen = engine(on, {
    draft: 'make it bigger',
    messages: [
      { role: 'user', text: 'add a badge <system-reminder>secret notice</system-reminder>', toolUses: [] },
      { role: 'assistant', text: '', toolUses: [{}] },
      { role: 'assistant', text: `Done.${'x'.repeat(5000)}`, toolUses: [] },
    ],
  })
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.press({ key: 'master' })
  const { prompt } = seen.calls[0]
  expect(prompt.includes('Writer: add a badge')).toBe(true)
  expect(prompt.includes('secret notice')).toBe(false)
  expect(prompt.length < 1200).toBe(true)
  expect(prompt.endsWith('<draft>\nmake it bigger\n</draft>')).toBe(true)
  await ui.unmount()
})

test('a rewrite that drops an attachment or a path is not used', async ($, on) => {
  const seen = engine(on, { draft: 'fix this [Image #1] in src/app.ts' })
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.press({ key: 'master' })
  expect(seen.box).toBe('fix this [Image #1] in src/app.ts')
  expect(seen.toasts[0]?.includes('[Image #1]')).toBe(true)
  await ui.unmount()
})

test('what a rewrite may not lose', () => {
  expect(findLost('/compact keep the plan', 'Please /compact and keep the plan')).toBe('/compact')
  expect(findLost('see ~/Documents/a/b.md', 'Look at the file.')).toBe('~/Documents/a/b.md')
  expect(findLost('see https://example.com/x, ok?', 'Read https://example.com/x first.')).toBe(null)
  expect(findLost('ask @docs/plan.md about it', 'Use @docs/plan.md for this.')).toBe(null)
  expect(findLost('dark and/or light, 24/7', 'Dark, light or both, always.')).toBe(null)
  expect(findLost('src/pages/kontakt.astro is ugly', 'The page is ugly.')).toBe('src/pages/kontakt.astro')
  expect(toRewrite('Here you go: no tags')).toBe(null)
  expect(toRequest('hi', [])).toBe('<draft>\nhi\n</draft>')
})

const at = (minutes: number) => new Date(NOW + minutes * MINUTE).toISOString()
const asked = (minutes: number, more = {}) => JSON.stringify({ type: 'user', timestamp: at(minutes), message: { role: 'user', content: 'hi' }, ...more })
const answered = (minutes: number, usage: object, more = {}) => JSON.stringify({ type: 'assistant', timestamp: at(minutes), message: { usage }, ...more })
const HOUR = { cache_creation: { ephemeral_1h_input_tokens: 900, ephemeral_5m_input_tokens: 0 }, cache_read_input_tokens: 5 }
const READ_ONLY = { cache_creation: { ephemeral_1h_input_tokens: 0, ephemeral_5m_input_tokens: 0 }, cache_read_input_tokens: 5000 }
const file = (...rows: string[]) => `${rows.join('\n')}\n`

test('a reopened chat still knows its cache time, from the last request on', () => {
  const minutes = (text: string) => {
    const found = toSavedCache(text)
    return found && Math.round((found.expiresAt! - NOW) / MINUTE)
  }
  expect(minutes(file(asked(-20), answered(-17, HOUR)))).toBe(40)
  // An answer that only read the cache: the one before says how long it lives.
  expect(minutes(file(asked(-30), answered(-29, HOUR), asked(-10), answered(-9, READ_ONLY)))).toBe(50)
  // A subagent has a cache of its own, and rows after the answer do not matter.
  expect(minutes(file(asked(-20), answered(-19, HOUR), asked(-2, { isSidechain: true }), answered(-1, HOUR, { isSidechain: true }), '{"type":"custom-title"}'))).toBe(40)
  expect(minutes(file(asked(-20), answered(-19, { cache_creation: { ephemeral_5m_input_tokens: 9 } })))).toBe(-15)
  expect(minutes(`cut off"}\n${file(answered(-19, HOUR))}`)).toBe(41)
  expect(minutes(file(asked(-20), answered(-19, HOUR), '{"type":"system","subtype":"compact_boundary"}'))).toBe(null)
  expect(minutes(file(asked(-1)))).toBe(null)
  expect(minutes('')).toBe(null)
})

test('opening an older chat shows its cache, warm or cold, and Claude Code takes over from there', async ($, on) => {
  const usage: any = { ...EMPTY }
  const seen = engine(on, { usage, file: file('x'.repeat(900_000), asked(-20), answered(-19, HOUR)) })
  on('session.start', (_: unknown, e: any) => ({ cwd: e.cwd }))
  on('session.measure', (_: unknown, e: any) => ({ changed: e.changed }))
  on('clock.every', () => ({ value: undefined }))
  on('clock.after', () => ({ value: undefined }))
  await ($ as any).session.start({ cwd: '/Users/someone', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect((await words(ui)).includes('warm 40m cache')).toBe(true)
  expect(seen.reads.length).toBe(1)
  expect(seen.reads[0].length <= 512 * 1024).toBe(true)

  seen.now = NOW + 41 * MINUTE
  await ($ as any).session.measure({ ...usage, changed: ['cost'] })
  expect((await words(ui)).includes('cold cache')).toBe(true)

  usage.promptCache = { isWarm: true, ttl: '1h', expiresAt: seen.now + 60 * MINUTE }
  await ($ as any).session.measure({ ...usage, changed: ['promptCache'] })
  expect((await words(ui)).includes('warm 60m cache')).toBe(true)
  expect(seen.calls.length).toBe(0)
  await ui.unmount()
})
