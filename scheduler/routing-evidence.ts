import { ensure, safeText, ValueError } from './collections'

type Groups = Record<string, string[]>
export interface Scope {
  criteria: string[]
  checks?: Groups
  touches?: Groups
  jointReasons?: string[]
  sourceImpact?: Groups
  smallBatch?: boolean
}

export function track_scope(
  t: { stage: string; smallBatch?: boolean; sourceImpact?: Groups },
  j: { jointCheck?: boolean; scope?: string[]; resources?: string[] },
) {
  if (j.jointCheck || !t.smallBatch || !['build', 'fix'].includes(t.stage) || !j.scope?.length) return null
  const scope = j.scope
  for (const resource of j.resources ?? []) {
    if (!resource.startsWith('file:')) continue
    const impact = (t.sourceImpact ??= {})
    const ids = (impact[resource] ??= [])
    for (const id of scope) if (!ids.includes(id)) ids.push(id)
  }
  return null
}

export function joint(t: Scope): Groups {
  const groups = new Map<string, Set<string>>()
  const add = (key: string, ids: string[]) => {
    const entries = groups.get(key) ?? new Set<string>()
    for (const id of ids) entries.add(id)
    groups.set(key, entries)
  }
  if (t.smallBatch) {
    for (const [ac, areas] of Object.entries(t.touches ?? {})) for (const area of areas) add(area, [ac])
    for (const [path, ids] of Object.entries(t.sourceImpact ?? {}))
      if (ids.length > 1) add('共同文件 · ' + path.split('/').at(-1), ids)
  }
  const shared = [...groups].filter(([, ids]) => ids.size > 1).map(([key, ids]) => [key, [...ids]])
  return Object.fromEntries([...shared, ...(t.jointReasons ?? []).map((k) => [k, [...t.criteria]])])
}

interface Verdict {
  result: string
  observations?: Record<string, Record<string, string>>
  jointEvidence?: Record<string, string>
  passed?: string[]
  failed?: string[]
}
interface Candidate extends Scope {
  testRef?: string
  candidate: string
  version: number
  assessment?: unknown
}
export const dimensions = new Set(['logic', 'layout', 'flow', 'result'])
export const dictionary = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Set) && !Buffer.isBuffer(v)

export function assess(t: Candidate, x: Verdict) {
  const { result, observations = {}, jointEvidence = {}, passed = [], failed = [] } = x
  ensure(dictionary(observations) && dictionary(jointEvidence), '按验收编号和关联点提供证据')
  const groups = joint(t)
  ensure(
    Object.keys(observations).every((k) => t.criteria.includes(k)) &&
      Object.keys(jointEvidence).every((k) => Object.hasOwn(groups, k)),
    '证据不属于本轮验收范围',
  )
  for (const entries of Object.values(observations)) {
    ensure(
      dictionary(entries) &&
        Object.keys(entries).length > 0 &&
        Object.keys(entries).every((k) => dimensions.has(k)),
      '验收维度不正确',
    )
    for (const text of Object.values(entries)) safeText(text, 500)
  }
  for (const text of Object.values(jointEvidence)) safeText(text, 500)
  if (result === 'PASS') {
    const checks = Object.entries(t.checks ?? {})
    for (const [key, required] of checks) {
      const dimensions = [...new Set(required)].filter((k) => k !== 'result')
      const missing = dimensions.filter((k) => !Object.hasOwn(observations[key] ?? {}, k))
      ensure(!missing.length, key + ' 尚缺 ' + missing.sort().join(','))
      if (checks.length > 1 && !dimensions.length)
        ensure(Object.hasOwn(observations, key), key + ' 缺可核实结果')
    }
    const missing = Object.keys(groups).filter((k) => !Object.hasOwn(jointEvidence, k))
    ensure(!missing.length, '待补本轮关联验证 · ' + missing.join('、'))
  }
  ensure(
    Array.isArray(passed) &&
      Array.isArray(failed) &&
      [...passed, ...failed].every((k) => t.criteria.includes(k)),
    '核对本批验收编号',
  )
  ensure(!passed.some((k) => failed.includes(k)), '同一项不能同时通过和失败')
  t.assessment = {
    result,
    candidate: t.candidate,
    version: t.version,
    testRef: t.testRef ?? null,
    observations,
    jointEvidence,
    failed,
    passed,
  }
  return null
}

interface Trial {
  metrics?: unknown
  options?: unknown
}
export function compare(x: Trial) {
  const { metrics, options } = x
  if (
    !Array.isArray(metrics) ||
    metrics.length < 1 ||
    metrics.length > 6 ||
    !Array.isArray(options) ||
    options.length !== 2
  )
    throw new ValueError('小试只比较两个可行方案和 1 至 6 个可测维度')
  const names = new Set<string>()
  const weights = metrics.map((m: unknown) => {
    if (
      !dictionary(m) ||
      typeof m.weight !== 'number' ||
      !Number.isSafeInteger(m.weight) ||
      m.weight < 1 ||
      m.weight > 100
    )
      throw new ValueError('维度名称须唯一、权重为 1 至 100 整数')
    names.add(safeText(m.name))
    return m.weight
  })
  ensure(names.size === metrics.length, '维度名称须唯一、权重为 1 至 100 整数')
  const scores = new Map<string, number>()
  for (const option of options) {
    if (!dictionary(option) || !Array.isArray(option.scores) || option.scores.length !== weights.length)
      throw new ValueError('按相同量表打分 1 至 5')
    const points = option.scores.reduce<number>((total: number, score: unknown, i: number) => {
      if (typeof score !== 'number' || !Number.isSafeInteger(score) || score < 1 || score > 5)
        throw new ValueError('按相同量表打分 1 至 5')
      return total + score * weights[i]
    }, 0)
    safeText(option.proof)
    scores.set(safeText(option.name, 64), points)
  }
  ensure(scores.size === 2, '请给两个不同的方案')
  const [a, b] = scores
  return { scores: Object.fromEntries(scores), preferred: a[1] === b[1] ? null : a[1] > b[1] ? a[0] : b[0] }
}
