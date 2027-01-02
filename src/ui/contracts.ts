import type { ConfigError } from '../../engine/config-errors'
import type { Bot, Mount, Role } from '../../host/types'
import type { roleProfiles } from '../../host/profiles'
import type { Diagnostics } from '../../host/diagnostics'
import type {
  SyncInput,
  SyncPlan,
  SyncResult,
  SchedulerSelection,
  SchedulerContent,
} from '../../host/scheduler-sync'
import type { activeSpan } from '../../engine/ledger'
import type { BoardItem, FlowEvent } from '../model'

export type Language = 'zh' | 'en'
export type RoleTemplates = Record<Language, ReturnType<typeof roleProfiles>>
export interface Skill {
  retained?: boolean
  guide?: boolean
  id: string
  name: string
  custom?: boolean
  tags?: string[]
  extra?: boolean
  local: string
}
export interface SkillDetail {
  guide?: boolean
  id: string
  rev: string
  builtin: string
  text: string
  local: string | null
  custom: boolean
  extra?: boolean
  inherited?: boolean
  tags?: string[]
  targets?: string[]
  conflicts?: string[]
  applied?: boolean
}

export type TeamRole = Role & { delivery?: string; peers?: string[] }
export type Group = { id: string; name: string; parent: string; color: string }
export interface Step<Owner = string> {
  skill?: string
  reviewOnly?: boolean
  acceptJoint?: boolean
  label: string
  owner: Owner
  kind: number
  work: string
  fail: number
}
export interface Workflow<Owner = string> {
  tags?: string[]
  name: string
  steps: Step<Owner>[][]
}
export interface Team {
  general?: boolean
  teamId?: string
  tags?: string[]
  schema: 2
  starter?: boolean
  profileLanguage?: Language
  roles: TeamRole[]
  defs: Workflow[]
  groups: Group[]
}
export interface LegacyTeam {
  schema?: 1
  profileLanguage?: Language
  groups: number[]
  owners: (string | null)[]
  enabled: boolean[]
  duties: string[]
  skills: string[][]
  flows?: number[][]
  defaultsByRole?: RoleTemplates[Language]
  defs: Workflow<number | string>[]
}
export type Settings<T = Team> = { teams: string[]; templates: T[] }
export type SetupPreview = Awaited<ReturnType<typeof import('../../host/onboarding').onboarding>>

export type Pool = { key: string; name: string; domain: string; web: boolean; browsers: number; idle: number }
export interface Account {
  key: string
  login: string
  pool: string
  domain: string
  web: boolean
  state: '占用中' | '待核实' | '停用' | '可用'
  enabled: boolean
  pending: boolean
  reason: string
  shared?: number
  alias: string
  role: string
  title: string
  since: string | null
}
export interface Project {
  codeReview?: string
  key: string
  name: string
  repo: string
  branch: string
  mine: string
  remote: string
  aliases: string
  env: string
  pool: string
}
export interface Environment {
  key: string
  entry: string
  services: string
  projects: string
  nginx: string
  fallback: string
  note: string
  jenkins: string
  front: string
  back: string
  branchParameter: string
  k8s: string
  cluster: string
  workspace: string
  ns: string
  kproject: string
  deployFront: string
  deployBack: string
  nacos: string
  space: string
  group: string
  dataIds: string
}
export interface Resources {
  rev: string
  envs: Environment[]
  projects: Project[]
  pools: Pool[]
  accounts: Account[]
  jobs: {
    role: string
    title: string
    project: string
    account: string
    pool: string
    since: string | null
  }[]
  domain: string
  limit: number
}

export type HandoffCode =
  | 'registered'
  | 'pending'
  | 'unknown'
  | 'notified'
  | 'delivered'
  | 'unbound'
  | 'dispatching'
  | 'sendFailed'
  | 'attention'
  | 'restart'
  | 'blocked'
  | 'reviewed'
export interface RunStatus {
  audit?: import('../../engine/audit-summary').AuditSummary
  recovery?: import('../../engine/recovery').RecoveryRow[]
  health?: { code: HandoffCode; role: string }[]
  workflow?: {
    mode?: import('../../engine/workflow-policy').WorkflowRule['mode']
    scope?: import('../../engine/workflow-policy').WorkflowScope
    skipped?: import('../../engine/workflow').Workflow['skipped']
    team: string
    name: string
    revision: string
    step?: string
    failure?: import('../../engine/workflow').Workflow['failure']
  }
  pendingNotice?: { action: 'resume-notice'; job: string; role: string }
}
export type UsageCount = 'inputs' | 'outputs' | 'cached' | 'reasoning' | 'total'
export type ActivityCount = 'tools' | 'turns' | 'failed' | 'repeat'
export interface RunRole {
  role: string
  chat: string | null
  openable?: boolean
  attempts: number
  seconds: number
  direct?: boolean
  coordinator?: boolean
  coordination?: ReturnType<typeof activeSpan>
  runningSeconds?: number | null
  measured?: number
  current?: boolean
  sharedUsage?: boolean
  gap?: string
  usage?:
    | (Partial<Record<UsageCount, number>> & { snapshot?: string; partial?: boolean; sources?: string[] })
    | null
  activity?:
    | (Partial<Record<'failed' | 'repeat', number>> & {
        tools: number
        turns: number | null
        peak?: number
        signals?: import('../../engine/call-signals').SignalCounts
      })
    | null
}
export interface RunCard extends BoardItem, RunStatus {
  phaseGroups?: Array<
    Pick<
      RunCard,
      | 'roles'
      | 'known'
      | 'unlinked'
      | 'attempts'
      | 'fails'
      | 'partial'
      | 'tokens'
      | 'timing'
      | 'wallSeconds'
      | 'otherSeconds'
      | 'replies'
      | 'nativeReplies'
      | 'directCount'
    > & { label: string; indexes: number[] }
  >
  replies?: number
  nativeReplies?: number
  directCount?: number
  phaseActivity?: import('../../engine/phase-activity').PhaseActivity[]
  phasePartial?: boolean
  directChats?: number
  coordinator: string | null
  flow: FlowEvent[]
  roles: RunRole[]
  verdict?: string | null
  history: Record<string, string>[]
  fails: number
  known: number
  partial: boolean
  unlinked: number
  issues?: string[]
  tokens: number | null
  timing?: ReturnType<typeof activeSpan>
  wallSeconds?: number | null
  otherSeconds?: number | null
}

type SkillWrite = SkillDetail | { conflict: true } | { busy: true }
type SkillInput = { id: string; rev: string; selected?: string }
type DutyInput = { team: number; role: string; botId: string; version: number } & (
  | { action: 'preview' }
  | { action: 'apply'; rev: string; confirmed: true }
)
type DutyResult =
  | { conflict: true }
  | { busy: true }
  | { saved: boolean }
  | { name: string; duty: string; rev: string; paused: boolean }
type ResourceInput = {
  kind: 'project' | 'pool' | 'account' | 'env'
  create: boolean
  fields: Record<string, string | boolean>
  rev: string
  confirmed: true
}
type Selection = { item: number; force: boolean; selected?: string }

export interface WorkflowStatus extends Partial<ConfigError> {
  tagged?: Record<string, import('../../engine/workflow-policy').WorkflowRule>
  revision: string
  active: null | import('../../engine/workflow-policy').WorkflowRule
  routes?: import('../../engine/workflow-policy').Routes<import('../../engine/workflow-policy').WorkflowRule>
}
// Keep worker and SQLite implementation details out of the webview.
export interface PanelRequests {
  reviewerOffer(input: {
    name: string
    team: number
    version: number
    confirmed: true
    language: Language
  }): { result: string }
  pushPlan(input: { item: number }): ReturnType<typeof import('../../engine/publication').previewPush>
  pushConsent(input: { item: number; digest: string; confirmed: true; revoke?: boolean }): {
    state: string
  }
  teamSettings(input: { name: string }): ReturnType<typeof import('../../engine/team-scope').teamSettings>
  publishScope(
    input: Parameters<typeof import('../../engine/team-scope').publishTeam>[2],
  ): ReturnType<typeof import('../../engine/team-scope').publishTeam>
  teamAuthority(
    input?: import('../../engine/authority-store').Publish | { selected: string },
  ): import('../../engine/authority-store').TeamStatus
  ticketAuthority(
    input: import('../../engine/authority-store').Override,
  ):
    | import('../../engine/authority').AuthorityView
    | { error: import('../../engine/authority-store').ErrorCode }
  workflow(
    input?:
      | { selected: string }
      | {
          version: number
          revision: string
          team: number
          flow: number
          tag?: string
          scope?: import('../../engine/workflow-policy').WorkflowScope
          mode?: import('../../engine/workflow-policy').WorkflowMode
          confirmed: true
          enabled: boolean
        },
  ): WorkflowStatus
  settings(): {
    version: number
    all?: boolean
    selected: number
    profiles?: RoleTemplates
    settings?: Settings<LegacyTeam | Team>
  }
  save(input: {
    version: number
    settings: Settings
  }): { version: number } | { conflict: true; reason?: 'entry' | 'independent' | 'shared' }
  language(input?: { language: Language }): { language: Language }
  chooseTeam(input: { index: number; all?: boolean }): { selected: number }
  setupPreview(input?: { team?: number }): SetupPreview
  firstTask(input: import('../../host/onboarding').FirstInput): { sent: boolean }
  setupOffer(input: {
    team?: number
    version?: number
    host: string
    language: Language
    missing: string[]
    retry?: boolean
    confirmed: true
  }): {
    sent?: number
    uncertain?: boolean
    body?: string
    pending?: boolean
    changed?: boolean
  }
  setupSkills(input: {
    team: number
    version: number
    confirmed: true
  }): { busy: true } | { installed: number; linked: number; existing: number; failed: string[] }
  initialize(): { created: boolean }
  bots(input: { refresh: boolean }): Bot[]
  directory(): Bot[]
  shared(): Pick<Bot, 'name' | 'shared'>[]
  list(input?: { force: boolean; selected?: string }): {
    schema?: import('../../engine/schema').DbProbe
    cards: BoardItem[]
    missing?: boolean
    first?: import('../../host/onboarding').FirstTask
  }
  run(input: Selection): RunCard | null
  detail(input: Selection): RunCard | null
  chat(input: { item: number; chat: string }): { opened: boolean }
  recovery(
    input: import('../../engine/recovery').RecoveryRequest,
  ): import('../../engine/recovery').RecoveryResult
  resources(): Resources | ConfigError
  'resource-save'(input: ResourceInput): { saved: true } | ConfigError
  catalog(input?: { selected?: string }): Skill[]
  createSkill(input: { selected: string; id: string; description: string }): { created: boolean }
  read(input: { id: string; selected?: string }): SkillDetail
  update(input: SkillInput & ({ op: 'save'; text: string; tags?: string[] } | { op: 'reset' })): SkillWrite
  apply(input: SkillInput & { confirmed: true; missingOnly?: boolean }): SkillWrite
  mount(input: Mount & { confirmed: true; team: number; role: string; version: number }): {
    changed?: boolean
    busy?: boolean
    conflict?: boolean
  }
  roleDuty(input: DutyInput): DutyResult
  diagnostics(): Diagnostics
  schedulerPreview(): SyncPlan
  schedulerReviewEntry(input: { rev: string }): string | null
  schedulerFile(input: SchedulerSelection): SchedulerContent | null
  schedulerReset(input: SchedulerSelection & { confirmed: true }): SyncResult
  schedulerApply(input: SyncInput & { confirmed: true }): SyncResult
  schedulerCancel(input: { id: string }): boolean
}
export interface PanelEvents {
  'pw.showTeam': { section: 'organization' | 'roles' | 'skills' | 'metrics' }
  'pw.showBoard': object
  'pw.resourcesChanged': object
  'pw.schedulerChanged': object
  'pw.changed': object
}
