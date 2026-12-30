import { DomainError } from './domain-error'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { digest, withDb, type Store, type Ticket, iso } from './store'
import { decodeLedger } from './codec'
const role = '代码审查工程师'
type Project = { root: string; remote: string; personalBranch: string; integrationBranch: string }
function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new DomainError(message)
}
function git(root: string, ...args: string[]) {
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0' } as NodeJS.ProcessEnv
  for (const k of ['GIT_DIR', 'GIT_COMMON_DIR', 'GIT_INDEX_FILE', 'GIT_WORK_TREE']) delete env[k]
  const proc = spawnSync('git', ['-C', root, ...args], {
    timeout: 30000,
    windowsHide: true,
    encoding: 'utf8',
    env,
  })
  check(proc.status === 0, 'Git 未确认完成。请先核实本地和远端状态，勿重复推送')
  return proc.stdout.trim()
}
function ticket(db: Store, item: number) {
  const row = db.one('SELECT data FROM tickets WHERE id=?', item)
  check(row, '事项不存在')
  return decodeLedger<Ticket>(row.data)
}
export function destinationLabel(raw: string) {
  const clean = raw.split(/[?#]/, 1)[0]
  if (/^[a-z]+:\/\//i.test(clean)) {
    const url = new URL(clean)
    return url.host + url.pathname
  }
  const scp = /^(?:[^@/]+@)?([^:/\\]+):([^/\\].*)$/.exec(clean)
  if (scp) return scp[1] + '/' + scp[2]
  return clean.replaceAll('\\', '/').split('/').slice(-2).join('/')
}
const key = (item: number) => 'podweft:publication:' + item
function prepare(file: string, t: Ticket) {
  const w = t.workspace,
    r = t.codeReview
  const reviewer = t.teamScope?.bots[role],
    chat = t.chats?.[role]
  check(
    t.stage === 'done' &&
      !t.externalClosure &&
      !t.reportedFailures?.length &&
      t.mode === 'delivery' &&
      t.projectId &&
      w?.mode === 'write' &&
      t.testRef &&
      r?.required &&
      r.status === 'passed' &&
      r.ref &&
      r.ref !== t.testRef &&
      r.evidence &&
      reviewer &&
      chat &&
      chat !== t.coordinatorChat,
    '仅限已验收且完成独立审查的交付',
  )
  check(
    t.version === r.version &&
      t.version === t.build?.version &&
      t.candidate === r.candidate &&
      r.candidate === t.build?.candidate &&
      r.head === t.build?.head &&
      w.head === r.head,
    '审批版本不匹配',
  )
  const projects = JSON.parse(readFileSync(join(dirname(file), 'projects.json'), 'utf8')).projects as Record<
    string,
    Project
  >
  const p = projects[t.projectId]
  check(
    p &&
      Object.hasOwn(projects, t.projectId) &&
      p.root &&
      resolve(p.root) === resolve(w.path) &&
      p.personalBranch === w.branch &&
      p.integrationBranch !== w.branch,
    '仅支持登记的个人开发分支',
  )
  const { root, personalBranch: branch, remote } = p
  check(/^[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/.test(remote) && branch && !branch.startsWith('-'), '推送目标无效')
  git(root, 'check-ref-format', 'refs/heads/' + branch)
  check(
    git(root, 'branch', '--show-current') === branch && git(root, 'rev-parse', 'HEAD') === w.head,
    '本地分支或提交已变化',
  )
  const urls = git(root, 'remote', 'get-url', '--push', '--all', remote).split(/\r?\n/)
  check(
    urls.length === 1 && urls[0] === git(root, 'remote', 'get-url', remote),
    '请先核对本机远程仓库的读写地址',
  )
  const base = git(root, 'rev-parse', '--verify', 'refs/remotes/' + remote + '/' + branch)
  const head: string = w.head
  check(base !== head && git(root, 'merge-base', base, head) === base, '没有可推送的快进提交')
  const commits = git(root, 'rev-list', '--reverse', base + '..' + head).split(/\r?\n/)
  check(
    w.commits?.length &&
      commits.every((c) => w.commits.includes(c)) &&
      !git(root, 'rev-list', '--merges', base + '..' + head),
    '存在其他事项或未核实的提交，请逐笔核对',
  )
  const plan = {
    item: t.item,
    revision: t.rev,
    branch,
    remote,
    destination: destinationLabel(urls[0]),
    base,
    head,
    commits,
    project: String(t.projectId),
    version: t.version,
  }
  const stamp = digest(JSON.stringify([plan, t.rev, r.ref, t.testRef, chat, reviewer.id, urls[0], root]))
  return { plan: { ...plan, digest: stamp }, root, chat, reviewer }
}
export function previewPush(file: string, item: number) {
  const plan = prepare(
    file,
    withDb(file, (db) => ticket(db, item)),
  ).plan
  const row = withDb(file, (db) => db.one('SELECT data FROM config WHERE name=?', key(item)))
  const prior = row && JSON.parse(row.data)
  return { ...plan, approved: prior?.state === 'approved' && prior.digest === plan.digest }
}
export function authorizePush(file: string, item: number, stamp: string, confirmed: boolean) {
  check(confirmed === true && stamp, '需要用户明确授权')
  const current = withDb(file, (db) => ticket(db, item))
  const { plan } = prepare(file, current)
  check(plan.digest === stamp, '请重新核实推送清单')
  return withDb(
    file,
    (db) => {
      check(ticket(db, item).rev === current.rev, '事项已更新')
      const old = db.one('SELECT data FROM config WHERE name=?', key(item))
      if (old) {
        const last = JSON.parse(old.data)
        check(last.state !== 'unknown' && last.state !== 'running', '上次推送未确认，请先核实远端记录')
      }
      const grant = { digest: stamp, head: plan.head, state: 'approved', at: iso() }
      db.put(key(item), grant)
      return { state: grant.state }
    },
    'write',
  )
}
export function revokePush(file: string, item: number, stamp: string) {
  return withDb(
    file,
    (db) => {
      const row = db.one('SELECT data FROM config WHERE name=?', key(item))
      const old = row && JSON.parse(row.data)
      check(old?.state === 'approved' && old.digest === stamp, '授权已变化')
      db.put(key(item), { ...old, state: 'revoked', at: iso() })
      return { state: 'revoked' }
    },
    'write',
  )
}
export function publicationActor(file: string, item: number) {
  const { reviewer, chat } = prepare(
    file,
    withDb(file, (db) => ticket(db, item)),
  )
  return { reviewer, chat }
}
export function executePush(file: string, item: number, actor: string) {
  const { plan, chat, root } = prepare(
    file,
    withDb(file, (db) => ticket(db, item)),
  )
  check(chat === actor, '仅原审查会话可执行')
  const ref = 'refs/heads/' + plan.branch
  function verify(db: Store) {
    const data = db.one('SELECT data FROM config WHERE name=?', key(item))?.data
    const permission = data && JSON.parse(data)
    check(
      permission?.state === 'approved' && permission.digest === plan.digest,
      '未取得该版本的一次性推送授权',
    )
  }
  withDb(file, verify)
  const target = () => git(root, 'ls-remote', '--refs', plan.remote, ref).split(/\s+/)[0]
  check(target() === plan.base, '远端基线已变化，重新核实提交清单')
  const latest = previewPush(file, item)
  check(latest.digest === plan.digest, '本地版本已变化')
  const record = (db: Store, state: string) =>
    db.put(key(item), { digest: plan.digest, head: plan.head, state, at: iso() })
  withDb(
    file,
    (db) => {
      verify(db)
      const current = ticket(db, item)
      check(
        current.stage === 'done' &&
          current.rev === plan.revision &&
          current.version === plan.version &&
          current.build?.head === plan.head,
        '验收状态已变化',
      )
      record(db, 'running')
    },
    'write',
  )
  try {
    git(
      root,
      '-c',
      'push.followTags=false',
      '-c',
      'remote.' + plan.remote + '.mirror=false',
      'push',
      '--no-force',
      '--recurse-submodules=no',
      plan.remote,
      plan.head + ':' + ref,
    )
    check(target() === plan.head, '推送结果未知，请先核实远端')
  } catch {
    withDb(file, (db) => record(db, 'unknown'), 'write')
    throw new DomainError('推送未确认，请核实远端，禁止直接重试')
  }
  withDb(file, (db) => record(db, 'pushed'), 'write')
  return { state: 'pushed', head: plan.head }
}
