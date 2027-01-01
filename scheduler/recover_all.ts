import { nativeOwner, nativeNumber, address } from '../engine/native-address'
import { publishedTeams } from '../engine/team-scope'
import type { Binding } from '../engine/role-binding'
import { isDeepStrictEqual } from 'node:util'
import { writeFileSync, unlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CLOSED, HOLD } from '../engine/queue-policy'
import { uid } from '../engine/store'
import { ensure, Exit, nonempty, ValueError } from './collections'
import { cli, HOME, identity, MANAGER, type Chat, type Executable } from './coord-host'
import { put } from './projects'
import { rows } from './queries'
import {
  PREFIX,
  check_owner,
  classify,
  discover,
  disposition,
  inventory,
  noticeFor,
  signature,
  type Inspection,
  type Notice,
  type NoticeStatus,
  type RecoveryCard,
} from './recovery-inspection'
import { withLedger } from './ledger'
import { now, dump } from './task-helpers'

export { PREFIX, check_owner, classify, discover, disposition, inventory, signature }
export const OUTCOMES = ['continued', 'running', 'waiting', 'blocked', 'done']

export function send(exe: Executable, n: number, record: Notice, target = MANAGER) {
  const token = record.notice
  const text =
    '[RD-RECOVER] #' +
    n +
    ' 恢复核对，notice=' +
    token +
    '。只处理本单，不分流。使用共享调度目录的 recover_all.cjs，在原协调会话执行 take <事项号> --notice <通知号> --message <本条原始消息ID>。仅领取成功后核实原 Run、在途、检查点及副作用，按原授权补缺。结果不明不重放。用 finish <事项号> --notice <通知号> --outcome <continued|running|waiting|blocked|done> 登记进展后，按本条消息关联回复一次真实结论。'
  const path = join(tmpdir(), 'rd-recover-' + token + '.txt')
  // An uncertain receipt must retain the exact original body for manual review.
  writeFileSync(path, text, { flag: 'wx', mode: 0o600 })
  const receipt = cli(
    exe,
    'orchestration',
    'send',
    '--to',
    'bot:' + target,
    '--chat',
    record.signature[0],
    '--type',
    'question',
    '--subject',
    '核对 #' + n + ' 中断现场',
    '--body-file',
    path,
  )
  const ids = new Set(dump(receipt).match(/\bmsg_[\w-]+/g))
  ensure(ids.size === 1, '发送结果待核对')
  unlinkSync(path)
  return [...ids][0]
}

function show(exe: Executable, item: number): RecoveryCard {
  const { item: card } = cli(exe, 'bot', 'item', 'show', item)
  if (!card) throw new ValueError('缺少对应原生卡')
  return card
}

export function notify_one(
  exe: Executable,
  n: number,
  owner: string,
  home: string,
  listed: RecoveryCard,
  rev: number,
): Inspection {
  const [actor, live] = identity(exe)
  ensure(actor.home && actor.id === home && (!actor.entry || actor.entry.id === owner), '入口已变更')
  live.delete(home)
  const card = show(exe, listed.number)
  const key = PREFIX + n
  const { row, rec } = withLedger(HOME, true, (db) => {
    check_owner(db, owner)
    const data = rows(db)
    const t = data.find((t) => t.item === n)
    if (!t || t.rev !== rev) throw new ValueError('扫描后台账已变化')
    const row = classify(db, t, card, owner, live, data)
    if (row.status !== 'inspect') return { row }
    ensure(card.version === listed.version, '扫描后原生版本已变化')
    const rec: Notice = {
      item: n,
      status: 'verify',
      notice: uid(),
      signature: signature(t),
      owner,
      nativeVersion: card.version,
      at: now(),
    }
    put(db, key, rec)
    return { row, rec }
  })
  if (!rec) return row
  let message: string
  try {
    message = send(exe, n, rec, actor.entry?.id)
  } catch (error) {
    if (error instanceof Exit) throw error
    return { ...row, status: 'verify', notice: rec.notice, reason: '投递结果未知，先核对原消息，禁止重发' }
  }
  return withLedger(HOME, true, (db) => {
    const current = noticeFor(db, n)
    if (!current || current.notice !== rec.notice) throw new ValueError('恢复批次已变更')
    // The receiver can take or finish the notice while the host is sending.
    if (current.status === 'verify') {
      current.status = 'notified'
      current.message = message
      put(db, key, current)
    }
    if (current.outcome) row.outcome = current.outcome
    return { ...row, status: current.status, notice: rec.notice, message, reason: '原协调者回执为准' }
  })
}

export function inspect_all(exe: Executable, notify: boolean, item: number | null = null) {
  let live: Set<string>
  let home: string | undefined
  let entry: Binding | undefined
  // Without a published team, an offline diagnostic scan can still use the original manager.
  const scoped = withLedger(HOME, false, (db) => publishedTeams(db).length > 0)
  const session = notify || scoped ? identity(exe) : undefined
  if (session) entry = session[0].entry
  if (notify && session) {
    const [me, active] = session
    ensure(me.home, '仅原团队负责人 Home 可发起全局恢复')
    home = me.id
    live = active
    live.delete(home)
  } else {
    const { chats }: { chats?: Chat[] } = cli(exe, 'bot', 'chats', '--bot', entry?.id ?? MANAGER)
    if (!Array.isArray(chats)) throw new ValueError('未能核实岗位聊天')
    live = new Set(chats.filter((c) => !c.closed && !c.home).map((c) => c.id))
  }
  const [owner, cards] = inventory(exe, entry?.name, entry?.id)
  const result = discover(owner, cards, live)
  if (home) {
    for (const [i, row] of result.items.entries()) {
      if (row.status !== 'inspect' || row.rev == null || (item !== null && row.item !== item)) continue
      try {
        result.items[i] = notify_one(exe, row.item, owner, home, cards[row.nativeNumber ?? row.item], row.rev)
      } catch (error) {
        if (error instanceof Exit) throw error
        row.status = 'review'
        row.reason = '核对失败或记录变化，先 scan 查明投递状态'
      }
    }
  }
  const counts: Record<string, number> = {}
  for (const row of result.items) counts[row.status] = (counts[row.status] ?? 0) + 1
  return { ...result, counts }
}

interface Command {
  item: number
  orca: Executable
  action: string
  notice?: string
  message?: string | null
  outcome?: string
  proof?: string
}
const proofStates: Record<string, readonly NoticeStatus[]> = {
  absent: ['verify'],
  stopped: ['verify', 'notified', 'checking'],
  settled: ['reported'],
  stale: ['verify', 'notified'],
}
function validMessage(id?: string | null): id is string {
  return !!id && /^msg_[\w-]+$/.test(id)
}

export function transition(args: Command) {
  const { item, action, orca, proof, message, outcome } = args
  const [me, live] = identity(orca)
  const fromHome = action === 'resolve' || action === 'confirm'
  const prior = withLedger(HOME, false, (db) => {
    const rec = noticeFor(db, item)
    if (!rec || rec.notice !== args.notice) throw new ValueError('通知已失效或不存在')
    ensure(fromHome ? me.home : !me.home && me.id === rec.signature[0], '非本次恢复所属聊天')
    const ticket = address(db, item)
    ensure(
      (!me.entry || me.entry.id === rec.owner) && (!nativeOwner(ticket) || nativeOwner(ticket) === rec.owner),
      '仅原入口 Bot 可以核实这条恢复通知',
    )
    return { ...rec, number: nativeNumber(ticket) }
  })
  const card =
    action === 'take' || (action === 'resolve' && proof === 'stale') ? show(orca, prior.number) : undefined
  if (action === 'take') {
    const run = prior.signature[1]
    const response = cli(orca, 'orchestration', 'run-show', '--id', run)
    const info: { runId?: string; id?: string } = response.run ?? response
    ensure((info.runId || info.id) === run, '原 Run 不符')
  }

  return withLedger(HOME, true, (db) => {
    const rec = noticeFor(db, item)
    if (!rec || rec.notice !== args.notice) throw new ValueError('通知已更新')
    check_owner(db, rec.owner)
    const data = rows(db)
    const t = data.find((t) => t.item === item)
    if (!t) throw new ValueError('原单、Run 或版本已变化')
    const sig = signature(t)
    const unchanged = isDeepStrictEqual(sig, rec.signature)
    ensure(
      fromHome || isDeepStrictEqual(sig.slice(0, 3), rec.signature.slice(0, 3)),
      '原单、Run 或版本已变化',
    )
    if (action === 'take') {
      ensure(rec.status === 'verify' || rec.status === 'notified', '已领取或结案，不重复执行')
      if (!validMessage(message) || (rec.message != null && rec.message !== message))
        throw new ValueError('需使用本次真实消息 ID')
      ensure(unchanged && card?.version === rec.nativeVersion, '投递后状态变化，重新核对')
      const [state, reason] = disposition(db, t, card, rec.owner, live, data)
      ensure(state === 'inspect', reason)
      rec.status = 'checking'
      rec.message = message
    } else if (action === 'finish') {
      ensure(rec.status === 'checking', '未领取或已报告')
      ensure(OUTCOMES.includes(outcome ?? ''), '恢复结果无效')
      ensure(outcome !== 'done' || (t.stage === 'done' && !t.externalClosure), '尚未完成验收')
      if (outcome === 'running' || outcome === 'continued') {
        ensure(!HOLD.has(t.stage) && !CLOSED.has(t.stage), '暂停或已结，不能报告续跑')
        const jobs = Object.values(t.jobs)
        if (outcome === 'running')
          ensure(
            jobs.some((j) => j.ref),
            '缺少在途执行引用',
          )
        else
          ensure(
            !unchanged && !nonempty(t.checkStop) && jobs.every((j) => j.ref),
            '缺少续办进度或仍有待查派工',
          )
      }
      rec.status = 'reported'
      rec.outcome = outcome
      rec.signature = sig
    } else if (action === 'confirm') {
      ensure(rec.status === 'reported' && message === rec.message, '原恢复回执不匹配')
      rec.confirmed = true
    } else {
      ensure(
        action === 'resolve' &&
          proof &&
          Object.hasOwn(proofStates, proof) &&
          proofStates[proof].includes(rec.status),
        '复核结论与原通知状态不符',
      )
      if (proof === 'stopped' && rec.status === 'verify') {
        if (!validMessage(message)) throw new ValueError('需补充核实过的原消息 ID')
        rec.message = message
      }
      if (proof === 'settled') ensure(rec.confirmed, '先核实并确认上轮报告')
      if (proof === 'stale')
        ensure(
          !unchanged ||
            (card?.number === prior.number &&
              card.owner?.botId === rec.owner &&
              card.version !== rec.nativeVersion),
          '通知未失效，请核实真实投递状态',
        )
      rec.status = 'resolved'
      rec.proof = proof
    }
    rec.updated = now()
    put(db, PREFIX + item, rec)
    return {
      item,
      status: rec.status,
      ...(rec.message && { message: rec.message }),
      ...(rec.outcome && { outcome: rec.outcome }),
    }
  })
}
