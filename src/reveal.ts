import { useLayoutEffect, useRef, type RefObject } from 'react'

/** A list too short to show a line and what is under it, in CSS pixels: there the line may go out of view for it. */
export const SHORT_LIST = 72

/**
 * How far the list scrolls up when an item opens under the press, in CSS pixels: what of its body is
 * below the fold (`below`), but never so far that the body's first control comes to where the line was
 * pressed (`toControl`, from the line's foot down to it: a second press there must not go anywhere),
 * and the line itself stays in view (`above`, what is over it).
 */
export const revealBy = ({ below, toControl, above }: { below: number; toControl: number; above: number }): number => Math.max(0, Math.min(below, toControl, above))

/** Show what has just been opened under `line`. One open as it is first drawn scrolls nothing. */
export function useReveal(line: RefObject<HTMLElement | null>, open: boolean): void {
  const was = useRef(open)
  useLayoutEffect(() => {
    const opened = open && !was.current
    was.current = open
    const at = line.current
    const body = at?.nextElementSibling
    const list = at?.closest('[data-kehikot-scroll]')
    if (!opened || !at || !body || !list) return
    const [own, whole, view] = [at.getBoundingClientRect(), body.getBoundingClientRect(), list.getBoundingClientRect()]
    const control = body.querySelector('button, textarea, input, select')
    list.scrollTop += revealBy({
      below: whole.bottom - view.bottom,
      toControl: control ? control.getBoundingClientRect().top - own.bottom : Infinity,
      above: view.height < SHORT_LIST ? Infinity : own.top - view.top,
    })
  }, [line, open])
}
