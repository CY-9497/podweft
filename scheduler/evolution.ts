import { win32 } from 'node:path'
import { decodeLedger } from '../engine/codec'
import { CLOSED, HOLD } from '../engine/queue-policy'
import { ensure, int, nonempty, safeText, ValueError } from './collections'
import { names } from './fields'
import * as projects from './projects'
import { policy } from './review-policy'
import { options, route, type Planning } from './routing-strategy'
import type { Connection } from './runtime'
import { casefold } from './strings'

export const COLUMNS = ['summary', 'decisions', 'implementation', 'risks', 'nextSteps', 'module'] as const
export const REF = /(?:事项|关联|续|源自|基于|前单)\s*#\s*(\d+)/g
export const DOC = /[\p{L}\p{N}_.-]{4,}\.(?:md|docx|pdf|html|xlsx)\b/giu
export const SENSITIVE =
  /bearer\s+|(?:密码|密钥|口令|password|passwd|cookie|token|authorization|secret|api[_-]?key)\s*[:=：]|sk-[\p{L}\p{N}_-]{12}|:\/\/[^/\s]*@|https?:\/\/\S+\?/iu
export const IDENTITY =
  /\b(?:[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}|(?:msg|run|ctx)_[\p{L}\p{N}_-]+)\b/iu
type Details = Partial<Record<(typeof COLUMNS)[number], string>> & { files?: string[] }
interface Change {
  op?: string
  version?: number
  result?: string
  note?: string
  candidate?: string
  evidence?: string
  observations?: Record<string, unknown>
  passed?: string[]
  externalClosure?: boolean
  deliverySummary?: unknown
}
interface Origin {
  item: number
  title: string
  relatedItem?: number
  strategy?: Planning
}
interface Task extends Origin {
  teamScope?: import('../engine/role-binding').TeamScope
  version: number
  projectId?: string
  criteria?: string[]
  topic?: string
  mode?: string
  verification?: { kind: string }
  build?: {
    head?: string
    environment?: string
    validation?: string
    document?: { file: string; digest: string | null }
    runtimeDigest?: string
  }
}
interface Prior extends Task {
  stage: string
  reportedFailures?: string[]
  coordinatorChat?: string
  approval?: unknown
  checkStop?: unknown
  recoveryLimit?: unknown
}
interface Delivery extends Details {
  item: number
  version: number
  result: string
  summary: string
  module: string
  mode: string | null
  head: string | null
  environment: string | null
  files: string[]
}
interface Request extends Planning {
  team?: string
  op?: string
  title?: string
  topic?: string
  brief?: string
  relatedItem?: number
  relation?: string
  criteria?: string[]
}

export function clean(value: unknown, size = 400) {
  const text = String(value || '')
    .trim()
    .replace(/\s+/g, ' ')
  if (SENSITIVE.test(text)) return '敏感字段已省略'
  return text
    .replace(new RegExp(IDENTITY, 'giu'), '')
    .replace(/\/(?:Users|Volumes|private\/(?:var|tmp))\/(?:[^\s,，;；/]+\/)*([^\s,，;；/]+)/gi, '$1')
    .replace(/[a-z]:[\\/](?:[^\s,，;；]+[\\/])+([^\\/\s,，;；]+)/gi, '$1')
    .slice(0, size)
}

function isRecord(input: unknown): input is Record<string, unknown> {
  return (
    !!input &&
    typeof input === 'object' &&
    !Array.isArray(input) &&
    !(input instanceof Set) &&
    !Buffer.isBuffer(input)
  )
}
const columns = new Set<string>([...COLUMNS, 'files'])
export function extra(x: Change): Details {
  const { deliverySummary: data = {} } = x
  if (!isRecord(data) || !Object.keys(data).every((k) => columns.has(k)))
    throw new ValueError('交付摘要字段无效')
  for (const [key, value] of Object.entries(data)) {
    if (key === 'files') {
      if (!Array.isArray(value) || value.length > 16) throw new ValueError('只交关键文件')
      for (const name of value) {
        const file = safeText(name, 240)
        ensure(
          !win32.parse(file).root && !file.split(/[\\/]/).includes('..') && !SENSITIVE.test(file),
          '交付文件请写仓库相对路径',
        )
      }
    } else {
      const text = safeText(value, 480)
      ensure(!SENSITIVE.test(text) && !IDENTITY.test(text), '摘要不写登录信息或会话标识')
    }
  }
  return data
}
function cited(text: string) {
  return [...text.matchAll(REF)].map((match) => Number(match[1]))
}
export function references(t: Origin) {
  const parents = new Set(t.relatedItem ? [t.relatedItem] : [])
  for (const text of [t.title ?? '', ...Object.values(t.strategy?.materials ?? {})]) {
    for (const n of cited(text)) parents.add(n)
  }
  return [...parents].filter((n) => Number.isSafeInteger(n) && n > 0 && n < t.item).sort((a, b) => a - b)
}
export const key = (item: number, version: number) => 'delivery:' + item + ':' + version

// Store only the completed version. A later iteration can clear current evidence.
export function record(db: Connection, t: Task, x: Change, ts: string, legacy = false) {
  const version = x.version || t.version
  const id = key(t.item, version)
  if (!t.projectId || projects.get(db, id)) return null
  const current = t.version === version
  const build = current ? t.build : undefined
  const details = legacy ? {} : extra(x)
  const summary = clean(details.summary || x.evidence || x.note, 480)
  const conditions = Object.entries(x.observations ?? {}).flatMap(([k, rec]) =>
    isRecord(rec) ? [clean(k + ' · ' + Object.values(rec).join(', '), 230)] : [],
  )
  const scope = current ? t.criteria : x.passed
  const files = details.files?.length
    ? details.files
    : build?.document
      ? [build.document.file]
      : [...new Set(summary.match(DOC) ?? [])]
  const row = {
    item: t.item,
    version,
    projectId: t.projectId,
    title: clean(t.title, 150),
    at: ts,
    related: references(t),
    result: x.result || (x.op === 'cancel' ? 'CANCELED' : 'UNVERIFIED'),
    summary,
    conditions,
    scope: (scope ?? []).map((a) => clean(a, 130)),
    mode: current ? (t.mode ?? null) : null,
    verification: current ? (t.verification?.kind ?? null) : null,
    head: build?.head ?? null,
    environment: build?.environment ?? null,
    validation: build?.validation ?? null,
    candidate: clean(x.candidate, 96),
    module: clean(t.topic, 96),
    legacy,
    ...Object.fromEntries(
      COLUMNS.filter((k) => Object.hasOwn(details, k)).map((k) => [k, clean(details[k], 480)]),
    ),
    files: files.map((f) => clean(f, 240)),
    ...(build?.document ? { documentHash: build.document.digest } : {}),
    ...(build?.runtimeDigest ? { runtimeDigest: build.runtimeDigest } : {}),
  }
  projects.put(db, id, row)
  return null
}

function tickets(db: Connection): Record<number, Prior> {
  return projects.tickets<Prior>(db)
}
// Backfill exact observed outcomes, never synthesize PASS from a closed card.
export function index_prior(db: Connection) {
  const data = tickets(db)
  const events = db.all(
    "SELECT item,ts,data FROM events WHERE json_extract(data,'$.op') IN ('verdict','cancel','release') ORDER BY rowid",
  )
  for (const row of events) {
    const x = decodeLedger<Change>(row.data),
      t = data[row.item]
    if (!t || (x.op === 'release' && !x.externalClosure)) continue
    const report = x.result === 'FAIL' && t.reportedFailures?.length && t.version === x.version
    if (x.op === 'verdict' && x.result !== 'PASS' && !report) continue
    record(db, t, x, row.ts, true)
  }
  return null
}
export function versions(db: Connection, item: number) {
  return db
    .all('SELECT data FROM config WHERE name LIKE ?', 'delivery:' + int(item) + ':%')
    .map((r) => decodeLedger<Delivery>(r.data))
    .sort((a, b) => a.version - b.version)
}
export function brief(db: Connection, item: number): Partial<Delivery> {
  const latest = versions(db, item).at(-1)
  if (!latest) return {}
  const fields = [
    'item',
    'version',
    'result',
    'module',
    'mode',
    'head',
    'environment',
    'summary',
    'decisions',
    'risks',
    'implementation',
    'files',
    'nextSteps',
  ] as const
  return Object.fromEntries(fields.filter((k) => nonempty(latest[k])).map((k) => [k, latest[k]]))
}
export function terms(value: string) {
  const text = casefold(value),
    words = new Set(text.match(/[a-z][a-z0-9_-]{2,}/g) ?? [])
  for (const phrase of text.match(/[一-鿿]{2,}/g) ?? []) {
    for (let i = 0; i < phrase.length - 1; i++) words.add(phrase.slice(i, i + 2))
  }
  return words
}

interface Candidate {
  item: number
  version: number
  title: string
  stage: string
  reason: '明确引用' | '同一交付文件' | '同主题' | '内容相近'
  score: number
}
// Rank same-project continuity clues, never merge on similarity alone.
export function candidates(db: Connection, pid: string, x: Request) {
  const { title = '', topic = '', materials = {}, brief: description = '' } = x
  const query = [title, topic, ...Object.values(materials), description].join(' ')
  const files = new Set((query.match(DOC) ?? []).map(casefold))
  const ids = new Set(cited(query))
  const needles = terms(topic || title),
    results: Candidate[] = []
  for (const t of Object.values(tickets(db))) {
    if (t.projectId !== pid || (x.team && t.teamScope?.team !== x.team)) continue
    const prior = brief(db, t.item)
    const linked = prior.files?.some((file) => files.has(casefold(win32.basename(file)))) ?? false
    const common = [...terms([t.title, t.topic, prior.module].join(' '))].filter((word) => needles.has(word))
    const same = !!topic && topic === t.topic
    const named = ids.has(t.item)
    if (!same && !linked && !named && common.length < 3 && !common.some((word) => word.length > 4)) continue
    const reason = named ? '明确引用' : linked ? '同一交付文件' : same ? '同主题' : '内容相近'
    const score = 100 * Number(named) + 90 * Number(linked) + 70 * Number(same) + Math.min(common.length, 40)
    results.push({
      item: t.item,
      version: t.version,
      title: clean(t.title, 130),
      stage: t.stage,
      reason,
      score,
    })
  }
  return results.sort((a, b) => b.score - a.score || b.item - a.item)
}

interface Link {
  item: number
  topic?: string
  projectId?: string
  relatedItem?: number
  independentRequired?: boolean
}
export function link(db: Connection, t: Link, x: Request) {
  if (Object.hasOwn(x, 'topic')) t.topic = safeText(x.topic, 96)
  if (x.relatedItem) {
    const other = tickets(db)[x.relatedItem]
    ensure(other && other.projectId === t.projectId && other.item < t.item, '只关联本项目既有事项')
    t.relatedItem = other.item
  }
  if (x.independentRequired) t.independentRequired = true
  return null
}
export function carry(db: Connection, t: Task): Partial<Delivery> {
  if (!t.projectId) return {}
  for (const item of [t.item, ...references(t).reverse()]) {
    if (item !== t.item) {
      const row = db.one("SELECT json_extract(data,'$.projectId') AS project FROM tickets WHERE id=?", item)
      if (row?.project !== t.projectId) continue
    }
    const delivery = brief(db, item)
    if (delivery.version && (item !== t.item || delivery.version < t.version)) return delivery
  }
  return {}
}

export interface Continuation {
  continueItem: number
  coordinatorChat: string
  version: number
  stage: string
  action: 'here' | 'reopen' | 'follow'
}
type Decision =
  | Continuation
  | { link: number }
  | { recover: number; stage: string }
  | { hold: number; stage: string }
  | { checkRelated: (Candidate | { item: number; stage: string; title?: string })[] }
  | null
// Only the original coordinator may reopen the ticket.
export function decide(
  db: Connection,
  pid: string | null,
  x: Request,
  live: ReadonlySet<string> | null,
  caller: string,
): Decision {
  const { relation, workType } = x
  ensure(
    relation == null || ['continue', 'independent', 'linked'].includes(relation),
    '关系须为 continue、independent 或 linked',
  )
  let item = x.relatedItem
  // Non-project work has no shared project namespace for matching. Only
  // an explicit continuation of an identified item can use its coordinator.
  if (pid === null)
    ensure(
      relation === 'continue' && Number.isSafeInteger(item) && Number(item) > 0,
      '非项目续办须明确原事项编号',
    )
  if (workType === 'maintenance') {
    if (!item) return null
    ensure(pid && tickets(db)[item]?.projectId === pid, '维护原事项项目不匹配')
    return { link: item }
  }
  if (relation === 'independent') return null
  if (item == null) {
    if (!pid) throw new ValueError('请核实原事项')
    if (x.smallBatch && !relation) return null
    const choices = candidates(db, pid, x)
    const exact = choices.filter((c) => c.reason !== '内容相近')
    if (
      exact.length === 1 &&
      relation !== 'linked' &&
      (relation === 'continue' ||
        ((workType === 'research' || workType === 'amend') && exact[0].reason !== '同主题'))
    )
      item = exact[0].item
    else if (choices.length) return { checkRelated: choices }
    else {
      ensure(!relation, '未定位原单，请先核实项目与事项')
      return null
    }
  }
  const t = tickets(db)[item]
  ensure(
    t &&
      (pid === null ? !t.projectId : !!pid && t.projectId === pid) &&
      (!x.team || !t.teamScope || x.team === t.teamScope.team),
    '核实关联单及项目和团队',
  )
  const { stage, version, coordinatorChat } = t
  if (pid === null) {
    if (stage === 'canceled') return { hold: item, stage }
    if (!coordinatorChat || !live?.has(coordinatorChat)) return { recover: item, stage }
  }
  if (
    relation === 'linked' ||
    stage === 'canceled' ||
    (live && (!coordinatorChat || !live.has(coordinatorChat)))
  ) {
    return !CLOSED.has(stage) && relation !== 'linked' ? { recover: item, stage } : { link: item }
  }
  if (!relation && x.relatedItem && workType !== 'research' && workType !== 'amend')
    return { checkRelated: [{ item, stage, title: t.title }] }
  if (HOLD.has(stage) || [t.approval, t.checkStop, t.recoveryLimit].some(nonempty))
    return { hold: item, stage }
  if (!coordinatorChat) return { checkRelated: [{ item, stage }] }
  return {
    continueItem: item,
    coordinatorChat,
    version,
    stage,
    action: caller === coordinatorChat ? 'here' : stage === 'done' ? 'reopen' : 'follow',
  }
}

interface Reopening {
  criteria: string[]
  projectId?: string
  mode: string
  strategy?: Planning
  review?: { size?: string; hasUI?: boolean; required?: string[]; steps: string[] }
  independentRequired?: boolean
  checks?: Record<string, string[]>
}
export function reopen(t: Reopening, x: Request) {
  if (Object.hasOwn(x, 'criteria')) {
    t.criteria = names(x, 'criteria')
    for (const field of ['touches', 'sourceImpact', 'jointReasons', 'assessment', 'comparison'])
      Reflect.deleteProperty(t, field)
    t.checks = {}
  }
  if (['workType', 'materials', 'exposure'].some((k) => Object.hasOwn(x, k)))
    t.strategy = route({ ...options(t.strategy ?? {}), ...options(x) })
  const manualReport =
    !t.projectId &&
    t.mode === 'report' &&
    (x.requiredSteps?.length ||
      x.reviewSteps?.length ||
      x.reviewMode === 'staged' ||
      x.reviewMode === 'specified')
  if (manualReport || (t.projectId && (Object.hasOwn(x, 'size') || Object.hasOwn(x, 'reviewMode')))) {
    const old = t.review
    const { size = old?.size ?? 'M', hasUI = old?.hasUI ?? true } = x
    // Adding a manual gate to a report must not remove an earlier review requirement.
    const inherited = manualReport ? old?.steps : old?.required
    const requiredSteps = [...new Set([...(inherited ?? []), ...(x.requiredSteps ?? [])])]
    t.review = policy({ ...x, size, hasUI, requiredSteps })
  }
  if (x.independentRequired) t.independentRequired = true
  if (t.mode === 'delivery' && !Object.hasOwn(x, 'workType') && t.strategy?.workType === 'research')
    t.strategy = route({ ...t.strategy, workType: 'delivery' })
  for (const field of ['externalClosure', 'build', 'lastStep', 'waitingGrant'])
    Reflect.deleteProperty(t, field)
  return null
}
