import type { QueueTicket, Wait } from '../engine/model'
import type { Case } from './case_changes'
import type { FollowupTicket, RuntimeObservation } from './followup'
import type { RestartJob } from './restart'

export type Hold = 'paused' | 'blocked' | 'decision'
export type Stage =
  | Hold
  | 'integrate'
  | 'queued'
  | 'plan'
  | 'build'
  | 'test'
  | 'fix'
  | 'diagnose'
  | 'escalate'
  | 'done'
  | 'canceled'
type Mode = 'report' | 'delivery'
type Risk = 'low' | 'normal' | 'high'
type Verification = 'design' | 'runtime-edit' | 'self'
type Outcome = 'PASS' | 'FAIL' | 'BLOCKED'
type Cases = Record<string, Case>
type Checkpoint = { at: string; done: string; next: string; sideEffects: string; evidence?: string }
type AcceptedReviews = Record<string, { artifact: string; request: string; version: number; by?: 'bot' }>

export interface Placement {
  jointCheck?: boolean
  accountCount?: number
  restartCase?: string
  restartFor?: string
  fullRetest?: boolean
  sharedLogic?: boolean
  environmentMode?: string
  dataMode?: 'create' | 'write' | 'read'
  buildTool?: string
  testData?: { prefix: string; resource: string; scope: string; copyFrom?: string }
  scope?: string[]
  include?: string[]
}
interface Routing {
  parentRef?: string
  replacementReason?: string
  chat?: string
  accountPool?: string
}
export interface WaitingJob extends Wait, Placement, Routing {
  job?: string
  role: string
}
interface Receipt {
  temporary?: 'removed' | 'retained' | 'pending'
  transfer?: import('./transfer').Transfer
  results?: Record<string, { via: string; status: Outcome | 'UNTESTED'; actual: string; evidence: string }>
  fixture?: { name: string; method: 'copy' | 'new'; retained: boolean; note: string }
  services?: Record<
    string,
    { action: string; pid: number; state: string; health: string; head?: string; version?: string }
  >
  usage?: string
  evidence?: string
  navigation?: string
  smokeStatus?: Outcome
  sharedLogic?: boolean
  regression?: { scenario: string; expect: string; actual: string; status: Outcome }[]
}
export interface DispatchJob extends RestartJob, Placement, Routing {
  transfer?: import('./transfer').Transfer
  since?: string
  dispatchEvent?: string
  sendFailed?: boolean
  instruction?: string
  engine?: { tier: string; args: string[]; source: string }
  after?: RuntimeObservation
  restartObserved?: boolean
  previousRef?: string
  target?: string
  taskId?: string
  checkpoint?: Checkpoint
  progressAt?: string
  attention?: { event: string; stopReason: string; at: string }
  development?: boolean
  graphReady?: boolean
  flowStage?: number
  flowRevision?: string
  smokeBaseline?: {
    head: string
    version: number
    path: string | null
    environment: string
    rounds: number
    criteria: string[]
    cases: string[]
  }
  account?: string
  accounts?: string[]
  reviewReport?: import('./code-review').ReviewReport
  receipt?: Receipt
}
interface Repair {
  failed: string[]
  defects: string[]
  baseline: string
  tester: string
  owner?: string
  cause?: string
  fixRef?: string
  diagnoseRef?: string
  reviewRef?: string
  ruling?: { note: string; testRef?: string; reviewRef?: string }
}

// The ledger owns persistence and revision increments. Transitions change this
// same object, including jobs referenced by other parts of the scheduler.
export interface TransitionTask
  extends FollowupTicket,
    Pick<
      QueueTicket,
      | 'title'
      | 'coordinatorChat'
      | 'projectId'
      | 'workspaceWait'
      | 'externalClosure'
      | 'waitingGrant'
      | 'dependsOn'
      | 'dependencyVersions'
      | 'nativeVersion'
      | 'startedNative'
    > {
  workflow?: import('../engine/workflow').Workflow
  nativeNumber?: number
  nativeOwner?: string
  teamScope?: import('../engine/role-binding').TeamScope
  firstHandoff?: { role: string; receipt?: string }
  authority?: import('../engine/authority').AuthorityPolicy
  intakeId?: string
  run: string
  rev: number
  synced: number
  version: number
  priority: string
  mode: Mode
  scopeReason: string
  scopeChange?: string
  stage: Stage
  previous?: Stage
  owner: string
  next: string
  evidence: string
  chats?: Record<string, string>
  usedChats?: string[]
  attemptCount?: number
  jobs: Record<string, DispatchJob>
  checkStop?: Record<string, DispatchJob>
  slotWait?: Record<string, WaitingJob>
  accountWait?: Record<string, WaitingJob>
  handoffs?: Record<string, WaitingJob>
  recoveryLimit?: Record<string, { job: string; ref: string }>
  lastStep?: {
    job: string
    role: string
    ref: string
    stage: Stage
    candidate: string
    checkpoint: Checkpoint | null
    completed: boolean
    note: string
  }
  nextBatch?: string[]
  causes: Record<string, number>
  repair?: Repair
  extraRepair?: boolean
  rulings?: { plan: string; failed: string[] }[]
  defects?: Record<string, { criterion: string; state: string; attempts: number; failures: number }>
  history?: string[]
  review?: {
    steps: string[]
    accepted: AcceptedReviews
    size?: string
    required?: string[]
    manual?: string[]
    mode?: string
  }
  priorReviews?: AcceptedReviews[]
  codeReview?: import('./code-review').CodeReview
  codeReviewRequired?: boolean
  reviewRisk?: boolean
  strategy?: { exposure?: Risk; workType?: string }
  independentRequired?: boolean
  verification?: { kind: Verification; role: string; label?: string }
  cases?: Cases
  caseSource?: { copyFrom?: string; fromItem: number; module: string; feature: string }
  services?: Record<string, { stamp: bigint }>
  workspace?: { head: string; mode?: string }
  reportedFailures?: string[]
  maintenance?: Maintenance
  priorMaintenance?: Maintenance[]
  pausedWorkspace?: { mode: string; head: string; path: string }
  inlineProof?: { role: string; ref: string; version: number; rounds: number; evidence: string }
  approval?: { id: string; step: string; version: number; prior: Stage; artifact: string; summary: string }
  reportGaps?: Record<string, string>
  phaseQueue?: { criteria: string[]; label?: string }[]
  currentPhase?: string
  phaseIssues?: { version: number; criteria: string[]; result: 'FAIL' | 'BLOCKED' }[]
  sessionScope?: string
  setupHint?: { key: string; version: number; cache: string }
  qaCleanup?: Record<number, NonNullable<Receipt['temporary']>>
  blind?: boolean
  testMode?: 'business' | 'reproduction' | 'technical'
  smallBatch?: boolean
  transfer?: import('./transfer').Transfers
  chatScopes?: Record<string, { key: string; version: number }>
}

interface Maintenance {
  operation: 'history' | 'createBranch' | 'inspect'
  before: string
  index: string
  base?: string
  newBranch?: string
}
interface Note {
  note: string
}
interface Scope {
  trial?: Record<string, unknown>
  checks?: Record<string, string[]>
  touches?: Record<string, string[]>
  cases?: Cases
  jointReasons?: string[]
}
interface Reopen extends Note, Scope {
  phaseQueue?: import('./phases').Phase[]
  reviewMode?: 'smart' | 'staged' | 'specified' | 'auto'
  reviewSteps?: string[]
  requiredSteps?: string[]
  reviewReason?: string
  mode?: Mode
  workType?: string
  exposure?: Risk
  size?: string
  hasUI?: boolean
  scopeReason?: string
  criteria?: string[]
  affected?: string[]
  environment?: string
  materials?: Record<string, string>
  independentRequired?: boolean
}
interface Build extends Note, Scope {
  sessionScope?: string
  repository?: string
  baseline?: string
  blind?: boolean
  testMode?: 'business' | 'reproduction' | 'technical'
  codeReviewRequired?: boolean
  fromItem?: number
  copyFrom?: string
  select?: Record<string, string>
  verification?: Verification | 'independent'
  integration?: 'ui' | 'api' | 'source'
  validation?: string
  sourceReason?: string
  risk?: Risk
  exposure?: Risk
  role?: string
  document?: string
  documentOnly?: boolean
  independentRequired?: boolean
}
interface OperationTarget {
  targetEnv: string
  system: string
  component: string
  operation: string
  revision: string
  change: string
  impact: string
}
interface Findings {
  deliverySummary?: Record<string, unknown>
  candidate: string
  evidence: string
  tester?: string
  note?: string
  passed?: string[]
  failed?: string[]
  blocked?: string[]
  reviewed?: boolean
  independent?: boolean
  cause?: string
  owner?: string
  observations?: Record<string, Record<string, string>>
  jointEvidence?: Record<string, string>
}
type Verdict = Findings &
  (
    | { result: 'PASS'; passed: string[]; independent: boolean }
    | { result: 'FAIL'; failed: string[] }
    | { result: 'BLOCKED'; note: string }
  )
interface Check extends Note, Receipt {
  job: string
  ref: string
  completed?: boolean
}
interface TransitionFields {
  'workflow-skip': Note & { role: string; workflowIndex: number }
  new: import('../engine/workflow-policy').IntakeProfile & {
    projectId?: string
    independentRequired?: boolean
    title?: string
    project?: string
    criteria?: string[]
    smallBatch?: boolean
    phaseQueue?: { criteria: string[]; label?: string }[]
  }
  sync: { nativeVersion?: number }
  graph: { nodes: { job: string; role: string; artifact: string; after?: string[]; minutes?: number }[] }
  answer: Note & {
    request: string
    replyRef: string
    verified: boolean
    choice: 'approve' | 'revise' | 'hold' | 'cancel'
  }
  review: Note & { step: string; artifact: string }
  'repair-review': Note & { artifact: string }
  change: Note &
    Scope & {
      criteria: string[]
      affected: string[]
      impact: string
      origin: string
      risk?: Risk
      reviewed?: boolean
      required?: boolean
      artifact?: string
    }
  'ops-review': OperationTarget
  'ops-take': OperationTarget & { request: string }
  'ops-drop': Note & { request: string }
  'ops-result': Note & { request: string; outcome: 'succeeded' | 'failed' | 'not-started' }
  reopen: Reopen
  'phase-blocked': Note & { reviewed: true; evidence: string }
  phases: { phaseQueue: import('./phases').Phase[] }
  append: Note &
    Scope & {
      criteria: string[]
      projectId: string
      risk: Risk
      exposure?: Risk
      defer?: boolean
      compatible?: boolean
    }
  priority: { priority: string }
  bind: { run: string }
  unqueue: Note & { job: string }
  checked: Check & { recover?: string }
  depend: { items: number[] }
  reserve: Note &
    Routing &
    Omit<Placement, 'testData'> & {
      role: string
      job: string
      system?: string
      resources?: string[]
      correction?: string
    }
  escalation: { event: string; run: string; job: string; taskId: string; ref: string; stopReason: string }
  attach: { job: string; ref: string; chat?: string; taskId?: string; replacementReason?: string }
  release: Check & {
    result?: 'PASS' | 'FAIL'
    confirmed: boolean
    accountStatus?: string
    source?: string
    replyRef?: string
    receipt?: string
    head?: string
    reviewed?: boolean
  }
  note: Note & { owner?: string }
  cancel: Note & { wholeTask?: boolean }
  resume: Note & { userDecision?: string }
  paused: Note
  blocked: Note
  decision: Note
  reassign: Note & { tester?: string; owner?: string }
  revise: Note & Scope & { criteria: string[]; impact?: string; scopeChange?: string }
  plan: Note & Scope
  build: Build
  independent: Note & { owner?: string }
  candidate: Scope & {
    candidate: string
    tester?: string
    validation?: string
    channels?: Record<string, string>
    runtimeDigest?: string
    channelReason?: string
  }
  'review-decision': Note & { candidate: string; decision: 'accept' | 'fix'; owner?: string; reviewed: true }
  verdict: Verdict
  route: Note & { owner: string; cause: string }
  ruling: Note & { owner: string; reviewed: boolean }
}

export type TransitionOp = keyof TransitionFields
// In-process transitions also run on an already loaded ticket, without an
// event envelope. The ledger validates the envelope when persisting a command.
type Envelope = { event?: string; item?: number; rev?: number; version?: number }
export type TransitionEvent<K extends TransitionOp = TransitionOp> = {
  [O in K]: { op: O } & Envelope & TransitionFields[O]
}[K]
