/**
 * What Clawd does when nothing is going on: football against the walls of its strip. A ball drops in, Clawd kicks
 * it at a wall, jumps over it or juggles it on its head, and in the end boots it out of the top.
 * The ball is real physics and Clawd only decides what to do with it next, so no two games are the same.
 * Lengths are px, times are seconds. Across counts from the strip's right edge (so it is negative), up from the floor.
 */
export type Ball = { x: number; y: number; vx: number; vy: number; angle: number }
type Touch = 'kick' | 'over' | 'juggle' | 'leave'
export type Game = {
  ball: Ball
  next: Touch
  touchesLeft: number
  /** Headers to go before the ball is played on. */
  juggles: number
  /** Where Clawd waits for the ball. */
  home: number
  sinceTouch: number
  playedFor: number
  /** The leg that is kicking, and for how much longer. */
  kick: { side: number; for: number }
}
type Player = { x: number; lift: number; width: number }
type Random = (low: number, high: number) => number
/** What the body has to do now. */
export type Move = { runTo: number | null; jump?: number; lean?: number; squash?: number; isOver?: boolean }

export const BALL = 3 // its radius
/** Narrower than this, there is only room to juggle. */
const PITCH = 100
const KICK_FOR = 0.18

const GRAVITY = 420
const FLOOR_BOUNCE = 0.62
const WALL_BOUNCE = 0.92
const ROLLS_OUT = 0.3 // of its speed, each second
const STOPS_BOUNCING = 32

const HEAD = 20 + BALL
const FOOT = 17 // how near the ball has to be for a kick
const KNEE_HIGH = 15
const TOUCH_AGAIN = 0.22
const JUMP = { height: 13, before: 0.2, slowestBall: 95 }
const FLICK = 0.5 // seconds from the foot to the head
const HEADER = 80
const SLOW = 40
const LONGEST = 24
const GONE = 46

const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v))

export function rollBall(ball: Ball, width: number, seconds: number) {
  ball.vy -= GRAVITY * seconds
  ball.x += ball.vx * seconds
  ball.y += ball.vy * seconds
  ball.angle += (ball.vx / BALL) * seconds
  if (ball.y <= BALL) {
    ball.y = BALL
    ball.vy = ball.vy > -STOPS_BOUNCING ? 0 : -ball.vy * FLOOR_BOUNCE
    ball.vx *= 1 - ROLLS_OUT * seconds
  }
  const inside = clamp(ball.x, BALL - width, -BALL)
  if (inside === ball.x) return
  ball.vx = Math.abs(ball.vx) * WALL_BOUNCE * (inside > ball.x ? 1 : -1)
  ball.x = inside
}

/** The ball drops in at the end that Clawd is not at. */
export function kickOff({ x, width }: Player, random: Random): Game {
  const isOnRight = x > -width / 2
  const inset = Math.min(width / 4, random(12, 34))

  return {
    ball: { x: isOnRight ? inset - width : -inset, y: GONE - 2, vx: isOnRight ? 26 : -26, vy: 0, angle: 0 },
    next: width < PITCH ? 'juggle' : 'kick',
    touchesLeft: width < PITCH ? 1 : Math.round(random(6, 9)),
    juggles: 0,
    home: x,
    sinceTouch: 0,
    playedFor: 0,
    kick: { side: 1, for: 0 },
  }
}

function plan(game: Game, width: number, random: Random): Touch {
  if (game.touchesLeft <= 0 || game.playedFor > LONGEST) return 'leave'
  if (width < PITCH) return 'juggle'
  const others = (['kick', 'over', 'juggle'] as const).filter(touch => touch !== game.next)

  return others[Math.floor(random(0, others.length - 0.001))] ?? 'kick'
}

/** One step of the game. Answers what the body has to do. */
export function tickGame(game: Game, me: Player, seconds: number, random: Random): Move {
  const { ball, kick } = game
  rollBall(ball, me.width, seconds)
  game.sinceTouch += seconds
  game.playedFor += seconds
  kick.for = Math.max(0, kick.for - seconds)
  const gap = Math.abs(ball.x - me.x)
  const side = ball.x < me.x ? -1 : 1
  const speed = Math.abs(ball.vx)
  const isComing = ball.vx * side < 0

  if (ball.y > GONE) return { runTo: null, isOver: true }
  if (game.juggles > 0) return juggle(game, me, random)
  if (game.next === 'over' && isComing && ball.y < 2 * BALL && speed > JUMP.slowestBall && gap < speed * JUMP.before + 2 && me.lift === 0) {
    game.sinceTouch = 0
    game.touchesLeft--
    game.next = plan(game, me.width, random)

    return { runTo: null, jump: JUMP.height }
  }
  const isReachable = gap < FOOT && ball.y < KNEE_HIGH && me.lift === 0 && game.sinceTouch > TOUCH_AGAIN
  if (isReachable && !(game.next === 'over' && isComing && speed > JUMP.slowestBall)) return touch(game, me, side, random)
  if (speed < SLOW && ball.y < KNEE_HIGH) return { runTo: ball.x - side * (FOOT - 4) }

  return { runTo: game.home }
}

function touch(game: Game, me: Player, side: number, random: Random): Move {
  const { ball } = game
  const lean = side * 70
  game.sinceTouch = 0
  game.kick = { side, for: KICK_FOR }
  if (game.next === 'leave') {
    Object.assign(ball, { vx: side * 45, vy: 250 })

    return { runTo: null, lean }
  }
  if (game.next === 'juggle') {
    Object.assign(ball, { vx: (me.x - ball.x) / FLICK, vy: (HEAD - ball.y) / FLICK + (GRAVITY * FLICK) / 2 })
    game.juggles = Math.round(random(3, 5))

    return { runTo: null, lean: lean / 2 }
  }
  playOn(game, me, side, random)

  return { runTo: null, lean }
}

/** Sends the ball at the wall on that side: flat if it is to be jumped over, else in a bow. */
function playOn(game: Game, me: Player, side: number, random: Random) {
  game.touchesLeft--
  game.next = plan(game, me.width, random)
  const isFlat = game.next === 'over'
  Object.assign(game.ball, { vx: side * random(isFlat ? 140 : 105, 170), vy: isFlat ? 0 : random(55, 125) })
  game.home = -me.width * random(0.12, 0.88)
}

function juggle(game: Game, me: Player, random: Random): Move {
  const { ball } = game
  const runTo = ball.x + ball.vx * 0.1
  if (ball.vy >= 0 || ball.y > HEAD) return { runTo }
  // It slipped off: play on from the floor.
  if (Math.abs(ball.x - me.x) > FOOT) {
    game.juggles = 0

    return { runTo }
  }
  game.juggles--
  ball.y = HEAD
  if (game.juggles > 0) Object.assign(ball, { vx: clamp((me.x - ball.x) * 2 + random(-14, 14), -22, 22), vy: HEADER })
  else {
    playOn(game, me, me.x > -me.width / 2 ? -1 : 1, random)
    ball.vy = 35
    game.sinceTouch = 0
  }

  return { runTo, squash: 45 }
}
