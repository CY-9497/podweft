import { join } from 'node:path'
import { readFileSync } from 'node:fs'
import { submissionHelp } from './command-examples'
import { submission } from './command-source'
import { executePush, publicationActor } from '../engine/publication'
import { matchesBinding } from '../engine/role-binding'
import * as rd from './rd'
import * as actions from './actions'
import * as coord from './coord'
import * as recovery from './recover_all'
import { recoverCases } from './case_changes'
import { Path, Exit, ValueError, parse, ensure, stdin, ledger } from './runtime'
import { basename } from 'node:path'
import { actInput } from './inputs'
import { overview } from './overview'
import { summaryReport } from './summary-report'
import { failure, type ErrorLanguage } from './failures'
type Options = {
  lang?: ErrorLanguage
  inputText?: string
  file?: string
  phase?: string
  action: string
  arg: string | null
  orca: string | null
  sandbox: ReturnType<typeof Path> | null
  precheck: boolean
  apply?: boolean
  rev?: string
  item?: string
  notice?: string
  message?: string
  outcome?: string
  proof?: string
}
function options(args: string[]): Options {
  const fields: Record<string, string | boolean> = {},
    pos: string[] = []
  for (let i = 0; i < args.length; i++) {
    const key = args[i]
    if (!key.startsWith('--')) pos.push(key)
    else if (key === '--precheck' || key === '--apply') fields[key.slice(2)] = true
    else {
      ensure(
        [
          '--lang',
          '--phase',
          '--file',
          '--orca',
          '--sandbox',
          '--item',
          '--notice',
          '--message',
          '--outcome',
          '--proof',
          '--rev',
        ].includes(key) && args[i + 1],
        '请检查命令参数',
        'invalid_arguments',
      )
      if (key === '--lang')
        ensure(
          !fields.lang && ['zh', 'en'].includes(args[i + 1]),
          '--lang 仅支持 zh 或 en',
          'invalid_arguments',
        )
      if (key === '--file') ensure(!fields.file, '只允许一个 --file')
      fields[key.slice(2)] = args[++i]
    }
  }
  ensure(pos.length > 0 && pos.length <= 2, '请指定调度命令与事项或原消息编号', 'invalid_arguments')
  return {
    ...fields,
    action: pos[0],
    arg: pos[1] ?? null,
    orca: fields.orca ? String(fields.orca) : null,
    precheck: !!fields.precheck,
    sandbox: fields.sandbox ? Path(fields.sandbox).resolve() : null,
  }
}
function loadInput(name: string, opt: Options) {
  if (!opt.file) return
  const action = opt.action
  const accepting =
    name === 'coord'
      ? ['init', 'open', 'project', 'focus', 'resolve', 'review', 'recover'].includes(action)
      : name === 'rd' &&
        (submission(action) ||
          [
            'act',
            'apply',
            'checkpoint',
            'strategy',
            'compare',
            'import-native',
            'account-clear',
            'related',
            'environment',
          ].includes(action))
  ensure(accepting, '该命令不接收 --file')
  if (action === 'apply') ensure(!opt.arg || opt.arg === '-', '请在 --file 和内联 JSON 中选择一种')
  // Decode before entering a transaction or contacting Orca. PowerShell 5
  // may otherwise replace every non-ASCII character in a native pipe.
  try {
    opt.inputText = new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(opt.file))
  } catch {
    throw new ValueError('无法读取 --file，请检查文件路径及 UTF-8 编码', 'invalid_file')
  }
  ensure(!opt.inputText.includes('\0'), '--file 需要 UTF-8 JSON 文件')
  parse(opt.inputText)
}
function team(opt: Options) {
  ensure(!opt.apply || opt.action === 'restore-cases', '--apply 仅用于恢复定义')
  if (opt.action === 'overview') return overview(opt.sandbox ?? coord.HOME)
  if (opt.action === 'summary') {
    ensure(
      /^[1-9]\d*$/.test(opt.arg ?? '') && Number.isSafeInteger(Number(opt.arg)),
      '需要原事项编号',
      'invalid_item',
    )
    return summaryReport(opt.sandbox, Number(opt.arg), opt.phase)
  }
  const valid =
    'overview summary publish act next resolve-decision decision-result commit code-review test-plan test-results strategy compare efficiency deliveries related environment apply routes list context stats show history board pending import-native refresh-native accounts account-clear observe checkpoint handoff handover patrol restore-cases'.split(
      ' ',
    )
  ensure(valid.includes(opt.action), '未知命令，可用 ' + valid.join(', '), 'invalid_arguments')
  if (opt.action === 'refresh-native') {
    ensure(
      !opt.sandbox && !opt.precheck && opt.arg?.trim(),
      '请在本机提供当前团队入口 Bot 的名称',
      'invalid_arguments',
    )
    // Fetch every page before opening a write transaction. A changed owner
    // or invalid cursor must leave the last complete snapshot untouched.
    const [botId, cards] = recovery.inventory(opt.orca, opt.arg!.trim())
    return rd.execute({
      ...opt,
      action: 'import-native',
      arg: null,
      inputText: rd.dump({ botId, items: Object.values(cards) }),
    })
  }
  if (opt.action === 'publish') {
    ensure(!opt.sandbox && !opt.precheck && /^[1-9]\d*$/.test(opt.arg ?? ''), '仅限原审查会话按指定事项执行')
    const item = Number(opt.arg),
      file = join(String(coord.HOME), 'state.sqlite')
    const { reviewer, chat } = publicationActor(file, item)
    const roster = coord.cli(opt.orca, 'bot', 'list')
    ensure(matchesBinding(roster.bots, reviewer.name, reviewer.id), '核实独立审查岗位身份')
    const listing = coord.cli(opt.orca, 'bot', 'chats', '--bot', reviewer.name)
    const active = listing.chats.filter(
      (c: { self?: boolean; home?: boolean; closed?: boolean }) => c.self && !c.home && !c.closed,
    )
    ensure(
      listing.bot === reviewer.name && active.length === 1 && active[0].id === chat,
      '请回到本次审查原会话',
    )
    return executePush(file, item, active[0].id)
  }
  if (opt.action === 'restore-cases') {
    const id = Number(opt.arg),
      rev = Number(opt.rev)
    ensure(
      Number.isSafeInteger(id) && id > 0 && Number.isSafeInteger(rev) && rev >= 0,
      '需要原事项编号和 --rev',
    )
    const db = ledger(opt.sandbox || coord.HOME, !!opt.apply)
    try {
      const result = recoverCases(db, id, rev, !!opt.apply)
      db.finish(true)
      return result
    } catch (e) {
      db.finish(false)
      throw e
    }
  }
  if (['next', 'act'].includes(opt.action)) {
    ensure(/^[1-9]\d*$/.test(opt.arg || ''), '需要原事项编号', 'invalid_item')
    return actions.run(
      opt,
      opt.action === 'act' ? actInput(parse(opt.inputText ?? stdin.read())) : {},
      rd.execute,
    )
  }
  return rd.execute(opt)
}
function router(opt: Options) {
  ensure(
    !opt.sandbox &&
      'open init here mine overview project resolve focus recover reconcile projects review'
        .split(' ')
        .includes(opt.action),
    '请核对协调命令',
    'invalid_arguments',
  )
  return coord.main(opt)
}
function recover(opt: Options) {
  ensure(
    !opt.sandbox && ['scan', 'notify', 'take', 'finish', 'confirm', 'resolve'].includes(opt.action),
    '请核对恢复命令',
    'invalid_arguments',
  )
  if (opt.item !== undefined) ensure(opt.action === 'notify' && /^[1-9]\d*$/.test(opt.item), '请核对通知范围')
  if (['scan', 'notify'].includes(opt.action))
    return recovery.inspect_all(opt.orca, opt.action === 'notify', opt.item ? Number(opt.item) : null)
  ensure(opt.notice && opt.arg && /^[1-9]\d*$/.test(opt.arg), '需要原事项和恢复通知编号')
  ensure(!['take', 'confirm'].includes(opt.action) || opt.message, '请指定消息编号')
  ensure(opt.action !== 'finish' || recovery.OUTCOMES.includes(opt.outcome ?? ''), '恢复结果无效')
  ensure(
    opt.action !== 'resolve' || ['absent', 'stopped', 'settled', 'stale'].includes(opt.proof ?? ''),
    '缺少复核结论',
  )
  return recovery.transition({ ...opt, item: Number(opt.arg), message: opt.message ?? null })
}
export function main(name = basename(process.argv[1], '.cjs'), argv = process.argv.slice(2)) {
  const index = argv.indexOf('--lang')
  const lang: ErrorLanguage = (index >= 0 ? argv[index + 1] : process.env.PODWEFT_LANG) === 'en' ? 'en' : 'zh'
  try {
    const help = name === 'rd' ? submissionHelp(argv, lang) : undefined
    if (help) return console.log(rd.dump(help))
    const opt = options(argv)
    opt.lang = lang
    if (opt.phase) ensure(name === 'rd' && opt.action === 'summary', '--phase 仅用于 summary')
    loadInput(name, opt)
    const out = name === 'coord' ? router(opt) : name === 'recover_all' ? recover(opt) : team(opt)
    if (out != null) console.log(rd.dump(out))
    if (name === 'coord') {
      const rows = Array.isArray(out)
        ? out
        : out && typeof out === 'object' && 'wakes' in out && Array.isArray(out.wakes)
          ? out.wakes
          : []
      if (rows.some((x) => x?.error)) process.exitCode = 2
    }
  } catch (e) {
    if (e instanceof Exit) {
      process.exitCode = e.status
      return
    }
    console.log(rd.dump(failure(e, lang)))
    process.exitCode = 2
  }
}
