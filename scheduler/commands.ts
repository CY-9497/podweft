import type { TransitionEvent } from './transition-types'
import type { ScopeHistory } from './review-state'
import type { FilePath } from './runtime'
import type { Destination } from '../engine/model'
import type { Workflow, workflowNext } from '../engine/workflow'
import type { Task as DeliveryTask } from './delivery-types'
import type { Operations } from './ops_guard'
import type { Graph } from './task_graph'
import type { TransitionTask } from './transition-types'

export interface Command {
  action: string
  arg: string | null
  orca: string | null
  sandbox: FilePath | null
  precheck?: boolean
}
export interface Envelope {
  op: string
  event: string
  item: number
  rev?: number
  version?: number
}
type LocalOps =
  | 'workspace'
  | 'commit'
  | 'integrate'
  | 'observe'
  | 'cleanup'
  | 'adopt'
  | 'reconcile-branch'
  | 'test-results'
  | 'test-plan'
  | 'reconcile-report'
  | 'reconcile-history'
  | 'checkpoint'
  | 'guides'
type LocalEvent = { [K in LocalOps]: { op: K; job?: string; ref?: string; reviewed?: boolean } }[LocalOps]
export type LedgerEvent = Envelope & (TransitionEvent | LocalEvent)
// The persistence adapter accepts arbitrary rows. Keep that index signature
// out of the scheduler so a typo in a ticket or job fails at compile time.
export type LedgerTask = DeliveryTask &
  Operations & {
    workflow?: Workflow
    graph?: Graph
    created: string
    updated: string
    project: string
    parentChat?: string
    entryChat?: string
    coordinatorHistory?: string[]
    requestRef?: string
    jointReasons?: string[]
    changes?: ScopeHistory[]
    batches?: (Record<string, unknown> & { criteria: string[] })[]
  }
export interface Mutation {
  item: number
  version: number
  rev: number
  board: { status: string; title: string; summary: string; item: number; next: string }
  pending: boolean
  queued?: boolean
  ready?: number[]
  wake?: Destination[]
  approval?: NonNullable<TransitionTask['approval']>
  scopeUpdate?: { criteria: string[]; affected: string[]; impact: string }
  batch?: { criteria: string[]; nextBatch: string[]; passed: number }
  resumeJob?: string
  workflow?: ReturnType<typeof workflowNext>
  account?: string
  placement?: 'next' | 'current'
  nextAction?: string
  route?: { kind: 'bot'; to: string; chat: string; type: 'question' } | { kind: 'worker'; parentRef: string }
  // Reports and role-specific extensions are populated by the corresponding
  // subsystem and narrowed at their consumption site.
  [attachment: string]: unknown
}
export type MutationResult = Mutation | { duplicate: true; item: number; approval?: never }
