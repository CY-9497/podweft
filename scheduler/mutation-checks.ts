import { Store } from '../engine/store'
import type { NativeCard } from '../engine/model'
import { CLOSED, permits } from '../engine/queue-policy'
import { ensure, equal, nonempty } from './collections'
import { val } from './fields'
import type { Connection } from './runtime'
import type { LedgerTask, LedgerEvent } from './commands'
import { requireReviewBinding } from './code-review'
import { ENGINEERS, QA } from './roles'
import * as ops from './ops_guard'
import * as schedule from './schedule'
import * as maintenance from './git_maintenance'
import * as approval from './approval'
import * as casebook from './casebook'
import * as evolution from './evolution'
import * as projects from './projects'
import { requireCoverage } from './case_changes'
import { card } from './task-card'

const needsActiveCard = new Set<LedgerEvent['op']>([
  'phase-blocked',
  'request-decision',
  'resolve-decision',
  'graph',
  'ops-review',
  'ops-take',
  'review',
  'change',
  'repair-review',
  'code-review',
  'review-decision',
  'append',
  'phases',
  'handoff',
  'reserve',
  'candidate',
  'build',
  'workspace',
  'commit',
  'integrate',
  'observe',
  'adopt',
  'reconcile-branch',
  'ruling',
  'independent',
])

function checkSource(t: LedgerTask, x: LedgerEvent, actor: string | null, observedRef: string | null) {
  const { op } = x
  if (ops.OPS.includes(op))
    ensure(t.coordinatorChat && actor === t.coordinatorChat, '只有本单负责人能处理更新')
  if (Object.hasOwn(x, 'deliverySummary')) evolution.extra(x)
  if (op === 'reserve') {
    if (t.stage === 'test' && x.role === QA && casebook.required(t)) requireCoverage(t)
    ensure(!Object.hasOwn(x, 'receipt'), '测试结果由原岗在实测后登记')
    ensure(!['独立评审员', '技术裁决专家'].includes(x.role), '评审和裁决由本单负责人完成')
  }
  if (op === 'commit' || op === 'handoff') {
    const job = x.job && Object.hasOwn(t.jobs, x.job) ? t.jobs[x.job] : undefined
    ensure(
      job &&
        ENGINEERS.has(job.role) &&
        job.ref &&
        job.ref === x.ref &&
        actor &&
        actor === job.chat &&
        actor !== t.coordinatorChat &&
        !job.parentRef &&
        t.chats?.[job.role] === actor,
      '仅限在途原开发岗按本次 ref 提交代码或登记交接',
    )
  } else if (op === 'code-review') {
    ensure(t.coordinatorChat && actor && actor !== t.coordinatorChat, '代码审查须由原审查岗独立提交')
  } else if (op === 'test-plan' || op === 'test-results') {
    ensure(t.coordinatorChat && actor !== t.coordinatorChat, '请由原测试岗提交用例')
  } else if (
    t.coordinatorChat &&
    op !== 'checkpoint' &&
    !((op === 'resolve-decision' || op === 'decision-result') && x.job && x.ref) &&
    !(op === 'observe' && observedRef && observedRef === x.ref)
  ) {
    ensure(actor === t.coordinatorChat, '非本事项负责人聊天，禁止跨单写入')
  }
}

function checkAnswer(db: Connection, t: LedgerTask, x: Extract<LedgerEvent, { op: 'answer' }>) {
  const ref = val(x, 'replyRef', 240)
  ensure(
    ref !== t.requestRef && !Object.values(t.jobs).some((j) => j.ref === ref),
    '派工或受理消息不能用作审批回复',
  )
  const store = new Store(db.db)
  ensure(
    !store.one(
      "SELECT 1 FROM config WHERE name LIKE 'follow:%' AND json_extract(data,'$.sentRef')=? LIMIT 1",
      ref,
    ),
    '续办派工仅说明任务范围，不能代替本人审批',
  )
  ensure(
    !store.one(
      "SELECT 1 FROM events WHERE json_extract(data,'$.op') IN ('answer','authority') AND json_extract(data,'$.replyRef')=? LIMIT 1",
      ref,
    ),
    '同一审批答复不能跨单复用',
  )
  const original: NativeCard = schedule.native(db, t.item)
  ensure(
    !nonempty(original) ||
      (!CLOSED.has(original.status ?? '') &&
        original.title === t.title &&
        (original.chat ?? null) === (t.coordinatorChat ?? null)),
    '原生卡已关闭或归属变化',
  )
}

// A sync acknowledges the host revision. The business revision stays put.
function syncCard(db: Connection, t: LedgerTask, version?: number) {
  const native: NativeCard = schedule.native(db, t.item)
  ensure(
    native.nativeVersion != null && native.nativeVersion === version,
    '请刷新原生事项并提交核实过的 nativeVersion',
  )
  ensure(!t.coordinatorChat || t.coordinatorChat === native.chat, '原生卡所属会话不符')
  t.nativeVersion = native.nativeVersion
  if (native.status === 'in-progress') {
    t.startedNative = true
    delete t.waitingGrant
  }
  if (native.status === 'planned') delete t.startedNative
  ensure(native.status === card(t).status && native.title === t.title, '本地与原生事项状态或标题不一致')
}

function checkWorkspace(db: Connection, t: LedgerTask, x: LedgerEvent, data: readonly LedgerTask[]) {
  const { op } = x
  if (t.verification?.kind === 'design') {
    ensure(
      !['commit', 'integrate', 'adopt', 'observe', 'workspace', 'reconcile-branch'].includes(op),
      '设计复核不运行、提交或切换工作区',
    )
    if (op === 'verdict' && x.result === 'FAIL')
      ensure(x.reviewed === true && x.independent === false && val(x, 'cause'), '请负责人写明本次设计差异')
  }
  if (['candidate', 'integrate', 'commit', 'build'].includes(op))
    ensure(!nonempty(schedule.prerequisites(t, data)), '前置事项未完成或版本变化')
  if (t.projectId && ['reserve', 'candidate', 'build', 'commit', 'integrate'].includes(op)) {
    const p = projects.bound(db, t)
    if (op === 'build' && x.codeReviewRequired)
      requireReviewBinding(t.teamScope, p.codeReview, { codeReviewRequired: true })
    if (op !== 'build' || t.smallBatch) ensure(t.workspace, '请先执行 workspace 绑定本单工作区')
    ensure(
      equal(projects.guides(p.root), t.skillVersion),
      '团队或项目指南已变化，无在途且核实后用 act guides，传 reviewed=true 和 note',
    )
  }
  if (op === 'cleanup') {
    const original: NativeCard = schedule.native(db, t.item)
    if (nonempty(original))
      ensure(
        (original.chat ?? null) === (t.coordinatorChat ?? null) &&
          original.title === t.title &&
          [t.stage, 'in-progress', 'waiting', 'planned'].includes(original.status ?? ''),
        '原生卡归属、标题或状态变化，保留待核实',
      )
  }
}

// Run inside the same transaction as the mutation. Native card data was
// fetched before acquiring the lock, so no host call is needed here.
export function checkMutation(
  db: Connection,
  t: LedgerTask,
  x: LedgerEvent,
  data: readonly LedgerTask[],
  actor: string | null,
  observedRef: string | null,
) {
  const { op } = x
  checkSource(t, x, actor, observedRef)
  if (op === 'phase-blocked')
    ensure(!t.workflow && !t.changeDraft && !t.firstHandoff, '原流程待处理，不能跳过当前阶段')
  maintenance.guard(t, x)
  approval.guard(t, x)
  ops.guard(t, x)
  if (op === 'authority') {
    const native: NativeCard = schedule.native(db, t.item)
    ensure(
      !CLOSED.has(native.status ?? '') && (!native.chat || native.chat === t.coordinatorChat),
      '原生事项已关闭或负责人已变更',
    )
  }
  if (op === 'answer') checkAnswer(db, t, x)
  if (nonempty(t.workspaceWait))
    ensure(
      !['build', 'reserve', 'candidate', 'commit', 'integrate', 'adopt'].includes(op),
      '主工作区排队中，收到就绪回执后先重试 workspace',
    )
  if (needsActiveCard.has(op) || (op === 'verdict' && x.result === 'PASS')) {
    const original: NativeCard = schedule.native(db, t.item)
    const resubmit =
      op === 'repair-review' &&
      original.status === 'needs-you' &&
      (original.chat ?? null) === (t.coordinatorChat ?? null) &&
      original.title === t.title
    ensure(resubmit || permits(t, original), '原生卡已暂停、变更、取消或改派，核实后再操作')
  }
  checkWorkspace(db, t, x, data)
  if (op === 'sync') syncCard(db, t, x.nativeVersion)
  if (op === 'attach')
    ensure(
      !new Store(db.db).one(
        "SELECT 1 FROM events WHERE json_extract(data,'$.op')='attach' AND json_extract(data,'$.ref')=? LIMIT 1",
        val(x, 'ref'),
      ),
      '此消息已登记，核实历史回执，不得再次认领',
    )
}
