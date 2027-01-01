import { itemStatus } from '../host/item-status'
import { allocateItem, legacyOwner } from '../engine/native-address'
import { publishedTeams } from '../engine/team-scope'
import { LEAD } from '../engine/labels'
import { at, ensure, int, ValueError, isKind } from './collections'
import { joinPath, Path, entryFile, type Connection, type FilePath } from './runtime'
import { iso, writeFileAtomic } from '../engine/store'
import { decodeLedger } from '../engine/codec'
import { val } from './fields'
import { dump } from './task-helpers'
import { card } from './task-card'
import type { LedgerTask } from './commands'

export const ROOT = Path(entryFile).resolve().parent.parent
const stages: Record<string, string> = {
  planned: 'queued',
  'in-progress': 'build',
  'needs-you': 'decision',
  waiting: 'blocked',
  done: 'done',
  canceled: 'canceled',
}
interface Mirror {
  item: number
  title: string
  status: string
  updated: string
}
export function native_view(db: Connection, data: readonly LedgerTask[]) {
  const mirrored = new Map(
    db
      .all('SELECT id,data FROM native ORDER BY id')
      .map((row) => [Number(row.id), decodeLedger<Mirror>(row.data)]),
  )
  for (const t of data) {
    const record = mirrored.get(t.item)
    if (!record) continue
    mirrored.delete(t.item)
    if (record.status !== card(t).status || record.title !== t.title) t.synced = 0
  }
  return [...mirrored.values()].map(({ item, title, status, updated }) => ({
    item,
    title,
    project: '原生事项',
    stage: stages[status] ?? 'decision',
    priority: '',
    status,
    summary: '仅原生记录 · ' + status,
    next: '未关联研发验收记录',
    candidate: '',
    resources: [],
    updated,
    pending: false,
  }))
}
export function import_native(db: Connection, x: unknown) {
  if (!x || typeof x !== 'object' || !('items' in x) || !Array.isArray(x.items))
    throw new ValueError('请传原生事项列表')
  const owner = val(x, 'botId')
  const old = legacyOwner(db)
  const scopes = publishedTeams(db)
  ensure(
    (!old && !scopes.length) ||
      old === owner ||
      scopes.some((s) => s.bots[LEAD]?.id === owner) ||
      db.one("SELECT 1 FROM tickets WHERE json_extract(data,'$.nativeOwner')=? LIMIT 1", owner),
    '负责人不匹配，请核实本机团队',
  )
  db.run("INSERT OR IGNORE INTO config VALUES('bot',?)", owner)
  for (const row of x.items) {
    const n = at(row, 'number')
    ensure(isKind(n, 'int') && n > 0 && at(at(row, 'owner'), 'botId') === owner, '事项归属不匹配')
    const item = allocateItem(db, owner, n)
    const value = {
      item,
      nativeNumber: n,
      nativeOwner: owner,
      title: val(row, 'title', 500),
      status: itemStatus(val(row, 'status')),
      chat: row.chat?.id ?? null,
      updated: iso(Number(at(row, 'updatedAt'))),
    }
    db.run(
      'INSERT INTO native VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,version=excluded.version WHERE excluded.version>=native.version',
      item,
      dump(value),
      int(at(row, 'version')),
    )
  }
  return { read: x.items.length }
}
export function render(
  data: readonly LedgerTask[],
  path: FilePath,
  other: ReturnType<typeof native_view> = [],
) {
  const template = joinPath(ROOT, 'assets/board.html').readText()
  const visible = data.map((t) => ({
    ...card(t),
    stage: t.stage,
    priority: t.priority,
    project: t.project,
    updated: t.updated,
    candidate: t.candidate,
    resources: Object.values(t.jobs).flatMap((j) => j.resources),
    pending: t.rev !== t.synced,
  }))
  const payload = dump([...visible, ...other])
    .replaceAll('<', '\\u003c')
    .replaceAll('>', '\\u003e')
    .replaceAll('&', '\\u0026')
  path.parent.mkdir()
  writeFileAtomic(String(path), Buffer.from(template.replaceAll('__SNAPSHOT__', () => payload)))
  return null
}
