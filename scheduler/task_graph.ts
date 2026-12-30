import { isDeepStrictEqual } from 'node:util'
import { waits } from './assignment'
import { ensure, isKind, nonempty, safeText, ValueError } from './collections'
import { names } from './fields'
import { SPECIALISTS } from './roles'
import type { TransitionTask, TransitionEvent } from './transition-types'

// Keep independent nodes in insertion order within each dependency layer.
function dependencyOrder(graph: Record<string, string[]>) {
  const pending = new Map<string, string[]>(Object.entries(graph)),
    result: string[] = []
  while (pending.size) {
    const ready = [...pending].filter(([, deps]) => deps.every((d: string) => !pending.has(d)))
    if (!ready.length) throw new ValueError('任务之间存在循环依赖')
    for (const [key] of ready) {
      pending.delete(key)
      result.push(key)
    }
  }
  return result
}
interface Node {
  role: string
  artifact: string
  after: string[]
  minutes: number
  remaining: number
  proof?: string
  needsProof?: boolean
}
export interface Graph {
  nodes: Record<string, Node>
  order: string[]
  version: number
}
type Task = TransitionTask & {
  graph?: Graph
  smallBatch?: boolean
  changeDraft?: unknown
  opsRunning?: unknown
  opsGrant?: unknown
  regressions?: Record<string, { status: string }[]>
}
type Nodes = TransitionEvent<'graph'>['nodes']

export function reset(t: Task, nodes: Nodes | null) {
  ensure(
    t.stage === 'build' &&
      ![t.verification, t.smallBatch, t.jobs, waits(t), t.checkStop, t.handoffs, t.changeDraft].some(
        nonempty,
      ),
    '仅在常规实施阶段的安全点调整依赖，保留当前在途工作',
  )
  if (!Array.isArray(nodes)) throw new ValueError('节点应为数组，空数组停用建议')
  if (!nodes.length) {
    delete t.graph
    return null
  }
  const graph: Record<string, Node> = {}
  for (const row of nodes) {
    ensure(
      isKind(row, 'dict') &&
        Object.keys(row).every((k) => ['job', 'role', 'artifact', 'after', 'minutes'].includes(k)),
      '只接收产物依赖，不接收操作指令',
    )
    const job = safeText(row.job, 72)
    ensure(!Object.hasOwn(graph, job) && SPECIALISTS.has(row.role), '节点重复或岗位无效')
    const { minutes = 1, after = [] } = row
    ensure(Array.isArray(after), '前置任务使用数组')
    const deps = after.length ? names(row, 'after') : []
    ensure(Number.isSafeInteger(minutes) && minutes > 0, '耗时估计使用正整数')
    const node: Node = {
      role: row.role,
      after: deps,
      artifact: safeText(row.artifact, 140),
      minutes,
      remaining: minutes,
    }
    Object.defineProperty(graph, job, { value: node, enumerable: true, configurable: true, writable: true })
  }
  ensure(
    Object.values(graph).every((n) => n.after.every((k) => Object.hasOwn(graph, k))),
    '找不到前置任务',
  )
  const edges = Object.fromEntries(Object.entries(graph).map(([key, node]) => [key, node.after]))
  const order = dependencyOrder(edges)

  // A revised estimate affects priority only. Changing an artifact, its role or
  // its dependency chain invalidates proof for the entire downstream branch.
  const old = t.graph
  if (old?.version === t.version) {
    const changed = new Set<string>()
    for (const key of order) {
      const node = graph[key],
        prev = old.nodes[key]
      if (
        !prev ||
        prev.role !== node.role ||
        prev.artifact !== node.artifact ||
        !isDeepStrictEqual(prev.after, node.after) ||
        node.after.some((dep) => changed.has(dep))
      )
        changed.add(key)
      else if (prev.proof) node.proof = prev.proof
    }
  }
  // Propagate critical path length to each predecessor once per edge.
  for (const key of [...order].reverse()) {
    const node = graph[key]
    for (const id of node.after) {
      const parent = graph[id]
      parent.remaining = Math.max(parent.remaining, parent.minutes + node.remaining)
    }
  }
  t.graph = { nodes: graph, order, version: t.version }
  return null
}

interface Receipt {
  op: string
  job?: string
  completed?: boolean
  evidence?: string
  smokeStatus?: string
  event?: string
}
interface Active {
  role: string
  jointCheck?: boolean
  graphReady?: boolean
}
export function record(t: Task, x: Receipt, active?: Active | null) {
  const g = t.graph
  if (!g) return null
  if (g.version !== t.version || ['done', 'canceled', 'test', 'fix', 'integrate'].includes(t.stage)) {
    delete t.graph
    return null
  }
  if (t.stage !== 'build' || !['release', 'checked'].includes(x.op) || !active) return null
  if (!x.job) throw new ValueError('缺少字段 job')
  const node = g.nodes[x.job.trim()]
  if (!node || node.role !== active.role || !x.completed) return null
  if (active.jointCheck && x.smokeStatus !== 'PASS') return null
  if (t.regressions?.[active.role]?.some((r) => r.status !== 'PASS')) return null
  if (!active.graphReady || !node.after.every((k) => g.nodes[k].proof)) return null
  if (typeof x.evidence === 'string' && x.evidence.trim()) {
    if (!x.event) throw new ValueError('缺少字段 event')
    node.proof = x.event
    delete node.needsProof
  } else node.needsProof = true
  return null
}

export function preview(t: Task) {
  const g = t.graph
  if (!g || g.version !== t.version || t.stage !== 'build') return {}
  const held = { ...waits(t), ...t.jobs }
  const blocked = [
    t.opsRunning,
    t.opsGrant,
    t.changeDraft,
    t.checkStop,
    t.recoveryLimit,
    t.handoffs,
    t.workspaceWait,
  ].some(nonempty)
  const roles = new Set(Object.values(held).map((j) => j.role))
  const ready: string[] = [],
    done: string[] = [],
    needsProof: string[] = [],
    waiting: Record<string, string[]> = {}
  for (const key of g.order) {
    const node = g.nodes[key]
    if (node.proof) done.push(key)
    else if (node.needsProof) needsProof.push(key)
    else if (!Object.hasOwn(held, key)) {
      const need = node.after.filter((k) => !g.nodes[k].proof)
      if (need.length) waiting[key] = need
      else if (!blocked && !roles.has(node.role)) ready.push(key)
    }
  }
  ready.sort((a, b) => g.nodes[b].remaining - g.nodes[a].remaining)
  const selected = ready.filter((key) => {
    const role = g.nodes[key].role
    if (roles.has(role)) return false
    roles.add(role)
    return true
  })
  const active = Object.keys(held).filter((k) => Object.hasOwn(g.nodes, k))
  return { graph: { advisory: true, ready: selected, done, waiting, needsProof, active } }
}
