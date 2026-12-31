import { isDeepStrictEqual } from 'node:util'
import { firstJob, firstKey, firstTaskKey, type FirstRequest } from '../engine/first-task'
import type { TeamScope } from '../engine/role-binding'
import { ensure, nonempty } from './collections'
import type { LedgerTask, LedgerEvent } from './commands'
import type { IntakeInput, Intake } from './coord-ledger'
import { val } from './fields'
import { get } from './projects'
import type { Connection } from './runtime'

// Check before creating a native card and again when its ticket is committed.
// A role name or the sample job name alone never enables the short path.
function reservation(db: Connection, id?: string, scope?: TeamScope) {
  if (!id) return
  const request =
    (scope && get<FirstRequest>(db, firstKey(scope.team))) ?? get<FirstRequest>(db, firstTaskKey)
  if (request?.intakeId !== id || !request.spec) return
  ensure(
    scope?.team === request.team && scope.revision === request.revision && scope.bots[request.role]?.id,
    '首次协作的团队绑定已变更，请核对原请求，勿重发',
  )
  return request
}

export function checkFirstInput(db: Connection, input: IntakeInput, scope?: TeamScope) {
  const first = reservation(db, input.intakeId, scope)
  if (!first) return
  // If native creation returned ambiguously, normal reconciliation may
  // supply the number of the existing card instead of creating another one.
  const { existing: _existing, ...spec } = input
  ensure(isDeepStrictEqual(first.spec, spec), '首次协作只使用原始只读请求，勿另建任务')
  return true
}

export function bindFirst(db: Connection, t: LedgerTask) {
  const first = reservation(db, t.intakeId, t.teamScope)
  if (!first) return
  const intake = get<Intake>(db, 'intake:' + t.intakeId)
  ensure(
    t.coordinatorChat &&
      intake?.coordinatorChat === t.coordinatorChat &&
      !t.requestRef &&
      t.mode === 'report' &&
      t.strategy?.workType === 'research' &&
      !t.projectId &&
      t.title === first.spec.title &&
      t.project === first.spec.project &&
      isDeepStrictEqual(t.criteria, first.spec.criteria) &&
      !t.independentRequired &&
      !t.workflow &&
      !t.review?.steps.length,
    '首次协作仅允许已确认的非项目只读任务',
  )
  t.firstHandoff = { role: first.role }
}

export function checkFirstAction(t: LedgerTask, x: LedgerEvent) {
  if (!t.firstHandoff) return
  if (x.op === 'release')
    ensure(x.ref && x.job === firstJob, '首次协作派工未确认，请先核实原消息并补 attach，勿重发')
  if (x.op === 'reserve') {
    ensure(
      t.stage === 'plan' &&
        t.version === 1 &&
        !t.attemptCount &&
        x.job === firstJob &&
        x.role === t.firstHandoff.role &&
        !x.parentRef &&
        !x.accountPool &&
        !x.dataMode &&
        !x.environmentMode &&
        !x.buildTool &&
        !x.system &&
        !x.resources,
      '首次协作仅派给指定岗位一次，不使用项目或账号资源',
    )
  }
  ensure(!['build', 'revise', 'reopen'].includes(x.op), '首次协作不进入研发、变更或续办')
}

type Reply = {
  id: string
  run_id: string
  thread_id: string
  type: string
  from_handle: string
  to_handle: string
  body?: string
  delivered_at?: unknown
  read?: number
}
// Read the inbox before the write transaction. A progress message, unrelated
// turn or missing reply cannot release the specialist as successful.
export function firstReceipt(t: LedgerTask, event: object, messages?: Reply[]) {
  const job = t.jobs[t.workflow?.business ? val(event, 'job') : firstJob]
  const id = val(event, 'receipt')
  const matches =
    Array.isArray(messages) &&
    messages.filter(
      (m) =>
        job?.chat &&
        job.ref &&
        m.id === id &&
        id !== job.ref &&
        m.thread_id === job.ref &&
        m.run_id === t.run &&
        ['answer', 'reply'].includes(m.type) &&
        m.from_handle === 'orca_session_id:' + job.chat &&
        m.to_handle === 'orca_session_id:' + t.coordinatorChat &&
        (m.delivered_at || m.read === 1) &&
        typeof m.body === 'string' &&
        m.body.trim(),
    )
  ensure(matches && matches.length === 1, '未核实原岗位本次派工的回复回执，请核对原消息，勿重发')
  return id
}

export function completeFirst(
  t: LedgerTask,
  x: Extract<LedgerEvent, { op: 'release' }>,
  receipt: string | null,
) {
  if (!t.firstHandoff || !x.completed) return
  ensure(
    t.stage === 'plan' &&
      t.version === 1 &&
      t.attemptCount === 1 &&
      x.job === firstJob &&
      t.lastStep?.role === t.firstHandoff.role &&
      t.lastStep.ref === x.ref &&
      !nonempty(t.jobs) &&
      !nonempty(t.checkStop) &&
      !t.approval &&
      x.reviewed === true &&
      receipt &&
      receipt === x.receipt,
    '首次协作须由原负责人核实本轮真实回执后再结单',
  )
  t.firstHandoff.receipt = x.receipt
  t.evidence = val(x, 'note', 500)
  t.stage = 'done'
  t.next = '已核实首次协作回执'
}
