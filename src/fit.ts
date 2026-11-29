import { useLayoutEffect, type RefObject } from 'react'

/**
 * What a row leaves out so that its message reads, in this order. As little as draws the message whole
 * with its button; where nothing does, as little as gives it `MESSAGE_SHARE` of the line. By the row's
 * own words and width, not by a fixed width: a short message keeps everything in a narrow container.
 * Each stays elsewhere: the place in the tooltip and the body, the name to a screen reader, urgent in
 * the mark's shape and name, the press (Answer, an offer's button) in the body. That a module is not
 * running gives way twice: `heard` leaves "not running" of its words, `quiet` its mark alone, which
 * keeps the whole of them as its name; the tooltip and the body say them too.
 */
export const DROPS = ['heard', 'kehikko', 'above', 'name', 'quiet', 'urgent', 'press'] as const

export const MESSAGE_SHARE = 0.45

/** A line's widths, in CSS pixels: what it has, and what its message and its place have and would take. */
export interface Widths {
  line: number
  message: { has: number; wants: number }
  /** The pieces of the place that are drawn, and the place itself; empty without one. */
  place: readonly { has: number; wants: number }[]
}

const whole = ({ has, wants }: { has: number; wants: number }): boolean => wants <= has + 1

/** Ancestors and the kehikko are drawn whole or not at all; once they are out, the rest of a place may be cut. */
const placed = ({ place }: Widths, dropped: number): boolean => dropped > DROPS.indexOf('above') || place.every(whole)

/** How many of `DROPS` a line leaves out, by its widths with that many out; null where it has none. */
export function toDrop(widthsWith: (dropped: number) => Widths | null): number {
  let enough: number | null = null
  for (let dropped = 0; dropped < DROPS.length; dropped += 1) {
    const widths = widthsWith(dropped)
    if (!widths) return 0
    if (!placed(widths, dropped)) continue
    if (whole(widths.message)) return dropped
    if (widths.message.has >= widths.line * MESSAGE_SHARE) enough ??= dropped
  }
  return enough ?? DROPS.length
}

/** Leave out as little as lets the line read, and say it on the line (`data-drop`), which its classes go by. */
export function fitLine(line: HTMLElement, measure: (line: HTMLElement) => Widths | null = widthsOf): void {
  const drop = (dropped: number) => void (line.dataset.drop = DROPS.slice(0, dropped).join(' '))
  drop(
    toDrop((dropped) => {
      drop(dropped)
      return measure(line)
    }),
  )
}

const sizeOf = (one: HTMLElement) => ({ has: one.clientWidth, wants: one.scrollWidth })

/** Null while the line is not laid out (a closed section, a test): then nothing is left out. */
function widthsOf(line: HTMLElement): Widths | null {
  const message = line.querySelector<HTMLElement>('[data-label]')
  if (!message || line.clientWidth === 0) return null
  const place = line.querySelector<HTMLElement>('[data-place]')
  return {
    line: line.clientWidth,
    message: sizeOf(message),
    place: place ? [place, ...place.querySelectorAll<HTMLElement>('[data-cuts]')].map(sizeOf) : [],
  }
}

/** Fit a line before it is painted, again when its words change (`words`) and when it is resized. */
export function useFit(ref: RefObject<HTMLElement | null>, words: string): void {
  useLayoutEffect(() => {
    if (ref.current) fitLine(ref.current)
  }, [ref, words])
  useLayoutEffect(() => {
    const line = ref.current
    if (!line || typeof ResizeObserver === 'undefined') return
    const watch = new ResizeObserver(() => fitLine(line))
    watch.observe(line)
    return () => watch.disconnect()
  }, [ref])
}
