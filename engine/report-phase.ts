import type { QueueTicket } from './model'
import { any as occupied } from './store'

export interface PhaseAssessment {
  result: string
  version: number
  candidate: string
  testRef: string | null
  failed?: string[]
  passed?: string[]
}
interface ReportPhase extends Omit<QueueTicket, 'opsRunning'> {
  opsRunning?: unknown
  currentPhase?: string
  previous?: string
  mode?: string
  candidate?: string
  evidence?: string
  assessment?: PhaseAssessment
  testRef?: string
  caseReport?: unknown
  verification?: unknown
  build?: { caseDesign?: boolean }
  workflow?: unknown
  firstHandoff?: unknown
  approval?: unknown
  handoffs?: unknown
  changeDraft?: unknown
  opsGrant?: unknown
}
// A coordinator can record BLOCKED before QA could start. Only this exact
// version and candidate may be reconciled without a completed QA receipt.
export function recordedPhaseBlock(t: ReportPhase) {
  const a = t.assessment
  return (
    t.mode === 'report' &&
    !t.projectId &&
    !!t.currentPhase &&
    (t.stage === 'test' || (t.stage === 'blocked' && t.previous === 'test')) &&
    !!t.candidate &&
    typeof t.evidence === 'string' &&
    !!t.evidence.trim() &&
    a?.result === 'BLOCKED' &&
    Number.isSafeInteger(t.version) &&
    a.version === t.version &&
    a.candidate === t.candidate &&
    a.testRef === null &&
    !a.failed?.length &&
    !a.passed?.length &&
    !t.testRef &&
    !t.caseReport &&
    !t.verification &&
    !t.build?.caseDesign &&
    !t.workflow &&
    !t.firstHandoff &&
    !t.approval &&
    !t.workspaceWait &&
    !t.workspace &&
    !t.opsRunning &&
    !t.opsGrant &&
    !t.waitingGrant &&
    !t.changeDraft &&
    !t.integrationOwner &&
    !t.externalClosure &&
    ![t.jobs, t.slotWait, t.accountWait, t.checkStop, t.handoffs, t.recoveryLimit].some(occupied)
  )
}
