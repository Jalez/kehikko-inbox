import { useState } from 'react'
import { LIMITS, inboxSayParams, sessionAddressText, type InboxOverlap } from 'kehikot-module-protocol'
import { Button, Textarea } from 'kehikot-module-protocol/client/ui'
import { sentence, type InboxApi } from '../wire/inbox-api'

export function Write({ api, overlaps, close }: { api: InboxApi; overlaps: InboxOverlap[]; close(sent: boolean): void }) {
  const [module, setModule] = useState('')
  const [session, setSession] = useState('')
  const [body, setBody] = useState('')
  const [sending, setSending] = useState(false)
  const [why, setWhy] = useState('')
  const sessions = new Map(overlaps.flatMap(pair => [pair.one, pair.with]).map(ref => [sessionAddressText(ref), ref]))
  const message = inboxSayParams.safeParse({ to: { module: module.trim(), session: session.trim() }, body })
  async function send() {
    if (!message.success || sending) return
    setSending(true)
    setWhy('')
    try {
      const result = await api.say(message.data.to, message.data.body)
      if (result.outcome === 'sent') close(true)
      else setWhy(result.why || 'Kehikot did not send it.')
    } catch (error) {
      setWhy(sentence(error))
    } finally {
      setSending(false)
    }
  }
  return (
    <form className="flex min-h-0 flex-col gap-2 overflow-y-auto p-2 text-xs" onSubmit={event => {
      event.preventDefault()
      void send()
    }}>
      <p>Write to a session in this project. Questions stay open.</p>
      {sessions.size > 0 && (
        <label>Sessions sharing work
          <select className="block w-full rounded border p-1" disabled={sending} value={sessionAddressText({ module, session })} onChange={event => {
            const ref = sessions.get(event.target.value)
            setModule(ref?.module ?? '')
            setSession(ref?.session ?? '')
          }}>
            <option value="">Enter an address below</option>
            {[...sessions].map(([key, ref]) => <option key={key} value={key}>{ref.name || ref.module} · {ref.session}</option>)}
          </select>
        </label>
      )}
      <label>Module ID
        <input autoFocus className="block w-full rounded border p-1" placeholder="Enter the recipient’s module ID" value={module} disabled={sending} onChange={event => setModule(event.target.value)} />
      </label>
      <label>Session ID
        <input className="block w-full rounded border p-1" value={session} disabled={sending} onChange={event => setSession(event.target.value)} />
      </label>
      <Textarea aria-label="Message" placeholder="Message…" value={body} maxLength={LIMITS.MESSAGE_BODY} disabled={sending} onChange={event => setBody(event.target.value)} />
      {why && <p role="alert">{why}</p>}
      <div className="flex justify-between">
        <Button type="button" size="sm" variant="ghost" disabled={sending} onClick={() => close(false)}>Cancel</Button>
        <Button type="submit" size="sm" disabled={sending || !message.success}>Send</Button>
      </div>
    </form>
  )
}
