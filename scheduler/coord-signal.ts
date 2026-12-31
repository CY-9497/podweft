import { isDeepStrictEqual } from 'node:util'
import type { Destination } from '../engine/model'
import { address } from '../engine/native-address'
import { LEAD } from '../engine/labels'
import { HOME, cli, identity, mail as deliver, type Executable } from './coord-host'
import { type Connection, transaction } from './runtime'
import { ValueError } from './collections'

export function signal(
  exe: Executable,
  target: Destination,
  ready: (db: Connection) => readonly Destination[],
) {
  const { coordinatorChat: chat, item, version, job, step } = target
  const [me, live] = identity(exe)
  if (!chat || chat === me.id) throw new ValueError('目标聊天不在线，先核实原事项')
  const db = transaction(HOME)
  let entry: import('../engine/role-binding').Binding | undefined
  try {
    entry = address(db, item).teamScope?.bots[LEAD]
    if (!ready(db).some((dest) => isDeepStrictEqual(dest, target))) return false
  } finally {
    db.finish(false)
  }
  if (entry && entry.id !== me.entry?.id) {
    const listing = cli(exe, 'bot', 'chats', '--bot', entry.id)
    if (
      listing.bot !== entry.name ||
      !listing.chats?.some(
        (c: { id: string; home?: boolean; closed?: boolean }) => c.id === chat && !c.closed && !c.home,
      )
    )
      throw new ValueError('目标入口已变化')
  } else if (!live.has(chat)) throw new ValueError('目标聊天不在线，先核实原事项')
  const mail = (ex: Executable, id: string, subject: string, body: string) =>
    deliver(ex, id, subject, body, 'handoff', entry?.id ?? me.entry?.id)
  const subject = '#' + item + ' '
  const prefix = '[RD-READY] #' + item + ' v' + version + ' '
  if (step === 'workspace') {
    mail(
      exe,
      chat,
      subject + '主工作区可重查',
      prefix + '核实 workspaceWait 后按原 mode 重试 workspace，成功后继续，不另开树。',
    )
  } else if (step === 'integrate') {
    mail(
      exe,
      chat,
      subject + '集成可重查',
      prefix + '核对本单集成队列，仍符合条件才执行 integrate 和回归。无需回复通知者。',
    )
  } else {
    mail(
      exe,
      chat,
      subject + '等待资源可重查',
      prefix +
        '的 ' +
        job +
        ' 可重查。仅按本会话原单 show 和 coord.cjs mine 核实等待项，按原资源重新 reserve，成功才派工。已在途、已结、暂停或版本变化则忽略。这是资源通知，不建单、不反馈给通知者。',
    )
  }
  return true
}
