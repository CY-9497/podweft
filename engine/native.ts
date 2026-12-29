import { encodeLedger } from './codec'
import { existsSync, readFileSync, realpathSync, lstatSync } from 'node:fs'
import { join, resolve, relative, isAbsolute } from 'node:path'
import { execFileSync } from 'node:child_process'
import {
  type Paths,
  type Row,
  type Store,
  type Ticket,
  type Cli,
  withDb,
  values,
  digest,
  iso,
  any,
  canonicalJson,
} from './store'
import { available, mirror, notifications, pending, type Destination } from './queue'
import { type Config, config, bytes, resources } from './config'
import { LEAD, valid } from './labels'

function current(db: Store, owner: string, t: Ticket) {
  const rows = db.all(
    "SELECT i.status,i.version,i.updated_at updated,i.title,i.chat_id chat,e.id event,e.created_at at,json_extract(e.actor,'$.kind') actor,json_extract(e.data,'$.to') target FROM items i JOIN item_events e ON e.id=(SELECT max(id) FROM item_events WHERE item_uid=i.uid AND kind='status') WHERE i.owner_bot_id=? AND i.number=?",
    owner,
    t.item,
  )
  const r = rows[0]
  if (rows.length === 1 && r.chat && r.chat === t.coordinatorChat && r.title === t.title) return r
}
function idle(p: Paths, t: Ticket) {
  const chats = new Set([...(t.usedChats || []), ...values(t.chats), t.coordinatorChat])
  return withDb(join(p.cache, 'agent-session-domain.db'), (db) =>
    [...chats].every(
      (c) =>
        !!c &&
        db.one(
          "SELECT json_extract(record_json,'$.lastTurn.state') state FROM agent_session_records WHERE session_id=?",
          c,
        )?.state === 'settled',
    ),
  )
}
// This check is read-only. Neither a changed HEAD nor any new file can be
// accepted on behalf of the user. Reconciliation never edits the repository.
export function baseline(cfg: Config, t: Ticket) {
  const project = cfg.projects.projects?.[t.projectId],
    env = t.environment || project?.environment
  const runtime = cfg.environments.environments?.[env],
    defaults = cfg.environments.environments?.[project?.environment]
  if (
    !project ||
    defaults?.mode !== 'single' ||
    runtime?.mode !== 'single' ||
    project.personalBranch === project.integrationBranch
  )
    return false
  if (
    t.environment &&
    (!runtime.services?.length ||
      ((env !== project.environment || runtime.projects?.length) && !runtime.projects?.includes(t.projectId)))
  )
    return false
  if (t.policyHash !== digest(canonicalJson({ ...project, id: t.projectId, environment: env, runtime })))
    return false
  const w = t.workspace,
    root = realpathSync(project.root)
  if (root !== realpathSync(w.path) || !w.branch || !/^[a-f0-9]{40,64}$/.test(w.head)) return false
  const git = (...args: string[]) =>
    execFileSync('git', ['--no-optional-locks', '-c', 'core.fsmonitor=false', ...args], {
      cwd: root,
      windowsHide: true,
      encoding: 'utf8',
      timeout: 4500,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
  const rev = (...args: string[]) => git('rev-parse', ...args).trim()
  if (
    realpathSync(rev('--show-toplevel')) !== root ||
    realpathSync(rev('--path-format=absolute', '--git-common-dir')) !== realpathSync(join(root, '.git'))
  )
    return false
  if (
    git('branch', '--show-current').trim() !== w.branch ||
    git('check-ref-format', '--branch', w.branch).trim() !== w.branch
  )
    return false
  for (const marker of ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'rebase-merge', 'rebase-apply'])
    if (existsSync(rev('--path-format=absolute', '--git-path', marker))) return false
  if (rev('HEAD') !== w.head || git('diff', '--cached', '--name-only')) return false
  const changed = new Set(
    (
      git('diff', '--no-ext-diff', '--no-renames', '--name-only', '-z', w.head, '--') +
      git('ls-files', '--others', '--exclude-standard', '-z')
    )
      .split('\0')
      .filter(Boolean),
  )
  const old = w.preserved || {}
  if (changed.size !== Object.keys(old).length) return false
  for (const key of changed) {
    if (!Object.hasOwn(old, key)) return false
    const path = resolve(root, key),
      st = lstatSync(path, { throwIfNoEntry: false })
    if (!st) {
      if (old[key] !== null) return false
      continue
    }
    if (!st.isFile() || st.isSymbolicLink()) return false
    const rel = relative(root, realpathSync(path))
    if (isAbsolute(rel) || rel.startsWith('..') || digest(readFileSync(path)) !== old[key]) return false
  }
  return true
}
function manual(t: Ticket, r: Row | undefined, m?: Row): r is Row {
  return (
    !!r &&
    r.actor === 'owner' &&
    r.target === r.status &&
    ['done', 'canceled', 'planned', 'paused'].includes(r.status) &&
    (!['planned', 'paused'].includes(r.status) || (t.stage !== 'paused' && !!t.startedNative)) &&
    r.version >= Math.max(t.nativeVersion || 0, m?.nativeVersion || 0) &&
    m?.title === t.title &&
    m?.chat === t.coordinatorChat &&
    r.at >= Date.parse(t.created || '')
  )
}
function canRelease(p: Paths, cfg: Config, t: Ticket) {
  try {
    if (
      [
        'jobs',
        'checkStop',
        'handoffs',
        'opsRunning',
        'opsGrant',
        'opsApproval',
        'integrationOwner',
        'temporary',
        'recoveryLimit',
        'approval',
        'changeDraft',
      ].some((k) => any(t[k]))
    )
      return false
    return Number.isSafeInteger(t.rev) && idle(p, t) && baseline(cfg, t)
  } catch {
    return false
  }
}
const cardPath = (p: Paths) => join(p.cache, 'bot-items.sqlite')
const ownerOf = (db: Store) => db.one("SELECT data FROM config WHERE name='bot'")?.data
function reconcile(p: Paths) {
  const result = { released: [] as number[], held: [] as number[], wake: [] as Destination[] }
  if (!existsSync(cardPath(p))) return result
  const candidates = withDb(p.db, (db) => {
    const owner = ownerOf(db)
    if (!owner) return []
    return db
      .tickets()
      .filter(
        (t) =>
          t.workspace?.kind === 'primary' &&
          ['write', 'read'].includes(t.workspace.mode) &&
          !t.workspace.removed &&
          t.coordinatorChat &&
          !['done', 'canceled'].includes(t.stage) &&
          !t.externalClosure,
      )
      .flatMap((t) => {
        const r = withDb(cardPath(p), (cards) => current(cards, owner, t))
        return manual(t, r, mirror(db, t.item)) ? [{ owner, t, r }] : []
      })
  })
  if (!candidates.length) return result
  return withDb(
    p.db,
    (db) => {
      const owner = ownerOf(db),
        cfg = config(bytes(p)),
        state = resources(db),
        before = available(db, cfg, state)
      for (const expected of candidates) {
        if (owner !== expected.owner) continue
        const t = state.tickets.find((v) => v.item === expected.t.item)
        if (!t || canonicalJson(t) !== canonicalJson(expected.t)) continue
        const lookup = () => withDb(cardPath(p), (cards) => current(cards, owner, t))
        const r = lookup(),
          m = mirror(db, t.item)
        if (!manual(t, r, m) || canonicalJson(r) !== canonicalJson(expected.r)) continue
        const token = 'manual-state-' + t.item + '-' + r.event
        if (db.one('SELECT 1 FROM events WHERE token=?', token)) continue
        const allow = canRelease(p, cfg, t)
        const latest = lookup()
        if (!latest || canonicalJson(latest) !== canonicalJson(r)) continue
        const updated = iso(r.updated),
          status = r.status
        if (allow || r.version > (m?.nativeVersion || 0))
          db.run(
            'INSERT INTO native(id,data,version) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,version=excluded.version WHERE excluded.version>=native.version',
            t.item,
            JSON.stringify({ item: t.item, title: t.title, status, chat: r.chat, updated }),
            r.version,
          )
        if (!allow) {
          result.held.push(t.item)
          continue
        }
        const audit: Row = {
          op: 'manual-state',
          event: token,
          item: t.item,
          version: t.version,
          rev: t.rev,
          nativeVersion: r.version,
          nativeEvent: r.event,
          prior: t.stage,
          status,
          source: 'owner',
          head: t.workspace.head,
          reviewed: false,
        }
        for (const k of ['slotWait', 'accountWait', 'waitingGrant', 'workspaceWait']) delete t[k]
        if (['planned', 'paused'].includes(status)) {
          t.pausedWorkspace = t.workspace
          delete t.workspace
          Object.assign(t, {
            stage: 'paused',
            previous: 'plan',
            next: '用户已暂停，恢复后重新核对基线并申请工作区',
          })
        } else {
          Object.assign(t, {
            stage: status,
            externalClosure: true,
            next: '原生事项由用户结束，保留代码与历史，未判验收通过',
          })
          audit.externalClosure = status
        }
        Object.assign(t, {
          updated,
          nativeVersion: r.version,
          rev: t.rev + 1,
          synced: t.rev + 1,
          owner: LEAD,
        })
        db.run('UPDATE tickets SET data=? WHERE id=?', encodeLedger(t, { ensure_ascii: false }), t.item)
        db.run(
          'INSERT INTO events(token,item,ts,data) VALUES(?,?,?,?)',
          token,
          t.item,
          iso(),
          JSON.stringify(audit),
        )
        result.released.push(t.item)
      }
      if (result.released.length) result.wake = notifications(db, before, available(db, cfg, resources(db)))
      return result
    },
    'write',
  )
}
async function notify(p: Paths, target: Destination, cli: Cli) {
  const chat = target.coordinatorChat
  if (!valid(chat)) return 'unavailable'
  const listing = await cli('bot', 'chats', '--bot', LEAD, '--environment', 'local')
  if (listing.bot !== LEAD || !listing.chats?.some((c: Row) => c.id === chat && !c.closed && !c.home))
    return 'unavailable'
  const match = (d: Destination) => canonicalJson(d) === canonicalJson(target)
  const claim = withDb(
    p.db,
    (db) => {
      const record = pending(db).find((r) => r.status === 'pending' && match(r.target))
      const state = resources(db)
      if (!record || !available(db, config(bytes(p)), state).some(match)) return { error: 'stale' }
      const t = state.tickets.find((v) => v.item === target.item)!
      const r = withDb(cardPath(p), (cards) => current(cards, ownerOf(db), t))
      if (
        !r ||
        !['working', 'waiting', 'in_progress', 'in-progress'].includes(r.status) ||
        any(t.jobs) ||
        any(t.checkStop) ||
        any(t.approval)
      )
        return { error: 'blocked' }
      if (!idle(p, t)) return { error: 'busy' }
      const key = 'wake:' + record.id
      record.status = 'verify'
      db.put(key, record)
      const req = t.workspaceWait
      const hint = req.branch ? '沿用本单已确认的分支并传 branch 和 reviewed=true。' : '沿用本单已确认分支。'
      const text =
        '[RD-READY] #' +
        t.item +
        ' v' +
        t.version +
        ' 主工作区已可重新申请。仅续办原事项和原 Run。按 next 核实原授权和当前基线；指南变化时先按需核对并登记 guides。在原会话按 mode=' +
        req.mode +
        ' 重试 workspace，' +
        hint +
        '保留全部既有修改，不另开工作树。成功后按原计划继续，已接手或状态改变则忽略。无需回复通知方。'
      return { key, text, record }
    },
    'write',
  )
  if (claim.error) return claim.error
  const { key, text, record } = claim
  const out = await cli('agent', 'send', 'orca_session_id:' + chat, '--text', text!, '--environment', 'local')
  if (out.status !== 'accepted' || out.receipt?.orcaSessionId !== chat || !out.receipt.requestId)
    return 'verify'
  withDb(
    p.db,
    (db) => {
      if (pending(db).some((r) => r.id === record!.id && r.status === 'verify'))
        db.put(key!, { ...record, status: 'sent', requestId: out.receipt.requestId })
    },
    'write',
  )
  return 'sent'
}
export async function nativeEvent(p: Paths, cli: Cli): Promise<Row> {
  if (!existsSync(join(p.base, 'manual-workspace-events.enabled')) || !existsSync(p.db))
    return { enabled: false }
  const { released, held, wake } = reconcile(p)
  const notified = []
  for (const target of wake) if (target.step === 'workspace') notified.push(await notify(p, target, cli))
  return { released, held, notified }
}
