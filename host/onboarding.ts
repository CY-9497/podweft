import { teamKey, businessGuides } from './team-skills'
import { cardPath } from './items'
import { checkSessions } from './sessions'
import { existsSync } from 'node:fs'
import { bytes, config } from '../engine/config'
import { firstTaskKey, firstKey, firstJob, type FirstRequest } from '../engine/first-task'
import { LEAD } from '../engine/labels'
import { roleKey } from '../engine/role-binding'
import { checkDatabase } from '../engine/schema'
import { resolveTeam, teamSettings } from '../engine/team-scope'
import { iso, uid, withDb, type Cli, type Paths, type Store, type Row } from '../engine/store'
import { trace } from '../engine/trace'
import { mounts } from '../library'
import { OPS } from '../scheduler/roles'
import { diagnostics, nodeVersion, supportedNode } from './diagnostics'
import { cliIssue, CliShapeError, runtimeVersion } from './cli-contract'
import { inventory, setupIndex } from './provision'
import type { Bot, Settings, Storage } from './types'

export interface FirstTask {
  team: string
  closed?: boolean
  delivery: 'uncertain' | 'sent'
  item?: number
  assigned?: boolean
  received?: boolean
  stopped?: boolean
}
function progress(db: Store, selected?: string): FirstTask | null {
  const lookup = (key: string) => db.one('SELECT data FROM config WHERE name=?', key)
  const value = (selected && lookup(firstKey(selected))) || lookup(firstTaskKey)
  if (!value) return null
  const request: FirstRequest = JSON.parse(value.data)
  const { delivery, role, intakeId, team, revision } = request
  if (selected && team !== selected) return null
  const rows = db.all("SELECT id,data FROM tickets WHERE json_extract(data,'$.intakeId')=?", intakeId)
  if (rows.length !== 1) return { delivery, team }
  const item = rows[0].id
  const ticket = JSON.parse(rows[0].data)
  if (ticket.teamScope?.team !== team || ticket.teamScope?.revision !== revision)
    return { delivery, team, stopped: true }
  const events = db.all('SELECT ts,data FROM events WHERE item=? ORDER BY rowid', item)
  const { flow } = trace(
    ticket,
    events.map((r) => [r.ts, JSON.parse(r.data)]),
    iso(),
    true,
  )
  const i = flow.findIndex((e) => e.kind === 'send' && !e.partial && e.role === role)
  const received =
    !!ticket.firstHandoff?.receipt &&
    ticket.firstHandoff.role === role &&
    i >= 0 &&
    flow.some((e) => e.kind === 'reply' && e.send === i)
  const stopped =
    !received &&
    (flow.some((e) => e.kind === 'stopped' && e.send === i) ||
      ['done', 'canceled', 'blocked', 'paused'].includes(ticket.stage))
  return {
    delivery,
    team,
    item,
    assigned: i >= 0,
    received,
    stopped,
    closed: ticket.stage === 'canceled' || (ticket.stage === 'done' && ticket.synced === ticket.rev),
  }
}

export function firstProgress(paths: Paths, selected?: string) {
  if (!existsSync(paths.db)) return
  try {
    return withDb(paths.db, (db) => progress(db, selected))
  } catch {
    return
  }
}

type CliProbe = {
  status: 'ready' | 'incompatible' | 'unavailable'
  version?: string
  issue?: string
}

async function checkCli(run: Cli): Promise<{ cli: CliProbe; bots: Bot[] }> {
  try {
    const result = await run('bot', 'list')
    const issue = cliIssue(['bot', 'list'], result)
    if (issue) throw new CliShapeError(issue)
    // App version metadata is optional. A lost connection after bot list
    // must still prevent first-task delivery.
    const status = await run('status')
    const statusIssue = cliIssue(['status'], status)
    if (statusIssue) throw new CliShapeError(statusIssue)
    if (!status.app.running || status.runtime?.reachable === false)
      return { cli: { status: 'unavailable' }, bots: [] }
    const version = runtimeVersion(status)
    return { cli: { status: 'ready', ...(version && { version }) }, bots: result.bots }
  } catch (err) {
    const cli: CliProbe =
      err instanceof CliShapeError ? { status: 'incompatible', issue: err.issue } : { status: 'unavailable' }
    return { cli, bots: [] }
  }
}

export async function onboarding(
  paths: Paths,
  storage: Storage,
  run: Cli,
  skillRoot: string,
  requested?: number,
) {
  const [{ cli, bots }, dirs, saved, previous, node, parity] = await Promise.all([
    checkCli(run),
    mounts(paths.home),
    storage.get('configuration'),
    storage.get('setup-pending'),
    nodeVersion().catch(() => ''),
    diagnostics(paths.home, skillRoot, storage),
  ])
  const settings: Settings | undefined = saved?.settings
  const index = setupIndex(settings, requested ?? (await storage.get('selectedTeam')))
  const team = settings?.templates[index]
  const name = settings?.teams[index]
  const rows = inventory(bots, team)
  const hosts = bots
    .filter((b) => !b.paused)
    .map(({ name, id }) => ({ name, id, unique: bots.filter((b) => b.name === name).length === 1 }))
  const offers = name ? await storage.get('setup-pending.' + name) : previous
  const pending = rows.some((r) => r.state === 'missing' && offers?.key?.includes(r.id))
  const details: { first?: FirstTask | null } = {}
  const state = checkDatabase(paths.db, 'state', (db) => {
    if (!db.has('config')) return
    details.first = progress(db, name)
  })
  const { first } = details
  const ledger = state.status === 'ready' || state.status === 'missing' ? state.status : 'unknown'
  const items = checkDatabase(cardPath(paths.cache), 'items')
  const sessions = checkSessions(paths.cache)
  let projects: number | null = null
  try {
    projects = Object.keys(config(bytes(paths)).projects.projects ?? {}).length
  } catch {
    /* Show unavailable separately from an empty registry. */
  }
  const scope = name && ledger === 'ready' ? teamSettings(paths.db, name) : undefined
  const bound = rows.filter(
    (r) =>
      r.state === 'ready' &&
      team?.roles.some((s) => s.on && s.id === r.id && roleKey(s) === r.name && s.bot === r.bot),
  )
  const published =
    !!scope?.scope &&
    bound.length > 0 &&
    rows.every((r) => !scope.scope?.bots[r.name] || bound.includes(r)) &&
    bound.every((r) => {
      const bot = scope.scope?.bots[r.name]
      return bot?.id === r.bot && bot?.name === bots.find((b) => b.id === r.bot)?.name
    })
  const lead = bound.find((r) => r.name === LEAD)
  const ownerMatches = !scope?.scope || (!!lead && scope.scope.bots[LEAD]?.id === lead.bot)
  const linked = (id: string, skill: string) =>
    dirs.some(
      (d) =>
        d.id === id &&
        (d.shared.includes(skill) ||
          !!(name && settings && d.privateSkills?.[skill] === teamKey(settings, name))) &&
        d.name === bots.find((b) => b.id === id)?.name,
    )
  const sharedGuides = team?.general
    ? [
        ...new Set(
          team.roles
            .filter((r) => r.on && r.bot)
            .flatMap((r) => {
              const bot = dirs.find((d) => d.id === r.bot)
              return r.skills.filter((id) => businessGuides.has(id) && bot?.shared.includes(id))
            }),
        ),
      ]
    : []
  const leadLinked = !!lead && linked(lead.bot, 'rd-orchestrator')
  // Operations requires an actual project and environment in transition-reserve.
  const specialists = bound
    .filter((r) => r !== lead && r.name !== OPS && r.bot !== lead?.bot && linked(r.bot, 'context-manager'))
    .map((r) => r.id)
  const nodeReady = supportedNode(node)
  const canStart = !!(
    leadLinked &&
    ownerMatches &&
    published &&
    specialists.length &&
    nodeReady &&
    parity.skill === 'match' &&
    parity.scripts === 'match' &&
    !first
  )
  return {
    rows,
    hosts,
    pending,
    readiness: {
      node,
      nodeReady,
      cli: cli.status === 'ready',
      compatibility: { cli, state, items, sessions },
      ledger,
      projects,
      parity,
      leadLinked,
      ...(sharedGuides.length ? { sharedGuides } : {}),
      ownerMatches,
      specialists,
      published,
      revision: scope?.revision ?? 0,
      canStart,
      first: first ?? null,
      index,
      version: saved?.version ?? 0,
    },
  }
}

export interface FirstInput {
  version: number
  revision: number
  team: number
  role: string
  language: 'zh' | 'en'
  confirmed: true
}
export async function firstTask(
  paths: Paths,
  storage: Storage,
  run: Cli,
  input: FirstInput,
  skillRoot: string,
) {
  if (input?.confirmed !== true) throw Error('confirmation required')
  const { rows, readiness: s } = await onboarding(paths, storage, run, skillRoot, input.team)
  const saved = await storage.get('configuration')
  const specialist = rows.find((r) => r.id === input.role)
  if (
    !s.canStart ||
    !specialist ||
    !s.specialists.includes(specialist.id) ||
    s.version !== input.version ||
    s.revision !== input.revision ||
    input.team !== s.index ||
    saved?.version !== input.version
  )
    return { sent: false }
  const en = input.language === 'en'
  const intakeId = 'podweft-' + uid()
  const title = en ? 'Podweft · First handoff' : 'Podweft · 首次协作'
  const spec = {
    intakeId,
    title,
    team: saved.settings.teams[s.index],
    nonProject: true,
    project: 'Podweft',
    mode: 'report',
    workType: 'research',
    scopeReason: 'Read-only handoff. No project access.',
    size: 'S',
    hasUI: false,
    criteria: ['AC1'],
    doneMeans: en ? 'Report the total and show the addition.' : '给出合计数和计算过程。',
  }
  const body = [
    en
      ? 'Read-only collaboration requested by the user. Do not access projects, accounts or business services. Only use the required Skills, Orca and the scheduler for this task.'
      : '用户确认的只读协作。禁止访问项目、账号或业务服务。仅使用本次必需的 Skill、Orca 事项、派工和调度记录。',
    en
      ? 'Use rd-orchestrator in this new lead chat. Pass this JSON to coord.cjs init once. No open or requestRef.'
      : '在本负责人新聊天使用 rd-orchestrator。以下 JSON 仅执行一次 coord.cjs init，不执行 open，不填 requestRef。',
    JSON.stringify(spec),
    en
      ? 'After plan, use rd.cjs act dispatch once to the role below. Ask for the total of 17 and 25 tickets, showing the addition in the linked reply. After checking the actual answer and that work has stopped, use act review with the same job, ref=question ID, receipt=reply ID, confirmed=true, completed=true, reviewed=true and note=verified addition. Only after stage=done use act finish with note to close the original card, then report back. No retries or substitute roles.'
      : 'plan 后在方案阶段用 rd.cjs act dispatch 仅派一次给指定岗位，要求原消息关联回复两天 17 和 25 张工单的合计与算式。核实真实答案和岗位已停操后执行 act review，沿用原 job，传 ref=派工消息ID、receipt=回复消息ID、confirmed=true、completed=true、reviewed=true、note=核实后的算式。仅在 stage=done 后用 act finish 传 note 关闭原卡并汇报。不得重发或换人。',
    JSON.stringify({ role: specialist.name, job: firstJob }),
  ].join('\n')
  const record: FirstRequest = {
    spec,
    intakeId,
    role: specialist.name,
    team: spec.team,
    revision: s.revision,
    delivery: 'uncertain',
  }
  // Reserve before sending, even across panel instances or worker restarts.
  const key = firstKey(spec.team)
  const claimed = withDb(
    paths.db,
    (db) => {
      if (resolveTeam(db, record.team)?.revision !== record.revision || progress(db, spec.team)) return 0
      return db.run('INSERT OR IGNORE INTO config(name,data) VALUES(?,?)', key, JSON.stringify(record))
        .changes
    },
    'write',
  )
  if (!claimed) return { sent: false }
  try {
    const result: Row = await run(
      'orchestration',
      'send',
      '--to',
      'bot:' + rows.find((r) => r.name === LEAD)!.bot,
      '--chat',
      'new',
      '--type',
      'handoff',
      '--subject',
      title,
      '--body',
      body,
    )
    if (
      result?.sent === false ||
      result?.ok === false ||
      !/^msg_[\p{L}\p{N}_-]+$/u.test(result?.messageId ?? '')
    )
      return { sent: false }
    withDb(
      paths.db,
      (db) =>
        db.run(
          'UPDATE config SET data=? WHERE name=? AND data=?',
          JSON.stringify({ ...record, delivery: 'sent' }),
          key,
          JSON.stringify(record),
        ),
      'write',
    )
    return { sent: true }
  } catch {
    return { sent: false }
  }
}
