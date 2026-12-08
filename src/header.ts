import { headerItemsSchema, type HeaderItem, type PressValue } from 'kehikot-module-protocol'

import { SHOWS, type Filter, type Show } from './inbox.ts'

/**
 * The Inbox's header (`kehikot.header`): what it shows, one switch, the module's own state, kept per
 * container by the client's kept view. Where its items are from is the container's scope (This computer,
 * Project, Space), chosen in the container's menu as for every module: not a switch here. A count is
 * never in a label: that is the footer's.
 */
export function headerItems(filter: Filter, tooOld = false): HeaderItem[] {
  if (tooOld) return headerItemsSchema.parse([])
  return headerItemsSchema.parse([
    {
      kind: 'switch',
      id: 'show',
      label: 'Show',
      value: filter.show,
      options: [
        { id: 'all', label: 'Everything' },
        { id: 'needs', label: 'Needs you only' },
      ],
      agents: true,
    },
  ])
}

/** A header press, as the new filter or the sentence that refuses it. */
export function pressHeader(filter: Filter, item: string, value: PressValue | undefined): Filter | string {
  if (item === 'show') {
    if (typeof value === 'string' && (SHOWS as readonly string[]).includes(value)) return { ...filter, show: value as Show }
    return 'Show is Everything or Needs you only.'
  }
  if (item === 'where') return 'Where the Inbox’s items are from is its container’s scope: This computer, Project or Space, in the container’s menu.'
  return `Inbox has nothing called "${item.slice(0, 40)}" to press.`
}
