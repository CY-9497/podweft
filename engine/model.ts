// Projections of the existing ledger. Historical tickets and a new reservation
// have different optional fields; neither needs to manufacture missing records.
export interface Lease {
  role?: string
  resources?: string[]
  restartFor?: string
  restartReady?: boolean
  restartResult?: unknown
  after?: unknown
}
export interface Wait extends Lease {
  resources: string[]
  pool?: string
  accountCount?: number
  deferred?: boolean
  since?: number
}
export interface QueueTicket {
  nativeNumber?: number
  nativeOwner?: string
  teamScope?: import('./role-binding').TeamScope
  item: number
  title: string
  stage: string
  version?: number
  coordinatorChat?: string
  created?: string
  projectId?: string
  priority?: string
  jobs?: Record<string, Lease>
  checkStop?: Record<string, Lease>
  opsRunning?: Lease
  slotWait?: Record<string, Wait>
  accountWait?: Record<string, Wait>
  workspaceWait?: { mode: string }
  waitingGrant?: boolean
  workspace?: { mode?: string; path?: string; removed?: boolean }
  integrationOwner?: unknown
  recoveryLimit?: unknown
  dependsOn?: number[]
  dependencyVersions?: Record<string, number>
  reportedFailures?: unknown
  phaseIssues?: unknown
  externalClosure?: boolean
  startedNative?: boolean
  nativeVersion?: number
}
export interface NativeCard {
  title?: string
  chat?: string
  status?: string
  nativeVersion?: number
}
export interface Destination {
  item: number
  job: string
  version?: number
  coordinatorChat?: string
  step?: 'integrate' | 'workspace'
}
export type Reservation = [Destination, string | string[] | null]
export type Request = readonly [number, string, Wait]
export interface QueueInput {
  tickets: readonly QueueTicket[]
  now: number
  projects: {
    policy?: { maxExecutors?: number; agingMinutes?: number }
    projects?: Record<string, { root?: string }>
  }
  native: ReadonlyMap<number, NativeCard>
  held: Readonly<Record<string, unknown>>
  inventory: ReadonlyMap<string, string[]>
  request?: Request
}
