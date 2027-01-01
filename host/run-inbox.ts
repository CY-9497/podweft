import type { InboxMessage } from './orchestration-reply'
import { CliShapeError } from './cli-contract'

// Orca's inbox is newest-first and has no cursor. Widen only on a miss.
// Use a fresh snapshot each time: merging overlapping pages could turn a
// single receipt into several, or retain evidence the host no longer returns.
export const inboxLimits = [100, 500, 2000, 8000] as const
export function inboxArgs(run: string, limit: number) {
  return ['orchestration', 'inbox', '--run', run, '--full', '--limit', String(limit)]
}
export function inboxRows(box: { messages?: InboxMessage[] }): InboxMessage[] {
  if (!Array.isArray(box?.messages)) throw new CliShapeError('messages')
  return box.messages
}
export function readInbox(
  cli: (...args: string[]) => { messages?: InboxMessage[] },
  run: string,
  found: (messages: InboxMessage[]) => boolean,
) {
  let rows: InboxMessage[] = []
  for (const limit of inboxLimits) {
    rows = inboxRows(cli(...inboxArgs(run, limit)))
    if (rows.length < limit || found(rows)) break
  }
  return rows
}
