import { uid } from '../engine/store'
import { waits } from './assignment'
import { ensure, nonempty } from './collections'
import { val } from './fields'
import { LABELS } from './review-policy'
import type { TransitionTask } from './transition-types'
import type { Case } from './case_changes'

export interface Proposal {
  criteria: string[]
  impact: string
  note: string
  affected: string[]
  origin: string
  touches?: Record<string, string[]>
  checks?: Record<string, string[]>
  cases?: Record<string, Case>
}
// A revision keeps the previous scope. An approved incremental change
// also carries the proposal and evidence, including the affected criteria.
interface Revision {
  version: number
  prior: string[]
  candidate: string
  impact: string
  testRef?: string | null
}
export type ScopeHistory = Revision | (Revision & Proposal & { evidence: string; stage: string })
export interface Operation {
  projectId: string
  targetEnv: string
  component: string
  system: string
  operation: string
  revision: string
  change: string
  impact: string
  site: string
  entry: string
  job?: string
  branchParameter?: string | null
  release?: unknown
  cluster?: string
  namespace?: string
  workspace?: string
  deployment?: string
}
interface Context {
  proposal?: Proposal
  workflowIndex?: number
  workflowSkip?: { role: string; reason: string }
  workflowRevision?: string
  target?: Operation
  coordinator?: string
  run?: string
  candidate?: string
}
export type Request = NonNullable<TransitionTask['approval']> & Context
export type Reviewing = TransitionTask & {
  approval?: Request
  review?: { size?: string }
  changeDraft?: { proposal: Proposal; required: boolean; feedback?: string; artifact?: string }
}

export function pending(t: Pick<TransitionTask, 'review'>) {
  const review = t.review
  return review?.steps?.find((step) => !Object.hasOwn(review.accepted ?? {}, step)) ?? null
}

export function start(
  t: Reviewing,
  x: { artifact?: string; note: string },
  step: string,
  extra?: Context | null,
) {
  ensure(
    ![t.approval, t.jobs, waits(t), t.checkStop, t.handoffs, t.workspaceWait].some(nonempty),
    '请先核实实际执行与未决派工',
  )
  ensure(Object.hasOwn(LABELS, step), '审批节点无效')
  t.approval = {
    id: uid(),
    step,
    version: t.version,
    prior: t.stage,
    artifact: val(x, 'artifact', 600),
    summary: val(x, 'note', 800),
    ...extra,
  }
  t.stage = 'decision'
  t.next = '待确认 · ' + LABELS[step]
  return null
}
