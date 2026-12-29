import { LEAD } from './labels'

export const LABELS: Record<string, string> = {
  requirements: '需求范围',
  prototype: '交互原型',
  experience: '需求与原型',
  architecture: '架构取舍',
  solution: '技术设计与代码实施计划',
  change: '增量变更',
  repair: '新修复方案',
  operations: '环境更新',
  workflow: '流程节点确认',
  choice: '方案选择',
}

export const scopes = [
  'technical',
  'planning',
  'fix',
  'testing',
  'recovery',
  'local',
  'prototype',
  'architecture',
  'solution',
  'requirements',
  'repair',
] as const
export type Scope = (typeof scopes)[number]
export type Level = 0 | 1 | 2
export interface Authority {
  level: Level
  scopes: Scope[]
}
export interface AuthorityView extends Authority {
  source: 'default' | 'team' | 'ticket' | 'user'
  team?: string
  revision: number
  editable: boolean
}
export interface DecisionEntry {
  at: string
  role: string
  scopes?: Scope[]
  kind: 'auto' | 'lead' | 'human' | 'request' | 'grant'
  title: string
  reason?: string
  impact?: string
  plan?: string
  evidence?: string
  outcome?: 'pass' | 'fail' | 'pending' | 'rework'
  version?: number
}
export interface DecisionStats {
  autonomous: number
  human: number
  waitingSeconds: number | null
  rework: number
  verified: number
  passed: number
  avoidable: number | null
}
export interface AuthorityPolicy {
  team?: string
  revision: number
  roles: Record<string, Authority>
  override?: Authority & { source: 'ticket' | 'user' }
  repairUsed?: number
}
const names: Record<Scope, [string, string]> = {
  technical: ['技术方案选择', 'Technical choices'],
  planning: ['计划与任务调整', 'Planning and scheduling'],
  fix: ['缺陷修复方案', 'Fix strategy'],
  testing: ['测试与补验策略', 'Test strategy'],
  recovery: ['异常恢复处理', 'Recovery'],
  local: ['本机环境更新', 'Local services'],
  prototype: ['交互原型确认', 'Prototype review'],
  architecture: ['重大架构取舍', 'Architecture review'],
  solution: ['技术设计与实施计划', 'Solution review'],
  requirements: ['需求范围确认', 'Requirements review'],
  repair: ['超限返工一次', 'One extra repair'],
}
export const scopeLabel = (s: Scope, en = false) => names[s][en ? 1 : 0]
export const levelLabel = (n: Level, en = false) =>
  (en
    ? ['L0 · Human decisions', 'L1 · Limited autonomy', 'L2 · Full autonomy']
    : ['L0 · 人工决策', 'L1 · 有限自主决策', 'L2 · 完全自主决策'])[n]
const routine: Scope[] = ['technical', 'planning', 'fix', 'testing', 'recovery', 'local']
const developer: Scope[] = ['technical', 'fix', 'testing', 'recovery', 'local']
const byRole = new Map<string, Scope[]>([
  [LEAD, routine],
  ['前端工程师', developer],
  ['后端工程师', developer],
  ['需求分析师', ['planning', 'recovery']],
  ['架构师', ['technical', 'planning', 'fix', 'recovery']],
  ['代码审查工程师', ['technical', 'recovery']],
  ['测试工程师', ['testing', 'recovery']],
  ['实施运维工程师', ['local', 'recovery', 'technical']],
  ['文档工程师', ['planning', 'technical', 'recovery']],
])
export function permitted(role: string, level: Level): Scope[] {
  if (level === 0) return []
  if (role === LEAD && level === 2) return [...scopes]
  return [...(byRole.get(role) ?? ['planning', 'recovery'])]
}
export function preset(level: Level, role = LEAD): Authority {
  return { level, scopes: permitted(role, level) }
}
export function validAuthority(x: unknown, role = LEAD): x is Authority {
  if (!x || typeof x !== 'object' || !('level' in x) || !('scopes' in x) || !Array.isArray(x.scopes))
    return false
  if (x.level !== 0 && x.level !== 1 && x.level !== 2) return false
  const valid = permitted(role, x.level)
  return new Set(x.scopes).size === x.scopes.length && x.scopes.every((s) => valid.includes(s))
}
export function canDecide(a: Authority, category: Scope, risk: unknown, reversible: unknown) {
  return (
    reversible === true &&
    a.scopes.includes(category) &&
    (a.level === 1
      ? risk === 'low'
      : a.level === 2 && typeof risk === 'string' && ['low', 'normal', 'high'].includes(risk))
  )
}
export function effective(policy?: AuthorityPolicy, role = LEAD): Authority {
  const stored = policy?.roles?.[role]
  const base = validAuthority(stored, role) ? stored : preset(0)
  const override = policy?.override
  if (!override) return base
  if (!validAuthority(override)) return preset(0)
  if (role === LEAD) return { level: override.level, scopes: override.scopes }
  // A ticket grants additional authority to its coordinator, never to a specialist.
  // Narrowing a ticket also caps its specialists for the rest of that request.
  return {
    level: Math.min(override.level, base.level) as Level,
    scopes: base.scopes.filter((s) => override.scopes.includes(s)),
  }
}
export function authorityView(policy: AuthorityPolicy | undefined, editable: boolean): AuthorityView {
  return {
    ...effective(policy),
    source: policy?.override?.source ?? (policy?.team ? 'team' : 'default'),
    ...(policy?.team ? { team: policy.team } : {}),
    revision: policy?.revision ?? 0,
    editable,
  }
}
