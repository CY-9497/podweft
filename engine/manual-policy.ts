import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { LEAD } from './labels'
import type { Destination, NativeCard, QueueTicket } from './model'
import { CLOSED } from './queue-policy'
import { mirror, pending } from './queue'
import { iso, withDb, type Store } from './store'

interface Workspace {
  kind?: string
  branch?: string
  path?: string
  head?: string
  mode?: string
  removed?: boolean
  preserved?: Record<string, string | null>
}
export interface ManualTask extends QueueTicket {
  workspace?: Workspace
  workspaceWait?: { mode: string; branch?: string }
  pausedWorkspace?: Workspace
  rev?: number
  environment?: string
  policyHash?: string
  chats?: Record<string, string>
  usedChats?: string[]
  handoffs?: unknown
  opsGrant?: unknown
  opsApproval?: unknown
  temporary?: unknown
  approval?: unknown
  changeDraft?: unknown
}
export interface Card {
  number: number
  title: string
  updatedAt: number
  status: string
  version: number
  chat: { id: string }
  owner: { botId: string }
  event: number
  at: number
  manual: boolean
}
type OwnerEvent = Card & { status: 'done' | 'canceled' | 'planned' | 'paused' }
interface Candidate {
  owner: string
  task: ManualTask
  card: OwnerEvent
}
export interface Releases {
  released: number[]
  held: number[]
  wake: Destination[]
  unavailable?: boolean
}

export const cardPath = (cache: string) => join(cache, 'bot-items.sqlite')
const ownerOf = (db: Store): string | undefined => db.one("SELECT data FROM config WHERE name='bot'")?.data
const populated = (v: unknown) => (v && typeof v === 'object' ? Object.keys(v).length > 0 : !!v)

export function current(db: Store, owner: string, t: ManualTask): Card | null {
  const found = db.all(
    'SELECT i.status,i.version,i.updated_at updatedAt,i.title,i.chat_id chat,e.id event,e.created_at at, ' +
      "json_extract(e.actor,'$.kind') actor,json_extract(e.data,'$.to') target " +
      'FROM items i JOIN item_events e ON e.id=(' +
      "SELECT max(id) FROM item_events WHERE item_uid=i.uid AND kind='status') " +
      'WHERE i.owner_bot_id=? AND i.number=?',
    owner,
    t.item,
  )
  const r = found[0]
  if (found.length !== 1 || !r.chat || r.chat !== t.coordinatorChat || r.title !== t.title) return null
  return {
    number: t.item,
    title: t.title,
    chat: { id: r.chat },
    owner: { botId: owner },
    status: r.status,
    version: r.version,
    updatedAt: r.updatedAt,
    event: r.event,
    at: r.at,
    manual: r.actor === 'owner' && r.status === r.target,
  }
}

export function idle(cache: string, t: ManualTask) {
  const chats = new Set([...(t.usedChats ?? []), ...Object.values(t.chats ?? {}), t.coordinatorChat])
  return withDb(join(cache, 'agent-session-domain.db'), (db) =>
    [...chats].every(
      (c) =>
        !!c &&
        db.one(
          "SELECT json_extract(record_json,'$.lastTurn.state') state FROM agent_session_records WHERE session_id=?",
          c,
        )?.state === 'settled',
    ),
  )
}

export function eligible(t: ManualTask) {
  const w = t.workspace
  return (
    w?.kind === 'primary' &&
    (w.mode === 'write' || w.mode === 'read') &&
    !w.removed &&
    !!t.coordinatorChat &&
    !CLOSED.has(t.stage) &&
    !t.externalClosure
  )
}
export function matchesOwner(t: ManualTask, card: Card | null, m?: NativeCard): card is OwnerEvent {
  return (
    !!card?.manual &&
    ['done', 'canceled', 'planned', 'paused'].includes(card.status) &&
    (CLOSED.has(card.status) || (t.stage !== 'paused' && !!t.startedNative)) &&
    card.version >= Math.max(t.nativeVersion ?? 0, m?.nativeVersion ?? 0) &&
    m?.title === t.title &&
    m.chat === t.coordinatorChat &&
    card.at >= Date.parse(t.created ?? '')
  )
}

export function candidates(db: Store, cache: string, tasks: readonly ManualTask[]) {
  const owner = ownerOf(db)
  if (!owner) return []
  return withDb(cardPath(cache), (cards) => {
    const result: Candidate[] = []
    for (const task of tasks) {
      if (!eligible(task)) continue
      const card = current(cards, owner, task)
      if (matchesOwner(task, card, mirror(db, task.item))) result.push({ owner, task, card })
    }
    return result
  })
}

export function releasable(cache: string, t: ManualTask) {
  const blockers = [
    t.jobs,
    t.checkStop,
    t.handoffs,
    t.opsRunning,
    t.opsGrant,
    t.opsApproval,
    t.integrationOwner,
    t.temporary,
    t.recoveryLimit,
    t.approval,
    t.changeDraft,
  ]
  return Number.isSafeInteger(t.rev) && !blockers.some(populated) && idle(cache, t)
}

interface ReconcileOptions {
  safe: (t: ManualTask) => boolean
  reviewed?: (t: ManualTask) => boolean
  importCard: (card: Card) => void
  encode: (data: unknown) => string
  now: () => string
}

// Both hosts call this under the ledger write lock. The native database is
// external to that lock, so take a fresh read after the potentially slow Git checks.
export function reconcile(
  db: Store,
  cache: string,
  expected: readonly Candidate[],
  tasks: readonly ManualTask[],
  options: ReconcileOptions,
): Releases {
  const owner = ownerOf(db)
  const result: Releases = { released: [], held: [], wake: [] }
  if (!owner) return result
  const byId = new Map(tasks.map((t) => [t.item, t]))
  for (const old of expected) {
    const item = old.task.item
    const t = byId.get(item)
    if (owner !== old.owner || !t || !isDeepStrictEqual(t, old.task)) continue
    const lookup = () => withDb(cardPath(cache), (cards) => current(cards, owner, t))
    const card = lookup()
    const m = mirror(db, item)
    if (!matchesOwner(t, card, m) || !isDeepStrictEqual(card, old.card)) continue
    const token = 'manual-state-' + item + '-' + card.event
    if (db.one('SELECT 1 FROM events WHERE token=?', token)) continue
    const allow = options.safe(t)
    if (!isDeepStrictEqual(lookup(), card)) continue
    if (allow || card.version > (m?.nativeVersion ?? 0)) options.importCard(card)
    if (!allow || t.rev == null) {
      result.held.push(item)
      continue
    }
    const status = card.status
    const pause = status === 'planned' || status === 'paused'
    const audit = {
      op: 'manual-state',
      event: token,
      item,
      version: t.version,
      rev: t.rev,
      nativeVersion: card.version,
      nativeEvent: card.event,
      prior: t.stage,
      status,
      source: 'owner',
      head: t.workspace?.head,
      reviewed: options.reviewed?.(t) ?? false,
      ...(!pause && { externalClosure: status }),
    }
    delete t.slotWait
    delete t.accountWait
    delete t.waitingGrant
    delete t.workspaceWait
    if (pause) {
      t.pausedWorkspace = t.workspace
      delete t.workspace
      Object.assign(t, {
        stage: 'paused',
        previous: 'plan',
        next: '用户已暂停，恢复后重新核对基线并申请工作区',
      })
    } else {
      Object.assign(t, {
        stage: status,
        externalClosure: true,
        next: '原生事项由用户结束，保留代码与历史，未判验收通过',
      })
    }
    const rev = t.rev + 1
    Object.assign(t, {
      updated: iso(Number(card.updatedAt)),
      nativeVersion: card.version,
      rev,
      synced: rev,
      owner: LEAD,
    })
    db.run('UPDATE tickets SET data=? WHERE id=?', options.encode(t), item)
    db.run(
      'INSERT INTO events(token,item,ts,data) VALUES(?,?,?,?)',
      token,
      item,
      options.now(),
      options.encode(audit),
    )
    result.released.push(item)
  }
  return result
}

interface ChatList {
  bot?: string
  chats?: { id: string; closed?: boolean; home?: boolean }[]
}
export function activeChild(listing: ChatList, chat: string) {
  return listing.bot === LEAD && listing.chats?.some((c) => c.id === chat && !c.closed && !c.home)
}
export function readyText(t: ManualTask) {
  const req = t.workspaceWait!
  const hint = req.branch ? '沿用本单已确认的分支并传 branch 和 reviewed=true。' : '沿用本单已确认分支。'
  return (
    '[RD-READY] #' +
    t.item +
    ' v' +
    t.version +
    ' 主工作区已可重新申请。仅续办原事项和原 Run。按 next 核实原授权和当前基线；指南变化时先按需核对并登记 guides。在原会话按 mode=' +
    req.mode +
    ' 重试 workspace，' +
    hint +
    '保留全部既有修改，不另开工作树。成功后按原计划继续，已接手或状态改变则忽略。无需回复通知方。'
  )
}

// Commit verify before calling the host. A timeout or a receipt for a different
// session leaves the claim in place, never pending for automatic replay.
export function claimWake(
  db: Store,
  cache: string,
  target: Destination,
  tasks: readonly ManualTask[],
  ready: readonly Destination[],
) {
  const record = pending(db).find((r) => r.status === 'pending' && isDeepStrictEqual(r.target, target))
  if (!record || !ready.some((d) => isDeepStrictEqual(d, target))) return { error: 'stale' } as const
  const t = tasks.find((v) => v.item === target.item)
  const owner = ownerOf(db)
  if (!t?.workspaceWait || !owner || t.coordinatorChat !== target.coordinatorChat)
    return { error: 'blocked' } as const
  const card = withDb(cardPath(cache), (cards) => current(cards, owner, t))
  if (
    !card ||
    !['working', 'waiting', 'in_progress', 'in-progress'].includes(card.status) ||
    [t.jobs, t.checkStop, t.approval].some(populated)
  )
    return { error: 'blocked' } as const
  if (!idle(cache, t)) return { error: 'busy' } as const
  const id: string = record.id
  db.put('wake:' + id, { ...record, status: 'verify' })
  return { id, text: readyText(t) }
}
interface Response {
  status?: string
  receipt?: { orcaSessionId?: string; requestId?: string }
}
export function accepted(out: Response, chat: string) {
  return out.status === 'accepted' && out.receipt?.orcaSessionId === chat ? out.receipt.requestId : undefined
}
export function markSent(db: Store, id: string, requestId: string) {
  const record = pending(db).find((r) => r.id === id && r.status === 'verify')
  if (record) db.put('wake:' + id, { ...record, status: 'sent', requestId })
}
