import * as R from './runtime'
import { val } from './fields'
import { dump } from './task-helpers'
import { card } from './task-card'
import { ensure } from './collections'
export const ROOT = R.Path(R.entryFile).resolve().parents[1]
export function native_view(db: any, data: any): any {
  let display: any, mirrored: any, r: any, record: any, stage: any, status: any, t: any
  mirrored = R.record(
    (function* (): Generator<any> {
      for (const [n, v] of R.items(db.execute('SELECT id,data FROM native'))) {
        yield [n, R.json.loads(v)]
      }
    })(),
  )
  for (t of R.items(data)) {
    record = R.pop(mirrored, R.at(t, 'item'), null)
    if (
      R.nonempty(record) &&
      (!R.equal(R.at(record, 'status'), R.at(card(t), 'status')) ||
        !R.equal(R.at(record, 'title'), R.at(t, 'title')))
    ) {
      t['synced'] = 0
    }
  }
  display = []
  for (r of R.items(R.values(mirrored))) {
    status = R.at(r, 'status')
    stage = R.get(
      {
        planned: 'queued',
        'in-progress': 'build',
        'needs-you': 'decision',
        waiting: 'blocked',
        done: 'done',
        canceled: 'canceled',
      },
      status,
      'decision',
    )
    display.push({
      item: R.at(r, 'item'),
      title: R.at(r, 'title'),
      project: '原生事项',
      stage: stage,
      priority: '',
      status: status,
      summary: '仅原生记录 · ' + status,
      next: '未关联研发验收记录',
      candidate: '',
      resources: [],
      updated: R.at(r, 'updated'),
      pending: false,
    })
  }
  return display
}

export function import_native(db: R.Connection, x: unknown): any {
  let n: any, old: any, owner: any, r: any, value: any
  ensure(R.isKind(x, 'dict') && R.isKind(R.get(x, 'items'), 'list'), '请传原生事项列表')
  owner = val(Object(x), 'botId')
  old = db.execute("SELECT data FROM config WHERE name='bot'").fetchone()
  ensure(!R.nonempty(old) || R.equal(R.at(old, 0), owner), '负责人不匹配，请核实本机团队')
  db.execute("INSERT OR IGNORE INTO config VALUES('bot',?)", [owner])
  for (r of R.items(R.at(x, 'items'))) {
    n = R.at(r, 'number')
    ensure(R.isKind(n, 'int') && n > 0 && R.equal(R.at(R.at(r, 'owner'), 'botId'), owner), '事项归属不匹配')
    value = {
      item: n,
      title: val(r, 'title', 500),
      status: R.replace(val(r, 'status'), '_', '-'),
      chat: R.get(
        R.first(
          () => R.get(r, 'chat'),
          () => ({}),
        ),
        'id',
      ),
      updated: R.dt.datetime
        .fromtimestamp(Number(R.at(r, 'updatedAt')) / 1000, R.dt.timezone.utc)
        .isoformat(),
    }
    db.execute(
      'INSERT INTO native VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,version=excluded.version WHERE excluded.version>=native.version',
      [n, dump(value), R.int(R.at(r, 'version'))],
    )
  }
  return { read: R.len(R.at(x, 'items')) }
}

export function render(data: any, path: any, other: any = []): any {
  let content: any, f: any, payload: any, _public: any, template: any
  template = R.joinPath(R.joinPath(ROOT, 'assets'), 'board.html').read_text({ encoding: 'utf-8' })
  _public = Array.from(
    (function* (): Generator<any> {
      for (const t of R.items(data)) {
        yield {
          ...card(t),
          stage: R.at(t, 'stage'),
          priority: R.at(t, 'priority'),
          project: R.at(t, 'project'),
          updated: R.at(t, 'updated'),
          candidate: R.at(t, 'candidate'),
          resources: Array.from(
            (function* (): Generator<any> {
              for (const j of R.items(R.values(R.at(t, 'jobs')))) {
                for (const a of R.items(R.at(j, 'resources'))) {
                  yield a
                }
              }
            })(),
          ),
          pending: !R.equal(R.at(t, 'rev'), R.at(t, 'synced')),
        }
      }
    })(),
  )
  payload = R.replace(
    R.replace(R.replace(dump(R.plus(_public, R.list(other))), '<', '\\u003c'), '>', '\\u003e'),
    '&',
    '\\u0026',
  )
  content = R.replace(template, '__SNAPSHOT__', payload)
  path.parent.mkdir({ parents: true, exist_ok: true })
  {
    const _scope = R.scope(
      R.tempfile.NamedTemporaryFile('w', { dir: path.parent, encoding: 'utf-8', delete: false }),
    )
    f = _scope.value
    let _success = true
    try {
      f.write(content)
    } catch (error) {
      _success = false
      throw error
    } finally {
      _scope.finish(_success)
    }
  }
  try {
    R.os.replace(f.name, path)
  } finally {
    R.Path(f.name).unlink({ missing_ok: true })
  }
  return null
}
