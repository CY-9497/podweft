import { existsSync } from 'node:fs'
import { withDb, digest, canonicalJson, type Store, type Ticket } from './store'
import { LEAD, ROLES } from './labels'

export const activeKey = 'podweft:workflow'
interface Node {
  label: string
  role: string
  roleId: string
  kind: 0 | 1 | 2
  work: string
  fail: 0 | 1 | 2
}
interface Template {
  name: string
  team: string
  revision: string
  stages: Node[][]
}
export interface Workflow extends Template {
  current: number
  completed: number[]
}
interface Config {
  revision: string
  active: Template | null
}
interface Activation {
  version: number
  team: number
  flow: number
  enabled: boolean
  revision: string
  confirmed: boolean
}
interface Definition {
  owner: string
  label: string
  kind: 0 | 1 | 2
  work: string
  fail: 0 | 1 | 2
}
interface Configuration {
  version: number
  settings: {
    teams: string[]
    templates: {
      roles: { id: string; name: string; on: boolean }[]
      defs: { name: string; steps: Definition[][] }[]
    }[]
  }
}
function valid(value: unknown): value is string {
  return typeof value === 'string' && !!value.trim()
}
function snapshot(input: Activation, saved: Configuration): Template {
  const team = saved.settings.teams[input.team],
    config = saved.settings.templates[input.team]
  const flow = config?.defs[input.flow]
  if (!valid(team) || !valid(flow?.name) || !flow.steps?.length) throw Error()
  const stages = flow.steps.map((row) => {
    if (!row.length) throw Error()
    return row.map(({ owner, label, kind, work, fail }) => {
      const role = config.roles.find((r) => r.id === owner)
      if (
        ![0, 1, 2].includes(kind) ||
        ![0, 1, 2].includes(fail) ||
        !valid(label) ||
        typeof work !== 'string' ||
        (kind !== 1 && (!role?.on || !valid(role.name) || !ROLES.has(role.name))) ||
        (kind === 2 && role?.name !== '测试工程师')
      )
        throw Error()
      // A template describes the expected work. Only the existing role and
      // host checks may turn it into a real assignment or an approval.
      return {
        roleId: kind === 1 ? 'user' : owner,
        role: kind === 1 ? '用户' : role!.name,
        label,
        kind,
        work,
        fail,
      }
    })
  })
  const data = { name: flow.name, team, stages }
  return { ...data, revision: digest(canonicalJson(data)).slice(0, 12) }
}
function settings(db: Store): Config {
  const row = db.one('SELECT data FROM config WHERE name=?', activeKey)
  return row ? JSON.parse(row.data) : { revision: '0', active: null }
}
function display({ active, revision }: Config, error?: string) {
  return {
    revision,
    active: active ? { team: active.team, name: active.name, revision: active.revision } : null,
    ...(error ? { error } : {}),
  }
}
// No writes on view. The compare-and-swap revision survives disabling the
// template, so an old window cannot silently reactivate it.
export function workflowSettings(file: string, saved?: Configuration, input?: Activation) {
  const empty = { revision: '0', active: null }
  const writing = !!input && Object.hasOwn(input, 'enabled')
  if (!existsSync(file)) return display(empty, writing ? '请先初始化本机调度台账' : undefined)
  return withDb(
    file,
    (db) => {
      const current = settings(db)
      if (!writing) return display(current)
      if (
        input.confirmed !== true ||
        typeof input.enabled !== 'boolean' ||
        input.revision !== current.revision
      )
        return display(current, '配置已变化，请刷新后确认')
      let active: Template | null = null
      if (input.enabled) {
        if (!saved || input.version !== saved.version) return display(current, '配置已变化，请刷新后确认')
        try {
          active = snapshot(input, saved)
        } catch {
          return display(current, '请使用已启用且可派工的岗位，独立验收选择测试工程师')
        }
      }
      const next = { revision: String(Number(current.revision) + 1), active }
      db.put(activeKey, next)
      return display(next)
    },
    writing ? 'write' : 'read',
  )
}
export function bindWorkflow(db: Store, t: Ticket) {
  if (t.mode !== 'delivery' || !['delivery', 'amend'].includes(t.strategy?.workType ?? 'delivery')) return
  // Only read the active copy at intake. No subsequent refresh, replacement
  // or restart can silently rebind an in-flight ticket.
  const { active } = settings(db)
  if (active) t.workflow = { ...active, current: 0, completed: [] }
}
export function workflowNext(flow?: Workflow) {
  if (!flow || !Array.isArray(flow.stages) || !Array.isArray(flow.completed)) return
  const group = flow.stages[flow.current] ?? []
  const tasks = group.filter((_, idx) => !flow.completed.includes(idx))
  const human = tasks.some((n) => n.kind === 1) && tasks.every((n) => n.kind === 1)
  return {
    team: flow.team,
    name: flow.name,
    revision: flow.revision,
    index: flow.current,
    total: flow.stages.length,
    step: tasks.map((t) => t.label).join(' / '),
    tasks,
    ...(human ? { reviewStep: 'workflow' } : {}),
  }
}
type StepResult = {
  op: string
  completed?: boolean
  choice?: string
  result?: string
  results?: Record<string, { status: string }>
  smokeStatus?: string
}
type Assignment = {
  role: string
  restartFor?: string
  parentRef?: string
  flowStage?: number
  flowRevision?: string
}
// Only work offered the current step may advance it. The same role may appear
// again later or be loaned temporarily to restart a service.
export function pinStep(flow: Workflow | undefined, job: Assignment) {
  if (
    !flow ||
    job.restartFor ||
    job.parentRef ||
    !workflowNext(flow)?.tasks.some((s) => s.kind !== 1 && s.role === job.role)
  )
    return
  job.flowStage = flow.current
  job.flowRevision = flow.revision
}
export function completePinned(flow: Workflow | undefined, event: StepResult, job: Assignment) {
  if (
    !flow ||
    job.flowStage !== flow.current ||
    job.flowRevision !== flow.revision ||
    job.restartFor ||
    job.parentRef
  )
    return
  recordStep(flow, event, job.role)
}
export function recordStep(flow: Workflow | undefined, event: StepResult, role?: string) {
  if (!flow) return
  const group = flow.stages[flow.current]
  if (!group) return
  const idx = group.findIndex((n, i) => {
    if (flow.completed.includes(i)) return false
    if (n.kind === 1) return event.op === 'answer' && event.choice === 'approve'
    if (n.role === LEAD) return event.op === 'plan' || (event.op === 'verdict' && event.result === 'PASS')
    if (event.smokeStatus && event.smokeStatus !== 'PASS') return false
    const outcomes = Object.values(event.results ?? {})
    if ((n.kind === 2 && !outcomes.length) || outcomes.some((r) => r.status !== 'PASS')) return false
    return (event.op === 'release' || event.op === 'checked') && event.completed === true && n.role === role
  })
  if (idx === -1) return
  flow.completed.push(idx)
  if (flow.completed.length === group.length) {
    flow.current++
    flow.completed = []
  }
}
