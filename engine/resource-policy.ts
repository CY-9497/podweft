// Shared by the panel worker and the CLI. These decisions are pure; only the
// scheduler may actually reserve an identity or transfer a slot.
type Lease = {
  role?: string
  restartFor?: string
  restartReady?: boolean
  restartResult?: unknown
  after?: unknown
}
export function slotCost(request: Lease, jobs?: Readonly<Record<string, Lease>>): 0 | 1 {
  const owner = request.restartFor && jobs?.[request.restartFor]
  return owner && owner.restartReady && !owner.restartResult && !owner.after ? 0 : 1
}
export function selectAccounts(
  pool: readonly string[],
  held: Readonly<Record<string, unknown>>,
  busy: readonly (readonly string[])[],
  count = 1,
): string[] | undefined {
  if (!Number.isInteger(count) || count < 1) return
  const selected: string[] = []
  for (const key of new Set(pool)) {
    if (held[key] || busy.some((group) => group.includes(key))) continue
    selected.push(key)
    if (selected.length === count) return selected
  }
}
export function overlap(a: string, b: string): boolean {
  if (a.startsWith('service-read:') && b.startsWith('service-read:')) return false
  const first = a.replace(/^service-read:/, 'service:'),
    second = b.replace(/^service-read:/, 'service:')
  return first === second || first.startsWith(second + '/') || second.startsWith(first + '/')
}
