import type { BoardItem, Model } from '../model'
import type { Bot, Template } from '../../host/types'
import type { Card } from '../../engine/trace'
import type { activeSpan } from '../../engine/ledger'
import type { resourceView } from '../../engine/resources'
interface Skill {
  id: string
  name: string
  custom: boolean
  local: string
}
interface SkillDetail {
  id: string
  rev: string
  builtin: string
  text: string
  local: string | null
  custom: boolean
}
interface Flow {
  name: string
  steps: { label: string; owner: string; kind: number; work: string; fail: number }[][]
  idx?: number
}
export interface Team extends Template {
  schema: number
  defs: Flow[]
  groups: { id: string; name: string; parent: string; color: string }[]
}
export const state = {
  page: 8,
  team: 0,
  flow: 0,
  view: 0,
  fullAxis: false,
  step: 0,
  speed: 1,
  timer: null as number | null,
  zoom: 1,
  full: false,
  more: false,
  roleTemplates: { zh: [], en: [] } as Record<
    string,
    ReturnType<typeof import('../../host/profiles').roleProfiles>
  >,
  cfg: undefined as Team | undefined,
  botList: [] as Bot[],
  allSkills: [] as Skill[],
  data: [] as BoardItem[],
  selected: null as (Card & { metricsReady: boolean; timing?: ReturnType<typeof activeSpan> }) | null,
  resourceData: null as (ReturnType<typeof resourceView> & { error?: string }) | null,
  version: 0,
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
  filterProject: '',
  sel: 0,
  logType: 0,
  pickQuery: '',
  pickStatus: 0,
  draft: null as Flow | null,
  capabilityQuery: '',
  readSeq: 0,
  poolFilter: '',
  accountFilter: '',
  accountSearch: '',
  formBusy: false,
  firstRun: false,
  saveQueue: Promise.resolve(),
  stale: false,
  loadNotice: '',
  saving: 0,
  sharedMounts: null as Pick<Bot, 'shared' | 'name'>[] | null,
  mountStatus: '正在读取本机目录',
}
