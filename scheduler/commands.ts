import type { TransitionEvent } from './transition-types'
import type { FilePath } from './runtime'
import type { Destination } from '../engine/model'
import type { Workflow, workflowNext } from '../engine/workflow'
import type { Ticket } from '../engine/store'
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
type LocalEvent = { [K in LocalOps]: { op: K; job?: string; ref?: string } }[LocalOps]
export type LedgerEvent = Envelope & (TransitionEvent | LocalEvent)
export type LedgerTask = TransitionTask & Ticket & { workflow?: Workflow; created: string; updated: string }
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
