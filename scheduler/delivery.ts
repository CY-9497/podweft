import {
  at,
  ensure,
  equal,
  git,
  joinPath,
  nonempty,
  Path,
  processUsing,
  type Connection,
  type FilePath,
  ValueError,
} from './runtime'
import * as devcheck from './devcheck'
import * as projects from './projects'
import { waits } from './assignment'
import { available } from './schedule'
import { reset_check } from './task-helpers'
import { apply } from './transition'
import {
  assign,
  clean,
  commit,
  holders,
  primary,
  temporaryBranch,
  verify,
  verify_root,
} from './delivery-workspace'
import { candidate, observe } from './delivery-evidence'
import type { DeliveryEvent, Project, Task, Workspace } from './delivery-types'
import type { TransitionEvent } from './transition-types'

export { git, gitWithStatus, processStamp as process_stamp, processUsing as process_using } from './runtime'
export {
  assign,
  capture_code,
  changed_files,
  clean,
  commit,
  file_states,
  holders,
  inspect,
  primary,
  private_path,
  verify,
  verify_root,
} from './delivery-workspace'
export {
  candidate,
  check_design,
  document_state,
  inline_release,
  observe,
  plan_check,
  proof,
  use_proof,
} from './delivery-evidence'
export { isolate_test_data, resource_keys } from './delivery-resources'

// An ignore rule can hide a local file from status. Check every incoming path
// against the index and let Git verify the merge before touching the main tree.
function merge(root: FilePath, head: string, target: string, item: number) {
  if (git(root, 'merge-base', head, target) !== target) {
    git(root, 'merge-tree', '--write-tree', head, target)
    ensure(git(root, 'rev-parse', 'HEAD') === head && clean(root), '主分支已更新')
    const additions = git(root, 'diff', '--name-only', '--diff-filter=ACRT', '-z', head, target)
    for (const rel of additions.split('\0')) {
      if (!rel) continue
      const file = joinPath(root, rel)
      if (file.exists() || file.is_symlink()) {
        ensure(git(root, 'ls-files', '--', ':(literal)' + rel), '目标与本地未跟踪或忽略的文件冲突')
      }
    }
    git(root, 'merge', '--no-overwrite-ignore', '--no-edit', '-m', '集成需求 #' + item, target)
  }
  const merged = git(root, 'rev-parse', 'HEAD')
  git(root, 'merge-base', '--is-ancestor', target, merged)
  return merged
}

export function integrate(db: Connection, t: Task, data: readonly Task[]): null {
  ensure(at(t, 'stage') === 'integrate' && !nonempty(t.checkStop) && !nonempty(waits(t)), '当前不可集成')
  ensure(
    available(db, data).some((r) => r.step === 'integrate' && r.item === t.item),
    '主工作区另有持有者或前序集成需求',
  )
  const w: Workspace = at(t, 'workspace')
  verify(db, t, true)
  const p: Project = projects.bound(db, t)
  const [root, , head] = primary(p)
  ensure(clean(root) && !holders(t, data, root).length, '主工作区有其他需求或修改，留在集成队列')
  ensure(w.kind === 'temporary' && at(at(t, 'build'), 'head') === w.head, '待集成版本不一致')
  const merged = merge(root, head, w.head, t.item)
  t.temporary = w
  t.workspace = {
    kind: 'primary',
    path: String(root),
    base: head,
    head: merged,
    mode: 'write',
    branch: p.personalBranch,
    generation: at(t, 'version'),
  }
  t.stage = 'build'
  t.integrationOwner = true
  t.preIntegration = { candidate: at(t, 'candidate'), evidence: at(t, 'evidence') }
  reset_check(t)
  const event: TransitionEvent<'candidate'> = {
    op: 'candidate',
    candidate: 'integrated-' + t.item + '-' + merged + '-' + t.version,
    validation: at(t.build, 'validation'),
  }
  if (event.validation === 'runtime' && devcheck.pending(t)) {
    t.next = '集成后提交或工作区已变，原岗重验主路径再提交验收'
    t.candidate = ''
    t.evidence = ''
    return null
  }
  apply(t, event, data, db)
  return candidate(db, t, event)
}

type TreeTask = Pick<Task, 'temporary' | 'workspace' | 'stage'>
function cleanupTarget(t: TreeTask) {
  return nonempty(t.temporary) ? t.temporary : t.workspace
}
export function pending_tree(t: TreeTask): boolean {
  const w = cleanupTarget(t)
  return ['done', 'canceled'].includes(at(t, 'stage')) && w?.kind === 'temporary' && !w.removed
}

function checkTreeUsage(db: Connection, t: Task, path: FilePath) {
  ensure(
    !git(path, 'ls-files', '--others', '--ignored', '--exclude-standard', '--directory'),
    '存在被忽略的内容，先核对是否为可回收的本次构建产物',
  )
  const index = git(path, 'ls-files', '--stage')
  ensure(!/^160000 /m.test(index), '含子模块，保留核实')
  ensure(!processUsing(path), '临时树仍被进程引用或无法确认，保留待查')
  const tickets: Record<string, Task> = projects.tickets(db)
  for (const other of Object.values(tickets)) {
    if (at(other, 'item') === t.item) continue
    for (const w of [other.workspace, other.temporary]) {
      ensure(!w?.path || w.removed || !equal(Path(w.path).resolve(), path), '另一事项仍登记该目录')
    }
  }
  const entries = git(path, 'ls-files', '-v')
  ensure(
    !entries || entries.split(/\r?\n/).every((line) => line.startsWith('H ')),
    '有特殊索引文件，保留核实',
  )
}

export function cleanup(db: Connection, t: Task, x: { confirmed?: boolean }): null {
  const p: Project = projects.bound(db, t)
  const w = cleanupTarget(t)
  if (
    !w ||
    !pending_tree(t) ||
    x.confirmed !== true ||
    p.autoCleanup !== true ||
    nonempty(t.jobs) ||
    nonempty(t.checkStop) ||
    nonempty(t.handoffs)
  ) {
    throw new ValueError('仅回收已结束且确认无占用的团队临时工作树')
  }
  ensure(['read', 'write'].includes(at(w, 'mode')) && !nonempty(w.preserved), '保留用户文件或异常工作区')
  if (t.stage === 'canceled' || nonempty(t.reportedFailures)) {
    ensure(at(w, 'head') === at(w, 'base') && !nonempty(w.commits), '未验收的代码成果需保留，核实后处理')
  }
  const [root, , head] = primary(p)
  const path = verify(db, { ...t, workspace: w }, true)
  const branch: string = at(w, 'branch')
  ensure(!equal(path, root) && branch === temporaryBranch(p, t.item, at(w, 'generation')), '非本单临时分支')
  checkTreeUsage(db, t, path)
  ensure(git(root, 'merge-base', w.head, head) === w.head, '存在尚未集成的提交，保留工作树')
  ensure(clean(path) && git(path, 'rev-parse', 'HEAD') === w.head, '回收前工作树已变化')
  git(root, 'worktree', 'remove', path)
  ensure(git(root, 'rev-parse', 'refs/heads/' + branch) === w.head, '分支已变化，保留分支')
  git(root, 'branch', '-d', '--', branch)
  w.removed = true
  return null
}

function adopt(db: Connection, t: Task, x: Extract<DeliveryEvent, { op: 'adopt' }>): null {
  ensure(
    ['build', 'fix', 'plan'].includes(at(t, 'stage')) &&
      at(at(t, 'workspace'), 'mode') === 'write' &&
      x.reviewed === true,
    '须核实新提交和本单归属',
  )
  const w: Workspace = at(t, 'workspace')
  const p: Project = projects.bound(db, t)
  const path = Path(w.path)
  const head = verify_root(path, at(w, 'branch'), joinPath(Path(p.root), '.git').resolve())
  ensure(
    at(x, 'previous') === at(w, 'head') && at(x, 'head') === head && clean(path),
    '工作区未清理或提交变化',
  )
  git(path, 'merge-base', '--is-ancestor', w.head, head)
  if (p.protected?.length) {
    ensure(!git(path, 'diff', '--name-only', w.head, head, '--', ...p.protected), '存在受保护文件变更')
  }
  w.head = head
  return null
}

export function handle(db: Connection, t: Task, x: DeliveryEvent, data: readonly Task[]): null {
  at(x, 'op')
  if (x.op === 'observe') return observe(db, t, x)
  if (x.op === 'commit') return commit(db, t, x)
  ensure(!nonempty(at(t, 'jobs')) && !nonempty(t.checkStop), '仍有在途任务或待核查写入')
  switch (x.op) {
    case 'reconcile-branch':
      ensure(
        at(t, 'stage') === 'integrate' && at(at(t, 'workspace'), 'kind') === 'temporary',
        '仅待集成的临时分支可处理冲突',
      )
      verify(db, t, true)
      t.stage = 'build'
      t.candidate = ''
      t.evidence = ''
      t.next = '在当前临时分支合入个人分支最新提交并解决冲突，然后重新验收'
      delete t.testRef
      delete t.runtimeProof
      return null
    case 'adopt':
      return adopt(db, t, x)
    case 'workspace':
      ensure(
        !nonempty(t.verification) || at(at(t, 'workspace'), 'mode') === at(x, 'mode'),
        '范围变化先切回独立验收',
      )
      return assign(db, t, x, data)
    case 'integrate':
      return integrate(db, t, data)
    case 'cleanup':
      return cleanup(db, t, x)
    default:
      throw new ValueError('未知工作区操作')
  }
}
