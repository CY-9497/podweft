import { decodeLedger } from '../engine/codec'
import { Store } from '../engine/store'
import type { ActionTask } from './actions-types'
import { Connection, Path, joinPath, type FilePath } from './runtime'
import { ValueError } from './collections'

export const homePath = () => joinPath(Path.home(), '.orca-rd')
export function readLedger<T>(home: FilePath, read: (db: Connection) => T): T {
  const db = new Connection(joinPath(home, 'state.sqlite'), { readOnly: true })
  try {
    return read(db)
  } finally {
    db.finish(false)
  }
}

export function load(home: FilePath, item: number): ActionTask {
  return readLedger(home, (db) => {
    const row = new Store(db.db).one('SELECT data FROM tickets WHERE id=?', item)
    if (!row) throw new ValueError('未登记事项，请先核对本单卡号')
    return decodeLedger<ActionTask>(row.data)
  })
}
