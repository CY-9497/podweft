import { createHash } from 'node:crypto'
import {
  at,
  casefold,
  ensure,
  equal,
  git,
  joinPath,
  nonempty,
  Path,
  type FilePath,
  ValueError,
} from './runtime'
import type { Project, Task, WorkspaceInput } from './delivery-types'
import type { TransitionTask } from './transition-types'

export type Operation = NonNullable<TransitionTask['maintenance']>['operation']
export function active(t: Pick<TransitionTask, 'strategy'>) {
  return t.strategy?.workType === 'maintenance'
}

export function branch(p: Pick<Project, 'integrationBranch'>, name: unknown) {
  if (
    typeof name !== 'string' ||
    !name ||
    name.startsWith('-') ||
    name.startsWith('refs/') ||
    casefold(name) === casefold(at(p, 'integrationBranch'))
  ) {
    throw new ValueError('仅限已明确指定的本地非公共分支')
  }
  return name
}

export function fingerprint(path: FilePath | string) {
  return createHash('sha256')
    .update(git(path, 'ls-files', '--stage', '-z'))
    .digest('hex')
}

export function oid(path: FilePath | string, value: unknown) {
  if (typeof value !== 'string' || !/^[0-9a-f]{7,64}$/.test(value)) throw new ValueError('提供实际提交哈希')
  return git(path, 'rev-parse', '--verify', value + '^{commit}')
}

export function verify_root(root: FilePath | string, branch: string, common: FilePath) {
  const path = Path(root).resolve({ strict: true })
  ensure(
    equal(Path(git(path, 'rev-parse', '--show-toplevel')).resolve(), path) &&
      equal(Path(git(path, 'rev-parse', '--path-format=absolute', '--git-common-dir')).resolve(), common),
    'Git 工作树或项目归属不符',
  )
  const actual = git(path, 'branch', '--show-current')
  ensure(
    actual === branch,
    '当前分支 ' +
      actual +
      ' 与登记 ' +
      branch +
      ' 不符。用户已指定当前开发分支时，首次 workspace 传 branch 和 reviewed=true。不要修改项目登记或自动切换。',
  )
  git(path, 'check-ref-format', '--branch', branch)
  for (const marker of ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'rebase-merge', 'rebase-apply']) {
    const file = git(path, 'rev-parse', '--path-format=absolute', '--git-path', marker)
    ensure(!Path(file).exists(), '先处理现有 Git 操作')
  }
  return git(path, 'rev-parse', 'HEAD')
}

// Capture the exact index and HEAD before handing a local operation to a developer.
export function setup(t: Task, p: Project, x: WorkspaceInput): null {
  if (!active(t)) return null
  ensure(
    x.mode === 'write' && !x.parallel && x.reviewed === true,
    '维护只在指定主工作区，核实本次授权后传 reviewed=true',
  )
  const name = branch(p, x.branch)
  ensure(name === at(t.strategy, 'branch'), '维护分支与入口授权不一致')
  const operation = at(t.strategy, 'operation')
  if (operation !== 'inspect' && operation !== 'createBranch' && operation !== 'history')
    throw new ValueError('维护操作类型无效')
  ensure(operation === 'inspect' || p.autoCommit, '项目不允许自动修改 Git 历史或分支')
  if (nonempty(t.workspace)) return null

  const path = Path(at(p, 'root')).resolve()
  const before = verify_root(path, name, joinPath(path, '.git').resolve())
  const baseline: NonNullable<TransitionTask['maintenance']> = { operation, before, index: fingerprint(path) }
  if (operation === 'history') {
    const base = oid(path, x.base)
    ensure(
      base !== before && git(path, 'merge-base', base, before) === base,
      '基线必须是调整范围之前的祖先提交',
    )
    const range = base + '..' + before
    ensure(!git(path, 'rev-list', '--merges', range), '含合并提交，单独核实范围')
    const [first] = git(path, 'rev-list', '--reverse', range).split(/\r?\n/)
    ensure(!git(path, 'branch', '-r', '--contains', first), '范围包含已推送记录，停止重排')
    baseline.base = base
  } else if (operation === 'createBranch') {
    const dest = branch(p, at(t.strategy, 'newBranch'))
    git(path, 'check-ref-format', '--branch', dest)
    ensure(!git(path, 'branch', '--list', dest), '目标分支已存在')
    baseline.newBranch = dest
  }
  t.maintenance = baseline
  return null
}
