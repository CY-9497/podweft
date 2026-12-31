import { join, dirname } from 'node:path'
import { homedir } from 'node:os'
import { orcaProfile } from '../host/cli'
import { readCards } from '../engine/ledger'
import { locations } from '../engine/store'
import type { efficiencyScope } from '../engine/efficiency-scope'
import type { SignalCounts } from '../engine/call-signals'
import type { FilePath } from './runtime'
import { ensure, ValueError } from './collections'
import { LEAD } from '../engine/labels'
import { summarizeSignals } from '../engine/call-signals'

// Use the same attribution and union of active windows as the sidebar.
// Per-role wall times may overlap. Never apportion tokens by call count.
interface MeasuredRole {
  role: string
  activity?: { tools?: number; failed?: number; signals?: SignalCounts } | null
  usage?: { total?: number; cached?: number; outputs?: number } | null
  attempts?: number
  seconds?: number
  measured?: number
  coordination?: { seconds: number | null }
}
type Scope = ReturnType<typeof efficiencyScope>['phaseGroups'][number]
function compact(scope: Omit<Scope, 'label' | 'indexes'>) {
  const roles = new Map<string, MeasuredRole[]>()
  const linked = scope.roles.filter((r): r is typeof r & MeasuredRole => typeof r.role === 'string')
  for (const r of linked) {
    const list = roles.get(r.role) ?? []
    list.push(r)
    roles.set(r.role, list)
  }
  const sum = (rows: MeasuredRole[], value: (r: MeasuredRole) => number | null | undefined) => {
    const known = rows.map(value).filter((n): n is number => typeof n === 'number' && Number.isFinite(n))
    return known.length ? known.reduce((s, n) => s + n, 0) : null
  }
  const group = (rows: MeasuredRole[]) => ({
    calls: sum(rows, (r) => r.activity?.tools),
    nonzeroOrFailed: sum(rows, (r) => r.activity?.failed),
    tokens: sum(rows, (r) => r.usage?.total),
    cachedInput: sum(rows, (r) => r.usage?.cached),
    output: sum(rows, (r) => r.usage?.outputs),
    coverage: rows.filter((r) => r.usage).length,
    chats: rows.length,
  })
  return {
    attempts: scope.attempts,
    directCount: scope.directCount,
    replies: scope.replies,
    nativeReplies: scope.nativeReplies,
    activeSeconds: scope.timing?.seconds ?? null,
    wallSeconds: scope.wallSeconds,
    otherSeconds: scope.otherSeconds,
    partial: !!(scope.partial || scope.timing?.partial || scope.unlinked),
    ...group(linked),
    unlinked: scope.unlinked,
    cost: null,
    roles: Object.fromEntries(
      [...roles].map(([role, rows]) => [
        role,
        {
          ...group(rows),
          signals: summarizeSignals(rows),
          ...(role === LEAD
            ? { coordinationSeconds: sum(rows, (r) => r.coordination?.seconds) }
            : {
                assignments: sum(rows, (r) => r.attempts),
                finishedSeconds: sum(rows, (r) => (r.measured ? r.seconds : null)),
              }),
        },
      ]),
    ),
  }
}
function readDetail(sandbox: FilePath | null, item: number) {
  const paths = locations(sandbox ? dirname(String(sandbox)) : homedir())
  if (sandbox) {
    paths.base = String(sandbox)
    paths.db = join(paths.base, 'state.sqlite')
    paths.cache = join(paths.home, 'Orca')
  } else paths.cache = orcaProfile()
  const detail = readCards(paths, 'detail', item)
  if (!detail || !('phaseGroups' in detail)) throw new ValueError('未找到原事项')
  return detail
}

// Use the last matching group by version, not its display title. Reporting is
// optional and must never turn a completed native close into a retry.
export function finalMetrics(sandbox: FilePath | null, item: number, version: number) {
  try {
    const detail = readDetail(sandbox, item)
    const group = detail.phaseGroups.at(-1)
    const phases = detail.phaseActivity
    if (!group || !phases || phases[group.indexes.at(-1) ?? -1]?.version !== version) return
    const data = compact(group)
    return {
      scope: group.label,
      calls: data.calls,
      byRole: Object.fromEntries(Object.entries(data.roles).map(([role, value]) => [role, value.calls])),
      tokens: data.tokens,
      cachedInput: data.cachedInput,
      output: data.output,
      coverage: data.coverage,
      chats: data.chats,
      partial: data.partial || !!detail.phasePartial,
      activity: group.indexes.map((i) => ({ label: phases[i].label, calls: phases[i].calls })),
    }
  } catch {
    return
  }
}
export function summaryReport(sandbox: FilePath | null, item: number, phase?: string) {
  const detail = readDetail(sandbox, item)
  const matches = detail.phaseGroups.filter((g) => g.label === phase)
  if (phase) ensure(matches.length === 1, '阶段不存在或有重名，请核实原事项阶段')
  const scope = matches[0] ?? detail
  const activity = matches[0]?.indexes.map((i) => detail.phaseActivity?.[i])
  return {
    item,
    scope: phase ?? 'all',
    stage: detail.stage,
    totals: compact(scope),
    ...(phase
      ? { activity }
      : {
          verdict: detail.verdict,
          stages: detail.phaseGroups.map((g) => ({
            label: g.label,
            calls: compact(g).calls,
            attempts: g.attempts,
            activeSeconds: g.timing.seconds,
            tokens: g.tokens,
            partial: g.partial,
          })),
        }),
    pendingCleanupVersions: detail.pendingCleanupVersions.filter(
      (v) => !activity || activity.some((r) => r?.version === v),
    ),
    ...(detail.phasePartial ? { phasePartial: true } : {}),
    note:
      '耗时为秒。活跃时间合并并行区间，otherSeconds 含等待和未观测时段，派工耗时含等待。缺项为 null，跨阶段会话不分摊 Token 和诊断。checks 仅指最后一次逐项回执，裁决看 result。非零退出含预期失败，费用不估算。' +
      (scope.directCount ? '原生直派回复不等于验收。' : ''),
  }
}
