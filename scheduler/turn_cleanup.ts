import { botName } from '../engine/role-binding'
import { isDeepStrictEqual } from 'node:util'
import { Store } from '../engine/store'
import { CLOSED, HOLD } from '../engine/queue-policy'
import { waits } from './assignment'
import { CliError, Exit, nonempty, ValueError } from './collections'
import * as coord from './coord-host'
import type { LedgerTask } from './commands'
import { import_native } from './native-cards'
import { tickets } from './projects'
import { rows as readTasks } from './queries'
import { Connection, joinPath, transaction, type FilePath } from './runtime'
import { available, native, notifications, policy } from './schedule'
import { now, dump } from './task-helpers'
import { apply as applyTransition } from './transition'
import type { DispatchJob, TransitionEvent } from './transition-types'

const exclusiveFields = [
  'accountPool',
  'account',
  'parentRef',
  'taskId',
  'buildTool',
  'before',
  'after',
] as const
export function readonly(t: { workspace?: { mode?: string } }, j: Partial<DispatchJob>) {
  return (
    t.workspace?.mode === 'read' &&
    !!j.resources?.length &&
    j.resources.every((resource) => resource.startsWith('slot:') || resource.startsWith('service-read:')) &&
    !exclusiveFields.some((field) => nonempty(j[field])) &&
    (j.environmentMode == null || j.environmentMode === 'read') &&
    (j.dataMode == null || j.dataMode === 'read')
  )
}
// Match the platform no-answer response to the original question, not a subject or keyword.
interface Message {
  id: string
  run_id: string
  type: string
  thread_id?: string
  sequence: number
  from_handle: string
  to_handle: string
  delivered_at?: unknown
  payload?: unknown
  body?: string
}
export function receipt(
  t: { coordinatorChat?: string; run?: string; teamScope?: import('../engine/role-binding').TeamScope },
  j: { chat?: string; role: string; ref?: string },
  mail: Message[],
) {
  if (!j.ref || !j.chat || !t.coordinatorChat || !t.run) return null
  const source = 'orca_session_id:' + t.coordinatorChat,
    dest = 'orca_session_id:' + j.chat
  const sent = mail.filter(
    (m) =>
      m.id === j.ref &&
      m.run_id === t.run &&
      m.type === 'question' &&
      m.from_handle === source &&
      m.to_handle === dest,
  )
  if (sent.length !== 1) return null
  const replies = mail.filter((m) => m.thread_id === j.ref && m.id !== j.ref)
  // Older Orca versions supply no dedicated reason. Only the exact host
  // marker after ordinary progress is conclusive, never an actual answer.
  const text =
    botName(t, j.role) +
    ' ended its turn without answering your question, so do it yourself or tell your owner that ' +
    botName(t, j.role) +
    " couldn't take it."
  const markers = replies.filter((m) => m.body === text)
  if (
    markers.length !== 1 ||
    !markers[0].delivered_at ||
    replies.some(
      (m) =>
        m.run_id !== t.run ||
        m.type !== 'status' ||
        m.from_handle !== dest ||
        ![source, 'run:' + t.run].includes(m.to_handle) ||
        nonempty(m.payload) ||
        !(m.sequence > sent[0].sequence && m.sequence <= markers[0].sequence),
    )
  )
    return null
  return markers[0].id
}

interface Proof {
  card: coord.Card
  reply: string
}
export function probe(
  exe: coord.Executable,
  t: LedgerTask,
  j: DispatchJob,
): Proof | { inspect: string } | null {
  const box: { messages?: Message[] } = coord.cli(
    exe,
    'orchestration',
    'inbox',
    '--run',
    t.run,
    '--full',
    '--limit',
    100,
  )
  if (!Array.isArray(box.messages)) throw new ValueError('缺少字段 messages')
  const reply = receipt(t, j, box.messages)
  if (!reply) return null
  if (!readonly(t, j)) return { inspect: '有写入或身份等资源，保留占用' }
  const page: { bot?: string; truncated?: boolean; chats?: coord.Chat[] } = coord.cli(
    exe,
    'bot',
    'chats',
    '--bot',
    botName(t, j.role),
    '--all',
  )
  if (page.bot !== botName(t, j.role) || page.truncated) return null
  if (!Array.isArray(page.chats)) throw new ValueError('缺少字段 chats')
  if (page.chats.some((row) => row.id === j.chat && !row.closed))
    return { inspect: '聊天仍可用，核实后由原协调者处理' }
  try {
    coord.cli(exe, 'agent', 'show', 'orca_session_id:' + j.chat)
    return { inspect: '仍能定位会话，请核查执行状态' }
  } catch (error) {
    if (!(error instanceof CliError) || error.code !== 'agent_unknown') throw error
  }
  const card = coord.manager_item(exe, t, true)
  return card.title === t.title ? { card, reply } : null
}
export function retire(db: Connection, expected: LedgerTask, key: string, proof: Proof) {
  const t = tickets(db)[expected.item]
  if (
    !t ||
    !isDeepStrictEqual(t, expected) ||
    CLOSED.has(t.stage) ||
    HOLD.has(t.stage) ||
    nonempty(t.approval)
  )
    return false
  const j = t.jobs[key]
  if (!j || !readonly(t, j) || !j.chat || !j.ref) return false
  const queued = waits(t)
  const groups = [t.jobs, queued, t.handoffs ?? {}, t.checkStop ?? {}]
  if (
    groups.some((group) =>
      Object.values<{ parentRef?: string }>(group).some((child) => child.parentRef === j.ref),
    )
  )
    return false
  const { card, reply } = proof
  if (card.version < (native(db, t.item).nativeVersion ?? 0)) return false
  const closed = card.status === 'done' || card.status === 'canceled'
  if (closed && (Object.keys(t.jobs).length > 1 || [queued, t.checkStop, t.handoffs].some(nonempty)))
    return false
  const before = available(db, readTasks(db))
  import_native(db, { botId: card.owner?.botId, items: [card] })
  const note = '原岗位本轮无答复且会话已失效。只读名额已释放，未交付。'
  const ts = now()
  const event: TransitionEvent<'release'> & { externalClosure?: string; event: string } = {
    op: 'release',
    job: key,
    item: t.item,
    rev: t.rev,
    version: t.version,
    ref: j.ref,
    event: 'orphan-' + reply,
    confirmed: true,
    completed: false,
    note,
    source: 'scheduler',
    replyRef: reply,
  }
  applyTransition(t, event, readTasks(db), db)
  t.rev++
  t.updated = ts
  t.nativeVersion = card.version
  if (closed) {
    delete t.checkStop
    t.stage = card.status === 'done' ? 'done' : 'canceled'
    t.synced = t.rev
    t.owner = coord.MANAGER
    t.externalClosure = true
    t.next = '原生事项已结束。本轮缺少交付证据，未判通过。'
    event.externalClosure = card.status
  } else t.next = note + '原负责人核实检查点后按 checked 接续。'
  const store = new Store(db.db)
  store.run('UPDATE tickets SET data=? WHERE id=?', dump(t), t.item)
  store.run('INSERT INTO events VALUES(?,?,?,?)', event.event, t.item, ts, dump(event))
  notifications(db, before, available(db, readTasks(db)))
  return true
}

function snapshot(home: FilePath, pressure: boolean) {
  const db = new Connection(joinPath(home, 'state.sqlite'), { readOnly: true })
  try {
    const rows = Object.values(tickets(db))
    if (pressure && rows.reduce((n, t) => n + Object.keys(t.jobs).length, 0) < policy(db).maxExecutors)
      return []
    return rows
  } finally {
    db.finish(false)
  }
}

function release(home: FilePath, t: LedgerTask, key: string, proof: Proof) {
  const db = transaction(home)
  let success = false
  try {
    const released = retire(db, t, key, proof)
    success = true
    return released
  } finally {
    db.finish(success)
  }
}

interface Inspection {
  item: number
  job: string
  inspect?: string
  released?: boolean
  eligible?: boolean
  native?: string
}
// Orca I/O happens outside SQLite write transactions. Unknowns never free a slot.
export function inspect(
  home: FilePath,
  exe: coord.Executable = null,
  apply = false,
  only: number | null = null,
  pressure = false,
) {
  const out: Inspection[] = []
  for (const t of snapshot(home, pressure)) {
    if ((only && only !== t.item) || !t.coordinatorChat) continue
    for (const [key, j] of Object.entries(t.jobs)) {
      if (!j.ref || !j.chat) continue
      const info: Inspection = { item: t.item, job: key }
      try {
        if (pressure) {
          const start = Date.parse(j.progressAt || j.since || '')
          if (!Number.isFinite(start)) throw new ValueError('日期格式不正确')
          if (Date.now() - start < 300000) continue
        }
        const proof = probe(exe, t, j)
        if (!proof) continue
        if ('inspect' in proof) info.inspect = proof.inspect
        else if (apply) info.released = release(home, t, key, proof)
        else {
          info.eligible = true
          info.native = proof.card.status
        }
      } catch (error) {
        if (error instanceof Exit) throw error
        info.inspect = '证据不足，保留原占用'
      }
      out.push(info)
    }
  }
  return out
}
