import { readInbox } from '../host/run-inbox'
import { writeFileSync, readFileSync, realpathSync } from 'node:fs'
import { check as checkSkill, valid as bundledSkill, skillId } from '../engine/skill-contract'
import { workflowTask, type Workflow } from '../engine/workflow'
import { customBinding } from '../engine/role-binding'
import { publishedTeams } from '../engine/team-scope'
import { nativeNumber, nativeOwner, type Address, legacyOwner } from '../engine/native-address'
import { withDb } from '../engine/store'
import { LEAD } from '../engine/labels'
import type { Binding } from '../engine/role-binding'
import { hasReference } from '../host/cli-contract'

import { join } from 'node:path'
import { Path, joinPath, UUID, orca, temporaryDirectory } from './runtime'
import { ensure, Exit, ValueError, CliError } from './collections'
import { names, val } from './fields'
import { botName, matchesBinding, type TeamScope } from '../engine/role-binding'
import { SPECIALISTS } from './roles'

export const HOME = joinPath(Path.home(), '.orca-rd')
export const MANAGER = LEAD
export const cli = orca
export type Executable = string | null
export interface Chat {
  entry?: Binding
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

function entries() {
  const file = joinPath(joinPath(Path.home(), '.orca-rd'), 'state.sqlite')
  if (!file.isFile()) return []
  return withDb(String(file), (db) => {
    if (!db.has('config')) return []
    const byId = new Map<string, Binding>()
    const legacy = legacyOwner(db)
    if (legacy) byId.set(legacy, { name: MANAGER, id: legacy })
    // Retain original leads for unfinished work without loading each task's evidence into memory.
    if (db.has('tickets'))
      for (const row of db.all(
        "SELECT DISTINCT json_extract(data,?) AS lead FROM tickets WHERE json_extract(data,'$.stage') NOT IN ('done','canceled') AND json_extract(data,'$.teamScope') IS NOT NULL",
        '$.teamScope.bots.' + LEAD,
      )) {
        if (!row.lead) continue
        const entry: Binding = JSON.parse(row.lead)
        byId.set(entry.id, entry)
      }
    for (const scope of publishedTeams(db)) {
      const entry = scope.bots[LEAD]
      if (entry) byId.set(entry.id, entry)
    }
    return [...byId.values()]
  })
}
export function identity(exe: Executable, expected?: Binding): [Chat, Set<string>] {
  const choices = expected ? [expected] : entries()
  // A ticket already knows its lead. Ask for that exact ID. For new work, the
  // current Bot's chat list resolves the calling identity across multiple leads.
  const multiple = choices.length > 1
  const listing = multiple ? cli(exe, 'bot', 'chats') : chats(exe, expected?.id ?? choices[0]?.id ?? MANAGER)
  if (!Array.isArray(listing.chats)) throw new ValueError('未能核实岗位聊天')
  let entry = choices[0]
  if (multiple) {
    const bots = cli(exe, 'bot', 'list').bots ?? []
    const matches = choices.filter((b) => b.name === listing.bot && matchesBinding(bots, b.name, b.id))
    ensure(matches.length === 1, '请从已发布团队的入口 Bot 聊天受理', 'wrong_chat')
    entry = matches[0]
  } else if (entry && (expected || listing.bot || entry.name !== MANAGER)) {
    ensure(listing.bot === entry.name, '入口 Bot 已变化，核对并重新发布岗位绑定', 'wrong_chat')
    if (!expected)
      ensure(
        matchesBinding(cli(exe, 'bot', 'list').bots ?? [], entry.name, entry.id),
        '入口 Bot 已变化，核对并重新发布岗位绑定',
      )
  }
  const active: Chat[] = listing.chats.filter((c: Chat) => !c.closed)
  const me = active.filter((c) => c.self)
  ensure(me.length === 1, '需从本机团队入口 Bot 自己的聊天使用，不能代入其他会话', 'wrong_chat')
  return [entry ? { ...me[0], entry } : me[0], new Set(active.map((c) => c.id))]
}

export function bareSubject(title: string, manager: string) {
  return title.startsWith(manager) ? title.slice(manager.length).replace(/^\s*[:：]\s*/, '') : title
}
// A renamed chat is recoverable only when the actual host question proves
// this assignment, originating lead and target. The caller also checks the roster.
export function questionChat(
  exe: Executable,
  t: { item: number; run?: string; coordinatorChat?: string },
  ref: string,
  subject?: string,
) {
  if (!t.run || !t.coordinatorChat) return
  const messages = readInbox(
    (...args) => cli(exe, ...args),
    t.run,
    (rows) => rows.some((m) => m.id === ref),
  )
  const hits = messages.filter((m) => m.id === ref)
  if (hits.length !== 1) return
  const m = hits[0]
  if (
    m.run_id !== t.run ||
    m.type !== 'question' ||
    m.from_handle !== 'orca_session_id:' + t.coordinatorChat ||
    !m.to_handle?.startsWith('orca_session_id:') ||
    !m.subject?.startsWith('#' + t.item + ' · ') ||
    (subject !== undefined && m.subject !== subject)
  )
    return
  return m.to_handle.slice('orca_session_id:'.length)
}
export function verify_chat(
  exe: Executable,
  role: string,
  chat: string,
  item: number | null = null,
  manager: string = MANAGER,
  original?: () => string | undefined,
) {
  const listing = chats(exe, role)
  const matches = listing.chats.filter((c) => c.id === chat && !c.home && !c.closed)
  ensure(listing.bot === role && matches.length === 1, '未核实该岗位的独立在用聊天，保留原派工，禁止重复发送')
  if (item !== null) {
    const label = bareSubject(matches[0].title || '', manager)
    const tag = /^(?:执行\s*)?#(\d+)\b/.exec(label)
    ensure(
      tag ? Number(tag[1]) === item : original?.() === chat,
      '首次派工须核实本单编号与岗位聊天标题，核对原消息，勿重发',
    )
  }
  return null
}

interface Dispatch {
  run?: string
  coordinatorChat?: string
  workflow?: Workflow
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
    ensure(
      SPECIALISTS.has(role) || customBinding(t, role),
      '仅向团队在用岗位派工，评审和裁决由本单负责人负责',
    )
    const { bots }: { bots?: { id?: string; name: string; paused?: boolean }[] } = cli(exe, 'bot', 'list')
    const name = botName(t, role)
    ensure(
      name !== botName(t, LEAD) && matchesBinding(bots ?? [], name, t.teamScope?.bots[role]?.id),
      '请先核实本机唯一可用的岗位 Bot 及已发布绑定',
    )
    const skill = t.workflow?.business ? workflowTask(t.workflow, role)?.skill : undefined
    if (skill) {
      const team = t.teamScope,
        bot = team?.bots[role]
      if (!team || !bot || !team.capabilities?.[role]?.includes(skill) || !skillId(skill))
        throw new ValueError('请核实当前节点所需的团队能力')
      let mounted = false
      try {
        for (const entry of Path(join(String(Path.home()), '.orca', 'bots')).glob('*/bot.json')) {
          let info
          try {
            info = JSON.parse(entry.readText())
          } catch {
            continue
          }
          if (info.id !== bot.id || info.name !== bot.name) continue
          const path = realpathSync.native(join(String(entry.parent), 'skills', skill, 'SKILL.md'))
          const allowed = bundledSkill(skill)
            ? [join(String(Path.home()), '.agents', 'skills', skill, 'SKILL.md')]
            : []
          if (team.teamId) allowed.push(join(String(HOME), 'teams', team.teamId, 'skills', skill, 'SKILL.md'))
          if (allowed.includes(path)) {
            checkSkill(skill, readFileSync(path, 'utf8'), true)
            mounted = true
          }
          break
        }
      } catch {
        /* The lead can inspect and repair mounts in the team matrix. */
      }
      ensure(mounted, '未核实本节点所需的 Skill 挂载，请在能力中心应用后重试 · ' + skill)
    }
    const target = ev.chat || t.handoffs?.[role]?.chat || t.chats?.[role]
    if (target && target !== 'new') verify_chat(exe, name, UUID(target.replace(/^orca_session_id:/, '')))
  } else if (ev.op === 'attach') {
    const key = val(ev, 'job')
    const job = t.jobs[key]
    ensure(Object.hasOwn(t.jobs, key) && job && !job.ref, '请先核实派工预留和已登记的回执')
    if (Object.hasOwn(job, 'target')) {
      ensure(/^msg_[\p{L}\p{N}_-]+$/u.test(val(ev, 'ref')), '需要原始 Bot 派工消息 ID')
      const chat = UUID(val(ev, 'chat').replace(/^orca_session_id:/, ''))
      verify_chat(
        exe,
        botName(t, job.role),
        chat,
        job.target === 'new' ? t.item : null,
        botName(t, LEAD),
        () => questionChat(exe, t, val(ev, 'ref')),
      )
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
  t: Address & { coordinatorChat?: string },
  include_closed = false,
): Card {
  const chat = t.coordinatorChat
  if (!chat) throw new ValueError('原生主卡聊天或负责人不符')
  const manager = botName(t, LEAD)
  const args = ['bot', 'item', 'list', '--bot', manager, '--chat', chat, '--limit', '100']
  if (include_closed) args.push('--all')
  const seen = new Set<string>()
  let owner: string | undefined, cursor: string | undefined
  while (true) {
    const page: CardPage = cli(exe, ...args, ...(cursor ? ['--cursor', cursor] : []))
    ensure(
      page.botName === manager &&
        page.botId &&
        (!nativeOwner(t) || nativeOwner(t) === page.botId) &&
        (!owner || page.botId === owner),
      '未能核实原生主卡负责人',
    )
    owner = page.botId
    const matches = page.items?.filter((c) => c.number === nativeNumber(t)) ?? []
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
  manager: string = MANAGER,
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
      'bot:' + manager,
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
