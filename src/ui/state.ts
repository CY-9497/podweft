import type { ConfigError } from '../../engine/config-errors'
import type { MessageKey } from './i18n'
import type { BoardItem, Model } from '../model'
import type { Bot } from '../../host/types'
import type { Diagnostics } from '../../host/diagnostics'
import type {
  Team,
  Workflow,
  WorkflowStatus,
  RoleTemplates,
  Skill,
  SkillDetail,
  RunCard,
  Resources,
} from './contracts'
export type { Team, Workflow } from './contracts'

// IDs are part of the panel action protocol. Navigation order is independent of their values.
export const Page = {
  Board: 8,
  Run: 1,
  Organization: 2,
  Roles: 3,
  Workflows: 4,
  Skills: 5,
  Resources: 6,
  Metrics: 7,
} as const
export type PageId = (typeof Page)[keyof typeof Page]
interface PageDefinition {
  title: MessageKey
  subtitle: MessageKey
  icon: string
  section?: MessageKey
}
export const pages: Record<PageId, PageDefinition> = {
  [Page.Board]: {
    title: '任务看板',
    subtitle: '跨项目查看任务状态与执行时间',
    icon: 'board',
    section: '工作空间',
  },
  [Page.Run]: { title: '运行工作台', subtitle: '暂无选择', icon: 'run' },
  [Page.Organization]: {
    title: '组织架构',
    subtitle: '分组只用于展示 · 发布绑定后用于新需求',
    icon: 'tree',
    section: '团队设计',
  },
  [Page.Roles]: { title: '岗位配置', subtitle: '编辑后发布岗位绑定 · 在途任务保留原设置', icon: 'bot' },
  [Page.Workflows]: { title: '流程编排', subtitle: '编辑团队流程模板 · 不触发实际派工', icon: 'flow' },
  [Page.Skills]: { title: '能力中心', subtitle: '团队配置、本机挂载和内置 Skill 版本', icon: 'skill' },
  [Page.Resources]: {
    title: '资源中心',
    subtitle: '全局共享 · 项目、账号池与资源占用',
    icon: 'res',
    section: '管理',
  },
  [Page.Metrics]: { title: '效能分析', subtitle: '按真实派工与本机可归属用量统计', icon: 'data' },
}
export const isPage = (id: number): id is PageId => Object.hasOwn(pages, id)
export const among = (id: PageId, ...others: PageId[]) => others.includes(id)

export const state = {
  page: Page.Board as PageId,
  team: 0,
  allTeams: false,
  restoreItem: 0,
  skillTags: '',
  skillTagFilter: '',
  flow: 0,
  flowTag: '',
  flowMode: 'guided' as import('../../engine/workflow-policy').WorkflowMode,
  flowScope: 'default' as import('../../engine/workflow-policy').WorkflowScope,
  workflow: null as WorkflowStatus | null,
  workflowBusy: false,
  workflowReady: false,
  view: 0,
  fullAxis: false,
  step: 0,
  speed: 1,
  timer: null as number | null,
  zoom: 1,
  full: false,
  more: false,
  roleTemplates: { zh: [], en: [] } as RoleTemplates,
  cfg: undefined as Team | undefined,
  botList: [] as Bot[],
  catalogRows: [] as Skill[],
  showEngineering: false,
  get allSkills(): Skill[] {
    return visibleSkills(this.catalogRows, this.cfg, this.showEngineering, this.botList)
  },
  data: [] as BoardItem[],
  selected: null as (RunCard & { metricsReady: boolean }) | null,
  resourceData: null as Resources | ConfigError | null,
  diagnostics: null as Diagnostics | null,
  version: 0,
  teamMigrationPending: false,
  capTab: 0,
  resourceTab: 0,
  skillDetail: null as SkillDetail | null,
  skillDraft: '',
  feed: [] as ReturnType<typeof Model.timeline>,
  mode: 0,
  query: '',
  statusFilter: -1,
  week: 0,
  span: 7,
  filterTeam: '',
  filterProject: '',
  sel: 0,
  logType: 0,
  pickQuery: '',
  pickStatus: 0,
  draft: null as (Workflow & { idx: number }) | null,
  capabilityQuery: '',
  readSeq: 0,
  poolFilter: '',
  accountFilter: '',
  accountSearch: '',
  formBusy: false,
  firstRun: false,
  boardSetup: null as {
    readiness: import('./contracts').SetupPreview['readiness']
    available: string[]
  } | null,
  firstTask: undefined as import('../../host/onboarding').FirstTask | undefined,
  saveQueue: Promise.resolve(),
  stale: false,
  schema: undefined as import('../../engine/schema').DbProbe | undefined,
  loadNotice: '' as MessageKey | '',
  saving: 0,
  sharedMounts: null as Pick<Bot, 'shared' | 'name'>[] | null,
  mountStatus: '正在读取本机目录' as MessageKey,
}

// Tags are editable. Use the actual team profile and references, never a tag string, to choose the default list.
export function visibleSkills(
  catalog: Skill[],
  team: Team | undefined,
  expanded: boolean,
  bots: Bot[],
  draft: string[] = [],
) {
  if (!team?.general || expanded) return catalog
  const used = new Set([...draft, ...team.roles.flatMap((r) => r.skills)])
  for (const node of team.defs.flatMap((flow) => flow.steps.flat())) if (node.skill) used.add(node.skill)
  for (const bot of bots)
    if (team.roles.some((r) => r.bot === bot.id)) for (const id of bot.skills ?? []) used.add(id)
  return catalog.filter((s) => s.guide || s.extra || s.retained || s.custom || used.has(s.id))
}

export function currentTeam(): Team {
  if (!state.cfg) throw new Error('Team settings are not loaded')
  return state.cfg
}
