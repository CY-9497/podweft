import { businessFlow } from '../engine/workflow'
import { isDeepStrictEqual } from 'node:util'
import { encodeLedger } from '../engine/codec'
import { CLOSED } from '../engine/queue-policy'
import * as approval from './review-policy'
import { ensure, Exit, int } from './collections'
import { cli, mail, type Card, type Chat, type Executable } from './coord-host'
import {
  claim,
  hasProjects,
  intake,
  prepare,
  routes,
  update,
  withLedger,
  type Intake,
  type IntakeInput,
  type Planning,
} from './coord-ledger'
import * as environments from './environments'
import * as evolution from './evolution'
import { names, val } from './fields'
import { checkEncoding } from './transfer'
import { requireReviewBinding } from './code-review'
import { checkFirstInput } from './first-task'
import { LEAD } from '../engine/labels'
import { allocateItem, address, nativeOwner, legacyOwner } from '../engine/native-address'
import { resolveTeam, resolveEntry } from '../engine/team-scope'
import { validateGrant, ensureGrantRef } from './delegation'
import { mutate } from './mutation'
import * as projects from './projects'
import * as policy from './routing_policy'
import type { Connection } from './runtime'
import { dump } from './task-helpers'

export function resolveNew(db: Connection, chat: string, x: IntakeInput) {
  return projects.resolve(db, chat, { intent: 'new', projectId: x.projectId ?? null })
}

export function intake_options(x: IntakeInput): Planning {
  if (Object.hasOwn(x, 'topic')) policy.safe(x.topic, 96)
  const fields = [
    'environment',
    'topic',
    'workflowKind',
    'workflowTag',
    'team',
    'relatedItem',
    'independentRequired',
    'mode',
    'scopeReason',
    'phaseQueue',
  ] as const
  return {
    ...Object.fromEntries(fields.filter((k) => Object.hasOwn(x, k)).map((k) => [k, x[k]])),
    ...(x.decisionGrant ? { decisionGrant: validateGrant(x.decisionGrant) } : {}),
  }
}
function planning(x: IntakeInput): Planning {
  return { ...approval.options(x), ...policy.options(x), ...intake_options(x) }
}

// Reserve delivery before contacting Orca. A missing acknowledgement must not cause a second send.
function decision(
  db: Connection,
  id: string,
  x: IntakeInput,
  chat: string,
  live: ReadonlySet<string> | null,
) {
  if (!x.nonProject && !hasProjects(db)) {
    ensure(x.relation !== 'continue', '项目登记不可用，先核实原事项，不新建需求')
    return null
  }
  const target = x.nonProject ? { projectId: null } : resolveNew(db, chat, x)
  const entry = resolveTeam(db, x.team)?.bots[LEAD]?.id
  const checkOwner = (item: number) => {
    const prior = nativeOwner(address(db, item)) ?? legacyOwner(db)
    ensure(!prior || !entry || prior === entry, '请从原事项的入口 Bot 续办')
  }
  if ('clarify' in target) return target
  policy.route(x)
  if (x.environment && target.projectId) environments.select(db, target.projectId, x.environment)
  const prior: evolution.Continuation | null = projects.get(db, 'follow:' + id)
  if (prior) {
    checkOwner(prior.continueItem)
    return { duplicate: true, check: prior }
  }
  if (projects.get(db, 'intake:' + id)) return { duplicate: true, check: intake(db, id) }
  const follow = evolution.decide(db, target.projectId, x, live, chat)
  if (!follow || !('continueItem' in follow) || follow.action === 'here') return follow
  checkOwner(follow.continueItem)
  if (!live?.has(follow.coordinatorChat)) return { checkRelated: [follow] }
  if (x.source === 'user' && target.projectId) projects.focus(db, chat, follow.continueItem, 'user')
  projects.put(db, 'follow:' + id, { ...follow, delivery: 'verify' })
  return follow
}
function checkBusinessReview(plan: Planning) {
  ensure(
    !plan.requiredSteps?.length &&
      !plan.reviewSteps?.length &&
      !['staged', 'specified'].includes(plan.reviewMode ?? ''),
    '请在通用团队流程中设置人工确认节点，不能套用研发评审',
  )
}
export function start(exe: Executable, me: Chat, x: IntakeInput, live: ReadonlySet<string> | null = null) {
  const title = val(x, 'title', 120),
    brief = val(x, 'brief', 6000),
    id = val(x, 'intakeId', 120)
  checkEncoding('title', title)
  checkEncoding('brief', brief)
  ensure(!(x.nonProject && x.projectId), '非项目单不能同时指定 projectId')
  if (x.decisionGrant) validateGrant(x.decisionGrant)
  if (x.workType === 'maintenance') ensure(!x.nonProject, 'Git 维护须指定已登记项目')
  const selected = withLedger((db) => {
    const existing: Intake | null = projects.get(db, 'intake:' + id)
    if (existing?.nativeOwner)
      ensure(existing.nativeOwner === me.entry?.id, '受理号已被另一入口使用，请换用唯一受理号')
    return resolveEntry(db, me.entry?.id, x.team)
  })
  if (selected?.general) {
    checkBusinessReview(x)
    ensure(
      !x.projectId &&
        !x.smallBatch &&
        !x.independentRequired &&
        x.exposure !== 'high' &&
        (!x.workType || ['delivery', 'research'].includes(x.workType)),
      '通用团队只处理非项目业务，请将研发需求交给研发团队',
    )
    if (x.relation !== 'continue') withLedger((db) => businessFlow(db, selected, x.workflowTag))
    x = { ...x, nonProject: true }
  } else ensure(x.workflowTag === undefined, '当前团队未启用业务标签')
  if (selected) x = { ...x, team: selected.team }
  const follow =
    x.nonProject && x.relation !== 'continue' ? null : withLedger((db) => decision(db, id, x, me.id, live))
  if (!follow) return start_new(exe, me, x)
  if ('link' in follow) return start_new(exe, me, { ...x, relatedItem: follow.link })
  if (!('continueItem' in follow) || follow.action === 'here') return follow
  const fields = [
    'materials',
    'environment',
    'workType',
    'size',
    'hasUI',
    'independentRequired',
    'phaseQueue',
  ] as const
  const delta = Object.fromEntries(fields.filter((k) => Object.hasOwn(x, k)).map((k) => [k, x[k]]))
  const note =
    brief +
    (Object.keys(delta).length ? '\n本轮参数 ' + dump(delta) : '') +
    (x.decisionGrant
      ? '\n本轮用户已明确单项授权，核实原始引用后在原需求 act authority，勿把转派消息当作授权。' +
        dump(validateGrant(x.decisionGrant))
      : '')
  const body =
    '[RD-CONTINUE] 原事项 #' +
    follow.continueItem +
    ' v' +
    follow.version +
    '。核对本轮用户授权、原卡和实际版本。仅咨询直接答。已验收的交付需继续时先恢复原生卡，再用 reopen 调整本期范围。未完成的在原单追加或变更。禁止重建原单、另开 Run 或重放派工。按本次消息关联回执，只回结论、边界、待决定项与事项入口，明细留在本单。\n' +
    note
  const receipt = mail(exe, follow.coordinatorChat, title, body, 'handoff', selected?.bots[LEAD]?.id)
  withLedger((db) =>
    projects.put(db, 'follow:' + id, { ...follow, delivery: 'sent', sentRef: receipt.messageId }),
  )
  return { ...follow, sent: true, receipt }
}

function reserve(db: Connection, me: Chat, x: IntakeInput, id: string, title: string) {
  resolveEntry(db, me.entry?.id, x.team)
  const target = hasProjects(db) && !x.nonProject ? resolveNew(db, me.id, x) : null
  if (target && 'clarify' in target) return target
  const projectId = target?.projectId
  approval.policy(x)
  policy.route(x)
  if (x.mode === 'report') val(x, 'scopeReason')
  ensure(!x.smallBatch || x.exposure !== 'high', '高风险事项不参与合批')
  if (projects.get(db, 'intake:' + id)) return { duplicate: true, check: intake(db, id) }
  if (x.smallBatch) {
    ensure(
      x.smallBatch === true && projectId && (x.mode === undefined || x.mode === 'delivery'),
      '合办须先核实项目和交付边界',
    )
    const mine = routes(db, me.id)
    const pendingBatch = mine.starting
      .filter((r) => r.smallBatch && r.projectId === projectId && r.planning?.team === x.team)
      .map((r) => r.intakeId)
    if (pendingBatch.length) return { pendingBatch }
    const checkBatch = mine.routes
      .filter((r) => r.smallBatch && r.projectId === projectId && r.team === x.team && !CLOSED.has(r.stage))
      .map(({ item, coordinatorChat, stage }) => ({ item, coordinatorChat, stage }))
    if (checkBatch.length) return { checkBatch }
  }
  if (projectId)
    requireReviewBinding(resolveTeam(db, x.team), projects.config(db).projects?.[projectId]?.codeReview, x)
  if (!claim(db, id, me.id, title)) return { duplicate: true, check: intake(db, id) }
  const record: Intake = {
    ...intake(db, id),
    ...(me.entry ? { nativeOwner: me.entry.id } : {}),
    ...target,
    delivery: 'verify',
    nonProject: x.nonProject === true,
    smallBatch: x.smallBatch === true,
    planning: planning(x),
    ...(resolveEntry(db, me.entry?.id, x.team)?.general ? { business: true } : {}),
  }
  projects.put(db, 'intake:' + id, record)
  if (projectId && x.source === 'user') projects.put(db, 'focus:' + me.id, { projectId, intakeId: id })
  return { record }
}

function message(record: Intake, x: IntakeInput, brief: string) {
  let body =
    '[RD-COORD] 项目 ' +
    (record.projectId ?? '非项目') +
    '。 受理号 ' +
    record.intakeId +
    '。本聊天协调此单，不再分流。已给项目 ID 则按 references/actions.md 直接 coord.cjs init，非项目按 routing.md。维护原卡和 Run。用 rd.cjs act dispatch 派真实岗位子会话并保留可见结论，勿用 Worker 顶替。相邻步骤用 steps，核实回执，缺证回原岗，不重复跑命令。原卡已有阶段评论不重复写。按原消息回一次结论、边界和事项链接，必要决策或重大阻塞提前报。用户在此提问直接答。用户目标和边界如下。\n' +
    brief
  if (record.business)
    body +=
      '\n按已发布的团队默认流程或登记的 workflowTag 受理。非研发业务按原流程的 workflow.tasks 逐项派工，核对原回复和交付后 review 传原回复 receipt 和 reviewed=true。带 botAnswer 的 status 也可能是正式答复，普通进度不能代替回执。不要让岗位补发或改交 handoff。人工确认时等待用户。'
  else if (x.mode === 'report' && !record.projectId)
    body +=
      '\n非项目隔离报告按实际渠道冻结用例，按授权的当前阶段执行。结构化回执用 review → decide，阶段统计用 rd.cjs summary。'
  else if (x.mode === 'report' && x.workType === 'verify')
    body +=
      '\n本单为独立测试报告。直接用 actions.md 的选测快捷方式和 act report 收尾。已指定来源和编号则不要重新编写基础 cases 或重复派单。'
  if (record.smallBatch) body += '\n同项目小项合办，统一计划、按岗分批提交和整批验收，保留逐项清单。'
  if (x.workType === 'maintenance')
    body +=
      '\n本地 Git 维护独立关联原卡。按 actions.md 维护示例 plan、workspace、dispatch、review、finish。不重开原需求，不改项目登记。'
  if (record.planning && Object.keys(record.planning).length) {
    body += '\n本单计划参数 ' + dump(record.planning)
    if (!record.business && x.workType !== 'maintenance') body += '。按 approval-manager 在原卡处理。'
  }
  return body
}

export function start_new(exe: Executable, me: Chat, x: IntakeInput) {
  const id = val(x, 'intakeId', 120),
    title = val(x, 'title', 120),
    brief = val(x, 'brief', 6000)
  const result = withLedger((db) => reserve(db, me, x, id, title))
  if (!('record' in result) || !result.record) return result
  const receipt = mail(exe, 'new', title, message(result.record, x, brief), 'handoff', me.entry?.id)
  withLedger((db) => {
    const record = intake(db, id)
    record.delivery = 'sent'
    const refs = new Set(encodeLedger(receipt).match(/\bmsg_[\p{L}\p{N}_-]+/gu))
    if (refs.size === 1) record.sentRef = [...refs][0]
    update(db, record)
  })
  return { intakeId: id, sent: true, receipt }
}

function plan(db: Connection, me: Chat, x: IntakeInput, criteria: string[]) {
  // A handoff already recorded its scope in Home. Resolve it after merging the original plan.
  if (!x.requestRef && !x.projectId && !x.nonProject && resolveEntry(db, me.entry?.id, x.team)?.general)
    x = { ...x, nonProject: true }
  const record = prepare(db, me, x)
  if ('duplicate' in record) return { record, extra: {} as Planning }
  const configured = 'planning' in record ? (record.planning ?? {}) : {}
  const options = planning(x)
  if (x.requestRef && options.decisionGrant)
    ensure(
      configured.decisionGrant && options.decisionGrant.replyRef !== x.requestRef,
      '转派消息不是用户授权，核实入口原始授权',
    )
  for (const key of Object.keys(options) as (keyof Planning)[]) {
    ensure(
      !Object.hasOwn(configured, key) || isDeepStrictEqual(configured[key], options[key]),
      '入口分级和审批范围有变化，先核实原始受理',
    )
  }
  if (configured.decisionGrant)
    ensure(configured.decisionGrant.replyRef !== x.requestRef, '派工消息不能用作用户授权')
  const extra: Planning & Pick<IntakeInput, 'checks' | 'touches'> = { ...configured, ...options }
  const scope = resolveEntry(db, me.entry?.id, extra.team)
  const first = checkFirstInput(db, x, scope)
  if (scope?.general && !first) {
    checkBusinessReview(extra)
    ensure(
      !record.projectId &&
        !x.projectId &&
        !x.smallBatch &&
        !extra.independentRequired &&
        extra.exposure !== 'high' &&
        !x.phaseQueue &&
        (!extra.workType || ['delivery', 'research'].includes(extra.workType)),
      '通用团队仅处理非项目业务',
    )
    businessFlow(db, scope, extra.workflowTag)
  } else if (!scope?.general) ensure(extra.workflowTag === undefined, '当前团队未启用业务标签')
  if (scope) extra.team = scope.team
  if (extra.decisionGrant) ensureGrantRef(db, extra.decisionGrant.replyRef)
  if (extra.mode === 'report') val(extra, 'scopeReason')
  if ('projectId' in record && record.projectId) {
    requireReviewBinding(scope, projects.config(db).projects?.[record.projectId]?.codeReview, extra)
    if (extra.environment) environments.select(db, record.projectId, extra.environment)
    if (extra.relatedItem)
      ensure(projects.tickets(db)[extra.relatedItem]?.projectId === record.projectId, '原单项目不符')
  }
  if (Object.hasOwn(x, 'checks')) extra.checks = x.checks
  if (Object.hasOwn(x, 'touches')) extra.touches = x.touches
  const smallBatch = ('smallBatch' in record && record.smallBatch) || x.smallBatch
  policy.begin({ criteria }, { ...extra, smallBatch })
  approval.policy({ ...extra, smallBatch })
  if (!('duplicate' in record) && smallBatch)
    ensure(
      record.projectId && !extra.mode && (x.smallBatch === undefined || x.smallBatch === true),
      '合办须先核实项目和交付边界',
    )
  return { record, extra }
}

function nativeItem(exe: Executable, record: Intake, x: IntakeInput, project: string, done: string): Card {
  if (x.existing) return cli(exe, 'bot', 'item', 'show', int(x.existing)).item
  const destination = record.requestRef ? '最初提出需求的聊天' : '当前聊天'
  const description =
    project + ' · ' + record.title + '\n\n进度和验收结论见本事项评论。最终答复回到' + destination + '。'
  const result = cli(
    exe,
    'bot',
    'item',
    'add',
    '--title',
    record.title,
    '--description',
    description,
    '--done-means',
    done,
    '--status',
    'planned',
  )
  return result.item ?? result
}

export function init(exe: Executable, me: Chat, x: IntakeInput) {
  const criteria = names(x, 'criteria'),
    project = val(x, 'project'),
    done = val(x, 'doneMeans', 3000)
  const { priority = 'P2', mode = 'delivery' } = x
  ensure(['P0', 'P1', 'P2', 'P3'].includes(priority), '无效优先级')
  ensure(['delivery', 'report'].includes(mode), 'mode 仅支持 delivery 或 report')
  if (mode === 'report') val(x, 'scopeReason')
  const { record, extra } = withLedger((db) => plan(db, me, x, criteria))
  if ('duplicate' in record) return record
  const card = nativeItem(exe, record, x, project, done)
  ensure(
    card?.chat?.id === me.id && card.title === record.title && card.status === 'planned',
    '请核对原生卡归属和状态，勿重建，核实后用 existing',
  )
  const { title, projectId, intakeId, parentChat, requestRef } = record
  const number = card.number
  const { decisionGrant, ...planningFields } = extra
  const event = {
    op: 'new' as const,
    event: 'intake-' + intakeId,
    intakeId,
    coordinatorChat: me.id,
    project,
    title,
    priority,
    criteria,
    ...planningFields,
    ...(projectId ? { projectId } : {}),
    ...(record.smallBatch || x.smallBatch === true ? { smallBatch: true } : {}),
    ...(x.phaseQueue?.length ? { phaseQueue: x.phaseQueue } : {}),
    ...(requestRef ? { parentChat, requestRef } : {}),
  }
  const created = withLedger((db) => {
    const entry = resolveEntry(db, me.entry?.id, extra.team)?.bots[LEAD]
    ensure(card.owner?.botId && (!entry || entry.id === card.owner.botId), '原生事项与团队入口不一致')
    const item = allocateItem(db, card.owner!.botId, number)
    const out = mutate(db, { ...event, item }, me.id)
    db.run(
      "UPDATE tickets SET data=json_set(data,'$.nativeOwner',?,'$.nativeNumber',?) WHERE id=?",
      card.owner!.botId,
      number,
      item,
    )
    if (decisionGrant && 'rev' in out)
      mutate(
        db,
        { ...decisionGrant, op: 'authority', item, version: 1, rev: out.rev, event: 'grant-' + intakeId },
        me.id,
      )
    if (projectId && !requestRef) projects.focus(db, me.id, item, 'user')
    else if (projectId && projects.get(db, 'focus:' + parentChat)?.intakeId === intakeId)
      projects.focus(db, parentChat, item, 'user')
    return out
  })
  if (!('rev' in created)) return created
  const { item } = created
  const result = cli(exe, 'orchestration', 'run-create', '--objective', '#' + item + ' ' + title)
  const run: string | { runId?: string; id?: string } = result.run ?? result
  const id = typeof run === 'string' ? run : run.runId || run.id
  if (typeof id !== 'string' || !id.startsWith('run_')) return { ...created, bindManually: result }
  const out = withLedger((db) =>
    mutate(db, { op: 'bind', item, event: 'bind-' + item, version: 1, rev: created.rev, run: id }, me.id),
  )
  const bound = {
    ...out,
    nativeNumber: number,
    run: id,
    coordinatorChat: me.id,
    strategy: policy.route(extra),
  }
  if (!requestRef || x.existing || me.title !== title) return bound
  const label = ('协作 #' + item + ' · ' + title).slice(0, 80)
  try {
    cli(exe, 'chat', 'rename', '--session', me.id, '--name', label)
    return { ...bound, chatLabel: label }
  } catch (error) {
    if (error instanceof Exit) throw error
    return { ...bound, labelNotice: '协作标题未确认，事项已登记，无需重新建卡' }
  }
}
