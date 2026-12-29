import { workspaceOwners } from '../engine/queue-policy'
import { workspaceAliases } from '../engine/queue'
import { expandShortPath } from '../engine/windows-path'
import type { QueueTicket } from '../engine/model'
import { overlap } from '../engine/resource-policy'
import {
  at,
  casefold,
  ensure,
  equal,
  git,
  hashlib,
  joinPath,
  nonempty,
  Path,
  type Connection,
  type FilePath,
  ValueError,
} from './runtime'
import { key, names, val } from './fields'
import * as projects from './projects'
import { active, branch as selectBranch, setup, verify_root } from './git-baseline'
export { verify_root } from './git-baseline'
import type {
  CommitInput,
  FileStates,
  Job,
  Peer,
  Project,
  Task,
  Workspace,
  WorkspaceInput,
} from './delivery-types'

export function clean(path: FilePath | string) {
  return !git(path, 'status', '--porcelain=v1', '--untracked-files=normal')
}

export function primary(p: Project): [FilePath, FilePath, string] {
  const root = Path(p.root).resolve({ strict: true })
  const common = joinPath(root, '.git').resolve({ strict: true })
  ensure(common.is_dir(), '主工作区必须是本项目原始仓库')
  return [root, common, verify_root(root, p.personalBranch, common)]
}

export function inspect(p: Project) {
  const root = Path(p.root).resolve({ strict: true })
  const branch = git(root, 'branch', '--show-current')
  const commit = verify_root(root, branch, joinPath(root, '.git').resolve())
  return {
    projectId: at(p, 'id') as string,
    root: String(root),
    branch,
    personalBranch: p.personalBranch,
    commit,
    integration: p.integrationBranch,
    clean: clean(root),
    environment: p.environment,
    localTracking: git(
      root,
      'rev-parse',
      '--verify',
      'refs/remotes/' + at(p, 'remote') + '/' + at(p, 'integrationBranch'),
    ),
  }
}

// The same snapshot format is used for pre-existing changes, self-tests and
// design documents. A deleted file has a null digest and is still in scope.
export function file_states(path: FilePath, files: string[] | Set<string> | FileStates): FileStates {
  const names = files instanceof Set || Array.isArray(files) ? [...files] : Object.keys(files)
  const root = expandShortPath(String(path))
  const states: FileStates = {}
  for (const name of names.sort()) {
    const file = joinPath(root, name)
    ensure(
      !file.is_symlink() && file.resolve().is_relative_to(root) && !file.is_dir(),
      '自测仅对工作区内的普通文件生效',
    )
    states[name] = file.exists() ? hashlib.sha256(file.read_bytes()).hexdigest() : null
  }
  return states
}

export function changed_files(path: FilePath | string, base: string) {
  const tracked = git(path, 'diff', '--no-renames', '--name-only', '-z', base, '--')
  const untracked = git(path, 'ls-files', '--others', '--exclude-standard', '-z')
  return new Set([...tracked.split('\0'), ...untracked.split('\0')].filter(Boolean))
}

export function taskChanges(path: FilePath, base: string, w: Pick<Workspace, 'preserved'>) {
  const files = changed_files(path, base)
  for (const name of Object.keys(w.preserved ?? {})) files.delete(name)
  return files
}

export function private_path(db: Connection | null, t: Task, generation: number) {
  const base = joinPath(joinPath(projects.home(db).resolve(), 'trees'), at(t, 'projectId'))
  const path = joinPath(base, at(t, 'item') + '-v' + generation)
  ensure(equal(path.resolve(), path), '团队工作树根路径含重定向')
  return path
}

export function verify(db: Connection | null, t: Task, strict = false) {
  const p: Project = projects.bound(db, t)
  if (!t.workspace || !nonempty(t.workspace) || t.workspace.removed)
    throw new ValueError('需登记本版本工作区')
  const w = t.workspace
  const path = Path(w.path).resolve({ strict: true })
  const root = Path(p.root).resolve({ strict: true })
  const expected = at(w, 'kind') === 'primary' ? root : private_path(db, t, at(w, 'generation'))
  ensure(equal(path, expected), '工作区路径异常')
  const head = verify_root(path, at(w, 'branch'), joinPath(root, '.git').resolve())
  ensure(head === at(w, 'head'), '提交基线已变化，先人工核实归属')
  if (at(w, 'mode') === 'runtime') {
    ensure(w.kind === 'primary', '网页操作仅绑定主目录作为项目入口')
    return path
  }
  const design = strict && t.verification?.kind === 'design'
  const old = w.preserved ?? {}
  if (design || nonempty(old)) {
    ensure(equal(file_states(path, old), old), '用户已有文件发生变化，先核实当前基线')
    if (design) {
      const files = taskChanges(path, head, w)
      files.delete(at(t.verification, 'document'))
      ensure(!files.size, '纯设计任务不得修改业务代码')
    } else if (strict || w.mode === 'read') {
      ensure(equal(changed_files(path, head), new Set(Object.keys(old))), '本单仍有未提交内容或基线变化')
    }
  } else if (strict || w.mode === 'read') {
    ensure(clean(path), '被测代码存在未提交变更，不能冻结版本')
  }
  return path
}

export function holders(t: QueueTicket, data: readonly QueueTicket[], root: FilePath) {
  return workspaceOwners(t, data, String(root), workspaceAliases(data, [String(root)])).map((o) => o.item)
}

function eligible(t: Peer) {
  return !nonempty(t.smallBatch) && (!t.review?.classified || ['L', 'XL'].includes(at(t.review, 'size')))
}

function checkedProject(db: Connection, t: Task, x: WorkspaceInput) {
  const p: Project = projects.bound(db, t)
  const old = t.workspace
  if (x.branch != null) {
    const branch: string = selectBranch(p, x.branch)
    ensure(
      x.reviewed === true &&
        !x.parallel &&
        x.mode !== 'runtime' &&
        (!nonempty(old) || old?.removed || at(old, 'branch') === branch),
      '指定分支须经本次授权，传 reviewed=true，主树分支必须一致',
    )
    return { ...p, personalBranch: branch }
  }
  if (old?.kind === 'primary' && old.mode === 'read' && x.mode === 'write') {
    ensure(at(old, 'branch') === p.personalBranch, '本次写入需明确指定当前分支')
  }
  return p
}

function runtimeRoot(p: Project): [FilePath, FilePath, string, string] {
  const root = Path(p.root).resolve({ strict: true })
  const branch = git(root, 'branch', '--show-current')
  const common = joinPath(root, '.git').resolve({ strict: true })
  ensure(branch && common.is_dir(), '核对本机项目入口和当前分支')
  return [root, common, verify_root(root, branch, common), branch]
}

export function temporaryBranch(p: Project, item: number, generation: number) {
  return at(p, 'temporaryBranchPrefix') + '/' + item + '-v' + generation
}

export function assign(db: Connection, t: Task, x: WorkspaceInput, data: readonly Peer[]): null {
  ensure(['plan', 'build', 'fix', 'diagnose'].includes(at(t, 'stage')), '当前阶段不能切换工作区')
  const { mode } = x
  if (mode !== 'read' && mode !== 'write' && mode !== 'runtime')
    throw new ValueError('mode 为 read、write 或 runtime')
  const p = checkedProject(db, t, x)
  const old = t.workspace
  if (old?.mode === 'runtime' && mode !== 'runtime') {
    ensure(x.reviewed === true && x.note?.trim(), '范围变为代码任务，需核实新授权和说明原因')
  }
  ensure(!x.isolate, '不再按 isolate 创建工作树。仅确需同时编码并分别验证的大需求使用 parallel=true 和 note')
  if (old && nonempty(old) && !old.removed) {
    ensure(mode !== 'runtime' || old.mode === 'runtime', '不得用运行环境模式覆盖代码工作区')
    if (at(old, 'mode') === mode || old.mode === 'write') {
      verify(db, t)
      delete t.workspaceWait
      return null
    }
    if (old.mode === 'read') {
      verify(db, t, true)
      if (old.kind === 'temporary' && mode === 'write') {
        old.mode = 'write'
        return null
      }
    }
  }

  const [root, common, head, current = p.personalBranch] = mode === 'runtime' ? runtimeRoot(p) : primary(p)
  const owners = holders(t, data, root)
  const writers = data.filter((o) => owners.includes(o.item) && o.workspace?.mode === 'write')
  const conflict = mode !== 'runtime' && (writers.length > 0 || (mode === 'write' && owners.length > 0))
  if (x.parallel === true) {
    ensure(eligible(t), '明确判为微小或一般的需求共用主树，冲突时排队')
    ensure(
      mode === 'write' && String(x.note || '').trim(),
      '只有并行编码、独立验证的大需求可分叉，请说明必要性',
    )
  }
  const fork = x.parallel === true && writers.some(eligible)
  if (conflict && !fork) {
    if (old?.mode === 'read' && !old.removed) {
      ensure(t.stage === 'plan' && !t.candidate, '已有候选，先核实原版本，重新规划后再升级')
      delete t.workspace
    }
    t.workspaceWait = { mode, owners }
    if (x.branch && x.reviewed === true) t.workspaceWait.branch = current
    t.next = '等待主工作区释放，再按最新基线绑定'
    return null
  }
  setup(t, p, x)
  if (nonempty(t.workspaceWait)) t.waitingGrant = true
  delete t.workspaceWait
  let path = root
  let branch = current
  if (fork) {
    path = private_path(db, t, at(t, 'version'))
    branch = temporaryBranch(p, t.item, t.version)
    git(root, 'check-ref-format', '--branch', branch)
    ensure(!path.exists() && !path.is_symlink(), '目标工作树已存在，先核实原操作')
    path.parent.mkdir({ parents: true, exist_ok: true })
    git(root, 'worktree', 'add', '-b', branch, path, head)
    verify_root(path, branch, common)
  }
  const workspace: Workspace = {
    path: String(path),
    branch,
    kind: fork ? 'temporary' : 'primary',
    mode,
    base: head,
    head,
    generation: at(t, 'version'),
  }
  t.workspace = workspace
  delete t.pausedWorkspace
  if (!fork && mode !== 'runtime' && !clean(path)) {
    ensure(
      active(t) || !git(path, 'diff', '--cached', '--name-only'),
      '已有暂存内容不能混入，需核实归属或显式隔离',
    )
    workspace.preserved = file_states(path, changed_files(path, head))
  }
  t.next = '按本单工作区和项目指南执行'
  return null
}

export function capture_code(t: Task, j: Pick<Job, 'resources'>, path: FilePath) {
  const workspace = at(t, 'workspace')
  const base: string = at(workspace, 'head')
  const files = taskChanges(path, base, workspace)
  const leases = j.resources.filter((k) => k.startsWith('file:'))
  ensure(
    files.size &&
      [...files].every((file) => leases.some((k) => overlap(k, key('file:' + joinPath(path, file))))),
    '需核实实际变更仅落在已声明文件内，范围扩大改为独立测试',
  )
  return { base, files: file_states(path, files) }
}

export function commit(db: Connection, t: Task, x: CommitInput): null {
  ensure(
    ['build', 'fix'].includes(at(t, 'stage')) && at(at(t, 'workspace'), 'mode') === 'write',
    '仅开发和修复可提交',
  )
  const p: Project = projects.bound(db, t)
  const path = verify(db, t)
  const j: Job = at(t.jobs, at(x, 'job'))
  ensure(!nonempty(t.checkStop) && !nonempty(t.handoffs), '存在待核实的任务写入')
  ensure(!j.jointCheck, '联调仅核验，禁止提交')
  const leases = j.resources.filter((k) => k.startsWith('file:'))
  const measured = t.verification?.kind === 'self' ? j.after?.code : undefined
  if (t.verification?.kind === 'self') {
    ensure(
      measured && equal(j.after, j.before) && equal(file_states(path, measured.files), measured.files),
      '先完成同版自测，修改后重新核验',
    )
  }
  const files = names(x, 'files')
  const message = val(x, 'message', 500)
  ensure(p.autoCommit && /[一-鿿]/.test(message), '请核对本项目提交策略及中文说明')
  ensure(!git(path, 'diff', '--cached', '--name-only'), '已有暂存，请先核实归属')
  const w = at(t, 'workspace')
  const protectedNames = new Set([...(p.protected ?? []), ...Object.keys(w.preserved ?? {})].map(casefold))
  // Check the complete request before staging even the first path.
  const targets = files.map((file) => {
    const target = joinPath(path, file)
    const item = target.resolve()
    ensure(
      !Path(file).is_absolute() &&
        item.is_relative_to(path) &&
        !item.is_dir() &&
        !target.is_symlink() &&
        !Path(file).parts.includes('..'),
      '只能按工作区相对文件路径提交',
    )
    const rel = item.relative_to(path).as_posix()
    ensure(
      !protectedNames.has(casefold(rel)) && !rel.startsWith('.git/') && !rel.startsWith('.env'),
      '受保护文件不允许自动提交',
    )
    const resource = key('file:' + item)
    ensure(
      leases.some((k) => resource === k || resource.startsWith(k + '/')),
      '文件不在本次开发岗位的写入范围',
    )
    ensure(!measured || Object.hasOwn(measured.files, rel), '文件不在本轮自测范围')
    return ':(literal)' + rel
  })
  git(path, 'add', '--', ...targets)
  ensure(git(path, 'diff', '--cached', '--name-only'), '没有可提交变更')
  git(path, 'commit', '--only', '-m', message, '--', ...targets)
  w.head = git(path, 'rev-parse', 'HEAD')
  ;(w.commits ??= []).push(w.head)
  ;(j.commits ??= []).push(w.head)
  return null
}
