import { LEAD, ROLES } from '../engine/labels'
import {
  scopeLabel,
  effective,
  canDecide,
  preset,
  validAuthority,
  type Scope,
  scopes,
} from '../engine/authority'
import type { Store } from '../engine/store'
import { CLOSED, HOLD } from '../engine/queue-policy'
import { pending, start } from './review-state'
import { ensure, nonempty, safeText, ValueError } from './collections'
import { waits } from './assignment'
import type {
  LedgerTask,
  ChoiceEvent,
  ResultEvent,
  Envelope,
  UserGrant,
  GrantEvent,
  ChoiceRequest,
} from './commands'
import type { TransitionTask } from './transition-types'
import { val } from './fields'

const gates = new Map<string, Scope[]>([
  ['prototype', ['prototype']],
  ['requirements', ['requirements']],
  ['experience', ['requirements', 'prototype']],
  ['architecture', ['architecture']],
  ['solution', ['solution']],
  ['repair', ['repair']],
])
export function delegatedStep(t: TransitionTask, step?: string) {
  if (
    !step ||
    t.approval ||
    !t.run ||
    [t.jobs, waits(t), t.handoffs, t.workspaceWait, t.recoveryLimit, t.checkStop].some(nonempty)
  )
    return
  const grant = effective(t.authority),
    categories = gates.get(step)
  if (!categories || grant.level !== 2 || !categories.every((s) => grant.scopes.includes(s))) return
  if (step === 'repair') {
    if (
      t.stage !== 'decision' ||
      t.previous !== 'escalate' ||
      !t.repair ||
      t.rounds !== 3 ||
      t.extraRepair ||
      t.authority?.repairUsed === t.version
    )
      return
  } else {
    const review = t.review
    if (t.stage !== 'plan' || !review || pending(t) !== step || review.mode !== 'smart' || !review.manual)
      return
    if (
      [...review.manual, ...(review.required ?? [])].some(
        (key) => key === step || gates.get(key)?.some((s) => categories.includes(s)),
      )
    )
      return
  }
  return categories[0]
}

export function authorityHint(t: TransitionTask) {
  const a = effective(t.authority)
  const step = t.stage === 'decision' ? 'repair' : (pending(t) ?? undefined)
  const delegated = delegatedStep(t, step)
  return {
    level: a.level,
    scopes: a.scopes,
    revision: t.authority?.revision ?? 0,
    source: t.authority?.override?.source ?? (t.authority?.team ? 'team' : 'default'),
    ...(delegated ? { delegatedStep: step } : {}),
  }
}
function actorRole(t: LedgerTask, x: ChoiceEvent | ResultEvent, actor: string | null) {
  if (!actor || !t.coordinatorChat || !t.run || CLOSED.has(t.stage))
    throw new ValueError('仅本单在途会话可登记决策')
  if (x.job === undefined && x.ref === undefined) {
    ensure(actor === t.coordinatorChat, '请交原需求负责人裁决')
    return LEAD
  }
  const job = x.job && Object.hasOwn(t.jobs, x.job) ? t.jobs[x.job] : undefined
  if (
    !job ||
    !job.ref ||
    job.ref !== x.ref ||
    job.chat !== actor ||
    job.parentRef ||
    t.chats?.[job.role] !== actor ||
    actor === t.coordinatorChat ||
    job.role === LEAD ||
    !ROLES.has(job.role)
  )
    throw new ValueError('仅本单原岗位及派工引用可登记决策')
  return job.role
}

type Entry = Envelope & (ChoiceEvent | ResultEvent)
const shared = ['item', 'event', 'op', 'rev', 'version', 'job', 'ref', 'role', 'evidence']
export function recordDecision(db: Store, t: LedgerTask, x: Entry, actor: string | null) {
  const role = actorRole(t, x, actor)
  const keys =
    x.op === 'decision-result'
      ? ['decision', 'outcome']
      : ['category', 'step', 'reason', 'impact', 'plan', 'risk', 'reversible', 'artifact']
  ensure(
    Object.keys(x).every((k) => shared.includes(k) || keys.includes(k)) &&
      (!Object.hasOwn(x, 'role') || x.role === role),
    '仅记录本次决策字段，不能代替审批、运维或交付',
  )
  if (x.op === 'decision-result') {
    const decision = val(x, 'decision')
    const original = db.one(
      "select json_extract(data,'$.role') role,json_extract(data,'$.ref') ref from events where item=? and token=? and json_extract(data,'$.op')='resolve-decision' and json_extract(data,'$.version')=?",
      t.item,
      decision,
      t.version,
    )
    ensure(
      original && (role === LEAD || (original.role === role && original.ref === x.ref)),
      '核实原决策、版本和岗位',
    )
    ensure(
      !db.one(
        "select 1 from events where item=? and json_extract(data,'$.op')='decision-result' and json_extract(data,'$.decision')=?",
        t.item,
        decision,
      ),
      '本决策已有验证结果',
    )
    ensure(['pass', 'fail', 'rework'].includes(x.outcome), '请核实决策验证结果')
    return { ...x, role, decision, evidence: safeText(x.evidence, 500) }
  }
  const authority = effective(t.authority, role)
  ensure(
    scopes.includes(x.category) && canDecide(authority, x.category, x.risk, x.reversible),
    role === LEAD ? '超出本单自主决策范围，需用户确认' : '超出岗位授权，交原需求负责人裁决',
  )
  const reason = safeText(x.reason, 500),
    impact = safeText(x.impact, 500),
    plan = safeText(x.plan, 600)
  if (x.evidence !== undefined) safeText(x.evidence, 500)
  const kind = role === LEAD ? ('lead' as const) : ('auto' as const)
  if (x.step !== undefined) {
    const step = val(x, 'step')
    ensure(role === LEAD && delegatedStep(t, step) === x.category, '该节点需人工确认或并非当前待审项')
    ensure(
      ![t.jobs, waits(t), t.checkStop, t.handoffs, t.workspaceWait, t.changeDraft].some(nonempty),
      '先核实在途工作及待处理的增量',
    )
    const artifact = safeText(x.artifact, 600)
    if (step === 'repair') {
      if (!t.authority) throw new ValueError('无追加授权')
      t.authority.repairUsed = t.version
      t.extraRepair = true
      t.stage = 'escalate'
      delete t.previous
      t.next = '仅追加一次替代方案，核实失败原因后裁决'
    } else {
      const review = t.review
      if (!review) throw new ValueError('找不到当前待审材料')
      review.accepted[step] = { artifact, request: x.event, version: t.version, by: 'bot' }
      t.next = pending(t) ? '继续准备下一项设计材料' : '已完成授权内的设计裁决，按计划推进'
    }
  } else {
    ensure(
      !HOLD.has(t.stage) && !t.approval && !t.recoveryLimit && !t.changeDraft,
      '先核实原单暂停、待确认或恢复条件',
    )
    ensure(
      (!gates.has(x.category) || x.category === 'architecture') && x.artifact === undefined,
      '审批类决策须绑定当前步骤与材料',
    )
  }
  return { ...x, role, kind, reason, impact, plan }
}

// Like an existing human answer, the owner must verify the actual user message.
// The scheduler can verify ownership and uniqueness, not infer intent from prose.
export function validateGrant(x: UserGrant) {
  if (!x || x.verified !== true || ![0, 1, 2].includes(x.level))
    throw new ValueError('仅限已核实的用户明确授权')
  const authority = { level: x.level, scopes: x.scopes === undefined ? preset(x.level).scopes : x.scopes }
  ensure(validAuthority(authority), '请核实授权等级与类别')
  const replyRef = val(x, 'replyRef', 240),
    note = safeText(x.note, 500)
  return { ...authority, replyRef, note, verified: true as const }
}
export function grantRequest(db: Store, t: LedgerTask, x: Envelope & GrantEvent, actor: string | null) {
  ensure(
    t.coordinatorChat && t.coordinatorChat === actor && !CLOSED.has(t.stage),
    '仅当前负责人可记录本单用户授权',
  )
  ensure(
    Object.keys(x).every((k) =>
      ['op', 'event', 'item', 'version', 'rev', 'level', 'scopes', 'replyRef', 'note', 'verified'].includes(
        k,
      ),
    ),
    '仅记录用户明确授权，不修改审批或验收范围',
  )
  const grant = validateGrant(x)
  ensureGrantRef(db, grant.replyRef, t)
  const p = (t.authority ??= { revision: 0, roles: {} })
  p.override = { level: grant.level, scopes: grant.scopes, source: 'user' }
  p.revision++
  return { ...x, ...grant, source: 'user' }
}
export function ensureGrantRef(db: Store, ref: string, t?: LedgerTask) {
  ensure(
    ref !== t?.requestRef &&
      !Object.values(t?.jobs ?? {}).some((j) => j.ref === ref) &&
      !db.one(
        "SELECT 1 FROM events WHERE json_extract(data,'$.replyRef')=? OR json_extract(data,'$.ref')=? OR json_extract(data,'$.requestRef')=? LIMIT 1",
        ref,
        ref,
        ref,
      ) &&
      !db.one(
        "SELECT 1 FROM config WHERE (name LIKE 'follow:%' OR name LIKE 'intake:%') AND json_extract(data,'$.sentRef')=? LIMIT 1",
        ref,
      ),
    '已使用的回执或派工消息不能作为授权',
  )
}
interface Consultation {
  category?: unknown
  risk?: unknown
  reversible?: unknown
  step?: unknown
  role?: unknown
}
export function consult(t: TransitionTask, x: Consultation) {
  const { step, risk, reversible } = x
  const category = scopes.find((s) => s === x.category)
  const user = { route: 'user', reason: '未授权、缺少必要信息或必须人工确认' } as const
  if (
    CLOSED.has(t.stage) ||
    t.approval ||
    t.recoveryLimit ||
    t.checkStop ||
    (HOLD.has(t.stage) && step !== 'repair')
  )
    return { route: 'hold', reason: '保留当前暂停、审批或停止状态' }
  if (
    !category ||
    reversible !== true ||
    typeof risk !== 'string' ||
    !['low', 'normal', 'high'].includes(risk)
  )
    return user
  if (step !== undefined || (gates.has(category) && category !== 'architecture')) {
    if (typeof step !== 'string' || delegatedStep(t, step) !== category) return user
    return { route: 'lead', action: step === 'repair' ? 'repair-review' : 'approve', step }
  }
  if (
    typeof x.role === 'string' &&
    x.role !== LEAD &&
    ROLES.has(x.role) &&
    Object.values(t.jobs).some((j) => j.role === x.role && j.ref && j.chat && !j.parentRef) &&
    canDecide(effective(t.authority, x.role), category, risk, reversible)
  )
    return { route: 'role', role: x.role, action: 'resolve-decision' }
  if (canDecide(effective(t.authority), category, risk, reversible))
    return { route: 'lead', action: 'resolve-decision' }
  return user
}

// A choice is a standalone proposal. Approval cannot waive a workflow gate,
// mark a test as passed, or issue a permit for a deployment.
export function requestChoice(t: LedgerTask, x: Envelope & ChoiceRequest, actor: string | null) {
  ensure(
    actor &&
      t.coordinatorChat === actor &&
      t.run &&
      !CLOSED.has(t.stage) &&
      !HOLD.has(t.stage) &&
      !t.changeDraft &&
      !t.recoveryLimit,
    '核实负责人及当前在途状态',
  )
  ensure(
    Object.keys(x).every((k) =>
      [
        'item',
        'event',
        'op',
        'version',
        'rev',
        'category',
        'reason',
        'impact',
        'plan',
        'risk',
        'reversible',
        'human',
        'evidence',
      ].includes(k),
    ),
    '普通方案选择不能执行其他操作',
  )
  ensure(
    scopes.includes(x.category) && (!gates.has(x.category) || x.category === 'architecture'),
    '正式审批按当前节点提审',
  )
  ensure(
    typeof x.reversible === 'boolean' && ['low', 'normal', 'high'].includes(x.risk),
    '标明实际风险与可撤销性',
  )
  const note =
    scopeLabel(x.category) + ' · ' + safeText(x.reason, 350) + '。影响范围 · ' + safeText(x.impact, 300)
  const artifact = safeText(x.plan, 550)
  if (x.evidence !== undefined) safeText(x.evidence, 500)
  start(t, { artifact, note }, 'choice')
  return {
    ...x,
    note,
    artifact,
    avoidable: !x.human && canDecide(effective(t.authority), x.category, x.risk, x.reversible),
  }
}
