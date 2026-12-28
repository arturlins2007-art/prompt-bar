import type { ClientPointerEvent, ClientSurface } from 'claude-code'
import type { ClawdProps as Props } from '../types'
import { BALL, kickOff, rollBall, tickGame, type Ball, type Game } from './clawd-ball'
import { SCENES, type Hands, type Put } from './clawd-scenes'
import { drag, drawToy, grab, GROUND, isAtRest, letGo, LIFT_AFTER, pickUp, TICK_MS, tickToy, type Point, type Rect, type Toy } from './clawd-toy'

/**
 * Clawd, at the end of the bar. It works while Claude works, at a laptop or at something that fits the project
 * (`clawd-scenes.ts`), cheers when a turn is finished, dozes
 * while the prompt cache is cold and sweats a little when the context is nearly full. A click gets a trick,
 * stroking a heart, and it can be picked up and thrown (`clawd-toy.ts`). Left alone, it plays football
 * across the whole strip (`clawd-ball.ts`).
 *
 * How it moves: every body part is a spring (`Pose`). Acts and habits only ever set where the springs
 * should go, so any move can be cut short by any other and carries on from where the body is.
 */
type Mode = 'rest' | 'work' | 'sleep'

// ---- The strip, in px. Across counts from its right edge, so a bar that grows on the left never moves the mascot.
const CELL_WIDTH = 8.390625
const CELL_HEIGHT = 20
const FLOOR = GROUND
/** Room it needs on each side of its middle: to stand, and to work, cheer or sleep. */
const STANDING_ROOM = 16
const ELBOW_ROOM = 42
/** A press this near to its middle is for the mascot. */
const REACH = 22

// ---- The mascot's own measures, in px (its pixel is 2px).
const PIXEL = 2
/** Limbs reach this far into the body, so no hairline shows between them. */
const SEAM = 0.5
const BODY_HEIGHT = 16
const BODY_HALF = 12
const LEG = 4
const LEG_OFFSETS = [-9, -5, 5, 9]
const ARM = 4
const ARM_TOP = 8
const ARM_UP = 10
const EYE = 4
const EYE_BOTTOM = 8
const EYE_ANGLE = Math.asin(7 / BODY_HALF)
const LOOK = 3.5
const FULL_TURN = 2 * Math.PI * BODY_HALF

const BODY = 'clawd_body'
const PAGE = 'userMessageBackground'
const HEX = { body: '#d97757', page: '#191919', blue: '#a9c8f5', orange: '#ff9a6c', white: '#fffffb', grey: '#aeaca9', dark: '#565553' }
const SPARK_COLORS = [HEX.orange, HEX.white, HEX.blue]

// ---- Time, in ms.
const FRAME_MS = TICK_MS
const DRIFT_MS = 100
const REST_MS = 400
const STEP_S = 1 / 120
const BLINK_MS = 90
const TAP_MS = 300
const READ_MS = 5200
const BREATH_MS = 6400
const Z_EVERY_MS = 4 * BREATH_MS
const Z_MS = 2600
const Z_STEPS = 16
const Z_LIGHT = 0.75
const SWEAT_MS = 45000
const SWEAT_FALL_MS = 1400
const SPARK_MS = 620
const INTEREST_MS = 3000
const STROLL_AFTER_MS = 1100
const PURR_MS = 900
const HEART_MS = 1000
const HEART_EVERY_MS = 2600
const STROKES_FORGOTTEN_MS = 700
const LEFTOVER_MS = 420
/** Quiet time before a game of football: the first one, and between two. */
const FIRST_GAME_MS = 6000
const NEXT_GAME_MS = [18000, 36000] as const
const STRAY_MS = 800
/** A scene is drawn at this pace, and stays out at least this long before another takes its place. */
const SCENE_FRAME_MS = 80
const SCENE_STAYS_MS = 3000

const GRAVITY = 640
const SPARK_FALL = 100
const LANDING = 0.55
/** How hard a click, and a grip on the laptop, push the body down, in px/s. */
const POKE = 60
const TUG = 22
const MAX_STRETCH = 6
/** How much each side gives way when the body stretches. */
const GIVE = 0.4
const FULL_CONTEXT = 85

// ---- Walking, in px and px/s.
const WALK = { speed: 46, slowsOver: 3, eagerness: 10, stride: 13, stepUp: 1.5, stepOut: 1.2, bob: 0.6, run: 92, arrived: 0.5, stopped: 4 }
/** How far the leg that kicks the ball goes. */
const KICK = { up: 1.5, out: 3 }
/** It does not walk to a pointer nearer than this. */
const STROLL_FROM = 26

// ---- Stroking: how far the pointer moves one way to count, and how many turns make it smile and give a heart.
const STROKE = { shortest: 6, longest: 12, push: 1.6, forSmile: 2, forHeart: 4 }
const HEART = ['.x.x.', 'xxxxx', 'xxxxx', '.xxx.', '..x..']
const HEART_RISE = 9
/** Eyes that look 1px aside, as part of a turn around the body. */
const TURN_PER_PX = 1.23

// ---- Springs: how fast each part answers (rad/s) and how much it swings (1 = not at all).
type Spring = { at: number; speed: number; to: number }
type Feel = { pull: number; damping: number }
const FEEL = {
  /** Body height above its normal 16px; the width gives way, so the volume stays. */
  stretch: { pull: 24, damping: 0.42 },
  /** How far the legs are folded away: 4 is sitting on the floor. */
  sit: { pull: 13, damping: 0.9 },
  /** The body leans over its feet, to the right (+) or left (-). */
  sway: { pull: 24, damping: 0.55 },
  /** Eye travel around the body: a full turn is FULL_TURN. */
  turn: { pull: 13, damping: 0.95 },
  /** Eyes down (+) or up (-). */
  gaze: { pull: 18, damping: 0.9 },
  /** Height of each open eye: 4 is wide open, 0 is shut. */
  lidL: { pull: 60, damping: 1 },
  lidR: { pull: 60, damping: 1 },
  /** Bends shut eyes into a smile. */
  joy: { pull: 26, damping: 0.9 },
  /** Arms above (+) or below (-) their resting height. */
  armL: { pull: 26, damping: 0.62 },
  armR: { pull: 26, damping: 0.62 },
  /** Roundness on each side when the context is nearly full. */
  puff: { pull: 7, damping: 0.8 },
  /** Light of the laptop's screen on the face, 0 to 1. */
  glow: { pull: 9, damping: 1 },
  /** Follows the height of a hop a moment late, for what the body drags along. */
  trail: { pull: 34, damping: 0.7 },
} as const satisfies Record<string, Feel>
const LAPTOP_FEEL: Feel = { pull: 14, damping: 1 }
const SET_FEEL: Feel = { pull: 11, damping: 0.8 }
/** A scene's things come up from below the floor, from this deep. */
const SET_HEIGHT = 36
type Channel = keyof typeof FEEL
type Pose = Record<Channel, number>
const CHANNELS = Object.keys(FEEL) as Channel[]
/** Below these a part counts as arrived: too little to see. */
const SETTLED = 0.1
const SETTLED_SPEED = 4
/** A new aim farther off than this starts a move. */
const STIR = 0.3

/** The laptop's way: behind the back, over the head, on the floor in front, open. */
const STORED = 0
const OVERHEAD = 1
const FLOORED = 2
const OPEN = 3
const LAPTOP = { baseHalf: 12, lidHalf: 10, base: 2, shut: 2, open: 8 }

const lids = (v: number) => ({ lidL: v, lidR: v })
const arms = (v: number) => ({ armL: v, armR: v })
const smile = { ...lids(0), joy: 2 }

const REST_POSE: Pose = { stretch: 0, sit: 0, sway: 0, turn: 0, gaze: 0, ...lids(EYE), joy: 0, ...arms(0), puff: 0, glow: 0, trail: 0 }
const DESK_POSE: Pose = { ...REST_POSE, gaze: 1, ...arms(-2) }
const SLEEP_POSE: Pose = { ...REST_POSE, sit: LEG, stretch: -2, ...lids(0), ...arms(-ARM_TOP) }
const PRESSED: Partial<Pose> = { stretch: -5, ...lids(2), ...arms(-2) }

// ---- Acts: short scripts of beats. A part that a beat leaves out goes to its place in the current pose.
type Beat = { ms: number; pose?: Partial<Pose>; jump?: number; spin?: boolean; sparks?: number }
type ActName = 'hop' | 'wave' | 'dance' | 'cheer' | 'nod' | 'peek' | 'wake' | 'drowse' | 'fetch' | 'glance' | 'shrug' | 'phew' | 'smile'
const waveUp = (ms: number): Beat => ({ ms, pose: { stretch: 1, armR: ARM_UP, ...smile } })
const waveDown = (ms: number): Beat => ({ ms, pose: { armR: 4, ...smile } })
const sideStep = (side: -1 | 1): Beat => ({
  ms: 210, jump: 2, pose: { sway: 2 * side, armL: side < 0 ? ARM_UP : -2, armR: side > 0 ? ARM_UP : -2, ...smile },
})
const ACTS: Record<ActName, Beat[]> = {
  hop: [
    { ms: 60, pose: PRESSED },
    { ms: 330, jump: 10, pose: { stretch: 1, ...arms(ARM_UP), ...smile } },
    { ms: 420, pose: smile },
  ],
  wave: [
    { ms: 60, pose: PRESSED },
    { ms: 230, pose: { stretch: 1, armR: ARM_UP } },
    waveDown(150), waveUp(150), waveDown(150), waveUp(260), { ms: 300, pose: smile },
  ],
  dance: [
    { ms: 60, pose: PRESSED },
    sideStep(1), sideStep(-1), sideStep(1), sideStep(-1),
    { ms: 110, pose: { stretch: -5, ...arms(-2) } },
    { ms: 400, jump: 10, spin: true, pose: { stretch: 1, ...arms(3) } },
    { ms: 520, pose: { ...arms(ARM_UP), ...smile } },
  ],
  cheer: [
    { ms: 150, pose: { stretch: -4, ...lids(2) } },
    { ms: 360, jump: 6, sparks: 8, pose: { stretch: 1, ...arms(ARM_UP), ...smile } },
    { ms: 300, jump: 3, pose: { ...arms(ARM_UP), ...smile } },
    { ms: 420, pose: { ...arms(ARM_UP), ...smile } },
  ],
  nod: [
    { ms: 280, pose: { stretch: 1, gaze: -1 } },
    { ms: 150, pose: { stretch: -2, gaze: 1, ...lids(2) } },
    { ms: 180, pose: { stretch: 1, gaze: -1 } },
    { ms: 150, pose: { stretch: -2, gaze: 1, ...lids(2) } },
    { ms: 420, pose: { gaze: -1 } },
  ],
  peek: [
    { ms: 1000, pose: { lidR: EYE, stretch: -1 } },
    { ms: 600, pose: { lidR: 2 } },
  ],
  wake: [
    { ms: 280, pose: { ...SLEEP_POSE, lidR: 3 } },
    { ms: 260, pose: { ...SLEEP_POSE, ...lids(3) } },
    { ms: 200, pose: { sit: 2, stretch: -5, ...lids(2), ...arms(-4) } },
    { ms: 720, pose: { stretch: 5, ...lids(0), ...arms(ARM_UP) } },
    { ms: 260, pose: { stretch: -1 } },
  ],
  drowse: [
    { ms: 800, pose: { stretch: -1, ...lids(2) } },
    { ms: 420, pose: { stretch: -3, gaze: 2, ...lids(1) } },
    { ms: 520, pose: { ...lids(3) } },
    { ms: 700, pose: { stretch: -1, ...lids(2) } },
    { ms: 500, pose: SLEEP_POSE },
  ],
  fetch: [{ ms: 210, pose: { stretch: -4, gaze: 2, ...arms(-3) } }],
  glance: [
    { ms: 800, pose: { turn: -LOOK } },
    { ms: 900, pose: { turn: LOOK } },
  ],
  shrug: [
    { ms: 160, pose: { stretch: -2 } },
    { ms: 320, pose: { stretch: 2, ...arms(4) } },
  ],
  phew: [
    { ms: 520, pose: { stretch: 2, ...lids(2), armR: 7 } },
    { ms: 700, pose: { stretch: -3, ...lids(0), armR: 5 } },
  ],
  smile: [{ ms: 1400, pose: smile }],
}
const CLICK_ACTS: ActName[] = ['hop', 'wave', 'dance']
const STILL_ACTS: ActName[] = ['smile', 'peek']
/** Eye travel while it reads a line on its screen, left to right, and thinks it over. */
const READING = [0, -3, -3, 0, 3, 3, 0, 0]

type Spark = { x: number; y: number; dx: number; dy: number; age: number; color: string }
type Buddy = {
  props: Props
  mode: Mode
  /** The strip's width, and where in it the mascot's middle is. */
  width: number
  x: number
  walk: { to: number | null; speed: number; stride: number }
  /** Set while it is held, thrown or falling: then the toy moves and nothing else does. */
  toy: Toy | null
  /** Where a press on it began, until it is let go or picked up. */
  grip: Point | null
  pose: Record<Channel, Spring>
  laptop: Spring
  /** What it has out, or will get out next: the laptop, or a set of things that rises from the floor, 0 to 1. */
  kit: Props['scene']
  set: Spring & { x: number; ms: number }
  /** Height of a hop and its speed, in px and px/s. */
  lift: number
  liftSpeed: number
  act: { name: ActName; beat: number; ms: number } | null
  isAsleep: boolean
  isPressed: boolean
  /** Every part is where it should be, for now. */
  isStill: boolean
  /** The window has the focus: someone may be looking. */
  isWatched: boolean
  /** The turn it last celebrated. */
  cheeredFor: number
  clicks: number
  pointer: { x: number; y: number; age: number } | null
  sparks: Spark[]
  heart: (Point & { age: number }) | null
  /** A laptop it was picked up from: it shuts and is gone. */
  leftover: { x: number; top: number; lid: number; age: number } | null
  /** Football, while nothing else is going on. */
  game: Game | null
  gameIn: number
  /** The ball of a game that was cut short: it rolls on and is gone. */
  stray: (Ball & { age: number }) | null
  strokes: { count: number; direction: number; travel: number; quietFor: number }
  /** Clocks, in ms. */
  blinkIn: number
  blinking: number
  gestureIn: number
  purring: number
  heartIn: number
  shift: { ms: number; taps: number }
  asleepFor: number
  z: number | null
  sweat: number
  seed: number
  pace: number
  stopTimer: () => void
}
type Local = { buddy: Buddy; picture: Rect[] }

const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v))
const mix = (a: number, b: number, t: number) => a + (b - a) * t
/** Half px steps: crisp on a Retina display, and equal frames need no redraw. */
const snap = (v: number) => Math.round(v * 2) / 2
/** The same, but equal on both sides of the middle. */
const snapOut = (v: number) => Math.sign(v) * snap(Math.abs(v))
const still = (at: number): Spring => ({ at, speed: 0, to: at })
const isNear = (s: Spring, place: number) => Math.abs(s.at - place) < SETTLED / 2

const COLOR_STEPS = 8
const blend = (from: string, to: string, t: number) => {
  const share = Math.round(clamp(t, 0, 1) * COLOR_STEPS) / COLOR_STEPS
  const part = (i: number) => Math.round(mix(parseInt(from.slice(i, i + 2), 16), parseInt(to.slice(i, i + 2), 16), share))
  return '#' + [1, 3, 5].map(i => part(i).toString(16).padStart(2, '0')).join('')
}

const random = (b: Buddy, low: number, high: number) => {
  b.seed = (b.seed * 16807) % 2147483647
  return mix(low, high, b.seed / 2147483647)
}

const modeOf = (p: Props): Mode => (p.isWorking ? 'work' : p.cache === 'cold' ? 'sleep' : 'rest')
const isFull = (b: Buddy) => (b.props.context ?? 0) >= FULL_CONTEXT
/** The nearest place with that much room on both sides; in a strip too narrow for it, the middle. */
const placeFor = (b: Buddy, x: number, room: number) =>
  Math.round(b.width < 2 * room ? -b.width / 2 : clamp(x, room - b.width, -room))
const isWalking = (b: Buddy) => b.walk.to !== null || b.walk.speed !== 0
const isCheerDue = (b: Buddy) => b.isWatched && b.props.finished > b.cheeredFor
const isCurious = (b: Buddy) => b.pointer !== null && b.pointer.age < INTEREST_MS
const isLaptopOpen = (b: Buddy) => b.laptop.at > OPEN - 0.2
const isTyping = (b: Buddy) => isLaptopOpen(b) && b.shift.ms < b.shift.taps * TAP_MS
const isAtSet = (b: Buddy) => b.set.to === 1 && b.set.at > 0.5
const isEmptyHanded = (b: Buddy) => b.laptop.to === STORED && b.set.to === 0
/** The scene's own time. It moves on in steps, so that its things are not redrawn more often than needed. */
const sceneTime = (b: Buddy) => Math.floor(b.set.ms / SCENE_FRAME_MS) * SCENE_FRAME_MS
const sceneOf = (b: Buddy) => (b.kit === 'laptop' ? undefined : SCENES[b.kit])
const isKitWanted = (b: Buddy) => b.mode === 'work' && (b.props.scene === b.kit || (b.kit !== 'laptop' && b.set.ms < SCENE_STAYS_MS))
const isAtDesk = (b: Buddy) => b.laptop.at > (OVERHEAD + FLOORED) / 2

function createBuddy(props: Props, width: number): Buddy {
  const pose = Object.fromEntries(CHANNELS.map(c => [c, still(REST_POSE[c])])) as Record<Channel, Spring>
  const buddy: Buddy = {
    props, mode: modeOf(props), width, x: -ELBOW_ROOM, walk: { to: null, speed: 0, stride: 0 }, toy: null, grip: null, pose, laptop: still(STORED), kit: props.scene, set: { ...still(0), x: -ELBOW_ROOM, ms: 0 }, lift: 0, liftSpeed: 0, act: null,
    isAsleep: false, isPressed: false, isStill: true, isWatched: true, cheeredFor: props.finished, clicks: 0,
    pointer: null, sparks: [], heart: null, leftover: null, game: null, gameIn: FIRST_GAME_MS, stray: null, strokes: { count: 0, direction: 0, travel: 0, quietFor: 0 },
    blinkIn: 2500, blinking: 0, gestureIn: 20000, purring: 0, heartIn: 0, shift: { ms: 0, taps: 6 },
    asleepFor: 0, z: null, sweat: 0, seed: 7, pace: 0, stopTimer: () => {},
  }
  settle(buddy)
  return buddy
}

// ---- Acting

function start(b: Buddy, name: ActName) {
  b.act = { name, beat: 0, ms: 0 }
  cue(b)
}

/** The one-off part of a beat: jumping, turning around, throwing sparks. */
function cue(b: Buddy) {
  const beat = currentBeat(b)
  if (beat?.jump) b.liftSpeed = Math.sqrt(2 * GRAVITY * Math.max(0, beat.jump - b.lift))
  if (beat?.spin) b.pose.turn.at -= FULL_TURN
  for (let i = 0; i < (beat?.sparks ?? 0); i++) {
    const side = i % 2 ? 1 : -1
    b.sparks.push({
      x: b.x + side * (BODY_HALF + ARM + random(b, 0, 5)), y: FLOOR - LEG - BODY_HEIGHT + random(b, -2, 7),
      dx: side * random(b, 6, 32), dy: random(b, -50, -6), age: random(b, -140, 0),
      color: SPARK_COLORS[(i >> 1) % SPARK_COLORS.length] ?? HEX.white,
    })
  }
}

const currentBeat = (b: Buddy) => (b.act ? ACTS[b.act.name][b.act.beat] : undefined)

function advanceAct(b: Buddy, ms: number) {
  if (!b.act) return
  b.act.ms += ms
  const beat = currentBeat(b)
  if (!beat || b.act.ms < beat.ms) return
  b.act.ms -= beat.ms
  b.act.beat++
  if (currentBeat(b)) return cue(b)
  if (b.act.name === 'fetch') {
    if (b.kit === 'laptop') b.laptop.to = OVERHEAD
    else Object.assign(b.set, { to: 1, x: b.x, ms: 0 })
  }
  if (b.act.name === 'drowse') b.isAsleep = true
  b.act = null
}

/** Compares what Claude is doing with what the body is doing, and starts the act that leads from one to the other. */
function direct(b: Buddy) {
  const mode = modeOf(b.props)
  if (mode !== b.mode) b.act = null
  b.mode = mode
  if (mode !== 'rest' || isCheerDue(b)) endGame(b)
  if (mode === 'sleep' || b.props.finished < b.cheeredFor) b.cheeredFor = b.props.finished
  if (b.act || b.isPressed) return
  if (!b.isAsleep && isEmptyHanded(b) && (mode !== 'rest' || isCheerDue(b))) {
    const place = placeFor(b, b.x, ELBOW_ROOM)
    b.walk.to = Math.abs(place - b.x) > 1 ? place : null
    if (b.walk.to !== null) return
  }
  if (b.isAsleep && mode !== 'sleep') {
    b.isAsleep = false
    start(b, 'wake')
  } else if (isCheerDue(b) && (isNear(b.laptop, STORED) || isNear(b.laptop, OVERHEAD)) && (isNear(b.set, 0) || isNear(b.set, 1))) {
    b.cheeredFor = b.props.finished
    start(b, 'cheer')
  } else if (!isEmptyHanded(b) || !isNear(b.laptop, STORED) || !isNear(b.set, 0)) return
  else if (mode === 'work') {
    b.kit = b.props.scene
    start(b, 'fetch')
  } else if (mode === 'sleep' && !b.isAsleep) start(b, 'drowse')
}

/** Something else comes first: the ball is left to roll away. */
function endGame(b: Buddy) {
  if (!b.game) return
  b.stray = { ...b.game.ball, age: 0 }
  b.game = null
  b.gameIn = random(b, ...NEXT_GAME_MS)
  b.walk.to = null
}

/** One frame of football. */
function kickAbout(b: Buddy, ms: number) {
  if (!b.game || b.act || b.isPressed) return
  for (let left = ms / 1000; left > 0 && b.game; left -= STEP_S) {
    const move = tickGame(b.game, b, Math.min(left, STEP_S), (low, high) => random(b, low, high))
    if (move.runTo !== null) b.walk.to = placeFor(b, move.runTo, STANDING_ROOM)
    if (move.jump) b.liftSpeed = Math.sqrt(2 * GRAVITY * move.jump)
    b.pose.sway.speed += move.lean ?? 0
    b.pose.stretch.speed -= move.squash ?? 0
    if (!move.isOver) continue
    b.game = null
    b.gameIn = random(b, ...NEXT_GAME_MS)
    b.walk.to = null
    start(b, 'hop')
  }
}

/** Strolls over to a pointer that has come to rest somewhere in the strip. */
function stroll(b: Buddy) {
  const { pointer } = b
  if (b.mode !== 'rest' || b.act || b.game || b.grip || !pointer || !isCurious(b) || pointer.age < STROLL_AFTER_MS || isWalking(b)) return
  if (Math.abs(pointer.x - b.x) > STROLL_FROM) b.walk.to = placeFor(b, pointer.x, STANDING_ROOM)
}

/** Sends the laptop one leg on towards where it belongs. It can turn back on any leg. */
function carry(b: Buddy) {
  const { laptop } = b
  const isCheering = isCheerDue(b) || b.act?.name === 'cheer'
  if (!isCheering && !isKitWanted(b)) b.set.to = 0
  const isTrophy = isCheering && laptop.at > OVERHEAD / 2
  const goal = isTrophy ? OVERHEAD : isKitWanted(b) && laptop.to !== STORED ? OPEN : STORED
  const slack = SETTLED / 2
  const next = goal > laptop.at ? Math.min(goal, Math.floor(laptop.at + slack) + 1) : Math.max(goal, Math.ceil(laptop.at - slack) - 1)
  if (next !== laptop.to) b.pose.stretch.speed -= TUG
  laptop.to = next
}

/** What it does by itself while nothing else is going on: blink, look about, type, read, breathe, sweat. */
function live(b: Buddy, ms: number) {
  b.blinking -= ms
  b.blinkIn -= ms
  if (b.blinkIn < 0) {
    b.blinkIn = random(b, 5000, 10000)
    b.blinking = BLINK_MS
  }
  if (b.mode === 'rest' && !b.act && !b.game && !b.isPressed && !isCurious(b) && !isWalking(b)) {
    b.gestureIn -= ms
    b.gameIn -= ms
  }
  if (b.gameIn < 0 && !b.game) {
    b.game = kickOff(b, (low, high) => random(b, low, high))
    b.gameIn = 0
  }
  kickAbout(b, ms)
  if (b.gestureIn < 0 && !b.game) {
    b.gestureIn = random(b, 35000, 70000)
    start(b, isFull(b) ? 'phew' : random(b, 0, 1) < 0.6 ? 'glance' : 'shrug')
  }
  if (isLaptopOpen(b) && !b.act) b.shift.ms += ms
  if (isAtSet(b) && !b.act && !b.isPressed) b.set.ms += ms
  if (b.shift.ms > b.shift.taps * TAP_MS + READ_MS) b.shift = { ms: 0, taps: Math.round(random(b, 4, 9)) }

  const zsBefore = Math.floor(b.asleepFor / Z_EVERY_MS)
  b.asleepFor = b.isAsleep ? b.asleepFor + ms : Z_EVERY_MS - BREATH_MS / 2
  if (b.isAsleep && Math.floor(b.asleepFor / Z_EVERY_MS) > zsBefore) b.z = 0
  if (isFull(b)) b.sweat = (b.sweat + ms) % SWEAT_MS
  else if (b.pose.puff.at === 0) b.sweat = 0
  b.purring = Math.max(0, b.purring - ms)
  b.heartIn = Math.max(0, b.heartIn - ms)
  b.strokes.quietFor += ms
  if (b.strokes.quietFor > STROKES_FORGOTTEN_MS) b.strokes.count = 0
  if (b.pointer) b.pointer.age += ms
  stroll(b)
}

/** Where every part should be now. */
function aim(b: Buddy): Pose {
  const pose = { ...(isAtDesk(b) ? DESK_POSE : b.isAsleep ? SLEEP_POSE : REST_POSE) }
  pose.puff = isFull(b) ? PIXEL : 0
  pose.trail = b.lift
  pose.glow = clamp(b.laptop.at - FLOORED, 0, 1)
  const beat = currentBeat(b)
  if (beat) Object.assign(pose, beat.pose)
  else if (b.isPressed) Object.assign(pose, PRESSED)
  else if (isAtDesk(b)) work(b, pose)
  else if (isAtSet(b)) Object.assign(pose, sceneOf(b)?.pose(sceneTime(b) % sceneOf(b)!.loop))
  else if (b.isAsleep) pose.stretch += 0.5 - 0.5 * Math.cos((2 * Math.PI * b.asleepFor) / BREATH_MS)
  else if (b.purring > 0) Object.assign(pose, { stretch: -1.5, ...smile })
  if (b.game && !beat && !b.isPressed) {
    const { ball, juggles } = b.game
    pose.turn = clamp((ball.x - b.x) / 6, -LOOK, LOOK)
    pose.gaze = clamp((BODY_HEIGHT - ball.y) / 8, -2, 1)
    Object.assign(pose, arms(b.lift > 0 ? ARM_UP : juggles > 0 ? 3 : 0))
  } else if (isWalking(b)) pose.turn = clamp(b.walk.speed / 6, -LOOK, LOOK)
  else if (b.pointer && isCurious(b) && !b.isAsleep && !beat && !isAtDesk(b) && !isAtSet(b) && b.purring === 0) {
    pose.turn = clamp((b.pointer.x - b.x) / 6, -LOOK, LOOK)
    pose.gaze = clamp((b.pointer.y - FLOOR + BODY_HEIGHT) / 8, -2, 2)
  }
  if (b.blinking > 0 && !b.isAsleep) Object.assign(pose, lids(0))
  return pose
}

/** One shift at the laptop: a few slow taps, then a line of reading. */
function work(b: Buddy, pose: Pose) {
  const { ms, taps } = b.shift
  const tap = Math.floor(ms / TAP_MS)
  if (tap >= taps) {
    pose.turn = READING[Math.floor(((ms - taps * TAP_MS) / READ_MS) * READING.length)] ?? 0
    return
  }
  pose.glow *= 0.75
  if (ms % TAP_MS < TAP_MS / 2) pose[tap % 2 ? 'armL' : 'armR'] -= 3
}

// ---- Moving

function pull(s: Spring, feel: Feel, seconds: number) {
  s.speed += (feel.pull ** 2 * (s.to - s.at) - 2 * feel.damping * feel.pull * s.speed) * seconds
  s.at += s.speed * seconds
}

function rest(s: Spring) {
  const isStill = Math.abs(s.to - s.at) < SETTLED && Math.abs(s.speed) < SETTLED_SPEED
  if (isStill) Object.assign(s, still(s.to))
  return isStill
}

function step(b: Buddy, seconds: number) {
  const { walk } = b
  const gap = walk.to === null ? 0 : walk.to - b.x
  const fastest = b.game ? WALK.run : WALK.speed
  const wanted = clamp(gap * WALK.slowsOver, -fastest, fastest)
  walk.speed += (wanted - walk.speed) * WALK.eagerness * seconds
  b.x += walk.speed * seconds
  walk.stride += (2 * Math.PI * walk.speed * seconds) / WALK.stride
  if (Math.abs(gap) > WALK.arrived || Math.abs(walk.speed) > WALK.stopped) return
  b.x = Math.round(b.x)
  b.walk = { to: null, speed: 0, stride: 0 }
}

/** What is in the air or left on the floor moves on by itself, whatever the mascot does. */
function drift(b: Buddy, ms: number) {
  for (const s of b.sparks) {
    s.age += ms
    if (s.age < 0) continue
    s.dy += SPARK_FALL * (ms / 1000)
    s.x += s.dx * (ms / 1000)
    s.y += s.dy * (ms / 1000)
  }
  b.sparks = b.sparks.filter(s => s.age < SPARK_MS)
  for (let left = ms / 1000; left > 0; left -= STEP_S) pull(b.set, SET_FEEL, Math.min(left, STEP_S))
  if (Math.abs(b.set.to - b.set.at) < SETTLED / 5 && Math.abs(b.set.speed) < SETTLED) Object.assign(b.set, still(b.set.to))
  if (b.z !== null) b.z = b.z + ms < Z_MS ? b.z + ms : null
  if (b.heart) b.heart = b.heart.age + ms < HEART_MS ? { ...b.heart, age: b.heart.age + ms } : null
  if (b.stray) {
    for (let left = ms / 1000; left > 0; left -= STEP_S) rollBall(b.stray, b.width, Math.min(left, STEP_S))
    b.stray = b.stray.age + ms < STRAY_MS ? { ...b.stray, age: b.stray.age + ms } : null
  }
  if (b.leftover) b.leftover = b.leftover.age + ms < LEFTOVER_MS ? { ...b.leftover, age: b.leftover.age + ms } : null
}

function move(b: Buddy, ms: number) {
  for (let left = ms / 1000; left > 0; left -= STEP_S) {
    const dt = Math.min(left, STEP_S)
    for (const c of CHANNELS) pull(b.pose[c], FEEL[c], dt)
    pull(b.laptop, LAPTOP_FEEL, dt)
    if (isWalking(b)) step(b, dt)
    if (b.lift <= 0 && b.liftSpeed <= 0) continue
    b.liftSpeed -= GRAVITY * dt
    b.lift += b.liftSpeed * dt
    if (b.lift > 0) continue
    b.pose.stretch.speed += b.liftSpeed * LANDING
    b.lift = b.liftSpeed = 0
  }
  b.isStill = [...CHANNELS.map(c => rest(b.pose[c])), rest(b.laptop)].every(Boolean) && b.lift === 0 && !isWalking(b)
}

/** How long nothing will move, so that the timer can sleep until then. */
function pause(b: Buddy) {
  if (!b.isStill || b.set.at !== b.set.to || b.sparks.length > 0 || b.heart || b.leftover || b.game || b.stray) return FRAME_MS
  const isSweating = isFull(b) && (b.sweat < SWEAT_FALL_MS || b.sweat > SWEAT_MS - SWEAT_FALL_MS)
  const waits = [REST_MS, b.blinkIn, ...(b.mode === 'rest' ? [b.gameIn] : [])]
  if (b.blinking > 0) waits.push(b.blinking)
  if (b.z !== null || isSweating) waits.push(DRIFT_MS)
  const beat = currentBeat(b)
  if (beat && b.act) waits.push(beat.ms - b.act.ms)
  else if (isAtSet(b)) waits.push(SCENE_FRAME_MS)
  else if (isAtDesk(b)) waits.push(isTyping(b) ? TAP_MS / 2 - (b.shift.ms % (TAP_MS / 2)) : REST_MS)
  return Math.max(FRAME_MS, Math.min(...waits))
}

/** One step towards where every part should be. After a rest, a new move starts with a short step and not a jump. */
function glide(b: Buddy, ms: number) {
  carry(b)
  const pose = aim(b)
  for (const c of CHANNELS) b.pose[c].to = pose[c]
  const isStirring = isWalking(b) || b.laptop.to !== b.laptop.at || CHANNELS.some(c => Math.abs(pose[c] - b.pose[c].at) > STIR)
  move(b, isStirring ? Math.min(ms, FRAME_MS) : ms)
}

/** No moves of its own: with reduced motion a still smile for a finished turn; out of focus the cheer waits for you. */
function hold(b: Buddy) {
  b.mode = modeOf(b.props)
  b.isPressed = false
  endGame(b)
  b.walk.to = null
  if (b.act && !(b.isWatched && STILL_ACTS.includes(b.act.name))) b.act = null
  if (!isCheerDue(b)) return
  b.cheeredFor = b.props.finished
  start(b, 'smile')
}

/** Straight to the still pose of the current mode. */
function settle(b: Buddy) {
  b.isAsleep = b.mode === 'sleep'
  const isWorking = b.mode === 'work'
  if (b.kit !== b.props.scene || !isAtSet(b)) b.set.ms = SCENES[b.props.scene as keyof typeof SCENES]?.still ?? 0
  b.kit = b.props.scene
  b.laptop = still(isWorking && b.kit === 'laptop' ? OPEN : STORED)
  Object.assign(b.set, still(isWorking && b.kit !== 'laptop' ? 1 : 0))
  b.lift = b.liftSpeed = b.blinking = 0
  b.sparks = []
  b.heart = b.leftover = b.game = b.stray = null
  b.purring = 0
  b.walk = { to: null, speed: 0, stride: 0 }
  b.x = placeFor(b, b.x, b.mode === 'rest' ? STANDING_ROOM : ELBOW_ROOM)
  b.set.x = b.x
  b.shift.ms = 0
  b.z = b.isAsleep ? Z_MS / 2 : null
  b.isStill = true
  b.sweat = isFull(b) ? SWEAT_MS / 2 : 0
  const pose = aim(b)
  for (const c of CHANNELS) b.pose[c] = still(pose[c])
}

// ---- Touch

function press(b: Buddy, at: Point, isStillLife: boolean) {
  b.grip = isStillLife ? null : at
  b.pose.stretch.speed -= POKE
  endGame(b)
  b.walk.to = null
  if (b.isAsleep) start(b, 'peek')
  else if (isStillLife) start(b, 'smile')
  else if (b.mode === 'work' || b.laptop.at > SETTLED || b.set.at > SETTLED) start(b, 'nod')
  else {
    b.act = null
    b.isPressed = true
  }
}

function release(b: Buddy) {
  b.grip = null
  if (!b.isPressed) return
  b.isPressed = false
  start(b, CLICK_ACTS[b.clicks++ % CLICK_ACTS.length] ?? 'hop')
}

function stroke(b: Buddy, by: number) {
  const { strokes } = b
  b.pose.sway.speed += clamp(by, -STROKE.longest, STROKE.longest) * STROKE.push
  if (by !== 0 && Math.sign(by) !== strokes.direction) {
    if (strokes.travel >= STROKE.shortest) strokes.count++
    strokes.direction = Math.sign(by)
    strokes.travel = 0
  }
  strokes.travel += Math.abs(by)
  strokes.quietFor = 0
  if (strokes.count >= STROKE.forSmile) b.purring = PURR_MS
  if (strokes.count < STROKE.forHeart || b.heartIn > 0) return
  b.heartIn = HEART_EVERY_MS
  b.heart = { x: b.x + BODY_HALF, y: FLOOR - LEG - BODY_HEIGHT, age: 0 }
}

/** From here on the toy moves. It starts out in the very pose the body is in. */
function lift(b: Buddy, from: Point, to: Point) {
  const at = (c: Channel) => b.pose[c].at
  if (b.laptop.at > SETTLED) b.leftover = { x: b.x, ...laptopPlace(b, bodyTop(b)), age: 0 }
  const toy = pickUp(
    {
      x: b.x, width: b.width, puff: at('puff'), seed: b.seed, lift: b.lift, rising: b.liftSpeed,
      height: BODY_HEIGHT + at('stretch') + Math.max(0, LEG - at('sit')), areEyesOpen: at('lidL') > PIXEL,
      look: { x: at('turn') / TURN_PER_PX, y: -at('gaze') },
    },
    upFromFloor(from),
  )
  drag(toy, upFromFloor(to))
  Object.assign(b, { toy, act: null, grip: null, isPressed: false, isAsleep: false, purring: 0, laptop: still(STORED) })
  b.set.to = 0
}

/** The toy stands still again: the body takes over, in the same pose. */
function putDown(b: Buddy, toy: Toy) {
  for (const c of CHANNELS) b.pose[c] = still(REST_POSE[c])
  b.pose.turn = still(toy.look.x * TURN_PER_PX)
  b.pose.gaze = still(-toy.look.y)
  b.pose.puff = still(toy.puff)
  b.x = placeFor(b, toy.feet.x, STANDING_ROOM)
  b.walk = { to: null, speed: 0, stride: 0 }
  b.lift = b.liftSpeed = 0
  b.toy = null
}

const upFromFloor = ({ x, y }: Point): Point => ({ x, y: FLOOR - y })

/** Hears the pointer. Answers whether it has to show at once. */
function feel(b: Buddy, e: ClientPointerEvent, isStillLife: boolean): boolean {
  if (e.type === 'leave' && (b.grip || b.toy?.grip)) return false
  const at = { x: (e.fine?.x ?? e.x + 0.5) * CELL_WIDTH - b.width, y: (e.fine?.y ?? e.y + 0.5) * CELL_HEIGHT }
  const isInside = e.type !== 'leave' && at.x >= -b.width && at.x <= 0 && at.y >= 0 && at.y <= 2 * CELL_HEIGHT
  const before = b.pointer
  const isDown = e.type === 'down' && e.button !== 'right'
  b.pointer = isInside || b.grip || b.toy?.grip ? { ...at, age: 0 } : null

  if (b.toy) {
    if (isDown) grab(b.toy, upFromFloor(at))
    else drag(b.toy, upFromFloor(at))
    if (e.type === 'up') letGo(b.toy)
    if (!isInside && !b.toy.grip) b.toy.pointer = null
  } else if (isDown && Math.abs(at.x - b.x) < REACH) press(b, at, isStillLife)
  else if (e.type === 'move' && b.grip) {
    if (Math.hypot(at.x - b.grip.x, at.y - b.grip.y) > LIFT_AFTER) lift(b, b.grip, at)
  } else if (e.type === 'move' && before && !isStillLife && b.mode === 'rest' && !b.act && Math.abs(at.x - b.x) < REACH) stroke(b, at.x - before.x)
  else if (e.type === 'up') release(b)
  if (e.type === 'up' && !isInside) b.pointer = null

  return isDown || e.type === 'up'
}

// ---- Drawing

/** Everything follows from the drawn height, so a breath redraws once a step and not once a part. */
const drawnStretch = (b: Buddy) => snap(clamp(b.pose.stretch.at, -MAX_STRETCH, MAX_STRETCH))
const drawnLeg = (b: Buddy) => Math.max(0, LEG - b.pose.sit.at)
const strideShare = (b: Buddy) => Math.min(1, (2 * Math.abs(b.walk.speed)) / WALK.speed)
const bodyBottom = (b: Buddy) => snap(FLOOR - drawnLeg(b) - b.lift - Math.abs(Math.sin(b.walk.stride)) * WALK.bob * strideShare(b))
const bodyTop = (b: Buddy) => snap(bodyBottom(b) - BODY_HEIGHT - drawnStretch(b))
/** What the body drags along on a hop. */
const dragged = (b: Buddy) => clamp(b.pose.trail.at - b.lift, -2, 2)

function laptopPlace(b: Buddy, top: number) {
  const way = b.laptop.at
  const inHands = top - LAPTOP.base - Math.max(0, dragged(b))

  return {
    top: snap(way < OVERHEAD ? mix(top + ARM_TOP, inHands, way) : mix(inHands, FLOOR - LAPTOP.base, clamp(way - OVERHEAD, 0, 1))),
    lid: snap(mix(LAPTOP.shut, LAPTOP.open, clamp(way - FLOORED, 0, 1))),
  }
}

function paint(b: Buddy): Rect[] {
  const at = (c: Channel) => b.pose[c].at
  const picture: Rect[] = []
  const rect: Paint = (x, y, w, h, color) => {
    const left = Math.max(-b.width, snap(x))
    const top = Math.max(0, snap(y))
    const across = Math.min(0, snap(x) + snap(w)) - left
    const down = Math.min(2 * CELL_HEIGHT, snap(y) + snap(h)) - top
    if (across > 0 && down > 0) picture.push({ x: left, y: top, w: across, h: down, color })
  }
  const footing = snap(b.x)
  const middle = snap(b.x + at('sway'))
  const mirrored = (half: number, y: number, h: number, color: string) => rect(middle - snap(half), y, 2 * snap(half), h, color)
  if (b.leftover) paintLeftover(b.leftover, rect)
  if (b.toy) {
    paintSet(b, SHOULDER, rect)
    picture.push(...drawToy(b.toy))
    paintAir(b, rect)

    return picture
  }

  const stretch = drawnStretch(b)
  const height = BODY_HEIGHT + stretch
  const spread = 1 - (stretch * GIVE) / BODY_HALF
  const half = BODY_HALF * spread + at('puff')
  const bottom = bodyBottom(b)
  const top = bodyTop(b)

  const way = b.laptop.at
  const { top: baseTop, lid } = laptopPlace(b, top)
  const laptop = () => {
    mirrored(LAPTOP.baseHalf, baseTop, LAPTOP.base, HEX.dark)
    mirrored(LAPTOP.lidHalf, baseTop - lid, lid, HEX.grey)
    if (lid >= 3 * PIXEL) mirrored(PIXEL / 2, baseTop - lid / 2 - PIXEL / 2, PIXEL, blend(HEX.grey, HEX.white, at('glow')))
  }

  if (way > SETTLED && way < OVERHEAD) laptop()
  const kick = b.game && b.game.kick.for > 0 ? b.game.kick : null
  LEG_OFFSETS.forEach((x, i) => {
    const phase = b.walk.stride + i * Math.PI
    const isKicking = kick !== null && i === (kick.side < 0 ? 0 : LEG_OFFSETS.length - 1)
    const up = isKicking ? KICK.up : Math.max(0, Math.sin(phase)) * WALK.stepUp * strideShare(b)
    const out = isKicking ? KICK.out * kick.side : -Math.cos(phase) * WALK.stepOut * strideShare(b)
    rect(footing + snapOut(x * spread) + out - PIXEL / 2, bottom - SEAM, PIXEL, FLOOR - b.lift - up - bottom + SEAM, BODY)
  })
  mirrored(half, top, bottom - top, BODY)

  // Arms hold on to the laptop while it travels.
  const grip = way < OVERHEAD ? clamp(way * 4, 0, 1) : clamp((FLOORED - way) * 2, 0, 1)
  const angle = at('turn') / BODY_HALF
  const armWidth = snap(ARM * Math.max(0.25, Math.abs(Math.cos(angle))))
  const hands = { left: SHOULDER.left, right: SHOULDER.right }
  for (const [side, raise] of [[-1, at('armL')], [1, at('armR')]] as const) {
    const free = top + ARM_TOP * (height / BODY_HEIGHT) - raise - dragged(b)
    const armTop = Math.min(mix(free, baseTop - 1, grip), FLOOR - b.lift - ARM)
    hands[side < 0 ? 'left' : 'right'] = FLOOR - armTop - ARM / 2 - PIXEL / 2
    const length = ARM + PIXEL * clamp((top + ARM_TOP - armTop) / ARM_UP, 0, 1)
    rect(side < 0 ? middle - snap(half) - armWidth : middle + snap(half) - SEAM, armTop, armWidth + SEAM, length, BODY)
  }

  // The screen lights the face from below.
  if (way > FLOORED) {
    const edge = baseTop - lid
    mirrored(LAPTOP.lidHalf, edge - PIXEL, PIXEL, blend(HEX.body, HEX.blue, at('glow') * 0.5))
    mirrored(LAPTOP.lidHalf - PIXEL, edge - 2 * PIXEL, PIXEL, blend(HEX.body, HEX.blue, at('glow') * 0.25))
  }

  // Eyes sit on a round body: they slide, narrow and vanish around the side as it turns.
  const eyeBottom = top + (EYE_BOTTOM + at('gaze')) * (height / BODY_HEIGHT)
  for (const [side, open] of [[-1, at('lidL')], [1, at('lidR')]] as const) {
    const facing = Math.cos(angle + side * EYE_ANGLE)
    if (facing < 0.15) continue
    const width = snap(PIXEL * Math.min(1, facing / Math.cos(EYE_ANGLE)))
    const x = snap(middle + snapOut(half * Math.sin(angle + side * EYE_ANGLE)) - width / 2)
    const eye = Math.max(PIXEL, open)
    const squint = 1 - clamp(open / PIXEL, 0, 1)
    const corner = snap(squint * (1 + at('joy') / 2))
    const lift = squint * at('joy')
    rect(x, eyeBottom - eye - lift, width, eye, PAGE)
    rect(x - corner, eyeBottom - PIXEL, corner, PIXEL, PAGE)
    rect(x + width, eyeBottom - PIXEL, corner, PIXEL, PAGE)
  }

  if (at('puff') > 0) {
    const grown = clamp(b.sweat / SWEAT_FALL_MS, 0, 1)
    const fallen = clamp((b.sweat - SWEAT_MS + SWEAT_FALL_MS) / SWEAT_FALL_MS, 0, 1)
    const drop = 2 * at('puff') * Math.min(grown, 1 - fallen ** 4)
    rect(middle + half - PIXEL, top + PIXEL + ARM_TOP * fallen ** 2, PIXEL, drop, HEX.blue)
  }

  if (way >= OVERHEAD) laptop()
  paintSet(b, hands, rect)
  paintAir(b, rect)

  return picture
}

type Paint = (x: number, y: number, w: number, h: number, color: string) => void

/** Where its hands are when it stands at ease, up from the floor. */
const SHOULDER: Hands = { left: 9, right: 9 }

function paintSet(b: Buddy, hands: Hands, rect: Paint) {
  const scene = sceneOf(b)
  if (!scene || b.set.at < SETTLED / 5) return
  const middle = snap(b.set.x)
  const sunk = (1 - b.set.at) * SET_HEIGHT
  const put: Put = (left, bottom, width, height, color) => {
    const from = Math.max(0, snap(bottom - sunk))
    rect(middle + left, FLOOR - snap(bottom - sunk) - height, width, snap(bottom - sunk) + height - from, color)
  }
  scene.draw(sceneTime(b) % scene.loop, put, hands)
}

/** Falls to the floor if it was held up, shuts, and shrinks away. */
function paintLeftover({ x, top, lid, age }: NonNullable<Buddy['leftover']>, rect: Paint) {
  const share = age / LEFTOVER_MS
  const base = mix(top, FLOOR - LAPTOP.base, Math.min(1, 2 * share) ** 2)
  const shutting = mix(lid, LAPTOP.shut, Math.min(1, 2 * share))
  const size = 1 - Math.max(0, 2 * share - 1) ** 2
  rect(x - LAPTOP.baseHalf * size, base, 2 * LAPTOP.baseHalf * size, LAPTOP.base, HEX.dark)
  rect(x - LAPTOP.lidHalf * size, base - shutting, 2 * LAPTOP.lidHalf * size, shutting, HEX.grey)
}

/** Round, with a dark patch that shows how it spins. */
function paintBall({ x, y, angle }: Ball, size: number, rect: Paint) {
  const [left, top, radius] = [snap(x), snap(FLOOR - y), BALL * size]
  rect(left - radius, top - radius * 0.67, 2 * radius, radius * 1.33, HEX.white)
  rect(left - radius * 0.67, top - radius, radius * 1.33, 2 * radius, HEX.white)
  const patch = PIXEL * size
  rect(left + Math.sin(angle) * radius * 0.5 - patch / 2, top - Math.cos(angle) * radius * 0.5 - patch / 2, patch, patch, HEX.dark)
}

function paintAir(b: Buddy, rect: Paint) {
  if (b.game) paintBall(b.game.ball, 1, rect)
  if (b.stray) paintBall(b.stray, 1 - (b.stray.age / STRAY_MS) ** 3, rect)
  for (const s of b.sparks) {
    if (s.age < 0) continue
    const size = s.age < SPARK_MS * 0.7 ? PIXEL : PIXEL / 2
    rect(s.x - size / 2, s.y - size / 2, size, size, blend(s.color, HEX.page, (s.age / SPARK_MS) ** 3))
  }
  if (b.z !== null) {
    const progress = Math.floor((b.z / Z_MS) * Z_STEPS) / Z_STEPS
    const color = blend(HEX.page, HEX.grey, Math.min(Z_LIGHT, Math.sin(Math.PI * progress) * 1.5))
    const x = b.x + BODY_HALF + ARM + 2 * progress
    const y = mix(FLOOR - BODY_HEIGHT - 4, 4, Math.sin((Math.PI / 2) * progress))
    rect(x, y, 4 * PIXEL, PIXEL, color)
    rect(x + 2 * PIXEL, y + PIXEL, PIXEL, PIXEL, color)
    rect(x + PIXEL, y + 2 * PIXEL, PIXEL, PIXEL, color)
    rect(x, y + 3 * PIXEL, 4 * PIXEL, PIXEL, color)
  }
  if (b.heart) {
    const share = b.heart.age / HEART_MS
    const size = Math.min(1, share * 6, (1 - share) * 5)
    const left = b.heart.x - 2.5 * size
    const top = b.heart.y - 1 - HEART_RISE * (1 - (1 - share) ** 2)
    HEART.forEach((line, down) =>
      [...line].forEach((pixel, right) => {
        if (pixel === 'x') rect(left + right * size, top + down * size, size, size, HEX.orange)
      }),
    )
  }
}

// ---- Running

export default function Clawd(props: Props, surface: ClientSurface<Local>) {
  const { Box } = surface.elements
  const local = surface.state ?? begin(props, surface)
  local.buddy.props = props
  if (surface.columns === 0) return <Box />
  if (follow(local.buddy, surface.columns * CELL_WIDTH)) local.picture = paint(local.buddy)

  return (
    <Box width={surface.columns} height={2}>
      {local.picture.map(r => (
        <Box position="absolute" right={-(r.x + r.w) / CELL_WIDTH} top={r.y / CELL_HEIGHT} width={r.w / CELL_WIDTH} height={r.h / CELL_HEIGHT} backgroundColor={r.color} />
      ))}
    </Box>
  )
}

/** The strip can change width at any time. Answers whether it did. */
function follow(b: Buddy, width: number): boolean {
  if (width === b.width || width <= 2 * STANDING_ROOM) return false
  b.width = width
  if (b.toy) b.toy.width = width
  else b.x = clamp(b.x, STANDING_ROOM - width, -STANDING_ROOM)

  return true
}

/** One step of being held, thrown or falling. It always lands, also when nobody is looking any more. */
function play(b: Buddy, toy: Toy, isStillLife: boolean) {
  if (!b.isWatched) letGo(toy)
  tickToy(toy)
  if (isStillLife || isAtRest(toy)) putDown(b, toy)
}

function begin(props: Props, surface: ClientSurface<Local>): Local {
  const b = createBuddy(props, surface.columns * CELL_WIDTH)
  let shown = ''

  const show = () => {
    const picture = paint(b)
    const key = JSON.stringify(picture)
    if (key !== shown) surface.setState({ buddy: b, picture })
    shown = key
  }

  const setPace = (ms: number) => {
    if (ms === b.pace) return
    b.stopTimer()
    b.pace = ms
    b.stopTimer = surface.every(ms, () => tick(ms))
  }

  const tick = (ms: number) => {
    b.isWatched = surface.isWindowFocused
    drift(b, ms)
    if (b.toy) play(b, b.toy, surface.isMotionReduced)
    if (b.toy) {
      setPace(FRAME_MS)
      show()

      return
    }
    advanceAct(b, ms)
    if (b.isWatched && !surface.isMotionReduced) {
      direct(b)
      live(b, ms)
      glide(b, ms)
      setPace(pause(b))
    } else {
      hold(b)
      // Out of focus it finishes the move it is in before it holds still.
      if (surface.isMotionReduced || (b.isStill && !b.stray)) settle(b)
      else glide(b, ms)
      setPace(b.isStill && !b.stray ? REST_MS : FRAME_MS)
    }
    show()
  }

  surface.onPointer(e => {
    if (feel(b, e, surface.isMotionReduced)) tick(FRAME_MS)
    setPace(FRAME_MS)
  })

  const local = { buddy: b, picture: paint(b) }
  surface.setState(local)
  setPace(REST_MS)
  return local
}
