import { LEAD } from '../../engine/labels'
import { roleKey } from '../../engine/role-binding'
import type { SetupPreview } from './contracts'
type Readiness = SetupPreview['readiness']
export function diagnoseEmptyBoard(
  r: Readiness | null,
  roles: readonly { on: boolean; bot: string; name: string; roleKey?: string }[],
  index: number,
) {
  if (!r) return 'unknown'
  if (
    r.ledger !== 'ready' ||
    !r.cli ||
    !r.nodeReady ||
    r.parity.skill !== 'match' ||
    r.parity.scripts !== 'match'
  )
    return 'env'
  const assigned = roles.filter((role) => role.on && role.bot)
  const lead = assigned.find((role) => roleKey(role) === LEAD)
  // Setup readiness belongs to the starter team. Never attribute its Bot
  // bindings or publication state to a different selected team.
  if (
    !lead ||
    !assigned.some((role) => roleKey(role) !== LEAD && role.bot !== lead.bot) ||
    (r.index === index && (!r.leadLinked || !r.ownerMatches || !r.specialists.length || !r.published))
  )
    return 'roles'
  return 'tasks'
}
