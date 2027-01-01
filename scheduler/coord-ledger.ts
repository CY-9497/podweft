import { itemStatus } from '../host/item-status'
import { nativeOwner, nativeNumber } from '../engine/native-address'
import { decodeLedger } from '../engine/codec'
import { CLOSED } from '../engine/queue-policy'
import { ensure, int, ValueError } from './collections'
import { HOME, type Card, type Chat } from './coord-host'
import { val } from './fields'
import { import_native } from './native-cards'
import { waits } from './assignment'
import * as projects from './projects'
import { rows } from './queries'
import type { Connection } from './runtime'
import { withLedger as transaction } from './ledger'
import { available } from './schedule'
import { dump, now } from './task-helpers'
import type { Planning as RoutingOptions } from './routing-strategy'

export function withLedger<T>(work: (db: Connection) => T): T {
  return transaction(HOME, true, work)
}

export interface Planning extends RoutingOptions {
  workflowTag?: string
  team?: string
  decisionGrant?: import('./commands').UserGrant
  environment?: string
  relatedItem?: number
  mode?: string
  scopeReason?: string
  independentRequired?: boolean
  topic?: string
}
export interface IntakeInput extends Planning {
  intakeId?: string
  title?: string
  brief?: string
  projectId?: string
  project?: string
  nonProject?: boolean
  requestRef?: string
  existing?: number
  criteria?: string[]
  doneMeans?: string
  priority?: string
  source?: string
  relation?: string
  checks?: Record<string, string[]>
  touches?: Record<string, string[]>
  phaseQueue?: { criteria: string[]; label?: string }[]
}
export interface Intake {
  business?: boolean
  nativeOwner?: string
  intakeId: string
  parentChat: string
  title: string
  created: string
  entryChat?: string
  coordinatorChat?: string
  requestRef?: string
  projectId?: string
  nonProject?: boolean
  smallBatch?: boolean
  delivery?: 'verify' | 'sent'
  sentRef?: string
  planning?: Planning
}
export function claim(db: Connection, id: string, parentChat: string, title: string) {
  ensure(/^[\p{L}\p{N}_.-]{1,120}$/u.test(id), '受理号只含文字、数字、点、短横或下划线')
  const result = db.run(
    'INSERT OR IGNORE INTO config VALUES(?,?)',
    'intake:' + id,
    dump({ intakeId: id, parentChat, title, created: now() }),
  )
  return Number(result.changes)
}
export function intake(db: Connection, id: string): Intake {
  const record: Intake | null = projects.get(db, 'intake:' + id)
  if (!record) throw new ValueError('未登记受理号')
  return record
}
export function update(db: Connection, record: Intake) {
  db.run('UPDATE config SET data=? WHERE name=?', dump(record), 'intake:' + record.intakeId)
  return null
}
function intakes(db: Connection) {
  return db
    .all("SELECT data FROM config WHERE name LIKE 'intake:%'")
    .map((row) => decodeLedger<Intake>(row.data))
}

interface Address {
  entryChat?: string
  parentChat?: string
  coordinatorChat?: string
}
interface Route extends Address {
  item: number
  title: string
  stage: string
  project?: string
  projectId?: string
  requestRef?: string
  intakeId?: string
  smallBatch?: boolean
  priority?: string
  version?: number
  run?: string
  dependsOn?: number[]
  workspaceWait?: { mode: string }
}
export function routes(db: Connection, entry: string | null = null) {
  const data = rows(db)
  const visible = (r: Address) =>
    entry === null || [r.coordinatorChat, r.parentChat, r.entryChat].includes(entry)
  const bound = new Set(data.map((t) => t.intakeId))
  const fields = [
    'project',
    'projectId',
    'entryChat',
    'dependsOn',
    'priority',
    'version',
    'run',
    'coordinatorChat',
    'parentChat',
    'requestRef',
    'intakeId',
    'smallBatch',
    'workspaceWait',
  ] as const satisfies readonly (keyof Route)[]
  return {
    routes: data
      .filter((t) => t.coordinatorChat && visible(t))
      .map((t) => {
        const route: Route = { item: t.item, title: t.title, stage: t.stage }
        for (const field of fields) if (Object.hasOwn(t, field)) Object.assign(route, { [field]: t[field] })
        return {
          ...route,
          ...(t.nativeNumber ? { nativeNumber: t.nativeNumber } : {}),
          ...(t.teamScope ? { team: t.teamScope.team } : {}),
          active: Object.keys(t.jobs).length,
          waiting: Object.keys(waits(t)),
        }
      }),
    starting: intakes(db).filter((r) => !bound.has(r.intakeId) && visible(r)),
    ready: available(db, data).filter(visible),
    occupied: data.reduce((count, t) => count + Object.keys(t.jobs).length, 0),
  }
}

export function hasProjects(db: Connection) {
  return Object.keys(projects.config(db).projects ?? {}).length > 0
}
type Duplicate =
  | { duplicate: true; item: number; coordinatorChat?: string }
  | { duplicate: true; check: Intake }
export function prepare(db: Connection, me: Chat, x: IntakeInput): Intake | Duplicate {
  const chat = me.id
  ensure(!me.home, 'Home 只受理和汇总，请用 open 分流')
  const id = val(x, 'intakeId', 120),
    title = val(x, 'title', 120),
    ref = x.requestRef
  const old = rows(db).find((t) => t.intakeId === id || t.coordinatorChat === chat)
  if (old && me.entry && nativeOwner(old))
    ensure(nativeOwner(old) === me.entry.id, '受理号已被另一入口使用，请换用唯一受理号')
  if (old) return { duplicate: true, item: old.item, coordinatorChat: old.coordinatorChat }
  ensure(!projects.get(db, 'entry:' + chat), '项目入口只用 open')
  if (!ref) claim(db, id, chat, title)
  const record = intake(db, id)
  if (record.nativeOwner) ensure(record.nativeOwner === me.entry?.id, '请从原入口 Bot 继续受理')
  if (me.entry) record.nativeOwner = me.entry.id
  if (record.sentRef) ensure(ref === record.sentRef, '原交接消息不符')
  if (hasProjects(db) && !record.nonProject && (ref || x.nonProject !== true)) {
    const pid: string = projects.match(db, x.projectId || record.projectId || x.project)
    ensure(!record.projectId || record.projectId === pid, '上游项目与本次不一致')
    ensure(projects.match(db, x.project) === pid, '项目名不一致')
    projects.registry(db, pid)
    record.projectId = pid
  }
  ensure(record.title === title, '请沿用受理标题')
  if (ref) {
    ensure(
      typeof ref === 'string' && /^msg_[\p{L}\p{N}_-]+$/u.test(ref) && record.parentChat !== chat,
      '需要原始协调消息 ID',
    )
    ensure(!record.requestRef || ref === record.requestRef, '原消息不一致')
  } else {
    ensure(record.parentChat === chat, '该需求应在单独的接收会话中受理')
  }
  ensure(
    !intakes(db).some(
      (r) => r.intakeId !== id && (r.coordinatorChat === chat || (ref && r.requestRef === ref)),
    ),
    '另有受理记录，先查 routes',
  )
  ensure(!record.coordinatorChat || record.coordinatorChat === chat, '已由其他会话接手')
  if (record.coordinatorChat && !x.existing) return { duplicate: true, check: record }
  record.coordinatorChat = chat
  if (ref) record.requestRef = ref
  update(db, record)
  return record
}

export interface TransferInput {
  item?: number | string
  previous?: string
  stopped?: boolean
  nativeVersion?: number
  rev?: number
  run?: string
  runVerified?: boolean
  event?: string
}
export function transfer(db: Connection, me: Chat, live: ReadonlySet<string>, x: TransferInput, card: Card) {
  const item = int(x.item),
    chat = me.id,
    data = rows(db)
  const ticket = data.find((t) => t.item === item)
  const old = ticket?.coordinatorChat
  if (!ticket || !old || old !== x.previous || live.has(old) || x.stopped !== true || me.home)
    throw new ValueError('原协调者仍可用或未确认停止，请恢复原聊天')
  ensure(
    card.number === nativeNumber(ticket) &&
      (!nativeOwner(ticket) || nativeOwner(ticket) === card.owner?.botId) &&
      card.chat?.id === chat &&
      card.title === ticket.title &&
      ['in-progress', 'waiting', 'planned'].includes(itemStatus(card.status)) &&
      card.version === x.nativeVersion,
    '原生卡归属未转移或版本不符，禁止新建替代卡或冒领',
  )
  ensure(
    ticket.rev === x.rev &&
      ticket.run === x.run &&
      x.runVerified === true &&
      !CLOSED.has(ticket.stage) &&
      !projects.get(db, 'entry:' + chat),
    'Run、协调权或版本不符',
  )
  ensure(!data.some((t) => chat === t.coordinatorChat || t.usedChats?.includes(chat)), '需空闲独立会话')
  ticket.coordinatorHistory = [...(ticket.coordinatorHistory ?? []), old]
  if (ticket.entryChat === old) ticket.entryChat = chat
  ticket.coordinatorChat = chat
  ticket.rev++
  ticket.updated = now()

  db.run('UPDATE tickets SET data=? WHERE id=?', dump(ticket), item)
  db.run(
    'INSERT INTO events VALUES(?,?,?,?)',
    val(x, 'event'),
    item,
    now(),
    dump({ op: 'transfer', previous: old, chat }),
  )
  import_native(db, { botId: card.owner?.botId, items: [card] })
  return { item, rev: ticket.rev, review: '核对原 Run、在途和检查点后继续' }
}
