import { ensure, nonempty, safeText as safe, ValueError } from './collections'
import { define } from './handoff'
import { route, type Planning } from './routing-strategy'
import { compare, dictionary, dimensions, type Scope } from './routing-evidence'

export { safe }
export { DOCUMENTS, ENTRIES, FIELDS, engine, options, preview, route } from './routing-strategy'
export { OUTPUT, VIEWS, brief, compact, limit_worker, scope } from './routing-brief'
export { assess, compare, joint, track_scope } from './routing-evidence'

interface PolicyInput extends Planning {
  cases?: unknown
  checks?: Scope['checks']
  touches?: Scope['touches']
  jointReasons?: string[]
  trial?: { metrics?: unknown; options?: unknown }
  intakeId?: string
  affected?: string[]
  criteria?: string[]
  op?: string
}
interface Task extends Scope {
  strategy?: Planning
  comparison?: ReturnType<typeof compare>
  cases?: Record<string, { ac: string }>
  intakeId?: string
  nextBatch?: string[]
  nextPolicy?: PolicyInput
}

export function plan(t: Task & { cases?: import('./casebook-model').Cases }, x: PolicyInput) {
  configure(t, x)
  define(t, x)
  reasons(t, x)
  if (x.trial && nonempty(x.trial)) t.comparison = compare(x.trial)
  return null
}

export function reasons(t: Scope, x: PolicyInput) {
  if (Object.hasOwn(x, 'jointReasons')) {
    const reasons = x.jointReasons
    if (!Array.isArray(reasons) || !reasons.length) throw new ValueError('关联验证填写实际影响点')
    t.jointReasons = [...new Set([...(t.jointReasons ?? []), ...reasons.map((k) => safe(k, 120))])].sort()
  }
  return null
}

// Explicit dimensions replace the default result requirement for that
// criterion. Other updates are additive, including across a small batch.
type Criteria = Pick<Scope, 'checks' | 'touches'> & { criteria?: string[] }
function defaults(t: Criteria, criteria: string[]) {
  if (t.checks) for (const ac of criteria) if (!Object.hasOwn(t.checks, ac)) t.checks[ac] = ['result']
}
export function configure(t: Criteria, x: PolicyInput, criteria?: string[] | null) {
  const ids = criteria?.length ? criteria : (t.criteria ?? [])
  for (const key of ['checks', 'touches'] as const) {
    const values = Object.hasOwn(x, key) ? x[key] : {}
    if (!dictionary(values) || !Object.keys(values).every((ac) => ids.includes(ac)))
      throw new ValueError('按本次验收编号登记 ' + key)
    for (const [ac, list] of Object.entries(values)) {
      ensure(
        Array.isArray(list) && list.length && list.every((i) => typeof i === 'string'),
        '验收维度或影响点需要非空数组',
      )
      if (key === 'checks')
        ensure(
          list.every((i) => dimensions.has(i)),
          '可用 logic、layout、flow 或 result',
        )
      const target = (t[key] ??= {})
      const current = Object.hasOwn(target, ac) ? target[ac] : []
      const prior = key === 'checks' && current.length === 1 && current[0] === 'result' ? [] : current
      target[ac] = [...new Set([...prior, ...list.map((k) => safe(k, 100))])]
    }
  }
  defaults(t, ids)
  return null
}

export function begin(t: Task, x: PolicyInput) {
  t.strategy = route(x)
  ensure(!(x.smallBatch && t.strategy.exposure === 'high'), '高风险事项不加入小改合批')
  if (x.intakeId || Object.hasOwn(x, 'checks')) t.checks = {}
  configure(t, x)
  return null
}

export function reset(t: Task, x: PolicyInput, nextBatch = false) {
  for (const field of [
    'caseReport',
    'casePlan',
    'caseSource',
    'usage',
    'transfer',
    'integration',
    'sourceReason',
    'developers',
    'smoke',
    'caseRestoration',
    'lastSmoke',
    'regressions',
    'navigation',
    'assessment',
    'comparison',
  ])
    Reflect.deleteProperty(t, field)
  if (nextBatch) {
    delete t.cases
    delete t.sourceImpact
    delete t.jointReasons
    delete t.touches
    delete t.checks
    const follow = t.nextPolicy ?? {}
    delete t.nextPolicy
    t.strategy = route(follow)
    if (Object.hasOwn(follow, 'checks')) t.checks = {}
    configure(t, follow, t.nextBatch)
  } else {
    const current = new Set(t.criteria)
    const affected = new Set(x.affected ?? [])
    if (t.cases)
      t.cases = Object.fromEntries(
        Object.entries(t.cases).filter(([, v]) => current.has(v.ac) && !affected.has(v.ac)),
      )
    if (t.sourceImpact)
      t.sourceImpact = Object.fromEntries(
        Object.entries(t.sourceImpact).map(([k, ids]) => [k, ids.filter((id) => current.has(id))]),
      )
    for (const key of ['touches', 'checks'] as const)
      if (t[key]) t[key] = Object.fromEntries(Object.entries(t[key]).filter(([ac]) => current.has(ac)))
    configure(t, x)
  }
  return null
}

export function extend(t: Task, x: PolicyInput & { criteria: string[] }, queued: boolean) {
  const target = queued ? (t.nextPolicy ??= t.intakeId ? { checks: {} } : {}) : t
  configure(target, x, x.criteria)
  defaults(target, queued ? (t.nextBatch ?? []) : t.criteria)
  return null
}
