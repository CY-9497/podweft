import { at, equal } from './collections'
import type { DispatchJob } from './transition-types'
import type { Observation } from './delivery-types'
import type { Case } from './case_changes'

export const FRONT = '前端工程师'
export const BACK = '后端工程师'
export const ROLES = new Set<string>([FRONT, BACK])
type Baseline = NonNullable<DispatchJob['smokeBaseline']>
interface Channel {
  integration?: string
  cases?: Record<string, Partial<Case>>
  developers?: Record<string, unknown>
}
interface Source extends Channel {
  criteria?: string[]
  workspace?: { head?: string; path?: string }
  environment?: string
  version?: number
  rounds?: number
}
export interface Smoke {
  observed?: Observation
  baseline?: Baseline
  ref?: string
  role?: string
  via?: string
  evidence?: string
}
export interface SmokeSource extends Source {
  smoke?: Smoke
  caseRestoration?: { smokeRef?: string; restored: string[]; version: number; cases: Channel['cases'] }
}

export function kind(t: Channel) {
  const via = new Set(Object.values(t.cases ?? {}).map((c): string => at(c, 'via')))
  if (via.has('ui')) return 'ui'
  if (via.has('api')) return t.integration === 'ui' ? 'ui' : 'api'
  if (t.integration) return t.integration
  if (via.size === 1 && via.has('source')) return 'source'
  return Object.hasOwn(t.developers ?? {}, FRONT) ? 'ui' : 'api'
}
export function owner(t: Channel) {
  return kind(t) === 'ui' ? FRONT : BACK
}
export function current(t: Source): Baseline {
  const w: NonNullable<Source['workspace']> = at(t, 'workspace')
  return {
    head: at(w, 'head'),
    version: at(t, 'version'),
    path: w.path ?? null,
    environment: at(t, 'environment'),
    rounds: at(t, 'rounds'),
    criteria: [...at(t, 'criteria')],
    cases: Object.keys(t.cases ?? {}).sort(),
  }
}

// A smoke test attests to the developer path, never individual QA cases.
// Match its original baseline, then compare an independently recorded amendment.
export function matchesSmoke(t: SmokeSource): boolean {
  const proof = t.smoke
  if (!proof) return false
  const expected = current(t)
  if (equal(proof.baseline, expected)) return true
  const a = t.caseRestoration
  if (
    proof.via !== 'ui' ||
    !a?.smokeRef ||
    !a.restored.every((id) => t.cases?.[id]?.via === 'api') ||
    proof.ref !== a.smokeRef ||
    kind(t) !== proof.via ||
    a.version !== t.version ||
    !equal(a.cases, t.cases)
  ) {
    return false
  }
  return equal(proof.baseline, {
    ...expected,
    cases: expected.cases.filter((id) => !a.restored.includes(id)),
  })
}
