import { skillId } from './skill-contract'
import { customRole } from './binding-policy'
import { DomainError } from './domain-error'
import type { TeamScope } from './role-binding'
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
  skill?: string
  reviewOnly?: boolean
  acceptJoint?: boolean
  label: string
  role: string
  roleId: string
  kind: 0 | 1 | 2
  work: string
  fail: 0 | 1 | 2
}
interface Template {
  tags?: string[]
  business?: boolean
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
  otherFailures?: NonNullable<Workflow['failure']>[]
  policyPending?: boolean
  failure?: { action: 'return' | 'decide' | 'hold'; role: string; label: string; index: number }
}
interface Config {
  tagged?: Record<string, Template>
  routes?: Routes<Template>
  revision: string
  active: Template | null
}
interface Activation {
  tag?: string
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
  skill?: string
  reviewOnly?: boolean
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
      general?: boolean
      roles: { id: string; name: string; roleKey?: string; skills?: string[]; on: boolean }[]
      defs: { name: string; tags?: string[]; steps: Definition[][] }[]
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
    return row.map(({ owner, label, kind, work, fail, acceptJoint, skill, reviewOnly }) => {
      const role = config.roles.find((r) => r.id === owner)
      if (
        (skill && (!config.general || kind !== 0 || !role?.skills?.includes(skill) || !skillId(skill))) ||
        ![0, 1, 2].includes(kind) ||
        ![0, 1, 2].includes(fail) ||
        !valid(label) ||
        typeof work !== 'string' ||
        (kind !== 1 &&
          (!role?.on ||
            !valid(role.name) ||
            !(config.general
              ? role.roleKey === 'custom' && customRole(roleKey(role))
              : ROLES.has(roleKey(role))))) ||
        (kind === 2 && (!role || roleKey(role) !== '测试工程师'))
      )
        throw Error()
      // A template describes the expected work. Only the existing role and
      // host checks may turn it into a real assignment or an approval.
      return {
        ...(config.general && kind === 0 && reviewOnly === true ? { reviewOnly: true } : {}),
        ...(skill ? { skill } : {}),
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
  if (
    config.general &&
    (!stages.flat().some((n) => n.kind === 0) ||
      stages.some((row) => row.some((n) => n.kind === 1) && row.length !== 1))
  )
    throw Error()
  const mode = config.general || input.mode === 'strict' ? ('strict' as const) : ('guided' as const)
  const data = {
    name: flow.name,
    team,
    stages,
    mode,
    ...(config.general ? { business: true } : {}),
    ...(flow.tags?.length ? { tags: flow.tags } : {}),
  }
  return { ...data, revision: digest(canonicalJson(data)).slice(0, 12) }
}
function settings(db: Store, team?: string): Config {
  return policyRow<Config>(db, activeKey, team) ?? { revision: '0', active: null }
}
function summary(t: Template | null): WorkflowRule | null {
  return t ? { name: t.name, team: t.team, revision: t.revision, mode: t.mode ?? 'guided' } : null
}
function display({ active, revision, routes, tagged }: Config, error?: ConfigCode) {
  return {
    revision,
    active: summary(active),
    ...(tagged
      ? { tagged: Object.fromEntries(Object.entries(tagged).map(([k, t]) => [k, summary(t)])) }
      : {}),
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
      if (input.tag !== undefined) {
        const tag = input.tag.trim()
        if (
          !tag ||
          tag !== input.tag ||
          tag.length > 32 ||
          !saved?.settings.templates[input.team].general ||
          input.version !== saved.version ||
          Object.hasOwn(Object.prototype, tag)
        )
          return display(current, 'workflow_stale')
        const tagged = { ...current.tagged }
        if (input.enabled) {
          if (!active?.tags?.includes(tag)) return display(current, 'workflow_roles')
          tagged[tag] = active
        } else delete tagged[tag]
        next.tagged = tagged
      } else if (scope === 'default') next.active = active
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
export function businessRoutes(db: Store, team: TeamScope) {
  const config = settings(db, team.team)
  return {
    team: team.team,
    tags: team.tags,
    default: config.active?.name,
    workflowTags: Object.fromEntries(Object.entries(config.tagged ?? {}).map(([k, t]) => [k, t.name])),
  }
}
export function businessFlow(db: Store, team: TeamScope, tag?: string) {
  const config = settings(db, team.team)
  const selected =
    tag === undefined
      ? config.active
      : typeof tag === 'string' && config.tagged && Object.hasOwn(config.tagged, tag)
        ? config.tagged[tag]
        : null
  if (
    !selected?.business ||
    selected.team !== team.team ||
    !selected.stages
      .flat()
      .every(
        (n) =>
          n.kind === 1 ||
          (Object.hasOwn(team.bots, n.role) && (!n.skill || team.capabilities?.[n.role]?.includes(n.skill))),
      )
  )
    throw new DomainError('请核对本团队已发布的业务流程、标签和岗位绑定')
  return selected
}
export function bindWorkflow(db: Store, t: Ticket, profile: IntakeProfile = {}) {
  if (t.teamScope?.general) {
    const selected = businessFlow(db, t.teamScope, profile.workflowTag)
    t.workflow = { ...selected, current: 0, completed: [] }
    return
  }
  if (profile.workflowTag !== undefined) throw new DomainError('流程标签匹配仅用于通用团队')
  const work = t.strategy?.workType ?? 'delivery'
  if (work !== 'verify' && (t.mode !== 'delivery' || !['delivery', 'amend'].includes(work))) return
  const config = settings(db, t.teamScope?.team)
  const scope = matchScope(work, profile, t.strategy?.exposure === 'high')
  const override = scope !== 'default' && Object.hasOwn(config.routes ?? {}, scope)
  // Reports never inherit a production delivery template.
  const selected = override ? config.routes?.[scope] : work === 'verify' ? null : config.active
  // A general template can be saved before any bindings exist. Never apply it to legacy engineering work.
  if (selected && !selected.business)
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
    ...(flow.business && flow.failure
      ? {
          revisableRoles: revisionTasks(flow).map((n) => n.role),
          ...(flow.otherFailures?.length ? { otherFailures: flow.otherFailures } : {}),
        }
      : {}),
    ...(human ? { reviewStep: 'workflow' } : {}),
  }
}
// Approval stays on the current stage while the original contributors revise their work.
// Reuse that stage's instructions and requirements without recording another completion.
export function revisionTasks(flow?: Workflow): Node[] {
  if (flow?.business && flow.failure) {
    // A role may recur. Use its nearest eligible instructions and never
    // confuse a revision with a pending (pinned) job on the current stage.
    const blocked = new Set([
      LEAD,
      flow.failure.role,
      ...(flow.stages[flow.current] ?? []).map((n) => n.role),
    ])
    const authors = new Map<string, Node>()
    for (let i = flow.current - 1; i >= 0; i--) {
      for (const n of flow.stages[i]) {
        if (
          n.kind !== 0 ||
          n.reviewOnly ||
          isCheck(n) ||
          blocked.has(n.role) ||
          authors.has(n.role) ||
          flow.skipped?.some((s) => s.stage === i && s.role === n.role)
        )
          continue
        authors.set(n.role, n)
      }
    }
    return [...authors.values()]
  }
  if (flow?.failure?.role !== '用户') return []
  for (let i = flow.current; i >= 0; i--) {
    const tasks = flow.stages[i].filter(
      (n) =>
        n.kind === 0 &&
        !isCheck(n) &&
        n.role !== LEAD &&
        !flow.skipped?.some((s) => s.stage === i && s.role === n.role),
    )
    if (tasks.length) return tasks
  }
  return []
}
export function workflowTask(flow: Workflow, role: string) {
  return (
    workflowNext(flow)?.tasks.find((n) => n.role === role) ??
    (flow.business ? revisionTasks(flow).find((n) => n.role === role) : undefined)
  )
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
          (flow.business
            ? n.kind === 0 && event.op === 'release' && event.completed === true && event.result === 'FAIL'
            : (review && event.reviewStatus === 'blocked') ||
              event.smokeStatus === 'FAIL' ||
              Object.values(event.results ?? {}).some((r) => r.status === 'FAIL')))),
  )
  if (failed >= 0) {
    const node = group[failed]
    const failure = {
      action: (['return', 'decide', 'hold'] as const)[node.fail],
      role: node.role,
      label: node.label,
      index: failed,
    }
    // Parallel reviewers can reject independently. A hold takes priority
    // and each failure survives until its own pinned node succeeds.
    if (flow.business && flow.failure) {
      const others = [flow.failure, ...(flow.otherFailures ?? [])].filter((f) => f.index !== failed)
      if (failure.action === 'hold') others.unshift(failure)
      else others.push(failure)
      flow.failure = others.shift()
      if (others.length) flow.otherFailures = others
      else delete flow.otherFailures
    } else flow.failure = failure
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
  if (flow.failure?.index === idx) {
    const next = flow.otherFailures?.shift()
    if (next) flow.failure = next
    else delete flow.failure
  } else if (flow.otherFailures) flow.otherFailures = flow.otherFailures.filter((f) => f.index !== idx)
  if (!flow.otherFailures?.length) delete flow.otherFailures
  if (!flow.failure) delete flow.policyPending
  flow.completed.push(idx)
  if (flow.completed.length === group.length) {
    flow.current++
    flow.completed = []
  }
}
