import { hasReference } from '../host/cli-contract'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Path, joinPath, UUID, orca, temporaryDirectory } from './runtime'
import { ensure, Exit, ValueError, CliError } from './collections'
import { names, val } from './fields'
import { botName, matchesBinding, type TeamScope } from '../engine/role-binding'
import { SPECIALISTS } from './roles'

export const HOME = joinPath(Path.home(), '.orca-rd')
export const MANAGER = '研发总负责人'
export const cli = orca
export type Executable = string | null
export interface Chat {
  id: string
  home: boolean
  title?: string
  self?: boolean
  closed?: boolean
}
export interface Card {
  number: number
  version: number
  title: string
  status: string
  chat?: { id: string }
  owner?: { botId: string }
  updatedAt?: number
  doneMeans?: string
}

function chats(exe: Executable, role: string) {
  const listing: { bot?: string; chats?: Chat[] } = cli(exe, 'bot', 'chats', '--bot', role)
  if (!Array.isArray(listing.chats)) throw new ValueError('未能核实岗位聊天')
  return { bot: listing.bot, chats: listing.chats }
}

export function identity(exe: Executable): [Chat, Set<string>] {
  const active = chats(exe, MANAGER).chats.filter((c) => !c.closed)
  const me = active.filter((c) => c.self)
  ensure(me.length === 1, '需从本机研发总负责人自己的聊天使用，不能代入其他会话', 'wrong_chat')
  return [me[0], new Set(active.map((c) => c.id))]
}

export function verify_chat(exe: Executable, role: string, chat: string, item: number | null = null) {
  const listing = chats(exe, role)
  const matches = listing.chats.filter((c) => c.id === chat && !c.home && !c.closed)
  ensure(listing.bot === role && matches.length === 1, '未核实该岗位的独立在用聊天，保留原派工，禁止重复发送')
  if (item !== null) {
    const label = (matches[0].title || '').replace(new RegExp('^' + MANAGER + '\\s*[:：]\\s*'), '')
    const tag = /^(?:执行\s*)?#(\d+)\b/.exec(label)
    ensure(tag && Number(tag[1]) === item, '首次派工须核实本单编号与岗位聊天标题，核对原消息，勿重发')
  }
  return null
}

interface Dispatch {
  teamScope?: TeamScope
  item: number
  jobs: Record<string, { role: string; target?: string; ref?: string }>
  handoffs?: Record<string, { chat?: string }>
  chats?: Record<string, string>
}
interface DispatchEvent {
  op: string
  role?: string
  chat?: string
  job?: string
  ref?: string
}

// Host calls belong outside the database write transaction.
export function preflight(exe: Executable, t: Dispatch, ev: DispatchEvent): [string, string] | null {
  if (ev.op === 'reserve') {
    const role = val(ev, 'role')
    if (role === 'Worker') return null
    ensure(SPECIALISTS.has(role), '仅向团队在用岗位派工，评审和裁决由本单负责人负责')
    const { bots }: { bots?: { id?: string; name: string; paused?: boolean }[] } = cli(exe, 'bot', 'list')
    const name = botName(t, role)
    ensure(
      name !== MANAGER && matchesBinding(bots ?? [], name, t.teamScope?.bots[role]?.id),
      '请先核实本机唯一可用的岗位 Bot 及已发布绑定',
    )
    const target = ev.chat || t.handoffs?.[role]?.chat || t.chats?.[role]
    if (target && target !== 'new') verify_chat(exe, name, UUID(target.replace(/^orca_session_id:/, '')))
  } else if (ev.op === 'attach') {
    const key = val(ev, 'job')
    const job = t.jobs[key]
    ensure(Object.hasOwn(t.jobs, key) && job && !job.ref, '请先核实派工预留和已登记的回执')
    if (Object.hasOwn(job, 'target')) {
      ensure(/^msg_[\p{L}\p{N}_-]+$/u.test(val(ev, 'ref')), '需要原始 Bot 派工消息 ID')
      const chat = UUID(val(ev, 'chat').replace(/^orca_session_id:/, ''))
      verify_chat(exe, botName(t, job.role), chat, job.target === 'new' ? t.item : null)
      return [botName(t, job.role), chat]
    }
  }
  return null
}
export function open_tab(exe: Executable, role: string, chat: string) {
  try {
    cli(exe, 'bot', 'chats', 'open', chat, '--bot', role)
    return { role, chat, opened: true }
  } catch (error) {
    if (error instanceof Exit) throw error
    return {
      role,
      chat,
      opened: false,
      notice: '派工已登记，标签显示待核实。仅用 bot chats open 恢复显示，禁止重发任务',
    }
  }
}

interface CardPage {
  botName?: string
  botId?: string
  items?: Card[]
  nextCursor?: string
  cursor?: string
}
export function manager_item(
  exe: Executable,
  t: { item: number; coordinatorChat?: string },
  include_closed = false,
): Card {
  const chat = t.coordinatorChat
  if (!chat) throw new ValueError('原生主卡聊天或负责人不符')
  const args = ['bot', 'item', 'list', '--bot', MANAGER, '--chat', chat, '--limit', '100']
  if (include_closed) args.push('--all')
  const seen = new Set<string>()
  let owner: string | undefined, cursor: string | undefined
  while (true) {
    const page: CardPage = cli(exe, ...args, ...(cursor ? ['--cursor', cursor] : []))
    ensure(
      page.botName === MANAGER && page.botId && (!owner || page.botId === owner),
      '未能核实原生主卡负责人',
    )
    owner = page.botId
    const matches = page.items?.filter((c) => c.number === t.item) ?? []
    if (matches.length) {
      const [card] = matches
      ensure(
        matches.length === 1 && card.owner?.botId === owner && card.chat?.id === chat,
        '原生主卡聊天或负责人不符',
      )
      return card
    }
    cursor = page.nextCursor || page.cursor
    if (!cursor || seen.has(cursor))
      throw new ValueError('未找到协调聊天的在途主卡或游标重复，交由原协调者核实')
    seen.add(cursor)
  }
}

export function mail(
  exe: Executable,
  chat: string,
  title: string,
  body: string,
  kind = 'handoff',
): { messageId: string } {
  const folder = temporaryDirectory('rd-message-')
  try {
    const file = join(folder.value, 'body.txt')
    writeFileSync(file, body, { mode: 0o600 })
    const receipt = cli(
      exe,
      'orchestration',
      'send',
      '--type',
      kind,
      '--to',
      'bot:' + MANAGER,
      '--chat',
      chat,
      '--subject',
      title,
      '--body-file',
      file,
    )
    // A successful process exit alone does not acknowledge a message. Keep
    // the pre-committed verify claim so recovery cannot resend the task.
    const id: unknown = receipt?.messageId
    if (!hasReference(id)) throw new CliError({ message: '消息回执缺少有效编号。' }, 'orca_unconfirmed')
    return { ...receipt, messageId: id }
  } finally {
    folder.finish()
  }
}

// Orca requires a field/status change for item set. A progress-only comment
// has no --expected-version flag, so the caller rechecks the card first.
function comment(exe: Executable, item: number, message: string) {
  const receipt = cli(exe, 'bot', 'item', 'comment', item, '--text', message)
  if (
    !receipt ||
    !Object.keys(receipt).length ||
    receipt.ok === false ||
    (receipt.item?.number !== undefined && receipt.item.number !== item)
  )
    throw new CliError({ message: '进度评论回执待核实。' }, 'orca_unconfirmed')
}

interface BatchUpdate {
  item: number
  placement?: string
  batch: { passed: number; criteria: string[]; nextBatch: string[] }
}
export function update_batch(
  exe: Executable,
  card: Pick<Card, 'version' | 'doneMeans'>,
  out: BatchUpdate,
  ev: { op: string; note?: string; criteria?: string[] },
) {
  const { batch } = out,
    opts: string[] = []
  let msg: string
  if (ev.op === 'append') {
    const label = out.placement === 'current' ? '并入本批' : '排入下一批'
    const changed = names(ev, 'criteria').join('、')
    msg = label + ' · ' + changed + '。' + ev.note
    ensure(Object.hasOwn(card, 'doneMeans'), '原生验收条件未读全，请核对原卡')
    opts.push('--done-means', (card.doneMeans || '').trimEnd() + '\n新增验收项 · ' + changed)
  } else {
    msg = '上一批已通过，开始第 ' + (batch.passed + 1) + ' 批。'
  }
  msg += '\n本批 · ' + batch.criteria.join('、')
  if (batch.nextBatch.length) msg += '\n下一批 · ' + batch.nextBatch.join('、')
  if (ev.op === 'append')
    cli(exe, 'bot', 'item', 'set', out.item, '--expected-version', card.version, ...opts, '--comment', msg)
  else comment(exe, out.item, msg)
  return '已更新原卡'
}

export function update_phase(
  exe: Executable,
  out: { item: number; phase: { criteria: string[]; next: string; passed?: string[] } },
) {
  const compact = (list: string[]) => list.join('、').slice(0, 100)
  const msg =
    (out.phase.passed?.length ? compact(out.phase.passed) : '上一阶段') +
    ' 验收通过。当前阶段 · ' +
    compact(out.phase.criteria)
  comment(exe, out.item, msg)
  return '已更新阶段进度'
}
