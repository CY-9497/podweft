import type { DispatchJob, Placement, TransitionTask } from './transition-types'
import type { RuntimeObservation } from './followup'
import type { QueueTicket } from '../engine/model'

export interface Project {
  id: string
  root: string
  personalBranch: string
  integrationBranch: string
  temporaryBranchPrefix: string
  remote: string
  environment: string
  codeReview?: 'off' | 'risk' | 'all'
  autoCommit?: boolean
  autoCleanup?: boolean
  protected?: string[]
  runtime: { services: string[]; nginx?: string }
}

export type FileStates = Record<string, string | null>
export interface Workspace {
  mode: string
  kind: 'primary' | 'temporary'
  path: string
  branch: string
  base: string
  head: string
  generation: number
  commits?: string[]
  preserved?: FileStates
  removed?: boolean
}
export interface Observation extends RuntimeObservation {
  components?: Observation[]
  image?: string
  runtimeDigest?: string
  code?: { base: string; files: FileStates }
  document?: { file: string; digest: string | null }
}
export interface Job extends Omit<DispatchJob, 'before' | 'after'> {
  before?: Observation
  after?: Observation
  commits?: string[]
}

interface Classification {
  smallBatch?: boolean
  review?: { steps?: string[]; classified?: boolean; size?: string }
}
export type Peer = QueueTicket & Classification
// The transition layer also handles unbound tasks. Delivery fills in the
// project-specific fields when it binds a workspace and freezes a candidate.
export type Task = TransitionTask &
  Classification & {
    workspace?: Partial<Workspace>
    temporary?: Workspace
    workspaceWait?: { owners?: number[]; branch?: string }
    skillVersion?: { team: string }
    verification?: { label?: string; validation?: string; document?: string; reason?: string }
    inlineProof?: { observed?: Observation }
    build?: {
      path?: string
      skills?: string
      localBaseline?: string
      document?: Observation['document']
      runtimeDigest?: string
      evidence?: string
    }
    dataScope?: string
    integrationOwner?: boolean
    preIntegration?: { candidate: string; evidence: string }
    smoke?: { observed?: Observation }
  }

export interface WorkspaceInput {
  mode?: string
  branch?: string
  reviewed?: boolean
  parallel?: boolean
  isolate?: boolean
  note?: string
  base?: string
  newBranch?: string
}
export interface CommitInput {
  job?: string
  files?: string[]
  message?: string
}
export interface ObservationInput {
  job?: string
  ref?: string
  point?: string
  runtime?: unknown
}
export type ResourceInput = Placement & { role: string; accountPool?: string }
export type DeliveryEvent =
  | ({ op: 'workspace' } & WorkspaceInput)
  | ({ op: 'commit' } & CommitInput)
  | ({ op: 'observe' } & ObservationInput)
  | { op: 'adopt'; reviewed?: boolean; previous?: string; head?: string }
  | { op: 'reconcile-branch' }
  | { op: 'integrate' }
  | { op: 'cleanup'; confirmed?: boolean }
