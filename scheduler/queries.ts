import { CLOSED, unmet } from '../engine/queue-policy'
import { Store } from '../engine/store'
import { decodeLedger } from '../engine/codec'
import { waits } from './next-step'
import type { Command, LedgerTask } from './commands'
import { Connection, Path, joinPath, ensure, int, sys, at, json } from './runtime'
import { val } from './fields'
import * as evolution from './evolution'
import * as projects from './projects'
import * as environments from './environments'
import * as efficiency from './efficiency'

export function rows(db: Connection): LedgerTask[] {
  const data = new Store(db.db).all('SELECT data FROM tickets').map((r) => decodeLedger<LedgerTask>(r.data))
  const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
  return data.sort(
    (a, b) => compare(a.priority, b.priority) || compare(a.created, b.created) || a.item - b.item,
  )
}
export function statistics(data: readonly LedgerTask[], item: number | null, time: string) {
  const all = new Map(data.map((t) => [t.item, t]))
  return data
    .filter((t) => item == null || t.item === item)
    .map((t) => {
      const stop = CLOSED.has(t.stage) ? t.updated : time
      const elapsed = (Date.parse(stop) - Date.parse(t.created)) / 1000
      ensure(Number.isFinite(elapsed), '日期格式不正确')
      return {
        item: t.item,
        projectId: t.projectId ?? null,
        stage: t.stage,
        attempts: t.attemptCount ?? 0,
        rounds: t.rounds,
        waiting: Object.keys(waits(t)),
        waitingFor: unmet(t, all),
        elapsedSeconds: Math.trunc(elapsed),
      }
    })
}

// These queries share one read-only connection. They cannot create a ledger
// or accidentally leave a write transaction open while the host is called.
export function lookup(
  opt: Command,
  home: ReturnType<typeof Path>,
  context: (db: Connection, ref: string) => unknown,
) {
  const db = new Connection(joinPath(home, 'state.sqlite').as_uri() + '?mode=ro', { uri: true })
  try {
    if (opt.action === 'context') {
      db.execute('BEGIN')
      return context(db, val({ ref: opt.arg }, 'ref'))
    }
    if (opt.action === 'efficiency') {
      ensure(!opt.sandbox, '真实用量诊断不读模拟会话')
      const t = projects.tickets(db)[int(opt.arg)]
      ensure(t, '找不到该事项')
      return efficiency.report(db, t)
    }
    if (opt.action === 'deliveries') return evolution.versions(db, int(opt.arg))
    const input = json.loads(sys.stdin.read())
    if (opt.action === 'related')
      return evolution.candidates(db, projects.match(db, at(input, 'projectId')), input)
    return environments.lookup(db, input)
  } finally {
    db.finish(false)
  }
}
export function reference(db: Connection, ref: string, missing: string): [LedgerTask, string] {
  const hits = new Store(db.db).all(
    "SELECT t.data as ticket,j.key as job FROM tickets AS t,json_each(t.data,'$.jobs') AS j WHERE json_extract(j.value,'$.ref')=? LIMIT 2",
    ref,
  )
  ensure(hits.length === 1, missing)
  return [decodeLedger<LedgerTask>(hits[0].ticket), hits[0].job]
}
