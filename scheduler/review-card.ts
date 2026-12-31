import { ensure } from './collections'
import type { Executable } from './coord-host'
import { LABELS } from './review-policy'
import type { Request } from './review-state'

type Host = (exe: Executable, ...args: (string | number)[]) => unknown

export function ask(
  cli: Host,
  exe: Executable,
  n: number,
  a: Pick<Request, 'step' | 'id' | 'version' | 'summary' | 'artifact' | 'workflowSkip'>,
  version: number,
) {
  ensure(Object.hasOwn(LABELS, a.step), '审批节点无效')
  const label = a.workflowSkip ? '跳过指定流程节点' : LABELS[a.step]
  const title = '#' + n + ' · v' + a.version + ' · ' + label
  const cancel = a.workflowSkip
    ? '保留原流程'
    : a.step === 'choice'
      ? '放弃本方案'
      : a.step === 'change'
        ? '放弃本次变更'
        : a.step === 'operations'
          ? '本次不更新'
          : '取消需求'
  const msg = [
    title,
    a.summary,
    (a.step === 'choice' ? '建议 · ' : '材料 · ') + a.artifact,
    '审批编号 · ' + a.id,
  ].join('\n')
  cli(
    exe,
    'bot',
    'item',
    'set',
    n,
    '--expected-version',
    version,
    '--status',
    'needs-you',
    '--comment',
    msg,
    '--ask',
    '是否同意本次' + label + '?',
    '--option',
    '同意',
    '--option',
    '打回修改',
    '--option',
    '暂缓',
    '--option',
    cancel,
  )
  return null
}

interface Update {
  item: number
  version: number
  board: { status: string; next: string }
  scopeUpdate?: { impact: string; criteria: string[] }
}
export function update(
  cli: Host,
  exe: Executable,
  card: { version: number; doneMeans?: string },
  out: Update,
) {
  const { board, scopeUpdate } = out
  let msg = board.next
  let opts = board.status === 'canceled' ? ['--reason', msg] : []
  if (scopeUpdate) {
    ensure(Object.hasOwn(card, 'doneMeans'), '请核实原卡验收条件')
    msg += '。本次影响 · ' + scopeUpdate.impact
    const goal =
      (card.doneMeans || '').trimEnd() +
      '\n当前生效 v' +
      out.version +
      ' · ' +
      scopeUpdate.criteria.join('、')
    opts = ['--done-means', goal]
  }
  cli(
    exe,
    'bot',
    'item',
    'set',
    out.item,
    '--expected-version',
    card.version,
    ...opts,
    '--status',
    board.status,
    '--comment',
    msg,
  )
  return null
}
