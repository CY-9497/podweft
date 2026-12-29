import { statSync } from 'node:fs'
import { withDb, type Store } from './store'

export type DbProbe = {
  status: 'ready' | 'limited' | 'incompatible' | 'missing' | 'unavailable'
  userVersion?: number
  issues: string[]
}

export function checkDatabase(file: string, kind: 'state' | 'items', read?: (db: Store) => void): DbProbe {
  try {
    if (!statSync(file, { throwIfNoEntry: false })) return { status: 'missing', issues: [] }
    return withDb(file, (db) => {
      const probe = probeSchema(db, kind)
      // Older layouts may still support all historical reads, including
      // the initial handoff receipt. This callback always uses a read-only DB.
      if (probe.status === 'ready' || probe.status === 'limited') read?.(db)
      return probe
    })
  } catch {
    return { status: 'unavailable', issues: [] }
  }
}

// user_version is informational. Probe only the fields used by each feature,
// including the positional INSERTs and unique claims in the coordinator.
type Table = {
  name: string
  columns: string[]
  // A missing table or field in this group disables writes/reconciliation
  // while preserving the historical board or native status mirror.
  optional?: boolean
  optionalColumns?: string[]
}
const state: Table[] = [
  { name: 'tickets', columns: ['id', 'data'] },
  { name: 'events', columns: ['token', 'item', 'ts', 'data'], optionalColumns: ['token'] },
  { name: 'native', columns: ['id', 'data', 'version'], optional: true, optionalColumns: ['version'] },
  { name: 'config', columns: ['name', 'data'], optional: true },
]
const items: Table[] = [
  {
    name: 'items',
    columns: ['owner_bot_id', 'number', 'status', 'version', 'updated_at', 'uid', 'title', 'chat_id'],
    optionalColumns: ['uid', 'title', 'chat_id'],
  },
  { name: 'item_events', columns: ['id', 'item_uid', 'kind', 'created_at', 'actor', 'data'], optional: true },
]

export function probeSchema(db: Store, kind: 'state' | 'items'): DbProbe {
  const userVersion = Number(db.one('PRAGMA user_version')!.user_version)
  const required: string[] = []
  const limited: string[] = []
  const ledger = kind === 'state'
  for (const { name, columns, optional, optionalColumns } of ledger ? state : items) {
    const info = db.one("SELECT type,wr FROM pragma_table_list(?) WHERE schema='main'", name)
    if (!info || info.type !== 'table') {
      if (optional && !info) limited.push(name)
      else required.push(name)
      continue
    }
    const actual = db.all(
      'SELECT lower(name) name,pk,upper(type) type FROM pragma_table_info(?) ORDER BY cid',
      name,
    )
    const names = actual.map((c) => c.name)
    const missing = columns.filter((field) => !names.includes(field))
    for (const field of missing) {
      const issues = optionalColumns?.includes(field) || name === 'item_events' ? limited : required
      issues.push(name + '.' + field)
    }
    if (name === 'events' && info.wr) required.push('events.rowid')
    if (!ledger || missing.length) continue
    if (columns.length !== names.length || columns.some((field, i) => field !== names[i]))
      limited.push(name + '.layout')
    const keys = actual.filter((c) => c.pk)
    if (keys.length !== 1 || keys[0].name !== columns[0]) limited.push(name + '.primaryKey')
    // INTEGER PRIMARY KEY aliases rowid and cannot accept event or config text keys.
    else if ((name === 'events' || name === 'config') && keys[0].type === 'INTEGER')
      limited.push(name + '.' + columns[0] + '.type')
  }
  return {
    status: required.length ? 'incompatible' : limited.length ? 'limited' : 'ready',
    userVersion,
    issues: [...required, ...limited],
  }
}
