import * as R from './runtime'
import * as restart from './restart'
import * as retry from './followup'
import * as casebook from './casebook'
import * as devcheck from './devcheck'
import * as maintenance from './git_maintenance'
import * as projects from './projects'
import * as rd from './rd'
import * as schedule from './schedule'

export const git = R.git
export const gitWithStatus = R.gitWithStatus
export function clean(path: any): any {
  return !R.nonempty(git(path, 'status', '--porcelain=v1', '--untracked-files=normal'))
}

export function verify_root(root: any, branch: any, common: any): any {
  let actual: any, marker: any
  root = R.Path(root).resolve({ strict: true })
  projects.require(
    R.equal(R.Path(git(root, 'rev-parse', '--show-toplevel')).resolve(), root) &&
      R.equal(R.Path(git(root, 'rev-parse', '--path-format=absolute', '--git-common-dir')).resolve(), common),
    'Git 工作树或项目归属不符',
  )
  actual = git(root, 'branch', '--show-current')
  projects.require(
    R.equal(actual, branch),
    '当前分支 ' +
      R.str(actual) +
      ' 与登记 ' +
      R.str(branch) +
      ' 不符。用户已指定当前开发分支时，首次 workspace 传 branch 和 reviewed=true。不要修改项目登记或自动切换。',
  )
  git(root, 'check-ref-format', '--branch', branch)
  for (marker of ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'rebase-merge', 'rebase-apply']) {
    projects.require(
      !R.nonempty(R.Path(git(root, 'rev-parse', '--path-format=absolute', '--git-path', marker)).exists()),
      '先处理现有 Git 操作',
    )
  }
  return git(root, 'rev-parse', 'HEAD')
}

export function primary(p: any): any {
  let common: any, head: any, root: any
  root = R.Path(R.at(p, 'root')).resolve({ strict: true })
  common = R.joinPath(root, '.git').resolve({ strict: true })
  projects.require(R.nonempty(common.is_dir()), '主工作区必须是本项目原始仓库')
  head = verify_root(root, R.at(p, 'personalBranch'), common)
  return [root, common, head]
}

export function inspect(p: any): any {
  let actual: any, head: any, root: any
  root = R.Path(R.at(p, 'root')).resolve({ strict: true })
  actual = git(root, 'branch', '--show-current')
  head = verify_root(root, actual, R.joinPath(root, '.git').resolve())
  return {
    projectId: R.at(p, 'id'),
    root: R.str(root),
    branch: actual,
    personalBranch: R.at(p, 'personalBranch'),
    commit: head,
    integration: R.at(p, 'integrationBranch'),
    clean: clean(root),
    environment: R.at(p, 'environment'),
    localTracking: git(
      root,
      'rev-parse',
      '--verify',
      R.plus('refs/remotes/' + R.at(p, 'remote') + '/', R.at(p, 'integrationBranch')),
    ),
  }
}

export function verify(db: any, t: any, strict: any = false): any {
  let head: any, old: any, p: any, path: any, root: any, w: any
  p = projects.bound(db, t)
  w = R.get(t, 'workspace')
  projects.require(R.nonempty(w) && !R.nonempty(R.get(w, 'removed')), '需登记本版本工作区')
  path = R.Path(R.at(w, 'path')).resolve({ strict: true })
  root = R.Path(R.at(p, 'root')).resolve({ strict: true })
  projects.require(
    R.nonempty(
      R.at(w, 'kind') === 'primary'
        ? R.equal(path, root)
        : R.equal(path, private_path(db, t, R.at(w, 'generation'))),
    ),
    '工作区路径异常',
  )
  head = verify_root(path, R.at(w, 'branch'), R.joinPath(root, '.git').resolve())
  projects.require(R.equal(head, R.at(w, 'head')), '提交基线已变化，先人工核实归属')
  if (R.at(w, 'mode') === 'runtime') {
    projects.require(R.at(w, 'kind') === 'primary', '网页操作仅绑定主目录作为项目入口')
  } else if (R.nonempty(strict) && R.get(R.get(t, 'verification', {}), 'kind') === 'design') {
    old = R.get(w, 'preserved', {})
    projects.require(R.equal(file_states(path, old), old), '用户已有文件发生变化，先核实当前基线')
    projects.require(
      !R.nonempty(
        R.subtract(
          R.subtract(changed_files(path, head), R.set(old)),
          new Set<any>([R.at(R.at(t, 'verification'), 'document')]),
        ),
      ),
      '纯设计任务不得修改业务代码',
    )
  } else if (R.nonempty(R.get(w, 'preserved'))) {
    old = R.at(w, 'preserved')
    projects.require(R.equal(file_states(path, old), old), '用户已有文件发生变化，先核实当前基线')
    if (R.nonempty(strict) || R.at(w, 'mode') === 'read') {
      projects.require(R.equal(changed_files(path, head), R.set(old)), '本单仍有未提交内容或基线变化')
    }
  } else if (R.nonempty(strict) || R.at(w, 'mode') === 'read') {
    projects.require(R.nonempty(clean(path)), '被测代码存在未提交变更，不能冻结版本')
  }
  return path
}

export function private_path(db: any, t: any, v: any): any {
  let base: any, path: any
  base = R.joinPath(R.joinPath(projects.home(db).resolve(), 'trees'), R.at(t, 'projectId'))
  path = R.joinPath(base, R.str(R.at(t, 'item')) + '-v' + R.str(v))
  projects.require(R.equal(path.resolve(), path), '团队工作树根路径含重定向')
  return path
}

export function holders(t: any, data: any, root: any): any {
  return Array.from(
    (function* (): Generator<any> {
      for (const o of R.items(data)) {
        if (
          !(
            !R.equal(R.at(o, 'item'), R.at(t, 'item')) &&
            R.get(R.get(o, 'workspace', {}), 'mode') !== 'runtime' &&
            (R.nonempty(R.get(o, 'integrationOwner')) ||
              (R.equal(R.get(R.get(o, 'workspace', {}), 'path'), R.str(root.resolve())) &&
                !R.nonempty(R.get(R.at(o, 'workspace'), 'removed')))) &&
            (!R.has(new Set<any>(['done', 'canceled']), R.at(o, 'stage')) ||
              R.nonempty(R.get(o, 'jobs')) ||
              R.nonempty(R.get(o, 'checkStop'))) &&
            R.equal(R.get(o, 'projectId'), R.at(t, 'projectId'))
          )
        )
          continue
        yield R.at(o, 'item')
      }
    })(),
  )
}

export function assign(db: any, t: any, x: any, data: any): any {
  let branch: any,
    common: any,
    conflict: any,
    fork: any,
    head: any,
    kind: any,
    large_writer: any,
    mode: any,
    old: any,
    owners: any,
    p: any,
    path: any,
    root: any,
    writer: any
  projects.require(R.has(['plan', 'build', 'fix', 'diagnose'], R.at(t, 'stage')), '当前阶段不能切换工作区')
  mode = R.get(x, 'mode')
  projects.require(R.has(['read', 'write', 'runtime'], mode), 'mode 为 read、write 或 runtime')
  p = projects.bound(db, t)

  old = R.get(t, 'workspace', {})
  if (R.get(x, 'branch') !== null) {
    branch = maintenance.branch(p, R.at(x, 'branch'))
    projects.require(
      R.get(x, 'reviewed') === true &&
        !R.nonempty(R.get(x, 'parallel')) &&
        mode !== 'runtime' &&
        (!R.nonempty(old) || R.nonempty(R.get(old, 'removed')) || R.equal(R.at(old, 'branch'), branch)),
      '指定分支须经本次授权，传 reviewed=true，主树分支必须一致',
    )
    p = { ...p, personalBranch: branch }
  } else if (
    R.nonempty(old) &&
    R.get(old, 'kind') === 'primary' &&
    R.get(old, 'mode') === 'read' &&
    mode === 'write'
  ) {
    projects.require(R.equal(R.at(old, 'branch'), R.at(p, 'personalBranch')), '本次写入需明确指定当前分支')
  }
  if (R.get(old, 'mode') === 'runtime' && !R.equal(R.get(old, 'mode'), mode)) {
    projects.require(
      R.get(x, 'reviewed') === true && R.nonempty(R.strip(R.get(x, 'note', ''))),
      '范围变为代码任务，需核实新授权和说明原因',
    )
  }
  projects.require(
    !R.nonempty(R.get(x, 'isolate')),
    '不再按 isolate 创建工作树。仅确需同时编码并分别验证的大需求使用 parallel=true 和 note',
  )
  if (mode === 'runtime') {
    projects.require(
      !R.nonempty(old) || R.nonempty(R.get(old, 'removed')) || R.get(old, 'mode') === 'runtime',
      '不得用运行环境模式覆盖代码工作区',
    )
  }
  if (
    R.nonempty(old) &&
    !R.nonempty(R.get(old, 'removed')) &&
    (R.equal(R.at(old, 'mode'), mode) || R.at(old, 'mode') === 'write')
  ) {
    verify(db, t)
    R.pop(t, 'workspaceWait', null)
    return null
  }
  if (R.nonempty(old) && !R.nonempty(R.get(old, 'removed')) && R.at(old, 'mode') === 'read') {
    verify(db, t, true)
  }
  if (
    R.get(old, 'kind') === 'temporary' &&
    !R.nonempty(R.get(old, 'removed')) &&
    R.at(old, 'mode') === 'read' &&
    mode === 'write'
  ) {
    R.update(old, { mode: 'write' })
    return null
  }
  if (mode === 'runtime') {
    root = R.Path(R.at(p, 'root')).resolve({ strict: true })
    branch = git(root, 'branch', '--show-current')
    common = R.joinPath(root, '.git').resolve({ strict: true })
    projects.require(R.nonempty(branch) && R.nonempty(common.is_dir()), '核对本机项目入口和当前分支')
    head = verify_root(root, branch, common)
  } else {
    ;[root, common, head] = primary(p)
    branch = R.at(p, 'personalBranch')
  }
  path = root
  kind = 'primary'
  owners = holders(t, data, root)
  writer = R.any(
    (function* (): Generator<any> {
      for (const o of R.items(data)) {
        yield R.chain(
          () => R.has(owners, R.at(o, 'item')),
          () => R.get(R.get(o, 'workspace', {}), 'mode') === 'write',
        )
      }
    })(),
  )
  conflict = R.chain(
    () => mode !== 'runtime',
    () =>
      R.first(
        () => writer,
        () =>
          R.chain(
            () => mode === 'write',
            () => owners,
          ),
      ),
  )
  fork = R.get(x, 'parallel') === true
  function eligible(q: any): any {
    let plan: any
    plan = R.get(q, 'review', {})
    return R.chain(
      () => !R.nonempty(R.get(q, 'smallBatch')),
      () =>
        R.first(
          () => !R.nonempty(R.get(plan, 'classified')),
          () => R.has(['L', 'XL'], R.at(plan, 'size')),
        ),
    )
  }

  if (R.nonempty(fork)) {
    projects.require(R.nonempty(eligible(t)), '明确判为微小或一般的需求共用主树，冲突时排队')
    projects.require(
      mode === 'write' &&
        !R.nonempty(R.get(t, 'smallBatch')) &&
        R.nonempty(
          R.strip(
            R.str(
              R.first(
                () => R.get(x, 'note'),
                () => '',
              ),
            ),
          ),
        ),
      '只有并行编码、独立验证的大需求可分叉，请说明必要性',
    )
  }
  large_writer = R.any(
    (function* (): Generator<any> {
      for (const o of R.items(data)) {
        yield R.chain(
          () => R.has(owners, R.at(o, 'item')),
          () => eligible(o),
          () => R.get(R.get(o, 'workspace', {}), 'mode') === 'write',
        )
      }
    })(),
  )
  if (R.nonempty(conflict) && !(R.nonempty(fork) && R.nonempty(large_writer))) {
    if (R.get(old, 'mode') === 'read' && !R.nonempty(R.get(old, 'removed'))) {
      projects.require(
        R.at(t, 'stage') === 'plan' && !R.nonempty(R.get(t, 'candidate')),
        '已有候选，先核实原版本，重新规划后再升级',
      )
      R.pop(t, 'workspace')
    }
    t['workspaceWait'] = { mode: mode, owners: owners }
    if (R.nonempty(R.get(x, 'branch')) && R.get(x, 'reviewed') === true) {
      R.at(t, 'workspaceWait')['branch'] = branch
    }
    t['next'] = '等待主工作区释放，再按最新基线绑定'
    return null
  }
  maintenance.setup(t, p, x)
  if (R.nonempty(R.pop(t, 'workspaceWait', null))) {
    t['waitingGrant'] = true
  }
  if (R.nonempty(fork) && R.nonempty(large_writer)) {
    path = private_path(db, t, R.at(t, 'version'))
    branch =
      R.str(R.at(p, 'temporaryBranchPrefix')) +
      '/' +
      R.str(R.at(t, 'item')) +
      '-v' +
      R.str(R.at(t, 'version'))
    git(root, 'check-ref-format', '--branch', branch)
    projects.require(
      !R.nonempty(path.exists()) && !R.nonempty(path.is_symlink()),
      '目标工作树已存在，先核实原操作',
    )
    path.parent.mkdir({ parents: true, exist_ok: true })
    git(root, 'worktree', 'add', '-b', branch, path, head)
    verify_root(path, branch, common)
    kind = 'temporary'
  }
  t['workspace'] = {
    path: R.str(path),
    branch: branch,
    kind: kind,
    mode: mode,
    base: head,
    head: head,
    generation: R.at(t, 'version'),
  }
  R.pop(t, 'pausedWorkspace', null)
  if (kind === 'primary' && mode !== 'runtime' && !R.nonempty(clean(path))) {
    projects.require(
      R.nonempty(maintenance.active(t)) || !R.nonempty(git(path, 'diff', '--cached', '--name-only')),
      '已有暂存内容不能混入，需核实归属或显式隔离',
    )
    R.at(t, 'workspace')['preserved'] = file_states(path, changed_files(path, head))
  }
  t['next'] = '按本单工作区和项目指南执行'
  return null
}

export function commit(db: any, t: any, x: any): any {
  let f: any,
    files: any,
    item: any,
    j: any,
    leases: any,
    measured: any,
    message: any,
    p: any,
    path: any,
    _protected: any,
    rel: any,
    resource: any,
    targets: any,
    w: any

  projects.require(
    R.has(['build', 'fix'], R.at(t, 'stage')) && R.at(R.at(t, 'workspace'), 'mode') === 'write',
    '仅开发和修复可提交',
  )
  p = projects.bound(db, t)
  path = verify(db, t)
  j = R.at(R.at(t, 'jobs'), R.at(x, 'job'))
  projects.require(
    !R.nonempty(R.get(t, 'checkStop')) && !R.nonempty(R.get(t, 'handoffs')),
    '存在待核实的任务写入',
  )
  projects.require(!R.nonempty(R.get(j, 'jointCheck')), '联调仅核验，禁止提交')
  leases = Array.from(
    (function* (): Generator<any> {
      for (const k of R.items(R.at(j, 'resources'))) {
        if (!R.nonempty(R.startswith(k, 'file:'))) continue
        yield k
      }
    })(),
  )
  measured = null
  if (R.get(R.get(t, 'verification', {}), 'kind') === 'self') {
    measured = R.get(R.get(j, 'after', {}), 'code')
    projects.require(
      R.nonempty(measured) &&
        R.equal(R.at(j, 'after'), R.get(j, 'before')) &&
        R.equal(file_states(path, R.at(measured, 'files')), R.at(measured, 'files')),
      '先完成同版自测，修改后重新核验',
    )
  }
  files = rd.names(x, 'files')
  message = rd.val(x, 'message', 500)
  projects.require(
    R.nonempty(R.get(p, 'autoCommit')) && R.nonempty(R.re.search('[一-鿿]', message)),
    '请核对本项目提交策略及中文说明',
  )
  projects.require(!R.nonempty(git(path, 'diff', '--cached', '--name-only')), '已有暂存，请先核实归属')
  targets = []
  for (f of R.items(files)) {
    item = R.joinPath(path, f).resolve()
    projects.require(
      !R.nonempty(R.Path(f).is_absolute()) &&
        R.nonempty(item.is_relative_to(path)) &&
        !R.nonempty(item.is_dir()) &&
        !R.nonempty(R.joinPath(path, f).is_symlink()) &&
        !R.has(R.Path(f).parts, '..'),
      '只能按工作区相对文件路径提交',
    )
    rel = item.relative_to(path).as_posix()
    _protected = [
      ...R.items(R.get(p, 'protected', [])),
      ...R.items(R.get(R.at(t, 'workspace'), 'preserved', {})),
    ]
    projects.require(
      !R.has(
        Array.from(
          (function* (): Generator<any> {
            for (const s of R.items(_protected)) {
              yield R.casefold(s)
            }
          })(),
        ),
        R.casefold(rel),
      ) &&
        !R.nonempty(R.startswith(rel, '.git/')) &&
        !R.nonempty(R.startswith(rel, '.env')),
      '受保护文件不允许自动提交',
    )
    resource = rd.key('file:' + R.str(item))
    projects.require(
      R.any(
        (function* (): Generator<any> {
          for (const k of R.items(leases)) {
            yield R.first(
              () => R.equal(resource, k),
              () => R.startswith(resource, k + '/'),
            )
          }
        })(),
      ),
      '文件不在本次开发岗位的写入范围',
    )
    projects.require(!R.nonempty(measured) || R.has(R.at(measured, 'files'), rel), '文件不在本轮自测范围')
    targets.push(':(literal)' + rel)
  }
  git(path, 'add', '--', ...R.items(targets))
  projects.require(R.nonempty(git(path, 'diff', '--cached', '--name-only')), '没有可提交变更')
  git(path, 'commit', '--only', '-m', message, '--', ...R.items(targets))
  w = R.at(t, 'workspace')
  w['head'] = git(path, 'rev-parse', 'HEAD')
  R.setdefault(w, 'commits', []).push(R.at(w, 'head'))
  R.setdefault(j, 'commits', []).push(R.at(w, 'head'))
  return null
}

// Only a coordinator can opt into one assignment for a bounded, reversible change.
export function plan_check(t: any, x: any): any {
  let doc: any, kind: any, label: any, mode: any, role: any, w: any

  kind = R.get(x, 'verification', 'independent')
  if (kind === 'independent') {
    return null
  }
  w = R.get(t, 'workspace', {})
  mode = R.get(x, 'validation', 'runtime')
  role = R.get(x, 'role', kind === 'runtime-edit' ? rd.QA : null)
  if (kind === 'design') {
    projects.require(
      R.nonempty(R.get(t, 'projectId')) &&
        R.nonempty(R.get(t, 'coordinatorChat')) &&
        R.get(w, 'kind') === 'primary' &&
        R.has(['read', 'write'], R.at(w, 'mode')) &&
        R.get(R.get(t, 'strategy', {}), 'workType') === 'research' &&
        R.get(x, 'documentOnly') === true &&
        !R.nonempty(R.get(t, 'independentRequired')) &&
        !R.nonempty(R.get(x, 'independentRequired')) &&
        !R.nonempty(R.get(t, 'integrationOwner')) &&
        !R.nonempty(R.get(t, 'smallBatch')) &&
        !R.nonempty(R.get(x, 'dataMode')) &&
        R.get(x, 'validation', 'source') === 'source',
      '仅限纯调研或设计文档，实施、数据操作和指定独立验收不可简化',
    )
    doc = R.get(x, 'document', '')
    if (R.at(w, 'mode') === 'write') {
      projects.require(
        R.isKind(doc, 'str') &&
          R.nonempty(R.startswith(doc, 'docs/')) &&
          R.nonempty(R.endswith(doc, '.md')) &&
          !R.any(
            (function* (): Generator<any> {
              for (const a of ['..', ':', R.chr(92)]) {
                yield R.has(doc, a)
              }
            })(),
          ) &&
          R.equal(R.str(R.Path(doc).as_posix()), doc),
        '只写项目 docs 内明确的一份 Markdown 设计文档',
      )
      projects.require(!R.has(R.get(w, 'preserved', {}), doc), '已有未提交修改，请先核实')
      document_state(t, doc, false)
    } else {
      projects.require(!R.nonempty(doc) && R.get(t, 'mode') === 'report', '只读调研采用 report 和只读工作区')
    }
    t['verification'] = {
      kind: 'design',
      role: '架构师',
      label: '设计复核',
      validation: 'source',
      document: doc,
    }
    t['owner'] = '架构师'
    return null
  }
  projects.require(
    R.nonempty(R.get(t, 'projectId')) &&
      R.nonempty(R.get(t, 'coordinatorChat')) &&
      R.get(x, 'risk') === 'low' &&
      !R.nonempty(R.get(x, 'independentRequired')) &&
      !R.nonempty(R.get(t, 'integrationOwner')),
    '只可在本单确认低风险、无需独立验收的范围内简化',
  )
  if (kind === 'runtime-edit') {
    projects.require(
      R.equal(role, rd.QA) && R.get(w, 'mode') === 'runtime' && mode === 'runtime',
      '网页修改实测须由测试工程师使用 runtime 工作区',
    )
    label = '测试工程师修改并实测'
  } else {
    projects.require(
      kind === 'self' &&
        R.has(rd.ENGINEERS, role) &&
        R.get(w, 'mode') === 'write' &&
        R.has(['source', 'runtime'], mode),
      '代码自测须为单一实现岗位和已绑定代码工作区',
    )
    label = '工程师自测'
  }
  t['verification'] = { kind: kind, label: label, role: role, validation: mode, reason: rd.val(x, 'note') }
  t['owner'] = role
  return null
}

export function file_states(path: any, files: any): any {
  let f: any, file: any, name: any, out: any
  out = {}
  for (name of R.items(R.sorted([files], {}))) {
    file = R.joinPath(path, name)
    projects.require(
      !R.nonempty(file.is_symlink()) &&
        R.nonempty(file.resolve().is_relative_to(path)) &&
        !R.nonempty(file.is_dir()),
      '自测仅对工作区内的普通文件生效',
    )
    if (!R.nonempty(file.exists())) {
      out[name] = null
    } else {
      {
        const _scope = R.scope(file.open('rb'))
        f = _scope.value
        let _success = true
        try {
          out[name] = R.hashlib.file_digest(f, 'sha256').hexdigest()
        } catch (error) {
          _success = false
          throw error
        } finally {
          _scope.finish(_success)
        }
      }
    }
  }
  return out
}

export function changed_files(path: any, base: any): any {
  let files: any
  files = R.set(R.split(git(path, 'diff', '--no-renames', '--name-only', '-z', base, '--'), '\u0000'))
  R.update(files, R.split(git(path, 'ls-files', '--others', '--exclude-standard', '-z'), '\u0000'))
  return R.subtract(files, new Set<any>(['']))
}

export function capture_code(t: any, j: any, path: any): any {
  let base: any, files: any, leases: any

  base = R.at(R.at(t, 'workspace'), 'head')
  files = R.subtract(changed_files(path, base), R.set(R.get(R.at(t, 'workspace'), 'preserved', {})))
  leases = Array.from(
    (function* (): Generator<any> {
      for (const k of R.items(R.at(j, 'resources'))) {
        if (!R.nonempty(R.startswith(k, 'file:'))) continue
        yield k
      }
    })(),
  )
  projects.require(
    R.nonempty(files) &&
      R.all(
        (function* (): Generator<any> {
          for (const f of R.items(files)) {
            yield R.any(
              (function* (): Generator<any> {
                for (const k of R.items(leases)) {
                  yield rd.overlap(k, rd.key('file:' + R.str(R.joinPath(path, f))))
                }
              })(),
            )
          }
        })(),
      ),
    '需核实实际变更仅落在已声明文件内，范围扩大改为独立测试',
  )
  return { base: base, files: file_states(path, files) }
}

export function document_state(t: any, doc: any, require_output: any = true): any {
  let f: any, path: any
  path = R.Path(R.at(R.at(t, 'workspace'), 'path')).resolve()
  f = R.joinPath(path, doc)
  projects.require(
    R.nonempty(f.resolve().is_relative_to(path)) && !R.nonempty(f.is_symlink()),
    '文档路径无效',
  )
  if (R.nonempty(require_output)) {
    projects.require(R.nonempty(f.is_file()) && f.stat().st_size > 0, '缺少设计文档')
  }
  return { file: doc, digest: R.at(file_states(path, [doc]), doc) }
}

export function check_design(t: any, path: any): any {
  let diff: any, doc: any, v: any
  v = R.get(t, 'verification', {})
  if (R.get(v, 'kind') !== 'design') {
    return null
  }
  doc = R.at(v, 'document')
  diff = R.subtract(
    changed_files(path, R.at(R.at(t, 'workspace'), 'head')),
    R.set(R.get(R.at(t, 'workspace'), 'preserved', {})),
  )
  projects.require(!R.nonempty(R.subtract(diff, new Set<any>([doc]))), '方案复核发现其他改动，请核实范围')
  if (R.nonempty(doc)) {
    projects.require(
      R.equal(document_state(t, doc), R.get(R.at(t, 'build'), 'document')),
      '验收文档已变更，请重新复核',
    )
  }
  return null
}

export function inline_release(t: any, j: any, x: any): any {
  let proof: any, v: any

  v = R.at(t, 'verification')
  if (R.at(v, 'kind') === 'design') {
    projects.require(
      R.nonempty(R.get(j, 'chat')) &&
        R.equal(R.at(j, 'role'), R.at(v, 'role')) &&
        !R.nonempty(R.get(j, 'parentRef')),
      '需要原架构师交付',
    )
    proof = {
      ref: R.at(j, 'ref'),
      version: R.at(t, 'version'),
      role: R.at(v, 'role'),
      rounds: R.at(t, 'rounds'),
      evidence: rd.val(x, 'evidence', 500),
      observed: {},
    }
    if (R.nonempty(R.at(v, 'document'))) {
      R.at(proof, 'observed')['document'] = document_state(t, R.at(v, 'document'))
    }
    t['inlineProof'] = proof
    return null
  }
  projects.require(
    R.nonempty(R.get(j, 'chat')) &&
      R.equal(R.at(j, 'role'), R.at(v, 'role')) &&
      !R.nonempty(R.get(j, 'parentRef')) &&
      R.nonempty(R.get(j, 'after')) &&
      R.equal(R.at(j, 'after'), R.get(j, 'before')),
    '需原岗在本次实测前后记录同版证据',
  )
  t['inlineProof'] = {
    ref: R.at(j, 'ref'),
    version: R.at(t, 'version'),
    rounds: R.at(t, 'rounds'),
    role: R.at(j, 'role'),
    observed: R.at(j, 'after'),
    evidence: rd.val(x, 'evidence', 500),
  }
  return null
}

export function use_proof(t: any, path: any): any {
  let code: any, o: any, record: any, v: any
  v = R.at(t, 'verification')
  record = R.get(t, 'inlineProof', {})
  projects.require(
    R.nonempty(record) &&
      R.equal(R.at(record, 'version'), R.at(t, 'version')) &&
      R.equal(R.at(record, 'rounds'), R.at(t, 'rounds')) &&
      R.equal(R.at(record, 'role'), R.at(v, 'role')) &&
      R.equal(R.at(R.at(t, 'build'), 'validation'), R.at(v, 'validation')),
    '本次未完成同版本原岗实测，禁止沿用旧证据',
  )
  o = R.at(record, 'observed')
  if (R.at(v, 'kind') === 'design') {
    if (R.has(o, 'document')) {
      R.at(t, 'build')['document'] = R.at(o, 'document')
    }
    check_design(t, path)
  } else if (R.at(v, 'kind') === 'self') {
    code = R.at(o, 'code')
    projects.require(
      R.equal(
        R.subtract(
          changed_files(path, R.at(code, 'base')),
          R.set(R.get(R.at(t, 'workspace'), 'preserved', {})),
        ),
        R.set(R.at(code, 'files')),
      ) && R.equal(file_states(path, R.at(code, 'files')), R.at(code, 'files')),
      '实测后代码变化，请按本次提交复验',
    )
  } else {
    projects.require(
      R.equal(R.get(o, 'runtimeDigest'), R.at(R.at(t, 'build'), 'runtimeDigest')),
      '实测对象与候选摘要不符',
    )
  }
  t['testRef'] = R.at(record, 'ref')
  R.at(t, 'build')['evidence'] = R.at(record, 'evidence')
  if (R.at(v, 'validation') === 'runtime') {
    t['runtimeProof'] = { ref: R.at(t, 'testRef'), observed: o, candidate: R.at(t, 'candidate') }
  }
  R.pop(t, 'inlineProof')
  return null
}

export function candidate(db: any, t: any, x: any): any {
  let mode: any, p: any, path: any, w: any
  p = projects.bound(db, t)
  w = R.at(t, 'workspace')
  mode = R.get(x, 'validation', 'runtime')
  projects.require(R.has(['source', 'runtime'], mode), '验收类型无效')
  path = verify(db, t, true)
  if (R.at(w, 'mode') === 'runtime') {
    projects.require(
      mode === 'runtime' && R.nonempty(R.re.fullmatch('[0-9a-f]{64}', R.str(R.get(x, 'runtimeDigest', '')))),
      '纯运行环境验收需要实际被测内容的 SHA-256，不能证明源码已通过',
    )
  }
  t['build'] = {
    head: R.at(w, 'head'),
    version: R.at(t, 'version'),
    path: R.str(path),
    validation: mode,
    environment: R.at(p, 'environment'),
    candidate: R.at(x, 'candidate'),
    skills: R.at(R.at(t, 'skillVersion'), 'team'),
  }
  if (R.nonempty(R.get(w, 'preserved'))) {
    R.at(t, 'build')['localBaseline'] = R.hashlib
      .sha256(R.encode(R.json.dumps(R.at(w, 'preserved'), { sort_keys: true })))
      .hexdigest()
  }
  if (R.at(w, 'mode') === 'runtime') {
    R.at(t, 'build')['runtimeDigest'] = R.at(x, 'runtimeDigest')
  }
  R.pop(t, 'runtimeProof', null)
  if (R.nonempty(R.get(t, 'verification'))) {
    use_proof(t, path)
  }
  return null
}

export function integrate(db: any, t: any, data: any): any {
  let additions: any, head: any, _new: any, p: any, rel: any, root: any, w: any, x: any

  projects.require(
    R.at(t, 'stage') === 'integrate' && !R.nonempty(R.get(t, 'checkStop')) && !R.nonempty(rd.waits(t)),
    '当前不可集成',
  )
  projects.require(
    R.any(
      (function* (): Generator<any> {
        for (const r of R.items(rd.available(db, data))) {
          yield R.chain(
            () => R.get(r, 'step') === 'integrate',
            () => R.equal(R.at(r, 'item'), R.at(t, 'item')),
          )
        }
      })(),
    ),
    '主工作区另有持有者或前序集成需求',
  )
  w = R.at(t, 'workspace')
  verify(db, t, true)
  p = projects.bound(db, t)
  ;[root, , head] = primary(p)
  projects.require(
    R.nonempty(clean(root)) && !R.nonempty(holders(t, data, root)),
    '主工作区有其他需求或修改，留在集成队列',
  )
  projects.require(
    R.at(w, 'kind') === 'temporary' && R.equal(R.at(R.at(t, 'build'), 'head'), R.at(w, 'head')),
    '待集成版本不一致',
  )
  if (!R.equal(git(root, 'merge-base', head, R.at(w, 'head')), R.at(w, 'head'))) {
    git(root, 'merge-tree', '--write-tree', head, R.at(w, 'head'))
    projects.require(R.equal(git(root, 'rev-parse', 'HEAD'), head) && R.nonempty(clean(root)), '主分支已更新')
    additions = R.split(
      git(root, 'diff', '--name-only', '--diff-filter=ACRT', '-z', head, R.at(w, 'head')),
      '\u0000',
    )
    for (rel of R.items(additions)) {
      if (
        R.nonempty(rel) &&
        (R.nonempty(R.joinPath(root, rel).exists()) || R.nonempty(R.joinPath(root, rel).is_symlink()))
      ) {
        projects.require(
          R.nonempty(git(root, 'ls-files', '--', ':(literal)' + rel)),
          '目标与本地未跟踪或忽略的文件冲突',
        )
      }
    }
    git(
      root,
      'merge',
      '--no-overwrite-ignore',
      '--no-edit',
      '-m',
      '集成需求 #' + R.str(R.at(t, 'item')),
      R.at(w, 'head'),
    )
  }
  _new = git(root, 'rev-parse', 'HEAD')
  git(root, 'merge-base', '--is-ancestor', R.at(w, 'head'), _new)
  t['temporary'] = w
  t['workspace'] = {
    kind: 'primary',
    path: R.str(root),
    base: head,
    head: _new,
    mode: 'write',
    branch: R.at(p, 'personalBranch'),
    generation: R.at(t, 'version'),
  }
  t['stage'] = 'build'
  t['integrationOwner'] = true
  t['preIntegration'] = { candidate: R.at(t, 'candidate'), evidence: R.at(t, 'evidence') }
  rd.reset_check(t)
  x = {
    op: 'candidate',
    candidate: 'integrated-' + R.str(R.at(t, 'item')) + '-' + R.str(_new) + '-' + R.str(R.at(t, 'version')),
    validation: R.at(R.at(t, 'build'), 'validation'),
  }

  if (R.at(x, 'validation') === 'runtime' && R.nonempty(devcheck.pending(t))) {
    R.update(t, { next: '集成后提交或工作区已变，原岗重验主路径再提交验收', candidate: '', evidence: '' })
    return null
  }
  rd.apply(t, x, data, db)
  candidate(db, t, x)
  return null
}

export function pending_tree(t: any): any {
  let w: any
  w = R.first(
    () => R.get(t, 'temporary'),
    () => R.get(t, 'workspace'),
    () => ({}),
  )
  return R.chain(
    () => R.has(['done', 'canceled'], R.at(t, 'stage')),
    () => R.get(w, 'kind') === 'temporary',
    () => !R.nonempty(R.get(w, 'removed')),
  )
}

export const process_using = R.processUsing
export function cleanup(db: any, t: any, x: any): any {
  let field: any, head: any, o: any, other: any, p: any, path: any, root: any, w: any
  p = projects.bound(db, t)
  w = R.first(
    () => R.get(t, 'temporary'),
    () => R.get(t, 'workspace'),
  )
  projects.require(
    R.nonempty(pending_tree(t)) &&
      R.get(x, 'confirmed') === true &&
      R.get(p, 'autoCleanup') === true &&
      !R.nonempty(R.get(t, 'jobs')) &&
      !R.nonempty(R.get(t, 'checkStop')) &&
      !R.nonempty(R.get(t, 'handoffs')),
    '仅回收已结束且确认无占用的团队临时工作树',
  )
  projects.require(
    R.has(['read', 'write'], R.at(w, 'mode')) && !R.nonempty(R.get(w, 'preserved')),
    '保留用户文件或异常工作区',
  )
  if (R.at(t, 'stage') === 'canceled' || R.nonempty(R.get(t, 'reportedFailures'))) {
    projects.require(
      R.equal(R.at(w, 'head'), R.at(w, 'base')) && !R.nonempty(R.get(w, 'commits')),
      '未验收的代码成果需保留，核实后处理',
    )
  }
  ;[root, , head] = primary(p)
  path = verify(db, { ...t, workspace: w }, true)
  projects.require(
    !R.equal(path, root) &&
      R.equal(
        R.at(w, 'branch'),
        R.str(R.at(p, 'temporaryBranchPrefix')) +
          '/' +
          R.str(R.at(t, 'item')) +
          '-v' +
          R.str(R.at(w, 'generation')),
      ),
    '非本单临时分支',
  )
  projects.require(
    !R.nonempty(git(path, 'ls-files', '--others', '--ignored', '--exclude-standard', '--directory')),
    '存在被忽略的内容，先核对是否为可回收的本次构建产物',
  )
  projects.require(
    !R.any(
      (function* (): Generator<any> {
        for (const line of R.items(R.splitlines(git(path, 'ls-files', '--stage')))) {
          yield R.startswith(line, '160000 ')
        }
      })(),
    ),
    '含子模块，保留核实',
  )
  projects.require(!R.nonempty(process_using(path)), '临时树仍被进程引用或无法确认，保留待查')
  for (other of R.items(R.values(projects.tickets(db)))) {
    if (R.equal(R.at(other, 'item'), R.at(t, 'item'))) {
      continue
    }
    for (field of ['workspace', 'temporary']) {
      o = R.first(
        () => R.get(other, field),
        () => ({}),
      )
      projects.require(
        !R.nonempty(R.get(o, 'path')) ||
          R.nonempty(R.get(o, 'removed')) ||
          !R.equal(R.Path(R.at(o, 'path')).resolve(), path),
        '另一事项仍登记该目录',
      )
    }
  }
  projects.require(
    R.all(
      (function* (): Generator<any> {
        for (const s of R.items(R.splitlines(git(path, 'ls-files', '-v')))) {
          yield R.startswith(s, 'H ')
        }
      })(),
    ),
    '有特殊索引文件，保留核实',
  )
  projects.require(
    R.equal(git(root, 'merge-base', R.at(w, 'head'), head), R.at(w, 'head')),
    '存在尚未集成的提交，保留工作树',
  )
  projects.require(
    R.nonempty(clean(path)) && R.equal(git(path, 'rev-parse', 'HEAD'), R.at(w, 'head')),
    '回收前工作树已变化',
  )
  git(root, 'worktree', 'remove', path)
  projects.require(
    R.equal(git(root, 'rev-parse', 'refs/heads/' + R.at(w, 'branch')), R.at(w, 'head')),
    '分支已变化，保留分支',
  )
  git(root, 'branch', '-d', '--', R.at(w, 'branch'))
  w['removed'] = true
  return null
}

export const process_stamp = R.processStamp

export function proof(x: any): any {
  let obj: any, p: any, pid: any, record: any, stamp: any
  obj = R.at(x, 'runtime')
  if (R.isKind(obj, 'dict') && R.has(obj, 'components')) {
    projects.require(
      R.isKind(R.at(obj, 'components'), 'list') &&
        R.nonempty(R.at(obj, 'components')) &&
        R.all(
          (function* (): Generator<any> {
            for (const c of R.items(R.at(obj, 'components'))) {
              yield R.chain(
                () => R.isKind(c, 'dict'),
                () => !R.has(c, 'components'),
              )
            }
          })(),
        ),
      '多组件验收需分别核实实际进程或镜像',
    )
    return {
      components: Array.from(
        (function* (): Generator<any> {
          for (const c of R.items(R.at(obj, 'components'))) {
            yield proof({ runtime: c })
          }
        })(),
      ),
    }
  }
  projects.require(
    R.isKind(obj, 'dict') && R.nonempty(R.strip(R.get(obj, 'deployment', ''))),
    '缺运行版本核实依据',
  )
  record = { deployment: R.at(obj, 'deployment').slice(0, 240) }
  if (R.has(obj, 'pid')) {
    pid = R.int(R.at(obj, 'pid'))
    projects.require(0 < pid && pid <= 4294967295, '无效 PID')
    stamp = process_stamp(pid)
    projects.require(pid > 0 && R.nonempty(stamp), '运行进程不可用')
    R.update(record, { pid: pid, stamp: stamp })
  }
  if (R.has(obj, 'artifact')) {
    p = R.Path(R.at(obj, 'artifact'))
    projects.require(R.nonempty(p.is_absolute()) && R.nonempty(p.is_file()), '构建产物不存在')
    R.update(record, { artifact: R.str(p.resolve()), digest: projects.digest([p.resolve()]) })
    if (R.has(record, 'stamp')) {
      projects.require(
        R.within(p.stat().st_mtime, Number(R.at(record, 'stamp')) / 10000000.0 - 11644473600 + 2),
        '产物晚于进程，版本待核实',
      )
    }
  }
  if (R.has(obj, 'image')) {
    projects.require(
      R.nonempty(R.re.fullmatch('sha256:[0-9a-f]{64}', R.at(obj, 'image'))),
      '使用实际运行镜像摘要',
    )
    record['image'] = R.at(obj, 'image')
  }
  projects.require(R.has(record, 'image') || R.has(record, 'pid'), '缺少实际进程或运行镜像')
  return record
}

export function observe(db: any, t: any, x: any): any {
  let current: any, digest: any, j: any, path: any, source: any, v: any

  if (R.at(t, 'stage') === 'test' && R.nonempty(casebook.required(t))) {
    projects.require(
      R.nonempty(casebook.valid(t)),
      '先由测试工程师执行 rd.cjs test-plan <本次消息ID>，登记全量用例再进行实测',
    )
  }
  j = R.get(R.at(t, 'jobs'), R.get(x, 'job'))
  restart.assertFree(t, x.job)
  projects.require(!j?.restartFor, '执行人使用 services 回执，前后实测由原测试岗登记')
  v = R.has(['build', 'fix'], R.at(t, 'stage')) ? R.get(t, 'verification') : null
  projects.require(
    R.nonempty(j) &&
      (R.nonempty(v) || R.at(t, 'stage') === 'test' || R.nonempty(R.get(j, 'jointCheck'))) &&
      R.nonempty(R.at(j, 'ref')) &&
      R.equal(R.at(j, 'ref'), R.get(x, 'ref')),
    '请关联已派发的实测任务',
  )
  path = verify(db, t, !R.nonempty(v))
  if (R.nonempty(v)) {
    projects.require(
      R.equal(R.at(v, 'role'), R.at(j, 'role')) && !R.nonempty(R.get(j, 'parentRef')),
      '原岗实测不能使用辅助回执',
    )
  }
  source = R.chain(
    () => v,
    () => R.at(v, 'validation') === 'source',
  )
  projects.require(R.nonempty(source) || R.get(j, 'environmentMode') === 'exclusive', '运行实测需要独占环境')
  current = R.nonempty(source) ? {} : proof(x)
  if (R.nonempty(v) && R.at(v, 'kind') === 'self') {
    current['code'] = capture_code(t, j, path)
  }
  if (R.at(R.at(t, 'workspace'), 'mode') === 'runtime') {
    digest = R.get(R.at(x, 'runtime'), 'runtimeDigest')
    projects.require(
      R.nonempty(R.re.fullmatch('[0-9a-f]{64}', R.str(digest))) &&
        (R.nonempty(v) || R.equal(digest, R.get(R.at(t, 'build'), 'runtimeDigest'))),
      '实际运行内容与候选摘要不符',
    )
    current['runtimeDigest'] = digest
  }
  if (R.at(x, 'point') === 'before') {
    projects.require(!R.has(j, 'before'), '已记录首次观测')
    if (j.restartCase) {
      projects.require(
        current.artifact && current.digest && current.stamp && current.pid && !current.components,
        '重启验收须在操作前记录实际本机 PID 和产物 artifact 的绝对路径',
      )
    }
    if (j.restartCase) {
      const parts = t.smoke?.observed?.components ?? [t.smoke?.observed]
      const prior = parts.find((c: any) => c?.pid === current.pid && c?.stamp === current.stamp)
      if (prior?.artifact)
        projects.require(
          current.artifact === prior.artifact && current.digest === prior.digest,
          '与已核实交付产物不同，停止重启验证',
        )
    }
    if (!j.fullRetest && retry.followup(t)?.passed) {
      projects.require(
        retry.inherits(t, { ...j, before: current, after: current }),
        '前次运行基线不匹配，先核对实际进程及版本说明。已变更时由负责人明确安排重新全验。',
      )
    }
    j['before'] = current
  } else {
    projects.require(x.point === 'after' && j.before && !j.after, '需要先登记 before，每轮只接受一次 after')
    if (j.restartResult) projects.require(current.pid === j.restartResult.pid, '复测进程与执行人回执不一致')
    retry.verifyAfter(j, current)
    j.after = current
  }
  return null
}

// One prefix per fresh dispatch. A queued grant or takeover retains the original.
export function isolate_test_data(t: any, x: any, resources: any): any {
  let allowed: any, data: any, prefix: any, template: any

  projects.require(
    R.get(x, 'dataMode') === 'write' && R.get(x, 'environmentMode') === 'exclusive',
    '新建测试数据需要保留写入与环境独占条件',
  )
  data = R.get(x, 'testData')
  if (!R.nonempty(data)) {
    prefix =
      'QA' +
      R.str(R.at(t, 'item')) +
      '-V' +
      R.str(R.at(t, 'version')) +
      '-' +
      R.str(R.uuid.uuid4().hex.slice(0, 12))
    data = {
      prefix: prefix,
      resource: rd.key(
        R.plus(R.plus('data:' + R.at(t, 'environment') + '/', R.at(t, 'projectId')) + '/qa/', prefix),
      ),
      scope:
        '仅本轮新建对象。名称使用此前缀加唯一后缀，按本轮实际创建的 ID 操作。接管先核对原记录，不重复创建或修改既有数据。',
    }
    template = R.nonempty(R.get(x, 'jointCheck')) ? null : R.get(R.get(t, 'caseSource', {}), 'copyFrom')
    if (R.nonempty(template)) {
      data['copyFrom'] = template
      data['scope'] =
        '仅通过业务页面只读核对指定模板并复制，确认副本独立且标识与原件不同后才操作副本。副本用本次前缀加唯一后缀。不能复制则按原授权独立新建或报告阻塞。严禁改动、运行或发布原件。'
    }
    x['testData'] = data
  }
  allowed = new Set<any>([rd.key('data:' + R.at(t, 'dataScope')), R.at(data, 'resource')])
  projects.require(
    R.all(
      (function* (): Generator<any> {
        for (const k of R.items(resources)) {
          yield R.first(
            () => !R.nonempty(R.startswith(k, 'data:')),
            () => R.has(allowed, k),
          )
        }
      })(),
    ),
    'create 不能同时指定已有数据。已有对象用 dataMode=write 和真实 data 资源',
  )
  resources.push(R.at(data, 'resource'))
  return null
}

export function resource_keys(db: any, t: any, x: any, resources: any): any {
  let a: any,
    aliases: any,
    env: any,
    expected: any,
    files: any,
    gateway: any,
    host: any,
    i: any,
    joint: any,
    k: any,
    kind: any,
    p: any,
    part: any,
    path: any,
    port: any,
    prefix: any,
    runtime_only: any,
    scope: any,
    sep: any,
    target: any,
    v: any
  if (!R.nonempty(R.get(t, 'projectId'))) {
    return resources
  }
  p = projects.bound(db, t)
  path = verify(db, t)

  joint = R.get(x, 'jointCheck')
  if (R.nonempty(joint)) {
    verify(db, t, true)
    projects.require(
      !R.any(
        (function* (): Generator<any> {
          for (const k of R.items(resources)) {
            yield R.startswith(k, ['builder:', 'schema:', 'contract:'])
          }
        })(),
      ),
      '联调不写代码或构建',
    )
  }
  if (R.nonempty(R.get(t, 'maintenance'))) {
    projects.require(
      R.at(R.at(t, 'workspace'), 'mode') === 'write' && R.at(R.at(t, 'workspace'), 'kind') === 'primary',
      '维护仅使用已绑定的本地主树',
    )
    return [rd.key('file:' + R.str(path))]
  }
  for (k of R.items(resources)) {
    if (R.nonempty(R.startswith(k, 'file:'))) {
      if (R.nonempty(joint)) {
        projects.require(R.equal(k, rd.key('file:' + R.str(path))), '联调仅锁定本单工作区')
        continue
      }
      projects.require(R.nonempty(R.Path(k.slice(5)).resolve().is_relative_to(path)), '不属于本单工作区')
      projects.require(
        !R.any(
          (function* (): Generator<any> {
            for (const f of R.items(R.get(R.at(t, 'workspace'), 'preserved', {}))) {
              yield rd.overlap(k, rd.key('file:' + R.str(R.joinPath(path, f))))
            }
          })(),
        ),
        '保留已有改动，请缩小写范围或在规划时隔离重叠修改',
      )
    }
  }
  runtime_only = R.at(R.at(t, 'workspace'), 'mode') === 'runtime'
  v = R.has(['build', 'fix'], R.at(t, 'stage')) ? R.get(t, 'verification') : null
  if (R.nonempty(v) && R.at(v, 'kind') === 'design') {
    files = Array.from(
      (function* (): Generator<any> {
        for (const k of R.items(resources)) {
          if (!R.nonempty(R.startswith(k, 'file:'))) continue
          yield k
        }
      })(),
    )
    expected = R.nonempty(R.at(v, 'document'))
      ? [rd.key('file:' + R.str(R.joinPath(path, R.at(v, 'document'))))]
      : []
    projects.require(
      R.equal(files, expected) &&
        R.all(
          (function* (): Generator<any> {
            for (const k of R.items(resources)) {
              yield R.startswith(k, ['slot:', 'file:'])
            }
          })(),
        ) &&
        !R.any(
          (function* (): Generator<any> {
            for (const k of ['buildTool', 'dataMode', 'accountPool', 'environmentMode']) {
              yield R.get(x, k)
            }
          })(),
        ),
      '只读调研用默认名额，写文档仅登记该文档，不申请业务资源',
    )
    return resources
  }
  if (R.nonempty(v)) {
    projects.require(
      !R.any(
        (function* (): Generator<any> {
          for (const k of R.items(resources)) {
            yield R.startswith(k, ['schema:', 'contract:'])
          }
        })(),
      ),
      '契约与结构变更需独立验收',
    )
    projects.require(
      R.at(v, 'validation') === 'source' || R.get(x, 'environmentMode') === 'exclusive',
      '一次完成运行实测须预留独占环境',
    )
    if (R.nonempty(runtime_only)) {
      projects.require(R.get(x, 'dataMode') === 'write', '配置修改需声明 dataMode=write')
    } else {
      projects.require(R.get(x, 'dataMode') !== 'write', '有业务数据写入风险请先改为独立验收')
    }
  }
  if (R.nonempty(runtime_only)) {
    projects.require(
      !R.nonempty(R.get(x, 'buildTool')) &&
        !R.any(
          (function* (): Generator<any> {
            for (const k of R.items(resources)) {
              yield R.startswith(k, ['file:', 'builder:'])
            }
          })(),
        ),
      '纯运行任务不可写项目文件或构建，请核实授权后再申请代码工作区',
    )
  } else if (
    !R.nonempty(joint) &&
    R.has(['前端工程师', '后端工程师'], R.at(x, 'role')) &&
    R.has(['build', 'fix'], R.at(t, 'stage'))
  ) {
    projects.require(
      R.at(R.at(t, 'workspace'), 'mode') === 'write' &&
        R.any(
          (function* (): Generator<any> {
            for (const k of R.items(resources)) {
              yield R.startswith(k, 'file:')
            }
          })(),
        ),
      '工程师写入需声明本单 file 资源',
    )
  }
  if (
    R.get(x, 'dataMode') === 'write' &&
    (R.nonempty(runtime_only) ||
      R.nonempty(joint) ||
      (R.at(t, 'stage') === 'test' && R.equal(R.at(x, 'role'), rd.QA)))
  ) {
    projects.require(R.get(x, 'environmentMode') === 'exclusive', '网页写入需要 environmentMode=exclusive')
    scope = rd.key('data:' + R.at(t, 'dataScope'))
    projects.require(
      R.any(
        (function* (): Generator<any> {
          for (const k of R.items(resources)) {
            yield R.chain(
              () => R.startswith(k, 'data:'),
              () => !R.nonempty(rd.overlap(k, scope)),
            )
          }
        })(),
      ),
      '事项 dataScope 已自动登记，不能代替目标。独立验收仅新建用 dataMode=create，无需手填标识。修改已有对象用 write 并传 data:服务/真实对象ID',
    )
  }
  env = R.get(x, 'environmentMode')
  if (
    R.at(t, 'stage') === 'test' &&
    R.at(R.at(t, 'build'), 'validation') === 'runtime' &&
    R.equal(R.at(x, 'role'), R.at(t, 'tester'))
  ) {
    projects.require(env === 'exclusive', '运行验收请预留独占环境')
  }
  if (R.nonempty(env)) {
    projects.require(R.has(['exclusive', 'read'], env), '环境模式无效')
    prefix = env === 'exclusive' ? 'service:' : 'service-read:'
    resources = R.plus(
      resources,
      Array.from(
        (function* (): Generator<any> {
          for (const v of [
            'env/' + R.at(p, 'environment'),
            ...R.items(R.at(R.at(p, 'runtime'), 'services')),
          ]) {
            yield rd.key(R.plus(prefix, v))
          }
        })(),
      ),
    )
    gateway = R.get(R.at(p, 'runtime'), 'nginx')
    if (R.nonempty(gateway)) {
      target = 'nginx/' + gateway
      if (!R.has(resources, rd.key('service:' + target))) {
        resources.push(rd.key('service-read:' + target))
      }
    }
  }
  if (R.get(x, 'dataMode') === 'write') {
    resources.push('data:' + R.at(t, 'dataScope'))
  }
  if (R.get(x, 'buildTool') === 'maven') {
    resources.push('builder:local/maven')
  }
  if (
    env === 'exclusive' &&
    (R.nonempty(joint) || R.at(t, 'stage') === 'test' || R.at(x, 'role') === '实施运维工程师') &&
    !R.nonempty(runtime_only)
  ) {
    resources.push(rd.key('file:' + R.str(path)))
  }
  aliases = R.get(schedule.policy(db), 'localHosts', [])
  for ([i, a] of R.items(R.enumerate(resources))) {
    ;[kind, part] = R.split(a, ':', 1)
    ;[host, sep, port] = R.partition(part, '/')
    if (R.has(['service', 'service-read'], kind) && R.has(aliases, host) && R.nonempty(sep)) {
      resources[i] = R.plus(kind + ':localhost/', port)
    }
  }
  return R.list(R.unique(resources))
}

export function handle(db: any, t: any, x: any, data: any): any {
  let common: any, head: any, op: any, p: any, path: any, w: any
  op = R.at(x, 'op')
  if (op === 'observe') {
    return observe(db, t, x)
  }
  if (op === 'commit') {
    return commit(db, t, x)
  }
  projects.require(
    !R.nonempty(R.at(t, 'jobs')) && !R.nonempty(R.get(t, 'checkStop')),
    '仍有在途任务或待核查写入',
  )
  if (op === 'reconcile-branch') {
    projects.require(
      R.at(t, 'stage') === 'integrate' && R.at(R.at(t, 'workspace'), 'kind') === 'temporary',
      '仅待集成的临时分支可处理冲突',
    )
    verify(db, t, true)
    R.update(t, {
      stage: 'build',
      candidate: '',
      evidence: '',
      next: '在当前临时分支合入个人分支最新提交并解决冲突，然后重新验收',
    })
    R.pop(t, 'testRef', null)
    R.pop(t, 'runtimeProof', null)
    return null
  }
  if (op === 'adopt') {
    projects.require(
      R.has(['build', 'fix', 'plan'], R.at(t, 'stage')) &&
        R.at(R.at(t, 'workspace'), 'mode') === 'write' &&
        R.get(x, 'reviewed') === true,
      '须核实新提交和本单归属',
    )
    w = R.at(t, 'workspace')
    p = projects.bound(db, t)
    path = R.Path(R.at(w, 'path'))
    common = R.joinPath(R.Path(R.at(p, 'root')), '.git').resolve()
    head = verify_root(path, R.at(w, 'branch'), common)
    projects.require(
      R.equal(R.at(x, 'previous'), R.at(w, 'head')) &&
        R.equal(R.at(x, 'head'), head) &&
        R.nonempty(clean(path)),
      '工作区未清理或提交变化',
    )
    git(path, 'merge-base', '--is-ancestor', R.at(w, 'head'), head)
    projects.require(
      R.nonempty(
        R.nonempty(R.get(p, 'protected'))
          ? !R.nonempty(
              git(path, 'diff', '--name-only', R.at(w, 'head'), head, '--', ...R.items(R.at(p, 'protected'))),
            )
          : true,
      ),
      '存在受保护文件变更',
    )
    R.update(w, { head: head })
    return null
  }
  if (op === 'workspace') {
    projects.require(
      !R.nonempty(R.get(t, 'verification')) || R.equal(R.at(R.at(t, 'workspace'), 'mode'), R.at(x, 'mode')),
      '范围变化先切回独立验收',
    )
    return assign(db, t, x, data)
  }
  if (op === 'integrate') {
    return integrate(db, t, data)
  }
  if (op === 'cleanup') {
    return cleanup(db, t, x)
  }
  throw new R.ValueError('未知工作区操作')
}
