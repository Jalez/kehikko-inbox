import { useEffect } from 'react'

/** One module page per frame. A number must never guess between questions in a thread. */
export function useReplyKeys(open: boolean, back: () => void) {
  useEffect(() => {
    if (!open) return
    const press = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || event.repeat ||
          event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
      const target = event.target instanceof Element ? event.target : document.activeElement
      const body = document.querySelector('[data-body]')
      if (!body || (target && target !== document.body && !target.closest('[data-body], [data-reading], [data-small-line], [data-key]:has([data-body])'))) return
      const editor = target?.closest('input, textarea, select, [contenteditable]')
      if (editor && !editor.closest('[data-reply]')) return
      if (event.key === 'Escape') {
        event.preventDefault()
        back()
        return
      }
      if (editor || !/^[1-9]$/.test(event.key)) return
      const questions = body.querySelectorAll('[data-question], [data-asks-text]')
      const question = target?.closest('[data-conversation-reply]') ?? (questions.length === 1 ? body.querySelector('[data-conversation-reply]') : null)
      const choice = question?.querySelectorAll<HTMLButtonElement>('[data-choice]')[Number(event.key) - 1]
      if (!choice || choice.disabled) return
      event.preventDefault()
      choice.click()
    }
    window.addEventListener('keydown', press)
    return () => window.removeEventListener('keydown', press)
  }, [open, back])
}
