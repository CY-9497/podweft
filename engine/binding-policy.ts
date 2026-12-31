import { LEAD } from './labels'
export interface RoleBinding {
  id?: string
  name: string
  roleKey?: string
  bot?: string
  on: boolean
  allowShared?: boolean
}
export const assignmentKey = (r: Pick<RoleBinding, 'id' | 'name' | 'roleKey'>) =>
  r.id === 'r0' ? LEAD : r.roleKey === 'custom' ? 'custom:' + r.name.trim() : r.roleKey || r.name
export const customRole = (role: string) => /^custom:[^:\r\n]{1,60}$/u.test(role)
export function conflict(role: RoleBinding, others: readonly RoleBinding[], sameTeam: boolean) {
  if (!role.bot) return
  const key = assignmentKey(role)
  if (role.id && role.id !== 'r0' && key === LEAD) return 'entry'
  // Turning a role off keeps its binding. Re-enabling it must not create a second owner.
  const matching = others.filter((r) => r.bot === role.bot && r !== role)
  if (!matching.length) return
  if (matching.some((r) => (key === LEAD) !== (assignmentKey(r) === LEAD))) return 'entry'
  const independent = (fn: string) => fn === '代码审查工程师' || fn === '测试工程师'
  if (
    matching.some(
      (r) => (sameTeam || key !== assignmentKey(r)) && (independent(key) || independent(assignmentKey(r))),
    )
  )
    return 'independent'
  if (!sameTeam) return
  if (key === LEAD) return 'entry'
  if ([role, ...matching].filter((r) => r.allowShared !== true).length > 1) return 'shared'
}
export function bindingIssue(
  role: RoleBinding,
  team: readonly RoleBinding[],
  peers: readonly RoleBinding[][],
) {
  return (
    conflict(
      role,
      team.filter((r) => r.id !== role.id || !role.id),
      true,
    ) ?? conflict(role, peers.flat(), false)
  )
}

type Template = { roles?: RoleBinding[] }
type Issue = NonNullable<ReturnType<typeof conflict>>
// Compare pairs so a legacy configuration can be repaired one binding at a time.
function issues(templates: Template[]) {
  const result = new Map<string, Issue>()
  const seen = new Map<string, { role: RoleBinding; team: number }[]>()
  for (const [team, t] of templates.entries()) {
    for (const role of t.roles ?? []) {
      if (!role.bot) continue
      const key = [team, role.id, role.bot]
      if (role.id && role.id !== 'r0' && assignmentKey(role) === LEAD)
        result.set(JSON.stringify(key), 'entry')
      const previous = seen.get(role.bot) ?? []
      for (const p of previous) {
        const reason = conflict(role, [p.role], p.team === team)
        if (reason) result.set(JSON.stringify([...key, p.team, p.role.id]), reason)
      }
      previous.push({ team, role })
      seen.set(role.bot, previous)
    }
  }
  return result
}
export function newBindingIssue(templates: Template[], prior: Template[] = []) {
  const next = issues(templates)
  if (!next.size) return
  const old = issues(prior)
  for (const [key, reason] of next) if (old.get(key) !== reason) return reason
}
