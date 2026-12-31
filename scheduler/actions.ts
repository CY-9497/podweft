import { LEAD } from '../engine/labels'
import { finalMetrics } from './summary-report'
import { botName } from '../engine/role-binding'
import { delegatedStep, consult } from './delegation'
import { randomUUID } from 'node:crypto'
import { actInput } from './inputs'
import { checkDispatch, dispatch } from './actions-dispatch'
import { homePath, load, readLedger } from './actions-ledger'
import { contextAdvice as pressureHint, contextLoad, thresholds } from './session-policy'
import { closeReport, retestReport } from './actions-report'
import { next, status } from './actions-status'
import type { ActionTask, Applied, Execute, Fields, Options, Request } from './actions-types'
import { build, decide, finish, plan, review } from './actions-validation'
import { requireCoverage } from './case_changes'
import { ensure, Exit, int, nonempty, ValueError } from './collections'
import * as coord from './coord'
import type { Chat } from './coord-host'
import { owner } from './devcheck'
import { val } from './fields'
import * as maintenance from './git_maintenance'
import { deliverNotice } from './notices'
import { QA } from './roles'
import { joinPath } from './runtime'
import { dump } from './task-helpers'

export { load } from './actions-ledger'
export { dispatch, qa_note } from './actions-dispatch'
export { service_notice, status, summary } from './actions-status'

export const ACTIONS = {
  decision: 'request-decision',
  'resolve-decision': 'resolve-decision',
  'decision-result': 'decision-result',
  authority: 'authority',
  'repair-review': 'repair-review',
  'reconcile-report': 'reconcile-report',
  'reconcile-history': 'reconcile-history',
  guides: 'guides',
  resume: 'resume',
  reopen: 'reopen',
  phases: 'phases',
  'phase-blocked': 'phase-blocked',
  checked: 'checked',
  plan: 'plan',
  workspace: 'workspace',
  build: 'build',
  dispatch: 'reserve',
  review: 'release',
  'review-decision': 'review-decision',
  verify: 'candidate',
  decide: 'verdict',
  approve: 'review',
  'workflow-skip': 'workflow-skip',
  change: 'change',
  attach: 'attach',
  finish: 'sync',
} as const

type Action = keyof typeof ACTIONS
const reserved = new Set([
  'op',
  'item',
  'event',
  'version',
  'coordinatorChat',
  'run',
  'source',
  'target',
  'parentRef',
])
function isAction(value: unknown): value is Action {
  return typeof value === 'string' && Object.hasOwn(ACTIONS, value)
}

function resumeNotice(opt: Options, t: ActionTask, x: Fields) {
  const job = val(x, 'job'),
    ref = val(x, 'ref')
  const notice = t.jobs?.[job]?.notice
  if (!notice || notice.ref !== ref || notice.state !== 'pending')
    throw new ValueError('仅允许继续本次未发送的通知')
  const exe = opt.orca ?? null
  const chat: Chat | undefined =
    notice.kind === 'restart'
      ? coord.identity(exe, t.teamScope?.bots[LEAD])[0]
      : coord.cli(exe, 'bot', 'chats', '--bot', botName(t, QA)).chats?.find((c: Chat) => c.self)
  if (!chat || chat.home || chat.closed || chat.id !== notice.from)
    throw new ValueError('仅原会话可续发未发送的通知')
  return {
    item: t.item,
    continuation: deliverNotice(
      String(joinPath(homePath(), 'state.sqlite')),
      t.item,
      job,
      ref,
      notice.kind,
      chat.id,
      (...args) => coord.cli(exe, ...args),
      (current) => coord.manager_item(exe, current, true),
    ),
  }
}

function joint(t: ActionTask, x: Fields) {
  if (nonempty(t.cases)) requireCoverage(t)
  const role = owner(t)
  if (!Object.hasOwn(x, 'role')) x.role = role
  ensure(x.role === role, '按页面或接口自动选择联调负责人')
  x.jointCheck = true
  x.environmentMode = 'exclusive'
  if (!Object.hasOwn(x, 'note')) x.note = '原岗复用本机服务验证主路径，回传联调证据'
}
function isApplied(result: unknown): result is Applied {
  return !!result && typeof result === 'object' && 'rev' in result && typeof result.rev === 'number'
}

function perform(opt: Options, t: ActionTask, action: Action, x: Fields, execute: Execute) {
  let contextAdvice: string | undefined
  const home = homePath(),
    exe = opt.orca ?? null
  switch (action) {
    case 'workspace':
      if (maintenance.active(t)) {
        if (!Object.hasOwn(x, 'branch')) x.branch = t.strategy?.branch
        if (!Object.hasOwn(x, 'mode')) x.mode = 'write'
      }
      break
    case 'build':
      build(home, t, x)
      break
    case 'dispatch':
      contextAdvice = checkDispatch(home, t, x)
      break
    case 'review':
      review(t, x)
      break
    case 'decide':
      decide(t, x)
      break
    case 'verify':
      if (t.workspace?.mode === 'runtime' && !x.runtimeDigest)
        throw new ValueError('纯运行验收需要 runtimeDigest，按实际被测组件版本计算 SHA256 后传入')
      break
    case 'finish':
      x = finish(home, exe, t, x)
      break
  }
  const token = () => randomUUID().replaceAll('-', '')
  function apply(op: string, fields: Fields, rev: number, event = token()) {
    const payload = { ...fields, item: t.item, event, op, version: t.version, rev }
    const result = execute({ action: 'apply', arg: dump(payload), sandbox: null, orca: exe, precheck: false })
    if (!isApplied(result)) throw new ValueError('请核对已登记的操作及版本，勿重复执行')
    return result
  }
  const event = token()
  // A default gate may be delegated. An explicit human request always wins.
  const step =
    action === 'approve' && typeof x.step === 'string'
      ? x.step
      : action === 'repair-review'
        ? 'repair'
        : undefined
  const delegated =
    step && x.human !== true && x.reversible !== false && x.required !== true
      ? delegatedStep(t, step)
      : undefined
  const directChoice =
    action === 'decision' && x.human !== true && consult(t, x).route === 'lead' && x.step === undefined
  if (action === 'decision' && x.human === false) delete x.human
  const out = directChoice
    ? apply('resolve-decision', x, t.rev, event)
    : delegated
      ? apply(
          'resolve-decision',
          {
            category: delegated,
            step,
            artifact: x.artifact,
            reason: x.reason ?? x.note,
            impact: x.impact ?? '本单当前版本的' + step + '阶段，验收范围不变',
            plan: x.plan ?? x.note,
            risk: x.risk ?? 'normal',
            reversible: x.reversible ?? true,
          },
          t.rev,
          event,
        )
      : apply(ACTIONS[action], x, t.rev, event)
  const visible = [
    'decisionId',
    'queued',
    'wake',
    'ready',
    'cardNotice',
    'cardUpdate',
    'reviewSignal',
    'performanceAdvice',
    'guideNotice',
    'cleanupNotice',
    'cleaned',
    'tab',
  ] as const
  const result: Partial<Applied> & {
    delivery?: ReturnType<typeof dispatch> | { pending: string; reason: unknown; tag: string }
    replyHint?: string
  } = {}
  for (const key of visible) if (Object.hasOwn(out, key)) Object.assign(result, { [key]: out[key] })
  if (action === 'plan' && !out.approval) {
    const sync = plan(exe, t, x)
    if (sync) apply('sync', sync, out.rev)
  }
  if (action === 'dispatch' && !out.queued) {
    try {
      result.delivery = dispatch(exe, t, { ...x, event }, out, apply)
    } catch (error) {
      if (error instanceof Exit) throw error
      const reason =
        error && typeof error === 'object' && 'code' in error
          ? error.code
          : error instanceof Error
            ? error.name
            : typeof error
      result.delivery = { pending: '保留预留。先查原消息及收件人，禁止重发', reason, tag: event.slice(-10) }
    }
  }
  const final = load(home, t.item)
  if (out.continuation) result.continuation = out.continuation
  if (action === 'finish' && final.requestRef)
    result.replyHint = '核实以原 requestRef 关联回复入口一次，勿重复发送'
  if (action === 'finish' && final.mode === 'report' && final.currentPhase) {
    const metrics = finalMetrics(null, final.item, final.version)
    if (metrics)
      Object.assign(result, {
        metrics,
        metricsHint:
          '本阶段截至结单的实测值，逐项工具次数用 activity。Token 含缓存，partial 时仅报已覆盖会话合计，费用未知。',
      })
  }
  const context =
    final.coordinatorChat && ['decide', 'phase-blocked', 'reopen', 'finish'].includes(action)
      ? pressureHint('coordinator', contextLoad(final.coordinatorChat), readLedger(home, thresholds))
      : undefined
  return {
    ...status(final),
    ...result,
    ...(context ? { context } : {}),
    ...(contextAdvice ? { contextAdvice } : {}),
    ...(out.approval ? { approval: out.approval } : {}),
  }
}

function step(opt: Options, execute: Execute) {
  return (request: Request & { action: string; rev: number }) => {
    const t = load(homePath(), int(opt.arg))
    const { action, rev, ...fields } = request
    if (!isAction(action)) throw new ValueError('请核对本次操作')
    ensure(t.rev === rev, '事项已变化，读 next 核对当前进度', 'stale_request')
    ensure(t.coordinatorChat && t.run, '先用 coord.cjs init 绑定原卡及 Run', 'binding_required')
    return perform(opt, t, action, fields, execute)
  }
}

export function retest(opt: Options, t: ActionTask, x: Fields, execute: Execute) {
  return retestReport(t, x, step(opt, execute))
}
export function close_report(opt: Options, t: ActionTask, x: Fields, execute: Execute) {
  return closeReport(t, x, step(opt, execute))
}

// A chain only combines adjacent operations. Each one keeps the same actor,
// revision and evidence checks as a single call. Dispatch is always last.
function chain(opt: Options, t: ActionTask, request: Request, execute: Execute) {
  ensure(request.rev === t.rev, '事项已变化，先读 next，禁止重放整组', 'stale_request')
  const raw = request.steps
  if (!Array.isArray(raw) || raw.length < 2 || raw.length > 3)
    throw new ValueError('steps 需要两至三个相邻动作')
  const steps = raw.map((x) => actInput(x) as Request & { action: string })
  const route = steps.map((s) => s.action).join('/')
  ensure(
    [
      'build/dispatch',
      'review/verify',
      'review/verify/dispatch',
      'review/decide',
      'verify/dispatch',
    ].includes(route),
    '仅支持 build/dispatch、review/verify[/dispatch]、verify/dispatch 或 review/decide',
  )
  ensure(
    steps.every((s) => !Object.hasOwn(s, 'rev') && !Object.keys(s).some((k) => reserved.has(k))),
    '版本号只传在最外层',
  )
  if (steps[0].action === 'review')
    ensure(steps[0].completed === true && steps[0].confirmed === true, '先核对原回执')
  const runStep = step(opt, execute)
  const completed: string[] = []
  const observations: Pick<Applied, 'reviewSignal' | 'performanceAdvice'> = {}
  let rev = t.rev
  for (const s of steps) {
    try {
      const out = runStep({ ...s, rev })
      if (out.reviewSignal) observations.reviewSignal = out.reviewSignal
      if (out.performanceAdvice) observations.performanceAdvice = out.performanceAdvice
      if (s.action === 'dispatch' && (out.queued || (out.delivery && 'pending' in out.delivery)))
        return { ...out, ...observations, completed }
      completed.push(s.action)
      if (s === steps.at(-1) || out.queued || out.cardNotice || out.approval || out.continuation)
        return { ...out, ...observations, completed }
      ensure(
        out.rev === rev + 1 && out.version === t.version,
        '其他操作已更新事项，请核实本次版本',
        'stale_request',
      )
      rev = out.rev
    } catch (error) {
      if (error instanceof Exit || !completed.length) throw error
      throw new ValueError(
        '已完成 ' +
          completed.join('/') +
          '，停在 ' +
          s.action +
          '。先读 next，只处理未完成项，勿重放。' +
          (error instanceof ValueError ? error.message : '核实操作结果'),
        'partial_steps',
        undefined,
        completed,
      )
    }
  }
  throw new ValueError('缺少步骤')
}
function executeRequest(opt: Options, request: Request, execute: Execute) {
  ensure(!opt.sandbox, '现场操作由真实协调聊天执行，沙盒用离线模拟')
  const home = homePath()
  const t = load(home, int(opt.arg))
  if (opt.action === 'next') return next(home, opt.orca ?? null, t)
  ensure(request && typeof request === 'object' && !Array.isArray(request), '传一个 JSON 对象')
  const { action: requested, rev = t.rev, ...x } = request
  if (requested === 'steps') return chain(opt, t, request, execute)
  if (requested === 'consult') {
    ensure(t.rev === rev, '事项已变化，请核对本单进度', 'stale_request')
    return consult(t, x)
  }
  if (requested === 'resume-notice') return resumeNotice(opt, t, x)
  if (requested === 'joint') joint(t, x)
  const action = requested === 'joint' ? 'dispatch' : requested
  if (!isAction(action) && action !== 'report' && action !== 'retest')
    throw new ValueError('可用 steps, joint, retest, report, consult, ' + Object.keys(ACTIONS).join(', '))
  ensure(!Object.keys(x).some((key) => reserved.has(key)), '勿传底层事件字段')
  ensure(rev === t.rev, '事项已变化，读 next 核对当前进度', 'stale_request')
  ensure(t.coordinatorChat && t.run, '先用 coord.cjs init 绑定原卡及 Run', 'binding_required')
  if (action === 'retest') return retest(opt, t, x, execute)
  if (action === 'report') return close_report(opt, t, x, execute)
  return perform(opt, t, action, x, execute)
}
export function run(
  opt: Options & { action: 'act' },
  request: Request & { action: 'resume-notice' },
  execute: Execute,
): ReturnType<typeof resumeNotice>
export function run(opt: Options, request: Request, execute: Execute): ReturnType<typeof executeRequest>
export function run(opt: Options, request: Request, execute: Execute) {
  return executeRequest(opt, request, execute)
}
