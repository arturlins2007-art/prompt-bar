/**
 * Clawd while it is held, thrown or falling: two weights, head and feet, joined by a spring. Squash, stretch,
 * bounce, sway and dangling all follow from that, so any moment can be interrupted. It starts from the pose
 * it is picked up in and ends standing still, where `clawd.tsx` takes over again.
 * Lengths are px, times are seconds. Across counts from the region's right edge (so it is negative), up from the ground.
 */
export type Point = { x: number; y: number }
/** A part of the picture: across from the region's right edge, down from its top. */
export type Rect = { x: number; y: number; w: number; h: number; color: string }
type Weight = Point & { vx: number; vy: number }
type Eyes = 'open' | 'shut' | 'squeezed'
type Dust = Weight & { age: number }
type Grip = { start: Point; offset: Point; isLifted: boolean }

export type Toy = {
  width: number
  head: Weight
  feet: Weight
  arms: { raised: number; speed: number }
  look: Point
  eyes: Eyes
  /** Wider than normal on each side, when the context is nearly full. */
  puff: number
  pointer: Point | null
  grip: Grip | null
  kick: { strength: number; phase: number; nextIn: number }
  squeezeFor: number
  shakeFor: number
  hasLanded: boolean
  groundedFor: number
  dust: Dust[]
  seed: number
}
/** How it stands, sits or flies at the moment it is picked up. */
export type Stance = Pick<Toy, 'width' | 'puff' | 'look' | 'seed'> & { x: number; lift: number; rising: number; height: number; areEyesOpen: boolean }
type Add = (left: number, right: number, top: number, bottom: number, color: string) => void

export const GROUND = 34 // from the region's top
export const LIFT_AFTER = 3 // a press that moves farther than this picks it up
export const TICK_MS = 33
const UNIT = 2 // one pixel of the mascot
const HEIGHT = 10 * UNIT
const ARM_SPAN = 8 * UNIT // from the middle to the tip of an arm
const BODY_SPAN = 6 * UNIT
const BODY_HEIGHT = 8 * UNIT
const LEG = HEIGHT - BODY_HEIGHT
const SEAM = 0.5 // parts reach this far into the next one, so that no hairline shows between them
const KNEE = 0.75 * UNIT // how far a leg can bend sideways

const BODY_COLOR = 'clawd_body'
const PAGE_COLOR = 'userMessageBackground'
const DUST_COLOR = '#565553'

const STEPS = 8 // physics steps in one tick
const TICK = TICK_MS / 1000
const STEP = TICK / STEPS

// How it is built. Forces act on weights that add up to 1.
const HEAD_WEIGHT = 0.88
const FEET_WEIGHT = 0.12
const GRAVITY = 800
const SPINE = { stiffness: 660, damping: 6 }
const SPINE_LENGTH = HEIGHT + (HEAD_WEIGHT * GRAVITY) / SPINE.stiffness // sags to exactly HEIGHT when standing
const SWAY = {
  standing: { stiffness: 250, damping: 7 },
  flying: { stiffness: 26, damping: 1.8 },
  dangling: { stiffness: 9, damping: 0.55 },
}
const SWAY_STIFFENS_AT = 4.5
const MOST_TENSION = 4 // more would outrun STEP and shake itself apart
const GRIP_ON_GROUND = 0.8
const WALL = { stiffness: 3000, damping: 20, stretch: 0.7 } // pressed flat, it grows taller
const HAND = { stiffness: 1000, damping: 34 }
const ARMS = { stiffness: 600, damping: 20, perSpeed: 0.03, highest: 5, lowest: -2, up: 3 }

// How it is played with.
const REACH = 5 // how far beside the mascot still counts as touching it
const LIFT_BY = 7
const PRESS_BY = 6
const LOWEST_HEAD = 9
const PAST_WALL = 10 // the hand may push it this far into a wall
const FASTEST = 440
const POKE = { up: 95, aside: 28, flinch: 0.16 }
const HARD_LANDING = 118 // px a second
const HARD_WALL = 3 // px deep
const SHAKE = { after: 0.18, seconds: 0.55, perSecond: 5.5, force: 2500, dustAt: [0.42, 0.26] }
const KICK = { perSecond: 2.4, fade: 2, again: 0.8, every: 3.6, reach: 2.5, tuck: 0.4 }
const LANDING_DUST: { aside: [number, number]; up: [number, number] } = { aside: [25, 70], up: [15, 45] }
const SHAKEN_DUST: typeof LANDING_DUST = { aside: [60, 90], up: [20, 45] }
const DUST_LIFE = 0.36
const DUST_WEIGHT = 200
const DUST_DRAG = 0.88 // kept each tick
const SQUEEZE = 0.24
const EYES_FOLLOW = 0.45 // of the way, each tick
const STILL = { px: 0.3, speed: 6 } // less than this cannot be seen

const EYE = { aside: 3.5 * UNIT, down: 3 / 8 }
/** Each eye as pixels around its middle, in units; the right eye is the mirror image. */
const EYES: Record<Eyes, readonly (readonly [x: number, y: number, width: number, height: number])[]> = {
  open: [[-0.5, -1, 1, 2]],
  shut: [[-1, 0.25, 2, 0.5]],
  squeezed: [[-1, -1.5, 1, 1], [0, -0.5, 1, 1], [-1, 0.5, 1, 1]],
}
const LEGS = [-4.5, -2.5, 2.5, 4.5].map(x => x * UNIT)

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value))
const crisp = (px: number) => Math.round(px * 2) / 2

export function pickUp({ x, lift, rising, height, areEyesOpen, ...rest }: Stance, start: Point): Toy {
  return {
    ...rest,
    head: { x, y: lift + height, vx: 0, vy: rising },
    feet: { x, y: lift, vx: 0, vy: rising },
    arms: { raised: 0, speed: 0 },
    eyes: areEyesOpen ? 'open' : 'shut',
    pointer: start,
    grip: { start, offset: { x: x - start.x, y: lift + height - start.y }, isLifted: true },
    kick: { strength: 1, phase: 0, nextIn: KICK.every },
    squeezeFor: 0,
    shakeFor: 0,
    hasLanded: false,
    groundedFor: 0,
    dust: [],
  }
}

/** A number from low to high, always the same series. */
function random(toy: Toy, low: number, high: number): number {
  toy.seed = (toy.seed * 48271) % 2147483647

  return low + (toy.seed / 2147483647) * (high - low)
}

// ---- physics

function push(weight: Weight, x: number, y: number) {
  weight.vx += x * STEP
  weight.vy += y * STEP
}

/** The walls give a little, like the toy itself. Answers how deep the weight is in one. */
function pushOffWalls(weight: Weight, width: number): number {
  const inside = clamp(weight.x, ARM_SPAN - width, -ARM_SPAN)
  const depth = weight.x - inside
  if (depth !== 0) push(weight, -depth * WALL.stiffness - weight.vx * WALL.damping, 0)

  return Math.abs(depth)
}

function handTarget({ grip, pointer, width, head }: Toy): Point {
  if (!grip || !pointer) return head
  const lift = grip.isLifted ? LIFT_BY : -PRESS_BY

  return {
    x: clamp(pointer.x + grip.offset.x, ARM_SPAN - width - PAST_WALL, PAST_WALL - ARM_SPAN),
    y: clamp(pointer.y + grip.offset.y + lift, LOWEST_HEAD, GROUND - UNIT),
  }
}

function step(toy: Toy) {
  const { head, feet, grip } = toy
  const isOnGround = feet.y <= 0
  const sway = grip?.isLifted ? SWAY.dangling : isOnGround ? SWAY.standing : SWAY.flying
  const lean = head.x - feet.x
  const tension = Math.min(MOST_TENSION, 1 + (lean / SWAY_STIFFENS_AT) ** 2)
  const upright = (lean * sway.stiffness + (head.vx - feet.vx) * sway.damping) * tension
  const inWall = pushOffWalls(head, toy.width)
  pushOffWalls(feet, toy.width)
  if (inWall > HARD_WALL) toy.squeezeFor = SQUEEZE
  const spine = (SPINE_LENGTH + inWall * WALL.stretch - head.y + feet.y) * SPINE.stiffness - (head.vy - feet.vy) * SPINE.damping

  push(head, -upright / HEAD_WEIGHT, spine / HEAD_WEIGHT - GRAVITY)
  push(feet, upright / FEET_WEIGHT, -spine / FEET_WEIGHT - GRAVITY)

  const inCeiling = head.y - GROUND
  if (inCeiling > 0) push(head, 0, -inCeiling * WALL.stiffness - head.vy * WALL.damping)
  if (grip) {
    const hand = handTarget(toy)
    push(head, (hand.x - head.x) * HAND.stiffness - head.vx * HAND.damping, (hand.y - head.y) * HAND.stiffness - head.vy * HAND.damping)
  }
  if (toy.shakeFor > 0) {
    const wave = Math.sin(2 * Math.PI * SHAKE.perSecond * (SHAKE.seconds - toy.shakeFor))
    push(head, wave * Math.sin((Math.PI * toy.shakeFor) / SHAKE.seconds) * SHAKE.force, 0)
  }

  for (const weight of [head, feet]) {
    weight.x += weight.vx * STEP
    weight.y += weight.vy * STEP
  }
  if (feet.y <= 0) {
    if (!isOnGround && head.vy < -HARD_LANDING) land(toy)
    feet.y = 0
    feet.vy = Math.max(0, feet.vy)
    const hold = Math.max(0, spine / FEET_WEIGHT + GRAVITY) * GRIP_ON_GROUND * STEP
    feet.vx -= clamp(feet.vx, -hold, hold)
  }
  const { raised, speed } = toy.arms
  const wanted = clamp(-head.vy * ARMS.perSpeed, ARMS.lowest, ARMS.highest) + (grip?.isLifted ? ARMS.up : 0)
  toy.arms.speed += ((wanted - raised) * ARMS.stiffness - speed * ARMS.damping) * STEP
  toy.arms.raised += toy.arms.speed * STEP
}

function land(toy: Toy) {
  toy.squeezeFor = SQUEEZE
  toy.hasLanded = true
  addDust(toy, toy.feet.x, UNIT, LANDING_DUST)
  addDust(toy, toy.feet.x, UNIT, LANDING_DUST)
}

/** One speck to each side. */
function addDust(toy: Toy, x: number, y: number, { aside, up }: typeof LANDING_DUST) {
  for (const side of [-1, 1]) toy.dust.push({ x: x + side * BODY_SPAN, y, vx: side * random(toy, ...aside), vy: random(toy, ...up), age: 0 })
}

function launch(toy: Toy, up: number, aside: number) {
  for (const weight of [toy.head, toy.feet]) {
    weight.vy = Math.max(0, weight.vy) + up
    weight.vx += aside
  }
}

const isStill = ({ head, feet }: Toy) =>
  feet.y <= 0 &&
  Math.abs(head.y - HEIGHT) < STILL.px &&
  Math.abs(head.x - feet.x) < STILL.px &&
  Math.max(...[head.vx, head.vy, feet.vx, feet.vy].map(Math.abs)) < STILL.speed

// ---- one tick

function wantedEyes(toy: Toy): Eyes {
  return toy.squeezeFor > 0 || toy.shakeFor > 0 || (toy.grip && !toy.grip.isLifted) ? 'squeezed' : 'open'
}

function wantedLook({ pointer, head }: Toy): Point {
  if (!pointer) return { x: 0, y: 0 }
  const aside = (pointer.x - head.x) / ARM_SPAN
  const up = (pointer.y - head.y + BODY_SPAN / 2) / BODY_SPAN

  return { x: clamp(aside, -1, 1) * UNIT, y: clamp(up, -1, 1) * UNIT }
}

export function tickToy(toy: Toy) {
  for (let i = 0; i < STEPS; i++) step(toy)

  const { grip, kick } = toy
  toy.squeezeFor = Math.max(0, toy.squeezeFor - TICK)
  toy.groundedFor = toy.feet.y > 0 ? 0 : toy.groundedFor + TICK

  if (toy.shakeFor > 0) {
    const before = toy.shakeFor
    toy.shakeFor = Math.max(0, before - TICK)
    for (const at of SHAKE.dustAt) {
      if (before > at && toy.shakeFor <= at) addDust(toy, toy.head.x, BODY_HEIGHT, SHAKEN_DUST)
    }
  } else if (toy.hasLanded && !grip && toy.groundedFor > SHAKE.after) {
    toy.hasLanded = false
    toy.shakeFor = SHAKE.seconds
  }

  if (grip?.isLifted) {
    kick.nextIn -= TICK
    if (kick.nextIn <= 0) {
      kick.strength = Math.max(kick.strength, KICK.again)
      kick.nextIn = KICK.every
    }
  }
  kick.strength *= Math.exp(-KICK.fade * TICK * (grip?.isLifted ? 1 : 6))
  if (kick.strength < 0.05) kick.strength = 0
  kick.phase += 2 * Math.PI * KICK.perSecond * TICK

  for (const speck of toy.dust) {
    speck.age += TICK
    speck.x += speck.vx * TICK
    speck.y = Math.max(0, speck.y + speck.vy * TICK)
    speck.vx *= DUST_DRAG
    speck.vy -= DUST_WEIGHT * TICK
  }
  toy.dust = toy.dust.filter(speck => speck.age < DUST_LIFE)

  const look = wantedLook(toy)
  toy.look.x += (look.x - toy.look.x) * EYES_FOLLOW
  toy.look.y += (look.y - toy.look.y) * EYES_FOLLOW
  // Eyes never jump from one shape to another: they close for a moment in between.
  const wanted = wantedEyes(toy)
  toy.eyes = wanted === toy.eyes || toy.eyes === 'shut' ? wanted : 'shut'
}

/** Standing still, with nothing left to animate. */
export function isAtRest(toy: Toy): boolean {
  const isBusy = toy.grip || toy.hasLanded || toy.dust.length > 0 || toy.squeezeFor + toy.shakeFor + toy.kick.strength > 0

  return !isBusy && toy.eyes === 'open' && isStill(toy) && Math.abs(toy.arms.raised) < STILL.px
}

// ---- touch

/** A press while it falls or bounces: catches it. */
export function grab(toy: Toy, at: Point) {
  const { head, feet } = toy
  toy.pointer = at
  if (Math.abs(at.x - (head.x + feet.x) / 2) > ARM_SPAN + REACH || at.y < feet.y - REACH || at.y > head.y + REACH) return
  toy.grip = { start: at, offset: { x: head.x - at.x, y: head.y - at.y }, isLifted: false }
  toy.shakeFor = 0
}

export function drag(toy: Toy, at: Point) {
  toy.pointer = at
  if (!toy.grip || toy.grip.isLifted || Math.hypot(at.x - toy.grip.start.x, at.y - toy.grip.start.y) <= LIFT_AFTER) return
  toy.grip.isLifted = true
  toy.kick = { strength: 1, phase: 0, nextIn: KICK.every }
}

/** Lets go: it flies on as fast as it was moved, or hops when it was only poked. */
export function letGo(toy: Toy) {
  const { grip, head, feet } = toy
  toy.grip = null
  if (!grip) return
  if (!grip.isLifted) {
    toy.squeezeFor = POKE.flinch
    launch(toy, POKE.up, grip.offset.x < 0 ? -POKE.aside : POKE.aside)

    return
  }
  for (const weight of [head, feet]) {
    const tooFast = Math.max(1, Math.hypot(weight.vx, weight.vy) / FASTEST)
    weight.vx /= tooFast
    weight.vy /= tooFast
  }
}

// ---- drawing

export function drawToy(toy: Toy): Rect[] {
  const { head, feet, width, kick, puff } = toy
  const rects: Rect[] = []
  const add: Add = (left, right, top, bottom, color) => {
    const x = clamp(crisp(left), -width, 0)
    const y = clamp(crisp(GROUND - top), 0, GROUND)
    const across = clamp(crisp(right), -width, 0) - x
    const down = clamp(crisp(GROUND - bottom), 0, GROUND) - y
    if (across > 0 && down > 0) rects.push({ x, y, w: across, h: down, color })
  }

  const height = head.y - feet.y
  const leg = clamp(LEG + (height - HEIGHT) / 2, 1.5, 6.5)
  const body = height - leg
  const wide = clamp((BODY_HEIGHT / body) ** 0.8, 0.85, 1.45)
  const row = body / 8
  /** The middle of the toy at a height: it bends, more so towards the feet. */
  const middle = (y: number) => head.x + (feet.x - head.x) * clamp((head.y - y) / height, 0, 1) ** 1.4

  /** Where a part that far aside is drawn: against a wall, that half of the toy is pressed flat. */
  const beside = (x: number, aside: number) => {
    const room = aside < 0 ? width + x : -x

    return x + aside * Math.min(wide, room / ARM_SPAN)
  }

  for (const speck of toy.dust) drawDust(speck, add)
  for (let i = 0; i < 8; i++) {
    const top = head.y - i * row
    const x = middle(top - row / 2)
    add(beside(x, -BODY_SPAN - puff), beside(x, BODY_SPAN + puff), top, top - row - (i < 7 ? SEAM : 0), BODY_COLOR)
  }
  const shoulder = head.y - 4 * row + toy.arms.raised
  const chest = middle(shoulder)
  add(beside(chest, -ARM_SPAN - puff), beside(chest, ARM_SPAN + puff), shoulder, shoulder - 2 * row, BODY_COLOR)

  LEGS.forEach((aside, i) => {
    const swing = Math.sin(kick.phase + i * Math.PI) * kick.strength
    const hip = feet.y + leg
    const shin = (leg / 2) * (1 - Math.max(0, swing) * KICK.tuck)
    const thighX = beside(middle(hip), aside)
    // The lower half never leaves the upper one, however far the feet trail.
    const shinX = thighX + clamp(feet.x - middle(hip) + swing * KICK.reach, -KNEE, KNEE)
    add(thighX - UNIT / 2, thighX + UNIT / 2, hip + SEAM, hip - shin, BODY_COLOR)
    add(shinX - UNIT / 2, shinX + UNIT / 2, hip - shin + SEAM, hip - 2 * shin, BODY_COLOR)
  })

  const look = toy.eyes === 'squeezed' ? { x: 0, y: 0 } : toy.look
  const eyeY = head.y - body * EYE.down + look.y
  for (const side of [-1, 1]) {
    const eyeX = beside(middle(eyeY), side * EYE.aside) + look.x
    for (const [left, top, w, h] of EYES[toy.eyes]) {
      const from = eyeX + (side < 0 ? left : -left - w) * UNIT
      add(from, from + w * UNIT, eyeY - top * UNIT, eyeY - (top + h) * UNIT, PAGE_COLOR)
    }
  }

  return rects
}

function drawDust({ x, y, age }: Dust, add: Add) {
  const size = 3 * (1 - age / DUST_LIFE)
  add(x - size / 2, x + size / 2, y + size, y, DUST_COLOR)
}
