import { DomainError } from './domain-error'
import { LEAD, ROLES } from './labels'
export interface Binding {
  id: string
  name: string
}
export interface TeamScope {
  team: string
  revision: number
  bots: Record<string, Binding>
}
export { assignmentKey as roleKey } from './binding-policy'
export function botName(t: { teamScope?: TeamScope }, role: string) {
  const scope = t.teamScope
  if (!scope || role === 'Worker') return role
  if (role === LEAD) return scope.bots[LEAD]?.name ?? LEAD
  if (!ROLES.has(role) || !Object.hasOwn(scope.bots, role))
    throw new DomainError('当前团队未发布该岗位的 Bot 绑定，请先核实分工')
  return scope.bots[role].name
}
export function matchesBinding(
  bots: { id?: string; name: string; paused?: boolean }[],
  name: string,
  id?: string,
) {
  const matches = bots.filter((b) => b.name === name)
  return matches.length === 1 && !matches[0].paused && (!id || matches[0].id === id)
}
