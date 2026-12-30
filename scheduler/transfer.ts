import type { DispatchJob, TransitionTask } from './transition-types'
import { ENGINEERS } from './roles'
import { ensure, isKind, textProblem, ValueError } from './collections'

export const transferFields = [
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
export type Transfer = Partial<Record<(typeof transferFields)[number], string>>
export type Transfers = Record<string, { version: number; scope: string[]; ref: string; details: Transfer }>

type TextField = keyof Transfer | 'note'
type Issue = { field: TextField; code: NonNullable<ReturnType<typeof textProblem>> | 'encoding' }
function explain(issues: Issue[], limit: number, lang: 'en' | 'zh') {
  const descriptions =
    lang === 'en'
      ? {
          empty: 'provide a non-empty string',
          too_long: 'limit ' + limit + ' characters',
          redact: 'omit credentials and query strings or use a local reference',
          encoding: 'check encoding and submit UTF-8 with --file',
        }
      : {
          empty: '请填写非空字符串',
          too_long: '最多 ' + limit + ' 字',
          redact: '去掉凭据和查询串，或改填本地材料位置',
          encoding: '疑似编码损坏，请核对原文，保存为 UTF-8 后使用 --file 重新登记',
        }
  return issues.map(({ field, code }) => field + ' ' + descriptions[code]).join(lang === 'en' ? '. ' : '。')
}

// Only known keys and issue codes cross the CLI boundary, never the submitted text.
export class TextInputError extends ValueError {
  constructor(
    readonly issues: Issue[],
    readonly limit: number,
  ) {
    super(explain(issues, limit, 'zh'), 'invalid_text', issues.length === 1 ? issues[0].field : undefined)
  }
  english() {
    return explain(this.issues, this.limit, 'en')
  }
}
function damaged(value: unknown) {
  return (
    typeof value === 'string' && (/\uFFFD|\?{5,}/u.test(value) || (value.match(/\?{3,}/g)?.length ?? 0) >= 2)
  )
}
export function checkDispatchNote(note: unknown) {
  const code = damaged(note) ? 'encoding' : textProblem(note, 1000)
  if (code) throw new TextInputError([{ field: 'note', code }], 1000)
}

// Only reproducible instructions go forward. Results and approval still use the
// original receipt, candidate and test channels.
export function transfer(value: unknown): Transfer {
  if (!isKind(value, 'dict') || !value || typeof value !== 'object' || !Object.keys(value).length)
    throw new ValueError('请填写交接字段')
  const result: Transfer = {}
  const issues: Issue[] = []
  for (const [k, v] of Object.entries(value)) {
    ensure(
      transferFields.some((f) => f === k),
      '交接只接受 ' + transferFields.join(', '),
    )
    const field = k as keyof Transfer
    const code = damaged(v) ? 'encoding' : textProblem(v, 500)
    if (code) issues.push({ field, code })
    else result[field] = String(v).trim()
  }
  if (issues.length) throw new TextInputError(issues, 500)
  return result
}
export function checkEncoding(field: string, value: unknown) {
  if (damaged(value))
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
