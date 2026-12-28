const TRACK = '#565553'
const RADIUS = 7
const AROUND = 2 * Math.PI * RADIUS

/** A 16px ring, 2px thick, filled clockwise from the top. */
export function ring(share: number, color: string): string {
  const filled = Math.max(0, Math.min(1, share)) * AROUND
  const circle = `cx="8" cy="8" r="${RADIUS}" fill="none" stroke-width="2"`
  const arc =
    filled === 0
      ? ''
      : `<circle ${circle} stroke="${color}" stroke-dasharray="${filled.toFixed(2)} ${AROUND.toFixed(2)}" transform="rotate(-90 8 8)"/>`

  return `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16"><circle ${circle} stroke="${TRACK}"/>${arc}</svg>`
}

/** The orange four-point star on its small lighter square. */
export const STAR =
  '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16"><rect width="16" height="16" rx="4" fill="#504f4d"/><path d="M8 2.6C8.5 6 10 7.5 13.4 8 10 8.5 8.5 10 8 13.4 7.5 10 6 8.5 2.6 8 6 7.5 7.5 6 8 2.6Z" fill="#fe996b"/></svg>'

const STOPS = [
  [240, 138, 132], // red
  [243, 207, 122], // yellow
  [146, 207, 150], // green
  [134, 178, 240], // blue
  [190, 150, 236], // purple
] as const

/** One soft color per letter, red through yellow, green and blue to purple. */
export function rainbow(text: string): { letter: string; color: string }[] {
  const letters = [...text]

  return letters.map((letter, i) => {
    const at = (i / Math.max(1, letters.length - 1)) * (STOPS.length - 1)
    const from = STOPS[Math.min(STOPS.length - 2, Math.floor(at))] ?? STOPS[0]
    const to = STOPS[Math.min(STOPS.length - 1, Math.floor(at) + 1)] ?? from
    const mix = at - Math.min(STOPS.length - 2, Math.floor(at))
    const hex = from
      .map((c, k) => Math.round(c + ((to[k] ?? c) - c) * mix))
      .map(c => c.toString(16).padStart(2, '0'))
      .join('')

    return { letter, color: `#${hex}` }
  })
}
