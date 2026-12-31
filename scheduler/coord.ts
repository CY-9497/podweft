import { publishedTeams } from '../engine/team-scope'
import { businessRoutes } from '../engine/workflow'
import { address, nativeNumber } from '../engine/native-address'
import { decodeLedger } from '../engine/codec'
import type { Destination } from '../engine/model'
import { CLOSED } from '../engine/queue-policy'
import { overview } from './overview'
import { contextAdvice, contextLoad, thresholds } from './session-policy'
import { ensure, Exit, int, ValueError } from './collections'
import type { Command } from './commands'
import { HOME, MANAGER, cli, identity, type Chat, type Executable } from './coord-host'
import { init, resolveNew, start } from './coord-intake'
import { routes, transfer, withLedger, type IntakeInput, type TransferInput } from './coord-ledger'
import { signal as notify } from './coord-signal'
import * as delivery from './delivery'
import { val } from './fields'
import * as manual_state from './manual_state'
import * as projects from './projects'
import { rows } from './queries'
import { type Connection, ledger, stdin } from './runtime'
import * as schedule from './schedule'
import * as turn_cleanup from './turn_cleanup'
import { failure, type ErrorLanguage } from './failures'

export {
  HOME,
  MANAGER,
  cli,
  identity,
  manager_item,
  mail,
  open_tab,
  preflight,
  update_batch,
  update_phase,
  verify_chat,
} from './coord-host'
export { start, start_new, intake_options, init } from './coord-intake'
export { claim, intake, update, routes, prepare, transfer } from './coord-ledger'

export function signal(exe: Executable, target: Destination) {
  return notify(exe, target, (db) => schedule.available(db, rows(db))) ? '已通知' : '已变化，无需唤醒'
}

function registeredProjects() {
  const db = ledger(HOME)
  try {
    const configured = projects.config(db).projects ?? {}
    return Object.keys(configured).map((id) => delivery.inspect(projects.registry(db, id)))
  } finally {
    db.finish(false)
  }
}

function mine(db: Connection, me: Chat) {
  const chat = me.id
  const context = contextAdvice(me.home ? 'home' : 'coordinator', contextLoad(chat), thresholds(db))
  const result = routes(db, chat)
  const cap = schedule.policy(db).summaryLimit ?? 24
  const limit = context && context.level !== 'watch' ? Math.min(3, cap) : cap
  const open = result.routes.filter((r) => !CLOSED.has(r.stage))
  const closed = result.routes.filter((r) => CLOSED.has(r.stage)).sort((a, b) => b.item - a.item)
  const general = me.entry
    ? publishedTeams(db)
        .filter((t) => t.general && t.bots[MANAGER]?.id === me.entry?.id)
        .map((t) => businessRoutes(db, t))
    : []
  return {
    ...result,
    ...(general.length ? { businessTeams: general } : {}),
    ...(context ? { context } : {}),
    routes: [...open, ...closed.slice(0, limit)],
    ...(closed.length > limit ? { moreClosed: { count: closed.length - limit, full: 'rd.cjs routes' } } : {}),
    chat,
    home: me.home,
    projectId: projects.get(db, 'entry:' + chat),
    focus: projects.get(db, 'focus:' + chat),
  }
}

interface Wake {
  id: string
  status: string
  target: Destination
  delivery?: string
}
function reconcile(exe: Executable, me: Chat, lang: ErrorLanguage) {
  const endings = manual_state.check(HOME)
  const turns = turn_cleanup.inspect(HOME, exe, true)
  const state = withLedger((db) => {
    const wakes: Wake[] = schedule.reconcile(db)
    const data = rows(db)
    const unattached = data.flatMap((t) =>
      Object.entries(t.jobs)
        .filter(([, job]) => !job.ref)
        .map(([job]) => ({ item: t.item, job })),
    )
    const followup = data
      .filter((t) => t.coordinatorChat === me.id)
      .map((t) => ({
        item: t.item,
        stage: t.stage,
        status: schedule.native(db, t.item).status ?? null,
        needsRun: !t.run,
        cleanup: delivery.pending_tree(t),
      }))
    return { wakes, unattached, followup, starting: routes(db, me.id).starting }
  })
  // Each destination owns a separate claim. One unconfirmed send must not
  // stop unrelated requests or leave their displayed status at "pending".
  const results = new Map<string, { delivery: string } | ReturnType<typeof failure>>()
  for (const notice of state.wakes) {
    if (notice.status !== 'pending' || notice.target.coordinatorChat === me.id) continue
    try {
      results.set(notice.id, { delivery: schedule.deliver(HOME, exe, notice.target) })
    } catch (error) {
      if (error instanceof Exit) throw error
      results.set(notice.id, failure(error, lang))
    }
  }
  const wakes = results.size
    ? withLedger((db) => schedule.pending(db)).map((row) => ({ ...row, ...results.get(row.id) }))
    : state.wakes
  return { ...state, wakes, turns, manualReleased: endings.released, manualHeld: endings.held }
}

interface Input extends IntakeInput, TransferInput {
  id?: string
  confirmedAbsent?: boolean
}
function review(db: Connection, me: Chat, live: ReadonlySet<string>, x: Input) {
  const key = 'wake:' + val(x, 'id')
  const record: Wake | null = projects.get(db, key)
  const target = record?.target.coordinatorChat
  if (
    !record ||
    record.status !== 'verify' ||
    x.confirmedAbsent !== true ||
    !target ||
    !live.has(target) ||
    target === me.id
  )
    throw new ValueError('请先核实未送达及收件人')
  record.status = 'pending'
  projects.put(db, key, record)
  return { pending: record.id }
}

function open(
  exe: Executable,
  me: Chat,
  live: ReadonlySet<string>,
  input: IntakeInput[],
  lang: ErrorLanguage,
) {
  let requests = input
  if (requests.length > 1) {
    requests = withLedger((db) => {
      const batch = input.map((x) => {
        if (x.nonProject) return { ...x, source: 'batch' }
        const target = resolveNew(db, me.id, x)
        return { ...x, source: 'batch', ...('projectId' in target ? { projectId: target.projectId } : {}) }
      })
      projects.put(db, 'focus:' + me.id, null)
      return batch
    })
  }
  return requests.map((x) => {
    try {
      return start(exe, me, x, live)
    } catch (error) {
      if (error instanceof Exit) throw error
      return failure(error, lang)
    }
  })
}

export function main({
  action,
  orca,
  inputText,
  lang = 'zh',
}: Pick<Command, 'action' | 'orca' | 'inputText'> & { lang?: ErrorLanguage }) {
  if (action === 'projects') return registeredProjects()
  const [me, live] = identity(orca)
  if (action === 'overview') return overview(HOME, me)
  if (action === 'here') return { chat: me.id, home: me.home }
  if (action === 'mine') return withLedger((db) => mine(db, me))
  if (action === 'reconcile') return reconcile(orca, me, lang)
  const input = decodeLedger<Input | Input[]>(inputText ?? stdin.read())
  if (action === 'open') return open(orca, me, live, Array.isArray(input) ? input : [input], lang)
  if (Array.isArray(input)) throw new ValueError('请传单个操作对象')
  switch (action) {
    case 'init':
      return init(orca, me, input)
    case 'project':
      return withLedger((db) => {
        ensure(!me.home && Object.hasOwn(input, 'projectId'), 'Home 保持全局，解绑显式传 null')
        return projects.bind(db, me.id, input.projectId)
      })
    case 'focus':
      return withLedger((db) => projects.focus(db, me.id, input.item, input.source))
    case 'review':
      return withLedger((db) => review(db, me, live, input))
    case 'resolve':
      return withLedger((db) => projects.resolve(db, me.id, input))
    case 'recover': {
      const n = withLedger((db) => nativeNumber(address(db, int(input.item))))
      const { item } = cli(orca, 'bot', 'item', 'show', n)
      return withLedger((db) => transfer(db, me, live, input, item))
    }
    default:
      throw new ValueError('请核对协调命令')
  }
}
