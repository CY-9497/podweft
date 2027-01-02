import type { Command, Mutation } from './commands'
import type { Task } from './delivery-types'
import type { Results, Steps } from './casebook-model'
import type { Case } from './case_changes'
import type { Placement } from './transition-types'
import type { Workflow } from '../engine/workflow'
import type { FilePath } from './runtime'

export type ActionTask = Task & {
  updated: string
  workflow?: Workflow
  relatedItem?: number
  requestRef?: string
  strategy?: { branch?: string }
  handoffs?: Record<string, { job?: string }>
  jobs: Record<string, { commits?: string[] }>
  lastSmoke?: object
  developers?: Record<string, unknown>
  usage?: Record<string, { text: string; ac: string[] }>
  integration?: string
  changeDraft?: object
  caseSource?: { steps: Steps }
  casePlan?: { file: string }
  caseReport?: { results: Results }
}

export type Options = Pick<Command, 'action' | 'arg'> & { orca?: string | null; sandbox?: FilePath | null }
export interface Fields extends Placement {
  job?: string
  role?: string
  note?: string
  ref?: string
  candidate?: string
  accountPool?: string
  accountStatus?: string
  reviewed?: boolean
  receipt?: string
  confirmed?: boolean
  completed?: boolean
  runtimeDigest?: string
  fromItem?: number
  copyFrom?: string
  select?: string[] | Record<string, string>
  cases?: Record<string, Case>
  usage?: string
  branch?: string
  mode?: string
  integration?: string
  verification?: string
  result?: string
  evidence?: string | null
  independent?: boolean
  passed?: string[]
  observations?: Record<string, Record<string, string>>
  resources?: string[]
  [field: string]: unknown
}
export interface Request extends Fields {
  action?: string
  rev?: number
}
export interface Applied
  extends Partial<Pick<Mutation, 'queued' | 'wake' | 'ready' | 'route' | 'account' | 'approval'>> {
  rev: number
  decisionId?: string
  tab?: unknown
  testData?: Placement['testData']
  brief?: { jointCheck?: boolean; regressionRequired?: boolean }
  cardNotice?: string
  cardUpdate?: string
  reviewSignal?: object
  performanceAdvice?: string[]
  guideNotice?: string
  cleanupNotice?: string
  cleaned?: unknown
  continuation?: unknown
}
export type Apply = (op: string, fields: Fields, rev: number) => Applied
export type Execute = (command: Command) => unknown
