import { itemStatus } from '../host/item-status'
import { nativeOwner, nativeNumber, legacyOwner } from '../engine/native-address'
import { publishedTeams } from '../engine/team-scope'
import { LEAD } from '../engine/labels'
import { isDeepStrictEqual } from 'node:util'
import { decision, health } from '../engine/health'
import { decodeLedger } from '../engine/codec'
import { CLOSED, HOLD } from '../engine/queue-policy'
import { waits } from './assignment'
import { ensure, nonempty, ValueError } from './collections'
import type { LedgerTask } from './commands'
import { cli, HOME, MANAGER, type Executable } from './coord-host'
import { rows } from './queries'
import { withLedger } from './ledger'
import { PHASES } from './roles'
import type { Connection } from './runtime'
import { native, prerequisites } from './schedule'

export const PREFIX = 'recovery-notice:'
export interface RecoveryCard {
  number: number
  title: string
  status: string
  version: number
  owner?: { botId: string }
  assignee?: { botId: string; kind: string }
  chat?: { id: string; gone?: boolean }
  snoozedUntil?: number
}
interface Page {
  botName?: string
  botId?: string
  items?: RecoveryCard[]
  nextCursor?: string
  cursor?: string
}
type Cards = Record<number, RecoveryCard>
export type NoticeStatus = 'verify' | 'notified' | 'checking' | 'reported' | 'resolved'
export interface Notice {
  item: number
  status: NoticeStatus
  notice: string
  signature: ReturnType<typeof signature>
  owner: string
  nativeVersion: number
  at: string
  message?: string
  outcome?: string
  confirmed?: boolean
  updated?: string
  proof?: string
}
type Action = 'hold' | 'review' | 'inspect'
export interface Inspection {
  nativeNumber?: number
  item: number
  status: Action | NoticeStatus
  reason: string
  stage?: string
  rev?: number
  jobs?: number
  unattached?: number
  checkStop?: number
  handoffs?: ReturnType<typeof health>
  decision?: ReturnType<typeof decision>
  notice?: string
  noticeStatus?: NoticeStatus
  message?: string
  outcome?: string
}

export function inventory(exe: Executable, name = MANAGER, expected?: string): [string, Cards] {
  const args = ['bot', 'item', 'list', '--bot', expected ?? name, '--all', '--limit', '100']
  const cards: Cards = {}
  const seen = new Set<string>()
  let owner: string | undefined, cursor: string | undefined
  while (true) {
    const page: Page = cli(exe, ...args, ...(cursor ? ['--cursor', cursor] : []))
    if (
      page.botName !== name ||
      (expected && page.botId !== expected) ||
      !page.botId ||
      (owner && page.botId !== owner)
    )
      throw new ValueError('负责人身份发生变化')
    owner = page.botId
    if (!Array.isArray(page.items)) throw new ValueError('未能核实原生事项列表')
    for (const card of page.items) {
      const n = card.number
      ensure(
        Number.isSafeInteger(n) && n > 0 && !Object.hasOwn(cards, n),
        '分页存在重复或无效事项，请重新只读核对',
      )
      cards[n] = card
    }
    cursor = page.nextCursor || page.cursor
    if (!cursor) return [owner, cards]
    ensure(!seen.has(cursor), '原生事项分页游标重复')
    seen.add(cursor)
  }
}

export function check_owner(db: Connection, owner: string) {
  const row = db.one("SELECT data FROM config WHERE name='bot'")
  ensure(
    !row ||
      row.data === owner ||
      publishedTeams(db).some((s) => s.bots[LEAD]?.id === owner) ||
      rows(db).some((t) => nativeOwner(t) === owner),
    '台账属于其他负责人，请核对本机团队',
  )
}
export function signature(t: LedgerTask) {
  return [t.coordinatorChat ?? null, t.run, t.version, t.rev] as const
}
export function noticeFor(db: Connection, item: number) {
  const row = db.one('SELECT data FROM config WHERE name=?', PREFIX + item)
  return row && decodeLedger<Notice>(row.data)
}

export function disposition(
  db: Connection,
  t: LedgerTask,
  card: RecoveryCard | undefined,
  owner: string,
  live: ReadonlySet<string>,
  data: readonly LedgerTask[],
): [Action, string] {
  const { stage, coordinatorChat: chat } = t
  if (CLOSED.has(stage)) return ['review', '本地已结，核对原生状态或待回收工作区']
  if (HOLD.has(stage) || nonempty(t.recoveryLimit)) return ['hold', PHASES[stage] ?? stage]
  if (!Object.hasOwn(PHASES, stage)) return ['review', '阶段未知']
  if (!card || card.number !== nativeNumber(t) || (nativeOwner(t) && nativeOwner(t) !== owner))
    return ['review', '缺少对应原生卡']
  if (card.owner?.botId !== owner || card.assignee?.botId !== owner || card.assignee.kind !== 'bot')
    return ['review', '卡片归属或指派不符']
  if (!chat || !live.has(chat) || card.chat?.id !== chat || card.chat.gone)
    return ['review', '原协调会话未确认或已变更']
  if (!t.run) return ['review', '未绑定 Run，先查已有记录']
  if (card.title !== t.title) return ['review', '原生标题变化']
  if (card.snoozedUntil && card.snoozedUntil > Date.now()) return ['hold', '原生事项暂缓']
  const status = itemStatus(card.status ?? '')
  if (['needs-you', 'canceled', 'done'].includes(status)) return ['hold', '原生 ' + status]
  if (status === 'planned' && (stage !== 'queued' || t.startedNative)) return ['hold', '原生计划中，核实暂停']
  if (status === 'waiting' && !nonempty(waits(t)) && !nonempty(t.workspaceWait))
    return ['hold', '等待外部条件']
  if (!['in-progress', 'planned', 'waiting'].includes(status)) return ['review', '原生状态未知']
  if (!Number.isSafeInteger(card.version) || card.version < 1) return ['review', '原生版本未知']
  const mirrored = native(db, t.item).nativeVersion
  if ((t.nativeVersion ?? 0) > card.version || (mirrored ?? 0) > card.version)
    return ['review', '原生版本过旧']
  if (t.nativeVersion != null && card.version !== t.nativeVersion)
    return ['review', '原生卡有未核实的更新，先比对活动与原单']
  if (status === 'planned' && card.version !== t.nativeVersion)
    return ['review', '原生计划状态未同步，先辨明是否主动暂停']
  if (prerequisites(t, data).length && !nonempty(t.jobs) && !nonempty(t.checkStop))
    return ['hold', '等待前置事项或版本确认']
  return ['inspect', '仅通知原协调者核对在途、检查点和实际结果']
}

export function classify(
  db: Connection,
  t: LedgerTask,
  card: RecoveryCard | undefined,
  owner: string,
  live: ReadonlySet<string>,
  data: readonly LedgerTask[],
): Inspection {
  const [status, reason] = disposition(db, t, card, owner, live, data)
  const jobs = Object.values(t.jobs)
  const result: Inspection = {
    item: t.item,
    ...(nativeNumber(t) !== t.item ? { nativeNumber: nativeNumber(t) } : {}),
    stage: t.stage,
    rev: t.rev,
    status,
    reason,
    jobs: jobs.length,
    unattached: jobs.filter((j) => !j.ref).length,
    checkStop: Object.keys(t.checkStop ?? {}).length,
  }
  const handoffs = health(t)
  if (handoffs.length) result.handoffs = handoffs
  const next = decision(t)
  if (next) result.decision = next
  const rec = noticeFor(db, t.item)
  if (!rec || rec.status === 'resolved') return result
  result.notice = rec.notice
  result.noticeStatus = rec.status
  if (rec.message) result.message = rec.message
  if (rec.outcome) result.outcome = rec.outcome
  if (status !== 'inspect') return result
  if (
    (rec.status === 'verify' || rec.status === 'notified') &&
    (!isDeepStrictEqual(rec.signature, signature(t)) || rec.nativeVersion !== card?.version)
  )
    return { ...result, status: 'review', reason: '原通知已过期，核实原消息后处理' }
  return { ...result, status: rec.status, reason: '已有恢复记录，请核实原消息和回执' }
}

interface Intake {
  nativeOwner?: string
  planning?: { team?: string }
  intakeId: string
  delivery?: string
  coordinatorChat?: string
  sentRef?: string
}
export function discover(owner: string, cards: Cards, live: ReadonlySet<string>) {
  return withLedger(HOME, false, (db) => {
    check_owner(db, owner)

    const data = rows(db)
    const legacy = legacyOwner(db)
    const teams = new Map(publishedTeams(db).map((s) => [s.team, s.bots[LEAD]?.id]))
    const mine = data.filter((t) => (nativeOwner(t) ?? legacy ?? owner) === owner)
    const known = new Set(mine.map(nativeNumber))
    const bound = new Set(data.map((t) => t.intakeId))
    const starting: Intake[] = []
    for (const row of db.all("SELECT data FROM config WHERE name LIKE 'intake:%'")) {
      const intake = decodeLedger<Intake>(row.data)
      if (bound.has(intake.intakeId)) continue
      if ((intake.nativeOwner ?? teams.get(intake.planning?.team ?? '') ?? legacy ?? owner) !== owner)
        continue
      const entry: Intake = { intakeId: intake.intakeId }
      for (const key of ['delivery', 'coordinatorChat', 'sentRef'] as const)
        if (Object.hasOwn(intake, key)) entry[key] = intake[key]
      starting.push(entry)
    }
    const items: Inspection[] = []
    let closed = 0
    for (const t of mine) {
      const card = cards[nativeNumber(t)]
      const workspace: { kind?: string; removed?: boolean } | undefined = nonempty(t.temporary)
        ? t.temporary
        : t.workspace
      const cleanup = workspace?.kind === 'temporary' && !workspace.removed
      if (CLOSED.has(t.stage) && !cleanup && (!card || card.status === t.stage)) {
        const rec = noticeFor(db, t.item)
        if (!rec || !['verify', 'notified', 'checking'].includes(rec.status)) {
          closed++
          continue
        }
      }
      items.push(classify(db, t, card, owner, live, data))
    }
    // Object keys are strings. Compare the numeric item on the card with the
    // ledger id, or every bound card will also show up as native-only.
    for (const card of Object.values(cards)) {
      if (!known.has(card.number) && !CLOSED.has(card.status))
        items.push({ item: card.number, status: 'review', reason: '仅原生事项，核实原聊天，不重复建单' })
    }
    const pendingReports = db
      .all('SELECT data FROM config WHERE name LIKE ?', PREFIX + '%')
      .map((r) => decodeLedger<Notice>(r.data))
      .filter((r) => r.owner === owner && r.status === 'reported' && !r.confirmed)
      .map(({ item, notice, message, outcome, updated }) => ({ item, notice, message, outcome, updated }))
    return { items, starting, closed, pendingReports }
  })
}
