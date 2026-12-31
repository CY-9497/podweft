import { isDeepStrictEqual } from 'node:util'
import { canonicalJson, digest } from '../engine/store'
import {
  type ManualTask,
  type Releases,
  accepted,
  activeChild,
  candidates,
  claimWake,
  current,
  idle as sessionsIdle,
  markSent,
  reconcile,
  releasable,
} from '../engine/manual-policy'
import type { Destination } from '../engine/model'
import { cardPath } from '../host/items'
import { orcaProfile } from '../host/cli'
import { address } from '../engine/native-address'
import { botName } from '../engine/role-binding'
import { cli, MANAGER, type Executable } from './coord-host'
import { changed_files, file_states, verify_root } from './delivery-workspace'
import { import_native } from './native-cards'
import { bound } from './projects'
import { rows } from './queries'
import { withLedger } from './ledger'
import { type Connection, type FilePath, Exit, ValueError, Path, git, joinPath } from './runtime'
import { available, notifications } from './schedule'
import { dump, now } from './task-helpers'

export { eligible, matchesOwner as metadata_ok, readyText as ready_text } from '../engine/manual-policy'

type Directory = string | FilePath
export const source = () => Path(orcaProfile())
export const get_card = (db: Connection, owner: string, t: ManualTask) => current(db, owner, t)
export const idle = (root: Directory, t: ManualTask) => sessionsIdle(String(root), t)

// Review can cover edits to previously protected files only. A changed HEAD,
// staged changes, additions and removals from the protected set always block.
export function baseline(db: Connection, t: ManualTask): [boolean, string] {
  const w = t.workspace
  const root = Path(bound(db, t).root).resolve({ strict: true })
  if (!w?.path || !w.branch || !isDeepStrictEqual(Path(w.path).resolve({ strict: true }), root))
    throw new ValueError('workspace')
  const head = verify_root(root, w.branch, joinPath(root, '.git').resolve({ strict: true }))
  if (head !== w.head || git(root, 'diff', '--cached', '--name-only'))
    throw new ValueError('head or index changed')
  const old = w.preserved ?? {}
  const files = changed_files(root, head)
  if (!isDeepStrictEqual(files, new Set(Object.keys(old)))) throw new ValueError('unaccounted edits')
  const actual = file_states(root, files)
  return [isDeepStrictEqual(actual, old), digest(canonicalJson([t.item, t.rev, head, actual]))]
}

export function safe(db: Connection, t: ManualTask, root: Directory, review: string | null) {
  if (!releasable(String(root), t)) return false
  const [unchanged, stamp] = baseline(db, t)
  return unchanged || review === stamp
}

export function sync(
  home: Directory,
  root: Directory | null = null,
  only: number | null = null,
  project: string | null = null,
  review: string | null = null,
  local: number | null = null,
): Releases {
  const cache = String(root ?? source())
  const empty: Releases = { released: [], held: [], wake: [] }
  if (!Path(cardPath(cache)).isFile() || !joinPath(home, 'state.sqlite').isFile()) return empty
  const expected = withLedger(home, false, (db) => {
    const tasks = rows(db).filter((t) => (!only || only === t.item) && (!project || t.projectId === project))
    return candidates(db, cache, tasks)
  })
  if (!expected.length) return empty
  return withLedger(home, true, (db) => {
    const tasks = rows(db)
    const before = available(db, tasks)
    const result = reconcile(db, cache, expected, tasks, {
      safe(t) {
        try {
          return safe(db, t, cache, only === t.item ? review : null)
        } catch (error) {
          if (error instanceof Exit) throw error
          return false
        }
      },
      reviewed: (t) => t.item === only && !!review,
      importCard: (card) => import_native(db, { botId: card.owner.botId, items: [card] }),
      encode: dump,
      now,
    })
    if (result.released.length) result.wake = notifications(db, before, available(db, rows(db)), local)
    return result
  })
}

export function check(...args: Parameters<typeof sync>): Releases {
  try {
    return sync(...args)
  } catch (error) {
    if (error instanceof Exit) throw error
    return { released: [], held: [], wake: [], unavailable: true }
  }
}

export function notify(
  home: Directory,
  exe: Executable,
  dest: Destination,
  root: Directory | null = null,
  extra = '',
) {
  if (dest.step !== 'workspace') return 'skip'
  const cache = String(root ?? source())
  const chat = dest.coordinatorChat
  const manager = withLedger(home, false, (db) => botName(address(db, dest.item), MANAGER))
  if (!chat || !activeChild(cli(exe, 'bot', 'chats', '--bot', manager), chat, manager)) return 'unavailable'
  const claim = withLedger(home, true, (db) => {
    const tasks = rows(db)
    return claimWake(db, cache, dest, tasks, available(db, tasks))
  })
  if (claim.error) return claim.error
  const out = cli(exe, 'agent', 'send', 'orca_session_id:' + chat, '--text', claim.text + extra)
  const request = accepted(out, chat)
  if (!request) return 'verify'
  withLedger(home, true, (db) => markSent(db, claim.id, request))
  return 'sent'
}

export function event(home: Directory, exe: Executable) {
  const { wake, ...result } = check(home)
  const notified = wake.filter((w) => w.step === 'workspace').map((w) => notify(home, exe, w))
  return { ...result, notified }
}
