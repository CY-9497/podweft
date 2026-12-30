import { join } from 'node:path'
import { withDb, type Store } from '../engine/store'
export const cardPath = (cache: string) => join(cache, 'bot-items.sqlite')
export function nativeStates(cache: string, owner: string) {
  return withDb(cardPath(cache), (db) => {
    const closed = db.columns('items').has('closed_at') ? 'closed_at' : 'NULL'
    return new Map(
      db
        .all(
          'SELECT number,status,version,' + closed + ' ended,updated_at FROM items WHERE owner_bot_id=?',
          owner,
        )
        .map((r) => [r.number, r]),
    )
  })
}
export function liveItem(db: Store, owner: string, item: number) {
  return db.one('SELECT status,version FROM items WHERE owner_bot_id=? AND number=?', owner, item)
}
export function statusEvents(db: Store, owner: string, item: number) {
  return db.all(
    'SELECT i.status,i.version,i.updated_at updatedAt,i.title,i.chat_id chat,e.id event,e.created_at at, ' +
      "json_extract(e.actor,'$.kind') actor,json_extract(e.data,'$.to') target " +
      'FROM items i JOIN item_events e ON e.id=(' +
      "SELECT max(id) FROM item_events WHERE item_uid=i.uid AND kind='status') " +
      'WHERE i.owner_bot_id=? AND i.number=?',
    owner,
    item,
  )
}
