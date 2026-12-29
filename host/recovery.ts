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
    const inbox = await run('orchestration', 'inbox', '--run', target.run, '--full', '--limit', '100')
    if (!Array.isArray(inbox?.messages)) return { status: 'unavailable' }
    // A pause, approval or reassignment can arrive during the CLI call.
    if (!current()) return { status: 'changed' }
    const matched = inspectNotification(p.db, item, target.job, inbox.messages)
    return { status: matched ? 'verified' : 'unconfirmed' }
  } catch {
    // Older hosts may not support reading the original inbox. Keep the
    // original result and leave manual inspection available.
    return { status: 'unavailable' }
  }
}
