import { configFailure, type ConfigCode } from './config-errors'
import { existsSync } from 'node:fs'
import { withDb, digest, canonicalJson, type Store, type Ticket } from './store'
import { LEAD, ROLES } from './labels'

import {
  matchScope,
  workflowScopes,
  workflowModes,
  type WorkflowMode,
  type WorkflowScope,
  type WorkflowRule,
  type Routes,
  type IntakeProfile,
} from './workflow-policy'
import { roleKey } from './role-binding'
import { policyRow, putPolicy } from './team-scope'
export const activeKey = 'podweft:workflow'
interface Node {
  acceptJoint?: boolean
  label: string
  role: string
  roleId: string
  kind: 0 | 1 | 2
  work: string
  fail: 0 | 1 | 2
}
interface Template {
  mode?: Exclude<WorkflowMode, 'smart'>
  name: string
  team: string
  revision: string
  stages: Node[][]
}
export interface Workflow extends Template {
  scope?: WorkflowScope
  skipped?: { stage: number; role: string; label: string; reason: string; request?: string }[]
  current: number
  completed: number[]
  failure?: { action: 'return' | 'decide' | 'hold'; role: string; label: string; index: number }
}
interface Config {
  routes?: Routes<Template>
  revision: string
  active: Template | null
}
interface Activation {
  scope?: WorkflowScope
  mode?: WorkflowMode
  version: number
  team: number
  flow: number
  enabled: boolean
  revision: string
  confirmed: boolean
}
interface Definition {
  acceptJoint?: boolean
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
      roles: { id: string; name: string; roleKey?: string; on: boolean }[]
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
    return row.map(({ owner, label, kind, work, fail, acceptJoint }) => {
      const role = config.roles.find((r) => r.id === owner)
      if (
        ![0, 1, 2].includes(kind) ||
        ![0, 1, 2].includes(fail) ||
        !valid(label) ||
        typeof work !== 'string' ||
        (kind !== 1 && (!role?.on || !valid(role.name) || !ROLES.has(roleKey(role)))) ||
        (kind === 2 && (!role || roleKey(role) !== '测试工程师'))
      )
        throw Error()
      // A template describes the expected work. Only the existing role and
      // host checks may turn it into a real assignment or an approval.
      return {
        ...(acceptJoint === true && kind === 0 ? { acceptJoint: true } : {}),
        roleId: kind === 1 ? 'user' : owner,
        role: kind === 1 ? '用户' : roleKey(role!),
        label,
        kind,
        work,
        fail,
      }
    })
  })
  const mode = input.mode === 'strict' ? ('strict' as const) : ('guided' as const)
  const data = { name: flow.name, team, stages, mode }
  return { ...data, revision: digest(canonicalJson(data)).slice(0, 12) }
}
function settings(db: Store, team?: string): Config {
  return policyRow<Config>(db, activeKey, team) ?? { revision: '0', active: null }
}
function summary(t: Template | null): WorkflowRule | null {
  return t ? { name: t.name, team: t.team, revision: t.revision, mode: t.mode ?? 'guided' } : null
}
function display({ active, revision, routes }: Config, error?: ConfigCode) {
  return {
    revision,
    active: summary(active),
    ...(routes && Object.keys(routes).length
      ? { routes: Object.fromEntries(Object.entries(routes).map(([key, t]) => [key, summary(t)])) }
      : {}),
    ...(error ? configFailure(error) : {}),
  }
}
export function isCheck(n: Pick<Node, 'role' | 'kind'>) {
  return n.kind === 2 || n.role === '代码审查工程师'
}
// A single candidate cannot be frozen between two execution tasks. Reject
// layouts with no legal transition instead of leaving a ticket stuck in test.
function ordered({ stages }: Template) {
  const checks = new Set<string>()
  return stages.every((row, i) => {
    if (new Set(row.map((n) => n.role)).size !== row.length) return false
    if (row.some((n) => n.role === LEAD)) return row.length === 1 && (i === 0 || i === stages.length - 1)
    const checking = row.filter(isCheck)
    if ((checks.size || checking.length) && row.some((n) => n.kind !== 1 && !isCheck(n))) return false
    for (const node of checking) {
      if (checks.has(node.role)) return false
      checks.add(node.role)
    }
    return true
  })
}
// No writes on view. The compare-and-swap revision survives disabling the
// template, so an old window cannot silently reactivate it.
export function workflowSettings(file: string, saved?: Configuration, input?: Activation, selected?: string) {
  const empty = { revision: '0', active: null }
  const writing = !!input && Object.hasOwn(input, 'enabled')
  if (!existsSync(file)) return display(empty, writing ? 'workflow_missing' : undefined)
  return withDb(
    file,
    (db) => {
      const name = input
        ? (saved?.settings.teams[input.team] ??
          (!saved && !input.enabled ? settings(db).active?.team : undefined))
        : selected
      const current = settings(db, name)
      if (!writing) return display(current)
      if (
        !name ||
        input.confirmed !== true ||
        typeof input.enabled !== 'boolean' ||
        input.revision !== current.revision
      )
        return display(current, 'workflow_stale')
      let active: Template | null = null
      const { scope = 'default', mode = 'guided' } = input
      if (!workflowScopes.includes(scope) || !workflowModes.includes(mode))
        return display(current, 'workflow_stale')
      if (input.enabled) {
        if (!saved || input.version !== saved.version) return display(current, 'workflow_stale')
        try {
          if (mode !== 'smart') {
            active = snapshot(input, saved)
            if (!ordered(active)) return display(current, 'workflow_order')
          }
        } catch {
          return display(current, 'workflow_roles')
        }
      }
      const next: Config = { ...current, revision: String(Number(current.revision) + 1) }
      if (scope === 'default') next.active = active
      else {
        const routes = { ...current.routes }
        if (input.enabled) routes[scope] = active
        else delete routes[scope]
        next.routes = routes
      }
      putPolicy(db, activeKey, name, next)
      return display(next)
    },
    writing ? 'write' : 'read',
  )
}
export function bindWorkflow(db: Store, t: Ticket, profile: IntakeProfile = {}) {
  const work = t.strategy?.workType ?? 'delivery'
  if (work !== 'verify' && (t.mode !== 'delivery' || !['delivery', 'amend'].includes(work))) return
  const config = settings(db, t.teamScope?.team)
  const scope = matchScope(work, profile, t.strategy?.exposure === 'high')
  const override = scope !== 'default' && Object.hasOwn(config.routes ?? {}, scope)
  // Reports never inherit a production delivery template.
  const selected = override ? config.routes?.[scope] : work === 'verify' ? null : config.active
  if (selected)
    t.workflow = {
      ...selected,
      mode: selected.mode ?? 'guided',
      scope: override ? scope : 'default',
      current: 0,
      completed: [],
    }
}
export function workflowNext(flow?: Workflow) {
  if (!flow || !Array.isArray(flow.stages) || !Array.isArray(flow.completed)) return
  const group = flow.stages[flow.current] ?? []
  const tasks = group.filter((_, idx) => !flow.completed.includes(idx))
  const human = tasks.some((n) => n.kind === 1) && tasks.every((n) => n.kind === 1)
  return {
    mode: flow.mode ?? 'guided',
    scope: flow.scope ?? 'default',
    ...(flow.skipped?.length ? { skipped: flow.skipped } : {}),
    team: flow.team,
    name: flow.name,
    revision: flow.revision,
    index: flow.current,
    total: flow.stages.length,
    step: tasks.map((t) => t.label).join(' / '),
    tasks,
    ...(flow.failure ? { failure: flow.failure } : {}),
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
  reviewStatus?: string
}
type Assignment = {
  jointCheck?: boolean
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
    !workflowNext(flow)?.tasks.some(
      (s) => s.kind !== 1 && s.role === job.role && (!job.jointCheck || s.acceptJoint),
    )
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
  const review = role === '代码审查工程师' && ['release', 'checked', 'review-decision'].includes(event.op)
  if (review && event.reviewStatus !== 'passed' && event.reviewStatus !== 'blocked') return
  const failed = group.findIndex(
    (n, i) =>
      !flow.completed.includes(i) &&
      ((n.kind === 1 && event.op === 'answer' && event.choice === 'revise') ||
        (n.role === role &&
          (review || event.op === 'release' || event.op === 'checked') &&
          ((review && event.reviewStatus === 'blocked') ||
            event.smokeStatus === 'FAIL' ||
            Object.values(event.results ?? {}).some((r) => r.status === 'FAIL')))),
  )
  if (failed >= 0) {
    const node = group[failed]
    flow.failure = {
      action: (['return', 'decide', 'hold'] as const)[node.fail],
      role: node.role,
      label: node.label,
      index: failed,
    }
    return
  }
  const idx = group.findIndex((n, i) => {
    if (flow.completed.includes(i)) return false
    if (n.kind === 1) return event.op === 'answer' && event.choice === 'approve'
    if (n.role === LEAD) return event.op === 'plan' || (event.op === 'verdict' && event.result === 'PASS')
    if (event.smokeStatus && event.smokeStatus !== 'PASS') return false
    const outcomes = Object.values(event.results ?? {})
    if ((n.kind === 2 && !outcomes.length) || outcomes.some((r) => r.status !== 'PASS')) return false
    if (review) return n.role === role && event.reviewStatus === 'passed'
    return (event.op === 'release' || event.op === 'checked') && event.completed === true && n.role === role
  })
  if (idx === -1) return
  finishNode(flow, idx)
}
export function finishNode(flow: Workflow, idx: number) {
  const group = flow.stages[flow.current]
  if (flow.failure?.index === idx) delete flow.failure
  flow.completed.push(idx)
  if (flow.completed.length === group.length) {
    flow.current++
    flow.completed = []
  }
}
