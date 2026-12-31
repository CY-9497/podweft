import { encodeLedger } from './codec'
import { existsSync, readFileSync, realpathSync, lstatSync } from 'node:fs'
import { join, resolve, relative, isAbsolute } from 'node:path'
import { execFileSync } from 'node:child_process'
import { type Paths, type Cli, withDb, digest, iso, canonicalJson } from './store'
import { available, notifications, type Destination } from './queue'
import { type Config, config, bytes, resources } from './config'
import { address } from './native-address'
import { botName } from './role-binding'
import { LEAD, valid } from './labels'
import {
  type ManualTask,
  type Releases,
  accepted,
  activeChild,
  candidates,
  cardPath,
  claimWake,
  markSent,
  reconcile,
  releasable,
} from './manual-policy'

// This check is read-only. Neither a changed HEAD nor any new file can be
// accepted on behalf of the user. Reconciliation never edits the repository.
export function baseline(cfg: Config, t: ManualTask) {
  if (!t.projectId || !t.workspace?.path || !t.workspace.head) return false
  const project = cfg.projects.projects?.[t.projectId],
    env = t.environment || project?.environment
  const runtime = env && cfg.environments.environments?.[env],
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
    root = realpathSync.native(project.root)
  if (
    root !== realpathSync.native(t.workspace.path) ||
    !w.branch ||
    !/^[a-f0-9]{40,64}$/.test(t.workspace.head)
  )
    return false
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
    realpathSync.native(rev('--show-toplevel')) !== root ||
    realpathSync.native(rev('--path-format=absolute', '--git-common-dir')) !==
      realpathSync.native(join(root, '.git'))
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
      git('diff', '--no-ext-diff', '--no-renames', '--name-only', '-z', t.workspace.head, '--') +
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
    const rel = relative(root, realpathSync.native(path))
    if (isAbsolute(rel) || rel.startsWith('..') || digest(readFileSync(path)) !== old[key]) return false
  }
  return true
}

function sync(p: Paths): Releases {
  const cache = p.cache
  const expected = existsSync(cardPath(cache))
    ? withDb(p.db, (db) => candidates(db, cache, db.tickets()))
    : []
  if (!expected.length) return { released: [], held: [], wake: [] }
  return withDb(
    p.db,
    (db) => {
      const cfg = config(bytes(p))
      const state = resources(db)
      const before = available(db, cfg, state)
      const result = reconcile(db, cache, expected, state.tickets, {
        safe(t) {
          try {
            return releasable(cache, t) && baseline(cfg, t)
          } catch {
            return false
          }
        },
        importCard(card, item) {
          const { number: nativeNumber, title, status, chat, updatedAt } = card
          const data = {
            item,
            nativeNumber,
            nativeOwner: card.owner.botId,
            title,
            status,
            chat: chat.id,
            updated: iso(updatedAt),
          }
          db.run(
            'INSERT INTO native(id,data,version) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,version=excluded.version WHERE excluded.version>=native.version',
            item,
            JSON.stringify(data),
            card.version,
          )
        },
        encode: (data) => encodeLedger(data, { escapeUnicode: false }),
        now: iso,
      })
      if (result.released.length) result.wake = notifications(db, before, available(db, cfg, resources(db)))
      return result
    },
    'write',
  )
}

async function notify(p: Paths, target: Destination, cli: Cli) {
  const chat = target.coordinatorChat
  if (!valid(chat)) return 'unavailable'
  const manager = withDb(p.db, (db) => botName(address(db, target.item), LEAD))
  const listing = await cli('bot', 'chats', '--bot', manager, '--environment', 'local')
  if (!activeChild(listing, chat, manager)) return 'unavailable'
  const claim = withDb(
    p.db,
    (db) => {
      const state = resources(db)
      return claimWake(db, p.cache, target, state.tickets, available(db, config(bytes(p)), state))
    },
    'write',
  )
  if (claim.error) return claim.error
  const out = await cli(
    'agent',
    'send',
    'orca_session_id:' + chat,
    '--text',
    claim.text,
    '--environment',
    'local',
  )
  const request = accepted(out, chat)
  if (!request) return 'verify'
  withDb(p.db, (db) => markSent(db, claim.id, request), 'write')
  return 'sent'
}

interface EventResult {
  enabled?: false
  unavailable?: boolean
  released?: number[]
  held?: number[]
  notified?: string[]
}
export async function nativeEvent(p: Paths, cli: Cli): Promise<EventResult> {
  if (!existsSync(join(p.base, 'manual-workspace-events.enabled')) || !existsSync(p.db))
    return { enabled: false }
  const { released, held, wake } = sync(p)
  const notified = []
  for (const target of wake) if (target.step === 'workspace') notified.push(await notify(p, target, cli))
  return { released, held, notified }
}
