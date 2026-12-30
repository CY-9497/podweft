import type { DispatchJob, TransitionTask } from './transition-types'
import { ENGINEERS } from './roles'
import { ensure, isKind, safeText, ValueError } from './collections'

const fields = [
  'root',
  'baseline',
  'candidate',
  'setup',
  'command',
  'entry',
  'changed',
  'limits',
  'evidence',
  'cache',
] as const
export type Transfer = Partial<Record<(typeof fields)[number], string>>
export type Transfers = Record<string, { version: number; scope: string[]; ref: string; details: Transfer }>

// Only reproducible instructions go forward. Results and approval still use the
// original receipt, candidate and test channels.
export function transfer(value: unknown): Transfer {
  if (!isKind(value, 'dict') || !value || typeof value !== 'object' || !Object.keys(value).length)
    throw new ValueError('请填写交接字段')
  const result: Transfer = {}
  for (const [k, v] of Object.entries(value)) {
    ensure(
      fields.some((f) => f === k),
      '交接只接受 ' + fields.join(', '),
    )
    checkEncoding(k, v)
    result[k as keyof Transfer] = safeText(v, 500)
  }
  return result
}
export function checkEncoding(field: string, value: unknown) {
  if (
    typeof value === 'string' &&
    (/\uFFFD|\?{5,}/u.test(value) || (value.match(/\?{3,}/g)?.length ?? 0) >= 2)
  )
    throw new ValueError(field + ' 疑似编码损坏，请核对原文，保存为 UTF-8 后使用 --file 重新登记')
}

export function acceptTransfer(t: TransitionTask, j: DispatchJob, value?: unknown) {
  if (!j.transfer && value === undefined) {
    if (ENGINEERS.has(j.role) && !j.parentRef && !j.jointCheck && ['build', 'fix'].includes(t.stage))
      delete t.transfer?.[j.role]
    return
  }
  ensure(
    ENGINEERS.has(j.role) && ['build', 'fix'].includes(t.stage) && j.ref && !j.parentRef && !j.jointCheck,
    '仅接收本轮开发岗交接',
  )
  const details = j.transfer ?? transfer(value)
  if (j.transfer && value !== undefined)
    ensure(
      Object.entries(transfer(value)).every(([k, v]) => details[k as keyof Transfer] === v),
      '不得改写原开发交接',
    )
  ;(t.transfer ??= {})[j.role] = { version: t.version, scope: j.scope ?? t.criteria, ref: j.ref, details }
  // Carry at most one tool cache hint on this ticket, never the old
  // working copy, candidate, test results or installation commands.
  if (t.sessionScope && details.cache && /@(?:[a-f0-9]{40}|[a-f0-9]{64})$/i.test(t.sessionScope))
    t.setupHint = { key: t.sessionScope, version: t.version, cache: details.cache }
}
export function saveTransfer(
  t: TransitionTask,
  job: string,
  ref: string,
  actor: string | null,
  value: unknown,
) {
  const j = t.jobs[job]
  ensure(
    j &&
      j.ref === ref &&
      j.chat &&
      j.chat === actor &&
      t.chats?.[j.role] === actor &&
      ENGINEERS.has(j.role) &&
      !j.jointCheck &&
      !j.parentRef &&
      ['build', 'fix'].includes(t.stage),
    '仅本轮在途开发岗可登记交接',
  )
  j.transfer = transfer(value)
}
