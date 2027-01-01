import { inboxLimits, inboxArgs, inboxRows } from './run-inbox'
import { openChat, readCards } from '../engine/ledger'
import type { recoveryTargets, RecoveryRequest, RecoveryResult } from '../engine/recovery'
import type { Cli, Paths } from '../engine/store'
import { inspectNotification } from '../scheduler/notices'

// Accept only an opaque row key and an offered action. Never accept a chat,
// message, job, run or inbox payload from a panel.
export async function recoverHandoff(
  p: Paths,
  { item, key, action }: RecoveryRequest,
  run: Cli,
): Promise<RecoveryResult> {
  function current() {
    let target: ReturnType<typeof recoveryTargets>[number] | undefined
    readCards(p, 'run', item, (rows) => {
      target = rows.find(
        ({ view }) =>
          view.key === key && (action === 'inbox' ? view.inbox : !!view.action && view.action === action),
      )
    })
    return target
  }
  try {
    const target = current()
    if (!target) return { status: 'changed' }
    if (action !== 'verify') {
      if (!target.chat) return { status: 'changed' }
      return { status: (await openChat(p, item, target.chat, run)) ? 'opened' : 'unavailable' }
    }
    if (!target.run || !target.job || target.run.startsWith('-')) return { status: 'unavailable' }
    for (const limit of inboxLimits) {
      const messages = inboxRows(await run(...inboxArgs(target.run, limit)))
      // Check again after every read, even if an item changed mid-search.
      if (!current()) return { status: 'changed' }
      if (inspectNotification(p.db, item, target.job, messages)) return { status: 'verified' }
      if (messages.length < limit) break
    }
    return { status: 'unconfirmed' }
  } catch {
    // Older hosts may not support reading the original inbox. Keep the
    // original result and leave manual inspection available.
    return { status: 'unavailable' }
  }
}
