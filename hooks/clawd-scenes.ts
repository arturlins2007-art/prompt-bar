import type { SceneName } from '../types'

/**
 * What Clawd does while Claude works, one scene for each kind of project. A scene is a loop: `pose` moves the
 * mascot, `draw` puts its things around it. The laptop is the odd one out: it is carried, so `clawd.tsx` has it.
 * Lengths are px: across from the mascot's middle, up from the floor. Times are ms from the start of the loop.
 */
export type Put = (left: number, bottom: number, width: number, height: number, color: string) => void
type Moves = Partial<Record<'armL' | 'armR' | 'turn' | 'gaze' | 'stretch' | 'sway', number>>
/** Where its hands are, so that a tool stays in them. */
export type Hands = { left: number; right: number }
export type Scene = {
  loop: number
  /** A moment that reads well as a still picture. */
  still: number
  pose: (t: number) => Moves
  draw: (t: number, put: Put, hands: Hands) => void
}

const WHITE = '#fffffb'
const GREY = '#aeaca9'
const DARK = '#565553'
const BLUE = '#a9c8f5'
const ORANGE = '#ff9a6c'
const PAGE = '#191919'
const WOOD = '#d8b98a'
const OAK = '#94714d'

const clamp = (v: number) => Math.min(1, Math.max(0, v))
/** How far `t` is from one moment to another, 0 to 1. */
const span = (t: number, from: number, to: number) => clamp((t - from) / (to - from))
/** The same, starting and stopping softly. */
const glide = (t: number, from: number, to: number) => {
  const s = span(t, from, to)

  return s * s * (3 - 2 * s)
}
const mix = (a: number, b: number, share: number) => a + (b - a) * share
/** Up and down again, 0 to 1 to 0. */
const arch = (share: number) => 4 * share * (1 - share)
const isIn = (t: number, from: number, to: number) => t >= from && t < to

// ---- Carpentry: planes a board, sets a post in it and drives the joint home with a mallet.

const STROKE = 1100
const PLANED = 3 * STROKE
const TAPS = [4300, 4900, 5500]
const TAP = 600
const JOINED = 6100
const BENCH = 8

/** How far a mallet is raised in a tap: slowly up, fast down. */
function malletLift(t: number): number {
  const tap = TAPS.find(at => isIn(t, at, at + TAP))
  if (tap === undefined) return 0

  return 9 * (glide(t, tap, tap + 330) - span(t, tap + 330, tap + 410) ** 2)
}
const planed = (t: number) => {
  const p = t % STROKE

  return t < PLANED ? glide(p, 80, 560) - glide(p, 600, 1080) : 0
}

const carpentry: Scene = {
  loop: 7400,
  still: 400,
  pose: t => {
    if (t < PLANED) return { sway: 1.5 - 3.5 * planed(t), gaze: 1.5, turn: 1.5 - 3.5 * planed(t), armL: -2, armR: -2 }
    if (t < TAPS[0]!) return { armL: mix(10, 5, glide(t, 3600, 4200)), gaze: -1, turn: -3 }
    if (t < JOINED) return { armL: 6 + malletLift(t), turn: -3, stretch: -malletLift(t) / 9 + 0.5 }

    return { stretch: 1, turn: t < 6700 ? -3 : 0, armR: 2 }
  },
  draw: (t, put) => {
    // The finished frame sinks behind the bench and the next board comes up.
    const sunk = t < 6900 ? 18 * glide(t, 6500, 6900) : 4 * (1 - glide(t, 6950, 7300))
    const above: Put = (left, bottom, width, height, color) => {
      const from = Math.max(BENCH, bottom - sunk)
      put(left, from, width, bottom - sunk + height - from, color)
    }
    above(-22, BENCH, 40, 2, WOOD)
    if (isIn(t, 3400, 6900)) {
      const driven = TAPS.filter(at => t > at + 400).length
      const bottom = mix(26, BENCH + 2 + 2 - (2 * driven) / TAPS.length, glide(t, 3500, 4200))
      above(-20, bottom - 2, 2, 2, OAK)
      above(-21, bottom, 4, 10, WOOD)
      if (t > TAPS[0]! - 150 && t < JOINED) {
        const head = bottom + 10 + malletLift(t)
        put(-17, head + 1, 5, 2, WOOD)
        put(-24, head, 8, 4, OAK)
      }
    }
    put(-24, BENCH - 2, 48, 2, OAK)
    put(-20, 0, 3, BENCH - 2, OAK)
    put(17, 0, 3, BENCH - 2, OAK)
    put(-17, 2, 34, 1, OAK)

    if (t < PLANED + 250) {
      const x = 5 - 19 * planed(t)
      const lift = 10 * glide(t, PLANED, PLANED + 250)
      put(x, BENCH + 2 + lift, 11, 3, GREY)
      put(x + 1, BENCH + 5 + lift, 2, 2, DARK)
      put(x + 7, BENCH + 5 + lift, 3, 2, DARK)
    }
    // Two curls of wood come off with each stroke.
    for (const [start, side] of [[230, 1], [400, 0.6]] as const) {
      const age = span(t % STROKE, start, start + 620)
      if (t < PLANED && age > 0 && age < 1) put(2 - 20 * side - 8 * age, BENCH + 4 + 9 * arch(Math.min(1, age * 1.1)) - 8 * age ** 3, 2, 2, WOOD)
    }
  },
}

// ---- Security: keeps watch behind a shield, shuts the padlock and rattles it to be sure.

const SHUT = 2300
const SPRUNG = 6300
const security: Scene = {
  loop: 7000,
  still: 3900,
  pose: t => {
    if (t < 900) return { turn: 3.5, armR: 3 }
    if (t < 1700) return { turn: -3.5, armR: 3, armL: 10 * glide(t, 1200, 1700) }
    if (t < SHUT) return { turn: -3.5, armL: 10, stretch: 1, armR: 1 }
    if (t < 2700) return { turn: -3.5, armL: 4, stretch: -2.5, armR: 1 }
    if (t < 3500) return { turn: -3.5, armL: Math.floor(t / 200) % 2 ? 6 : 3, sway: Math.floor(t / 200) % 2 ? 1 : -1 }
    if (t < 4700) return { turn: 0, gaze: t % 600 < 300 ? 0 : 1, armR: 4 }

    return { turn: t < 5500 ? 3.5 : -3.5, armR: 3 }
  },
  draw: (t, put, hands) => {
    const isShut = isIn(t, SHUT + 60, SPRUNG)
    const open = t < SHUT ? 5 : t < SPRUNG ? 5 * (1 - span(t, SHUT, SHUT + 60)) : 5 * glide(t, SPRUNG, SPRUNG + 160)
    const rattle = isIn(t, 2700, 3500) ? (Math.floor(t / 100) % 2 ? 0.5 : -0.5) : 0
    const x = -36 + rattle
    put(x + 2, 10 + open, 2, 6, GREY)
    put(x + 12, 10 + open, 2, 6, GREY)
    put(x + 2, 16 + open, 12, 2, GREY)
    if (open > 0) put(x + 2, 10, 2, open, GREY)
    put(x, 0, 16, 11, isShut ? BLUE : ORANGE)
    put(x + 7, 5, 2, 2, PAGE)
    put(x + 7.5, 3, 1, 2, PAGE)
    // A click travels outwards.
    const click = span(t, SHUT + 60, SHUT + 560)
    if (click > 0 && click < 1) for (const [dx, dy] of [[-1, 0.4], [-0.7, 1], [0.7, 1]] as const) put(x + 7 + dx * (9 + 5 * click), 10 + dy * (8 + 5 * click), 2, 2, BLUE)

    const y = hands.right - 9
    put(11, y + 6, 14, 9, BLUE)
    put(12, y + 4, 12, 2, BLUE)
    put(14, y + 2, 8, 2, BLUE)
    put(16, y, 4, 2, BLUE)
    put(14, y + 7, 2, 2, WHITE)
    put(16, y + 5, 2, 2, WHITE)
    put(18, y + 7, 2, 2, WHITE)
    put(20, y + 9, 2, 2, WHITE)
  },
}

// ---- Press: pulls the press down on a sheet, and the ink never lands quite straight.

const press: Scene = {
  loop: 4800,
  still: 3000,
  pose: t => {
    if (t < 1100) return { turn: -3, armL: 9 * glide(t, 300, 900), stretch: glide(t, 300, 900) }
    if (t < 1900) return { turn: -3, armL: -2, stretch: -3, gaze: 1 }
    if (t < 2500) return { turn: -3, armL: 6 }
    if (t < 3600) return { turn: -3, armL: 8, gaze: -1 }

    return t < 4200 ? { turn: 0, stretch: -1.5 } : { turn: -2 }
  },
  draw: (t, put) => {
    const down = glide(t, 1100, 1250) - glide(t, 1800, 2200)
    const shown = glide(t, 2200, 2700)
    const gone = glide(t, 3800, 4200)
    const isPrinted = t > 1300
    const sheet = 8 + 9 * shown
    if (gone < 1) {
      // Done, it slides up behind the beam.
      const y = 6 + shown + 22 * gone
      put(-37, y, 14, Math.min(28 - y, mix(2, sheet - 6, shown)), WHITE)
      if (isPrinted && shown > 0.5 && y < 19) {
        put(-35, y + 6, 6, 3, ORANGE)
        put(-34, y + 5, 6, 3, BLUE)
        put(-35, y + 2, 9, 1, GREY)
      }
    } else put(-37, 6 - 6 * (1 - glide(t, 4300, 4650)), 14, 2, WHITE)
    put(-42, 0, 24, 6, DARK)
    put(-42, 6, 2, 22, DARK)
    put(-20, 6, 2, 22, DARK)
    put(-42, 28, 24, 3, DARK)
    const plate = 22 - 14 * down
    put(-31, plate + 4, 2, 24 - plate, GREY)
    put(-38, plate, 16, 4, GREY)
    // The lever it pulls.
    put(-18, plate + 1, 4, 2, ORANGE)
  },
}

// ---- Sword: practice against a post.

const SLASHES = [900, 2300, 2900]
const SLASH = 260
/** Blade pixels from the hand outwards, for a sword held up, slanted and level. */
const BLADE = {
  up: [[0, 4], [0, 6], [0, 8], [0, 10], [0, 12]],
  slant: [[-3, 3], [-5, 5], [-7, 7], [-9, 9], [-11, 11], [-13, 13]],
  level: [[-5, 0], [-7, 0], [-9, 0], [-11, 0], [-13, 0], [-15, 0]],
} as const
const sword: Scene = {
  loop: 4600,
  still: 600,
  pose: t => {
    const at = SLASHES.find(start => isIn(t, start - 260, start + SLASH + 160))
    if (at === undefined) return t > 3500 ? { armL: 9, turn: 0, stretch: 1 } : { armL: 4, turn: -3 }

    return t < at ? { armL: 9, stretch: 1, turn: -3, sway: 1.5 } : { armL: 0, stretch: -2, turn: -3.5, sway: -2 }
  },
  draw: (t, put, hands) => {
    const hit = SLASHES.map(at => t - at - 90).find(age => age >= 0 && age < 520)
    const shake = hit === undefined ? 0 : 2 * Math.cos(hit / 45) * (1 - hit / 520)
    put(-36, 0, 10, 2, OAK)
    put(-33, 2, 4, 6, OAK)
    put(-34 - shake / 2, 8, 6, 9, WOOD)
    put(-39 - shake, 13, 16, 2, OAK)
    put(-34 - shake, 18, 6, 5, WOOD)
    if (hit !== undefined && hit < 300) for (const [dx, dy] of [[-1, 1], [-1.4, 0.3], [-0.5, 1.5]] as const) put(-33 + dx * (4 + hit / 30), 14 + dy * (3 + hit / 40) - (hit / 110) ** 2, 1.5, 1.5, WOOD)

    const at = SLASHES.find(start => isIn(t, start, start + SLASH + 160))
    const held = at === undefined ? 'up' : t < at + 60 ? 'slant' : 'level'
    const x = -15
    const y = hands.left
    for (const [dx, dy] of BLADE[held]) put(x + dx, y + dy, 2, 2, dy > 11 || dx < -12 ? WHITE : BLUE)
    if (held === 'up') put(x - 2, y + 2, 6, 2, ORANGE)
    else if (held === 'slant') { put(x - 4, y + 1, 2, 2, ORANGE); put(x, y + 5, 2, 2, ORANGE) }
    else put(x - 3, y - 2, 2, 6, ORANGE)
    // The trail of the blade fades from its tail.
    const trail = at === undefined ? 1 : span(t, at + 60, at + SLASH)
    for (const [i, [dx, dy]] of ([[-3, 17], [-8, 15], [-12, 11], [-15, 6]] as const).entries()) if (held === 'level' && i / 4 >= trail) put(x + dx, y + dy, 2, 2, GREY)
  },
}

// ---- Website: puts a page together, block by block.

/** Each block of the page: when it is placed, and where. */
const BLOCKS = [
  { at: 500, x: -39, y: 20, w: 18, h: 3, color: BLUE },
  { at: 1400, x: -39, y: 11, w: 8, h: 7, color: ORANGE },
  { at: 2300, x: -29, y: 16, w: 8, h: 2, color: GREY },
  { at: 2900, x: -29, y: 13, w: 8, h: 2, color: GREY },
  { at: 3700, x: -39, y: 7, w: 18, h: 2, color: DARK },
]
const PLACING = 520
const LIVE = 4600
const website: Scene = {
  loop: 6200,
  still: 4500,
  pose: t => {
    const block = BLOCKS.find(({ at }) => isIn(t, at - 260, at + PLACING))
    if (block) return { armL: t < block.at ? -3 : mix(-3, block.y - 10, glide(t, block.at, block.at + PLACING)), turn: -3, stretch: t < block.at ? -2 : 0.5, gaze: t < block.at ? 1.5 : -0.5 }

    return isIn(t, LIVE, 5500) ? { turn: 0, armL: 8, armR: 8, stretch: 1 } : { turn: -3 }
  },
  draw: (t, put) => {
    const cleared = glide(t, 5600, 6000)
    const isLive = isIn(t, LIVE, 5500)
    put(-43, 4, 26, 24, isLive ? WHITE : GREY)
    put(-42, 5, 24, 19, PAGE)
    for (const [i, color] of [ORANGE, WHITE, BLUE].entries()) put(-41 + 3 * i, 25, 2, 2, isLive && color === WHITE ? GREY : color)
    put(-33, 0, 6, 4, DARK)
    put(-36, 0, 12, 1, DARK)
    for (const { at, x, y, w, h, color } of BLOCKS) {
      if (t < at || cleared === 1) continue
      const way = glide(t, at, at + PLACING)
      const size = mix(0.4, 1, way) * (1 - cleared)
      put(mix(-18, x, way), mix(7, y, way), w * size, h * Math.min(1, size + 0.3), color)
    }
  },
}

// ---- Checklist: ticks off the day, then turns the page.

const ROWS = [600, 1700, 2800, 3900]
const DONE = 5000
const checklist: Scene = {
  loop: 6200,
  still: 3600,
  pose: t => {
    const row = ROWS.findIndex(at => isIn(t, at - 350, at + 500))
    if (row >= 0) return { armL: 9 - 4.5 * row, turn: -3, gaze: row - 1.5, sway: isIn(t, ROWS[row]!, ROWS[row]! + 250) ? -1 : 0 }

    return isIn(t, DONE, 5700) ? { armL: 10, turn: -3, stretch: 1, gaze: -1 } : { armL: 2, turn: -2 }
  },
  draw: (t, put, hands) => {
    const turned = glide(t, DONE + 100, DONE + 600)
    const isNew = t > DONE + 600
    const page = (bottom: number, isTicked: boolean) => {
      const top = 26
      const sheet: Put = (left, y, w, h, color) => {
        const from = Math.max(bottom, y)
        put(left, from, w, y + h - from, color)
      }
      sheet(-41, 1, 22, top - 1, WHITE)
      for (const [row, at] of ROWS.entries()) {
        const y = 17 - 5 * row
        sheet(-39, y, 3, 3, isTicked && t > at + 120 ? ORANGE : GREY)
        sheet(-34, y + 1, row % 2 ? 9 : 12, 1, isTicked && t > at + 120 ? GREY : DARK)
      }
    }
    page(1, false)
    if (!isNew) page(1 + 25 * turned, true)
    put(-41, 23, 22, 5, ORANGE)
    put(-37, 26, 2, 4, GREY)
    put(-25, 26, 2, 4, GREY)
    // The pencil in its hand.
    put(-20, hands.left, 5, 2, BLUE)
    put(-22, hands.left, 2, 2, WOOD)
  },
}

// ---- Hologram: steers a reactor of light.

const CORE = { x: -30, y: 20 }
const DIM = '#4a5d78'
/** The reactor's ring, pixel by pixel around its middle. */
const RING = [[0, 10], [4, 9], [7, 7], [9, 4], [10, 0], [9, -4], [7, -7], [4, -9], [0, -10], [-4, -9], [-7, -7], [-9, -4], [-10, 0], [-9, 4], [-7, 7], [-4, 9]] as const
const TURN = 3200
const hologram: Scene = {
  loop: 2 * TURN,
  still: 1200,
  pose: t => ({
    armL: 6 + 4 * Math.sin((2 * Math.PI * t) / TURN),
    turn: -3,
    gaze: -Math.sin((2 * Math.PI * t) / TURN),
    armR: isIn(t, TURN, TURN + 900) ? 6 : 0,
  }),
  draw: (t, put) => {
    put(-38, 0, 16, 2, DARK)
    put(-35, 2, 10, 2, GREY)
    const beat = arch((t % (TURN / 2)) / (TURN / 2))
    put(CORE.x - 1, 4, 2, 5, DIM)
    // The light runs round the ring with a tail behind it, and a second one opposite.
    const lit = (t / TURN) * RING.length
    RING.forEach(([dx, dy], i) => {
      const behind = (((lit - i) % 8) + 8) % 8
      put(CORE.x + dx - 1.5, CORE.y + dy - 1.5, 3, 3, behind < 1 ? WHITE : behind < 3 ? BLUE : DIM)
    })
    const size = 5 + 3 * beat
    put(CORE.x - size / 2, CORE.y - size / 2, size, size, BLUE)
    put(CORE.x - 1.5, CORE.y - 1.5, 3, 3, WHITE)
  },
}

// ---- Book: writes a note, line by line, and turns the page.

const LINES = [300, 1300, 2300]
const WRITING = 900
const book: Scene = {
  loop: 5000,
  still: 2000,
  pose: t => {
    const line = LINES.find(at => isIn(t, at, at + WRITING))
    if (line !== undefined) return { gaze: 2, turn: mix(0.5, 3, span(t, line, line + WRITING)), armR: -1 + (Math.floor(t / 120) % 2) }

    return isIn(t, 3500, 4300) ? { gaze: 1.5, turn: mix(3, -3, glide(t, 3500, 4200)), armR: 1, armL: -2 } : { gaze: -1, turn: 1 }
  },
  draw: (t, put) => {
    const turning = glide(t, 3500, 4200)
    put(-17, 0, 34, 2, OAK)
    put(-15, 2, 14, 7, WHITE)
    put(1, 2, 14, 7, WHITE)
    put(-1, 2, 2, 6, GREY)
    for (const y of [7, 5, 3]) put(-13, y, y === 3 ? 6 : 10, 1, GREY)
    LINES.forEach((at, i) => {
      if (turning < 0.5) put(3, 7 - 2 * i, (i === 2 ? 7 : 10) * span(t, at, at + WRITING), 1, DARK)
    })
    if (turning > 0 && turning < 1) {
      const width = 14 * Math.cos(Math.PI * turning)
      put(Math.min(0, width), 2 + 2 * arch(turning), Math.abs(width) + 1, 7 + 2 * arch(turning), GREY)
    }
    // The quill runs along the line it writes.
    const line = LINES.findIndex(at => isIn(t, at - 100, at + WRITING + 100))
    const start = LINES[line]
    const x = start === undefined ? 15 : 3 + 10 * span(t, start, start + WRITING)
    const y = start === undefined ? 9 : 7 - 2 * line + (Math.floor(t / 120) % 2) / 2
    put(x, y, 1, 2, DARK)
    put(x + 1, y + 2, 2, 3, BLUE)
    put(x + 2, y + 5, 2, 4, BLUE)
    put(x + 4, y + 8, 1, 3, WHITE)
  },
}

// ---- Mail: tosses letters into two boxes.

const TOSSES = [{ at: 700, side: -1 }, { at: 2100, side: 1 }] as const
const TOSS = 700
const mail: Scene = {
  loop: 3000,
  still: 1000,
  pose: t => {
    const toss = TOSSES.find(({ at }) => isIn(t, at - 350, at + TOSS))
    if (!toss) return { gaze: 1.5 }
    const arm = toss.side < 0 ? 'armL' : 'armR'

    return t < toss.at ? { [arm]: -3, stretch: -2.5, gaze: 1.5 } : { [arm]: 10, stretch: 1, turn: 3.5 * toss.side, gaze: -1 }
  },
  draw: (t, put) => {
    const letter = (x: number, y: number, seal: string) => {
      put(x - 5, y, 10, 7, WHITE)
      put(x - 5, y + 5, 2, 1, GREY)
      put(x - 3, y + 4, 2, 1, GREY)
      put(x + 1, y + 4, 2, 1, GREY)
      put(x + 3, y + 5, 2, 1, GREY)
      put(x - 1, y + 2, 2, 2, seal)
    }
    for (const { at, side } of TOSSES) {
      const seal = side < 0 ? BLUE : ORANGE
      const way = span(t, at, at + TOSS)
      if (way > 0 && way < 1) letter(31 * side * way, mix(5, 4, way) + 21 * arch(way) * (1 - 0.15 * way), seal)
      const isLanded = isIn(t, at + TOSS, at + TOSS + 160)
      put(31 * side - 8, 0, 16, isLanded ? 9 : 10, DARK)
      put(31 * side - 8, isLanded ? 8 : 9, 16, 2, seal)
      put(31 * side - 3, 4, 6, 2, GREY)
    }
    // What is still to sort lies in front of it.
    put(-9, 0, 18, 2, GREY)
    put(-8, 2, 17, 2, WHITE)
    put(-9, 4, 17, 1, GREY)
    if (!TOSSES.some(({ at }) => isIn(t, at, at + 500))) put(-8, 5, 16, 2, WHITE)
  },
}

export const SCENES: Record<Exclude<SceneName, 'laptop'>, Scene> = { carpentry, security, press, sword, website, checklist, hologram, book, mail }
