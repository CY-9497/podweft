import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
export function seedPanel(paths) {
  const db = new DatabaseSync(paths.db)
  const id = randomUUID(),
    startAt = Date.now() - 7 * 86400000,
    at = (i) => new Date(startAt + i).toISOString()
  try {
    db.exec('begin immediate')
    for (let item = 1; item <= 45; item++) {
      const stage = item % 3 === 0 ? 'canceled' : item % 2 === 0 ? 'done' : 'build'
      db.prepare('INSERT INTO tickets VALUES(?,?)').run(
        item,
        JSON.stringify({
          item,
          version: 1,
          stage,
          coordinatorChat: randomUUID(),
          title: '测试任务 ' + item,
          updated: at(2000 - item),
          created: at(1),
          project: 'Example',
          jobs: {},
          ...(item === 1 ? { lastStep: { role: '测试工程师', completed: true } } : {}),
        }),
      )
    }
    for (let i = 0; i < 12; i++) {
      const rows = [
        { op: 'reserve', role: '测试工程师', note: 'Check ' + i },
        { op: 'attach', chat: id, ref: 'run' + i },
        { op: 'release', ref: 'run' + i, confirmed: true, completed: true, note: 'Done ' + i },
      ]
      let n = 0
      for (const e of rows)
        db.prepare('INSERT INTO events VALUES(?,1,?,?)').run(
          randomUUID(),
          at(Math.floor(i / 6) * 5 * 86400000 + (i % 6) * 600000 + [0, 1000, 60000 * (1 + (i % 6))][n++]),
          JSON.stringify({ ...e, job: 'qa' }),
        )
    }
    db.exec('commit')
  } finally {
    db.close()
  }
}
