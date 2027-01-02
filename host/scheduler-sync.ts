import { recordedPhaseBlock } from '../engine/report-phase'
import { idle } from '../engine/manual-policy'
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, unlinkSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { any, digest, uid, withDb, writeFileAtomic, type Paths, type Store } from '../engine/store'
import type { Storage } from './types'

const receipt = 'rd-orchestrator.installed'
// Known bundles without a receipt: exact normalized versions only.
// Unknown content may be a private customization, even if its timestamp is older.
const previous: Record<string, string[]> = {
  'SKILL.md': [
    'b7b1ace94906edfe2dd49ff7282e53b84dde05b7a7ca674116b9ce5cf2a5a348',
    'bc01263e7727d6080ef0937355993ea0bd36aa7f3bd0ac6ece38221ab77b5468',
    '3d913410aff23ed558d3ae875d451d7dac90cef5e6d35c1dededa026e3fe380a',
    '99f342a910f5bebbb62ed7b9f80e0ccbb281bb44d0d8f1a9db027e8aca3961ac',
  ],
  'scripts/engine.cjs': [
    'da4b83db3f93416f2fa137ec8967e295beb972684fd2c998eff9aab5887dc5d5', // v0.3.5
    'fb1ee5ceca6e94885c3460674c31490b19cfeaafd757ef7a1d255c54e5d811ba', // v0.3.2–v0.3.4
    '9841dcdb6eefe8ca369e911045c619a63e433f4f8df429a4b393885b44cf538b',
    '507316157f78be1918cb6f8fc2e1a8f14385ece9c95807d3d6713f1a1e562b3f',
    '1460821ba9609ada4f29f2410da1db7ce10ec496cb41601b9e39d3df7cafd1ba',
  ],
  'references/events.md': ['07553aa7c997f32281857f39ced5b9b22e2a60a266afad4199cb3eed55b56af1'],
  'references/actions.md': [
    '6e15f63c9829deb853733a46423b78cacbc3d4216d0a01622286848cc2163ef1',
    '3840d2c18c2c753487db2e8baf46823553762227ba9068fcd342fc393409bc77',
  ],
  'references/delivery.md': [
    '99eeb93acc1cdc126f52977a25e4ae0c4be330ed500d7b34d9eb581ef8ff3df0',
    '02c95133a1de022292664384ec66990281f80f14050cfa0e32b83c4f702b173d',
  ],
}
type Action = 'add' | 'update' | 'keep' | 'check'
export interface SyncPlan {
  rev: string
  busy: boolean
  blocked: boolean
  conflicts: string[]
  canReviewWithBundle?: boolean
  files: { name: string; action: Action }[]
}
export type SchedulerSelection = { rev: string; name: string }
export type SchedulerContent = { local: string | null; builtin: string }
export type SyncResult =
  | 'updated'
  | 'queued'
  | 'busy'
  | 'blocked'
  | 'conflict'
  | 'rolledBack'
  | 'verify'
  | 'unrecorded'
export type SyncInput = { rev: string; confirmed: boolean; defer?: boolean }
export interface PendingSync {
  id: string
  state: 'waiting' | 'review'
}
const pendingKey = 'rd-orchestrator.pending'
// A released slot can be the gap between implementation and retesting.
// Idle planning cards and requests awaiting a human need no running engine.
const executing = new Set(['build', 'integrate', 'test', 'diagnose', 'fix'])
function inUse(db: Store, cache: string) {
  return db.tickets().some((t) => {
    if (any(t.jobs) || any(t.checkStop) || t.integrationOwner) return true
    if (!t.run) return false
    // A resumed report may be parked in test with no QA assignment. Require
    // the recorded blocker and settled chats, not just an empty job list.
    if (t.stage === 'test' && recordedPhaseBlock(t)) return !idle(cache, t)
    return executing.has(t.stage) || (t.stage === 'plan' && !!t.currentPhase)
  })
}
const text = (b: Buffer) =>
    b
      .toString('utf8')
      .replace(/^\uFEFF/, '')
      .replaceAll('\r\n', '\n'),
  fingerprint = (b: Buffer) => digest(text(b))

// Never follow a junction, including when the final file doesn't exist yet.
function plainFile(base: string, file: string) {
  let path = base
  for (const segment of relative(base, file).split(/[\\/]/)) {
    path = join(path, segment)
    const info = lstatSync(path, { throwIfNoEntry: false })
    if (!info) return null
    if (path === file ? !info.isFile() : !info.isDirectory()) throw Error('unexpected file type')
  }
  return readFileSync(file)
}

export function schedulerFiles(home: string, bundled: string) {
  const local = join(home, '.agents', 'skills', 'rd-orchestrator')
  const names = ['SKILL.md']
  for (const [dir, pattern] of [
    ['scripts', /\.(?:cjs|js|mjs|ps1)$/i],
    ['references', /\.md$/i],
  ] as const) {
    const files = readdirSync(join(bundled, dir))
      .filter((n) => pattern.test(n))
      .sort()
    if (!files.length) throw Error('incomplete bundle')
    names.push(...files.map((f) => dir + '/' + f))
  }
  return names.map((name) => {
    const file = join(local, name)
    try {
      const bytes = plainFile(bundled, join(bundled, name))
      if (!bytes?.length) throw Error('incomplete bundle')
      const original = plainFile(home, file)
      const target = fingerprint(bytes)
      const current = original && fingerprint(original)
      return {
        name,
        file,
        bytes,
        original,
        target,
        current,
        status:
          current === null
            ? ('missing' as const)
            : current === target
              ? ('match' as const)
              : ('different' as const),
      }
    } catch {
      return { name, file, status: 'unknown' as const }
    }
  })
}

type FileEntry = ReturnType<typeof schedulerFiles>[number]
type Change = Extract<FileEntry, { bytes: Buffer }>
export async function versionBaseline(storage: Pick<Storage, 'get'>) {
  const [saved, override] = await Promise.all([storage.get(receipt), storage.get('skill.rd-orchestrator')])
  return { saved: saved as Record<string, string> | undefined, custom: !!override?.text }
}
type Baseline = Awaited<ReturnType<typeof versionBaseline>>
export function versionState(r: FileEntry, base: Baseline) {
  if (r.status !== 'different') return r.status
  const last = base.saved?.[r.name]
  if (
    !(r.name === 'SKILL.md' && base.custom) &&
    r.current &&
    (last === r.current || previous[r.name]?.includes(r.current))
  )
    return 'update'
  if (r.name.startsWith('scripts/') || (last && last !== r.target && last !== r.current)) return 'conflict'
  return 'custom'
}
const matches = (rows: FileEntry[]) =>
  Object.fromEntries(rows.filter((r) => r.status === 'match').map((r) => [r.name, r.target]))

export function schedulerSync(
  paths: Paths,
  bundled: string,
  storage: Storage,
  write = writeFileAtomic,
  stopped = () => false,
) {
  const scan = () => schedulerFiles(paths.home, bundled)
  const occupied = () => existsSync(paths.db) && withDb(paths.db, (db) => inUse(db, paths.cache))
  async function recordInstall() {
    // Keep the last common version of untouched custom files for future comparisons.
    await storage.set(receipt, { ...(await storage.get(receipt)), ...matches(scan()) })
  }
  const baseline = () => versionBaseline(storage)
  function prepare(base: Baseline, busy: boolean) {
    const rows = scan()
    const files: SyncPlan['files'] = []
    const changes: Change[] = []
    const conflicts: string[] = []
    const readable: Change[] = []
    for (const r of rows) {
      if (r.status === 'match') continue
      if (r.status === 'unknown') {
        files.push({ name: r.name, action: 'check' })
        continue
      }
      readable.push(r)
      const state = versionState(r, base)
      if (state === 'conflict') conflicts.push(r.name)
      const keep = state === 'custom' || state === 'conflict' || (r.name === 'SKILL.md' && base.custom)
      files.push({ name: r.name, action: keep ? 'keep' : r.current === null ? 'add' : 'update' })
      if (!keep) changes.push(r)
    }
    const blocked =
      files.some((f) => f.action === 'check' || (f.action === 'keep' && f.name.startsWith('scripts/'))) ||
      rows.every((r) => r.status === 'missing')
    const rev = digest(JSON.stringify([files, rows.map((r) => [r.name, r.target, r.current])]))
    const canReviewWithBundle =
      busy && files.some((f) => f.name === 'scripts/engine.cjs' && f.action === 'update') && !blocked
    return {
      plan: { rev, busy, blocked, files, conflicts, ...(canReviewWithBundle ? { canReviewWithBundle } : {}) },
      changes,
      readable,
    }
  }
  async function preview(): Promise<SyncPlan> {
    return prepare(await baseline(), occupied()).plan
  }
  // Only reveal the installed package's own entry on an explicit request. No
  // hot swap, dispatch or ledger update: review still runs in the owning chat.
  async function reviewEntry(rev: string) {
    const plan = await preview()
    if (stopped() || plan.rev !== rev || !plan.canReviewWithBundle) return null
    return join(bundled, 'scripts', 'rd.cjs')
  }
  async function inspect(input: SchedulerSelection): Promise<SchedulerContent | null> {
    const { plan, readable } = prepare(await baseline(), false)
    if (plan.rev !== input?.rev) return null
    // Only select an entry from the current bundle. Never open a path supplied by the UI.
    const row = readable.find((r) => r.name === input.name)
    return row ? { local: row.original ? text(row.original) : null, builtin: text(row.bytes) } : null
  }
  function replace(changes: Change[]): SyncResult {
    const written: Change[] = []
    try {
      for (const row of changes) {
        const current = plainFile(paths.home, row.file)
        if (current === null ? row.original !== null : !row.original?.equals(current)) throw Error('changed')
        mkdirSync(dirname(row.file), { recursive: true })
        write(row.file, row.bytes)
        written.push(row)
      }
      if (!changes.every((r) => plainFile(paths.home, r.file)?.equals(r.bytes))) throw Error('unverified')
      return 'updated'
    } catch {
      let restored = true
      for (const r of written.reverse()) {
        try {
          // A subsequent external edit belongs to its author.
          if (!plainFile(paths.home, r.file)?.equals(r.bytes)) {
            restored = false
            continue
          }
          if (r.original === null) unlinkSync(r.file)
          else writeFileAtomic(r.file, r.original)
        } catch {
          restored = false
        }
      }
      return restored ? 'rolledBack' : 'verify'
    }
  }
  async function install(rev: string, single?: string): Promise<SyncResult> {
    const base = await baseline()
    const run = (): SyncResult => {
      const { plan, changes, readable } = prepare(base, false)
      if (stopped() || plan.rev !== rev) return 'conflict'
      if (single !== undefined) {
        const row = readable.find((r) => r.name === single)
        if (!row?.original) return 'blocked'
        if (
          single.startsWith('scripts/') &&
          plan.files.some((f) => f.name !== single && f.name.startsWith('scripts/'))
        )
          return 'blocked'
        return replace([row])
      }
      if (plan.blocked || !changes.length) return 'blocked'
      return replace(changes)
    }
    // Keep the assignment check and synchronous replacements in one write
    // transaction so a dispatch cannot acquire a job between them.
    const result = existsSync(paths.db)
      ? withDb(paths.db, (db) => (inUse(db, paths.cache) ? 'busy' : run()), 'write')
      : run()
    if (result === 'updated') {
      try {
        await recordInstall()
      } catch {
        return 'unrecorded'
      }
    }
    return result
  }
  // The worker serializes queue changes and commits. Never interpret a plugin
  // reload or a newer bundle as approval for a different set of bytes.
  type Request = PendingSync & { rev: string }
  let pending: Request | undefined
  function status(): PendingSync | undefined {
    return pending && { id: pending.id, state: pending.state }
  }
  async function save(next?: Request) {
    if (next) await storage.set(pendingKey, next)
    else await storage.delete(pendingKey)
    pending = next
  }
  async function restore() {
    const saved = await storage.get(pendingKey)
    if (
      saved &&
      typeof saved.id === 'string' &&
      /^[a-f0-9]{64}$/.test(saved.rev) &&
      (saved.state === 'waiting' || saved.state === 'review')
    )
      pending = saved
  }
  async function cancel(id: string) {
    if (!pending || pending.id !== id) return false
    await save()
    return true
  }
  async function resetFile(input: SchedulerSelection & { confirmed: boolean }): Promise<SyncResult> {
    if (stopped() || pending || input?.confirmed !== true || typeof input.name !== 'string' || !input.rev)
      return 'conflict'
    return install(input.rev, input.name)
  }
  async function apply(input: SyncInput): Promise<SyncResult> {
    if (stopped() || pending || input?.confirmed !== true || !input.rev) return 'conflict'
    if (input.defer === true) {
      const plan = await preview()
      if (plan.rev !== input.rev) return 'conflict'
      if (plan.blocked || !plan.files.some((f) => f.action === 'update' || f.action === 'add'))
        return 'blocked'
      if (plan.busy) {
        await save({ id: uid(), rev: plan.rev, state: 'waiting' })
        return 'queued'
      }
    }
    return install(input.rev)
  }
  async function resume() {
    if (stopped() || pending?.state !== 'waiting') return false
    const request = pending
    const present = existsSync(paths.db)
    if (present && occupied()) return false
    // Consume before writing. If Orca exits during the update, require review
    // instead of treating an uncertain outcome as another authorized attempt.
    await save({ ...request, state: 'review' })
    if (!present || stopped()) return true
    const result = await install(request.rev)
    if (result === 'busy') {
      await save(request)
      return false
    }
    if (result === 'updated') await save()
    return true
  }
  return {
    preview,
    reviewEntry,
    inspect,
    resetFile,
    apply,
    recordInstall,
    status,
    restore,
    cancel,
    resume,
    occupied,
  }
}
