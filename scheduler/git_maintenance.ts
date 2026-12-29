import { waits } from './assignment'
import { ENGINEERS } from './roles'
import { val } from './fields'
import { at, ensure, git, joinPath, nonempty, Path, type Connection, type FilePath } from './runtime'
import { active, branch, fingerprint, oid, verify_root } from './git-baseline'
import { holders, verify } from './delivery-workspace'
import type { Project, Task, Workspace } from './delivery-types'
import * as evolution from './evolution'
import * as projects from './projects'
import * as schedule from './schedule'

export { active, branch, fingerprint, oid, setup } from './git-baseline'

interface GuardEvent {
  op: string
  job?: string
  role?: string
  ref?: string
  resources?: string[]
  buildTool?: string
  environmentMode?: string
  dataMode?: string
  accountPool?: string
  system?: string
  parentRef?: string
  confirmed?: boolean
  completed?: boolean
}
interface Receipt {
  op?: string
  reviewed?: boolean
  head?: string
  receipt?: string
  ref?: string
  note?: string
}
interface Reconcile extends Receipt {
  branch?: string
  before?: string
  base?: string
  misappliedReply?: string
}
interface Decision {
  version: number
  step: string
  id: string
  replyRef: string
  superseded?: string
}
type MaintenanceTask = Task & {
  changeDraft?: unknown
  decisions?: Decision[]
  review?: { required?: string[] }
}

const allowed = new Set([
  'new',
  'bind',
  'plan',
  'workspace',
  'guides',
  'reserve',
  'attach',
  'checkpoint',
  'release',
  'sync',
  'note',
  'cancel',
  'checked',
  'pause',
  'resume',
  'blocked',
  'escalation',
  'priority',
  'depend',
  'unqueue',
])

export function guard(t: Task, x: GuardEvent): null {
  if (!active(t)) return null
  ensure(allowed.has(at(x, 'op')), '仅限本地 Git 维护，业务变更按原研发路径受理')
  if (x.op === 'reserve') {
    const extras = [
      x.resources,
      x.buildTool,
      x.environmentMode,
      x.dataMode,
      x.accountPool,
      x.system,
      x.parentRef,
    ]
    ensure(
      nonempty(t.maintenance) &&
        at(t, 'stage') === 'plan' &&
        !nonempty(at(t, 'jobs')) &&
        Object.keys(waits(t)).every((job) => job === x.job) &&
        ENGINEERS.has(x.role ?? '') &&
        !extras.some(nonempty),
      '仅派一名开发工程师，不传额外资源，不构建或更新环境',
    )
  }
  if (x.op === 'release' && x.completed) {
    ensure(
      x.confirmed === true &&
        x.ref &&
        x.job !== undefined &&
        Object.hasOwn(t.jobs, x.job) &&
        t.jobs[x.job].chat &&
        t.stage === 'plan',
      '核实维护派工和原岗位终态',
    )
  }
  if (x.op === 'checked') ensure(!x.completed, '未核实的维护不能补记通过')
  return null
}

export function verify_history(path: FilePath | string, before: string, after: string, base: string) {
  const range = base + '..' + after
  ensure(
    before !== after &&
      git(path, 'merge-base', after, base) === base &&
      !git(path, 'rev-list', '--merges', range),
    '需同一基线的新线性提交链',
  )
  const tree = git(path, 'rev-parse', after + '^{tree}')
  ensure(tree === git(path, 'rev-parse', before + '^{tree}'), '最终 Git tree 不一致，停止结单')
  const commits = git(path, 'rev-list', '--reverse', range).split(/\r?\n/).filter(Boolean)
  ensure(commits.length, '缺少新提交')
  return { tree, commits }
}

const message = /^msg_[\p{L}\p{N}_-]+$/u

export function complete(db: Connection, t: Task, x: Receipt, ts: string): null {
  ensure(schedule.allowed(db, t), '原卡已暂停或变更，先核实')
  const m: NonNullable<Task['maintenance']> = at(t, 'maintenance')
  const workspace: Workspace = at(t, 'workspace')
  const p: Project = projects.bound(db, t)
  const path = Path(at(p, 'root')).resolve()
  const after = verify_root(path, at(workspace, 'branch'), joinPath(path, '.git').resolve())
  ensure(
    x.reviewed === true && after === oid(path, x.head) && x.receipt,
    '按开发岗终态核实后传 reviewed=true、head、receipt（原回执消息 ID）',
  )
  ensure(fingerprint(path) === at(m, 'index'), '暂存内容改变，先核实')
  if (at(m, 'operation') === 'history') {
    Object.assign(m, verify_history(path, at(m, 'before'), after, at(m, 'base')))
  } else {
    ensure(after === at(m, 'before'), '原分支发生变化')
    if (m.newBranch) {
      ensure(
        git(path, 'rev-parse', '--verify', 'refs/heads/' + m.newBranch) === after,
        '目标本地分支指向不符',
      )
    }
  }
  workspace.head = after
  verify(db, t, true)
  const tickets: Record<string, { maintenance?: { receipt?: string } }> = projects.tickets(db)
  ensure(
    !Object.values(tickets).some((other) => other.maintenance?.receipt === x.receipt),
    '此回执已记入另一维护事项',
  )
  ensure(message.test(val(x, 'receipt')) && at(x, 'ref') !== at(x, 'receipt'), '需要原岗位回复编号')
  Object.assign(m, { after, ref: x.ref, receipt: x.receipt })
  const evidence = val(x, 'note', 500)
  // A maintenance receipt has its own verification shape, without a QA role or runtime build.
  Object.assign(t, {
    stage: 'done',
    candidate: after,
    owner: '研发总负责人',
    next: '维护已核验，关闭原卡',
    evidence,
    build: { head: after, validation: 'git' },
    verification: { kind: 'maintenance', label: 'Git 维护核验' },
  })
  evolution.record(db, t, { version: at(t, 'version'), result: 'PASS', candidate: after, evidence }, ts)
  return null
}

function supersedeDecision(t: MaintenanceTask, x: Reconcile) {
  const accepted = t.review?.accepted
  ensure(
    nonempty(accepted) &&
      t.version > 1 &&
      !t.candidate &&
      !t.independentRequired &&
      !nonempty(t.review?.required),
    '仅支持已核实误用审批的历史维护结单，不能为产品需求补记通过',
  )
  const reply = val(x, 'misappliedReply')
  const matches =
    t.decisions?.filter((d) => at(d, 'version') === t.version && at(d, 'replyRef') === reply) ?? []
  const [decision] = matches
  ensure(
    matches.length === 1 &&
      accepted &&
      Object.keys(accepted).length === 1 &&
      Object.hasOwn(accepted, at(decision, 'step')) &&
      at(accepted[decision.step], 'request') === at(decision, 'id'),
    '误用授权与历史决策不匹配',
  )
  decision.superseded = '只授权 Git 历史整理，不构成设计审批'
  if (accepted) delete accepted[decision.step]
}

// Reconcile a native-closed historical rewrite, never assert new business acceptance.
export function reconcile(
  db: Connection,
  t: MaintenanceTask,
  x: Reconcile,
  data: readonly Task[],
  ts: string,
): null {
  const card = schedule.native(db, at(t, 'item'))
  const pending = [
    t.workspace,
    t.jobs,
    waits(t),
    t.approval,
    t.handoffs,
    t.checkStop,
    t.changeDraft,
    t.repair,
    t.workspaceWait,
    t.nextBatch,
  ]
  ensure(
    at(t, 'stage') === 'plan' &&
      !pending.some(nonempty) &&
      card.status === 'done' &&
      card.chat === at(t, 'coordinatorChat') &&
      at(card, 'title') === at(t, 'title') &&
      x.reviewed === true,
    '仅核对原生已关闭、无在途操作的误重开维护事项',
  )
  const p: Project = projects.bound(db, t)
  const path = Path(at(p, 'root')).resolve()
  ensure(!holders(t, data, path).length, '原项目仍有在途改动')
  const head = verify_root(path, branch(p, x.branch), joinPath(path, '.git').resolve())
  const before = oid(path, x.before)
  const base = oid(path, x.base)
  const prior = evolution.versions(db, t.item)
  ensure(
    head === oid(path, x.head) &&
      base !== before &&
      git(path, 'merge-base', base, before) === base &&
      prior.some((v) => at(v, 'result') === 'PASS' && v.head === before && at(v, 'version') < t.version),
    '需核实原验收记录及同一分支的前后提交',
  )
  const proof = verify_history(path, before, head, base)
  ensure(
    message.test(val(x, 'receipt')) && x.ref !== x.receipt && message.test(val(x, 'ref')),
    '需核实原岗位派工与回复',
  )
  supersedeDecision(t, x)
  Object.assign(t, {
    stage: 'done',
    owner: '研发总负责人',
    next: '原生维护结单已核对，业务沿用原验收版本',
    maintenance: {
      ...proof,
      before,
      after: head,
      base,
      ref: x.ref,
      receipt: x.receipt,
      operation: 'history',
    },
    candidate: head,
    evidence: val(x, 'note', 500),
    nativeVersion: at(card, 'nativeVersion'),
    synced: at(t, 'rev') + 1,
    verification: { kind: 'maintenance', label: '已核对本地 Git 维护' },
  })
  return null
}
