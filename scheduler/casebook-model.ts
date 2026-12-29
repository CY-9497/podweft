import { at, ensure, equal, nonempty } from './collections'
import type { DispatchJob, TransitionTask } from './transition-types'

export interface Step {
  priority: string
  kind: string
  input: string
}
export type Steps = Record<string, Step>
export interface Plan {
  module: string
  feature: string
  scope: string
  preconditions: string
  limits: string
  changed: string[]
  steps: Steps
  version: number
  candidate: string
  ref: string
  file?: string
}
export type Receipt = NonNullable<DispatchJob['receipt']>
export type Results = NonNullable<Receipt['results']>
export type Outcome = Results[string]['status']
export type Cases = NonNullable<TransitionTask['cases']>
export interface Selection {
  fromItem?: number
  select?: string[] | Record<string, string>
  copyFrom?: string
}
export interface Hints {
  usage?: Record<string, string>
  copyFrom?: string
}
export interface CaseTask extends TransitionTask {
  changeDraft?: unknown
}
export interface SourceTask extends CaseTask {
  caseReport?: NonNullable<TransitionTask['caseReport']> & {
    fixture?: { name: string; retained: boolean }
    results: Results
  }
  usage?: Record<string, { text: string; ac: string[] }>
}

// Existing tickets may carry only a candidate and the keys of its steps.
// Publication also reads the detailed plan and per-case evidence.
export type Report = NonNullable<TransitionTask['caseReport']> & {
  fixture?: Receipt['fixture']
  restart?: { case: string }
  retested?: Record<string, Outcome>
  results: Results
}

export function required(t: Pick<TransitionTask, 'build' | 'verification'>): boolean {
  return !!t.build?.caseDesign && !nonempty(t.verification)
}

export function valid(t: Pick<TransitionTask, 'casePlan' | 'cases' | 'version' | 'candidate'>): boolean {
  const plan = t.casePlan
  return (
    nonempty(plan) &&
    at(plan, 'version') === at(t, 'version') &&
    at(plan, 'candidate') === at(t, 'candidate') &&
    equal(new Set(Object.keys(at(plan, 'steps'))), new Set(Object.keys(at(t, 'cases'))))
  )
}

type SummaryRow = Pick<Results[string], 'status' | 'via'>
export function disposition(t: Pick<TransitionTask, 'cases'>, rows: Record<string, SummaryRow>) {
  const cases: Cases = at(t, 'cases')
  ensure(equal(new Set(Object.keys(rows)), new Set(Object.keys(cases))), '结果缺项，请核对本次范围')
  const counts: Partial<Record<Outcome, number>> = {}
  const issues: Record<string, Outcome> = {}
  for (const [id, row] of Object.entries(rows)) {
    const status: Outcome = at(row, 'status')
    ensure(
      status !== 'PASS' || at(row, 'via') === at(cases[id], 'via'),
      '证据渠道不符，核实原回执后用 review，不自动结单',
    )
    counts[status] = (counts[status] ?? 0) + 1
    if (status !== 'PASS') issues[id] = status
  }
  // Existing CLI consumers receive zero counts up to and including the first
  // failing category. Keep the same priority and sparse response.
  for (const result of ['FAIL', 'BLOCKED', 'UNTESTED'] as const) {
    counts[result] ??= 0
    if (counts[result]) return { result, counts, issues }
  }
  return { result: 'PASS' as const, counts, issues }
}
