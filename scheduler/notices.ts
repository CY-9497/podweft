import { nativeNumber } from '../engine/native-address'
import { hasReference } from '../host/cli-contract'
import { decodeLedger, encodeLedger } from '../engine/codec'
import { summarize, type Notice, noticeTarget as target, matchesNotice as match } from '../engine/health'
import { withDb, uid, type Ticket } from '../engine/store'
import { mirror } from '../engine/queue'
import { permits } from '../engine/queue-policy'
import { notify } from './restart'
type Kind = Notice['kind']
type State = Notice['state'] | 'stale'
type Send = (...args: string[]) => { messageId?: string }
type Current = Parameters<typeof notify>[0] & Ticket & import('../engine/model').QueueTicket

interface Message {
  id: string
  run_id: string
  thread_id?: string
  type: string
  from_handle: string
  to_handle: string
  delivered_at?: number | string | null
  body?: string
}
// Only positive evidence can resolve an ambiguous send. An absent message in
// a paginated inbox never means delivery failed.
export function inspectNotification(file: string, item: number, job: string, mail: readonly Message[]) {
  return withDb(
    file,
    (db) => {
      const row = db.one('SELECT data FROM tickets WHERE id=?', item)
      if (!row) return false
      const t = decodeLedger<Current>(row.data)
      const n: Notice | undefined = t.jobs?.[job]?.notice
      if (!n || n.state === 'delivered' || n.state === 'pending') return false
      const current = target(t, job, n.kind, n.ref)
      if (!current || !match(n, current) || !permits(t, mirror(db, item))) return false
      const answers = mail.filter(
        (m) =>
          m.id &&
          m.run_id === n.run &&
          m.delivered_at &&
          m.from_handle === 'orca_session_id:' + n.from &&
          m.to_handle === 'orca_session_id:' + n.to &&
          (n.messageId
            ? m.id === n.messageId
            : !!n.marker && typeof m.body === 'string' && m.body.endsWith(n.marker)) &&
          (n.kind === 'restart'
            ? m.type === 'question'
            : m.thread_id === (n.replyTo ?? n.question) && ['answer', 'reply'].includes(m.type)),
      )
      if (answers.length !== 1) return false
      n.state = 'delivered'
      n.messageId = answers[0].id
      db.run(
        'UPDATE tickets SET data=? WHERE id=?',
        encodeLedger(t, { escapeUnicode: false, sortKeys: true }),
        item,
      )
      return true
    },
    'write',
  )
}

export function prepareNotice(t: Ticket, job: string, kind: Kind, ref: string) {
  const next = target(t, job, kind, ref)
  if (!next) return
  const j = t.jobs![job]
  if (j.notice?.ref === ref && j.notice.kind === kind) return
  if (
    kind === 'results' &&
    j.notice?.kind === 'restart' &&
    j.notice?.messageId &&
    j.notice?.ref === j.restartResult?.ref &&
    j.notice?.question === next.question &&
    j.notice.to === next.from &&
    j.notice.from === next.to &&
    j.notice.run === next.run &&
    j.notice.version === next.version &&
    j.notice.candidate === next.candidate
  )
    next.replyTo = j.notice.messageId
  j.notice = { ...next, marker: ' [pw-' + uid() + ']' }
}
export function deliverNotice(
  file: string,
  item: number,
  job: string,
  ref: string,
  kind: Kind,
  actor: string,
  send: Send,
  readCard?: (ticket: Ticket) => {
    number: number
    status: string
    title: string
    chat?: { id?: string }
    version: number
  },
): { state: State; note?: string } {
  // Claim once under BEGIN IMMEDIATE. No CLI calls or waits inside SQLite.
  // A crash between claim and ack leaves 'unknown', never a replayable send.
  let live: ReturnType<NonNullable<typeof readCard>> | undefined
  function change(ack?: string) {
    return withDb(
      file,
      (db) => {
        const row = db.one('SELECT data FROM tickets WHERE id=?', item)
        if (!row) return
        const t = decodeLedger<Current>(row.data)
        const now = target(t, job, kind, ref)
        const n: Notice | undefined = t.jobs?.[job]?.notice
        const card = mirror(db, item)
        if (!now || now.from !== actor || !n || !match(n, now) || !permits(t, card)) return
        if (
          live &&
          (live.number !== nativeNumber(t) ||
            live.title !== t.title ||
            live.chat?.id !== t.coordinatorChat ||
            !Number.isSafeInteger(live.version) ||
            live.version < Math.max(1, card?.nativeVersion ?? 0, t.nativeVersion ?? 0) ||
            !['in-progress', 'in_progress', 'working'].includes(live.status))
        )
          return
        if (n.state !== (ack ? 'unknown' : 'pending')) return { state: n.state }
        n.state = ack ? 'notified' : 'unknown'
        if (ack) n.messageId = ack
        db.run(
          'UPDATE tickets SET data=? WHERE id=?',
          encodeLedger(t, { escapeUnicode: false, sortKeys: true }),
          item,
        )
        return { state: n.state, t }
      },
      'write',
    )
  }
  try {
    if (readCard) {
      const prior = withDb(file, (db) => db.one('SELECT data FROM tickets WHERE id=?', item))
      if (!prior) return { state: 'stale' }
      try {
        live = readCard(decodeLedger<Ticket>(prior.data))
      } catch {
        return { state: 'pending', note: '待核对原生事项，保留未发送通知。' }
      }
      if (!live) return { state: 'pending' }
    }
    const claim = change()
    if (!claim) return { state: 'stale', note: '结果已保存，任务或会话已变化，核对原事项。' }
    if (!claim.t) return { state: claim.state }
    const t = claim.t
    const notice = t.jobs[job].notice!
    let id: string | undefined
    if (kind === 'results') {
      const c = summarize(t.jobs[job])
      const body =
        '#' +
        item +
        ' 实测结果已登记。PASS ' +
        c.passed +
        '，FAIL ' +
        c.failed +
        '，BLOCKED ' +
        c.blocked +
        '，UNTESTED ' +
        c.untested +
        '。请用 next 核对原派工、逐项结果和退出状态，确认操作结束后按原流程处理。'
      id = send(
        'orchestration',
        'reply',
        '--id',
        notice.replyTo ?? ref,
        '--run',
        t.run,
        '--body',
        body + (notice.marker ?? ''),
      )?.messageId
    } else {
      id = notify(t, job, ref, send, notice.marker)?.messageId
    }
    if (hasReference(id) && change(id)?.state === 'notified') return { state: 'notified' }
  } catch {
    // The business transaction is already durable. The command must never
    // suggest repeating a test or restart just because delivery is ambiguous.
  }
  return { state: 'unknown', note: '原结果已保存，请核对原会话收件记录，勿重复回复、重派或重启。' }
}
