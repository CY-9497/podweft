import { ensure, nonempty, safeText, ValueError } from './collections'
import { policy } from './review-policy'

export const FIELDS = ['materials', 'workType', 'exposure']
export const DOCUMENTS = ['requirements', 'prototype', 'sql', 'contract', 'architecture', 'plan', 'baseline']
export const ENTRIES = {
  scope: '澄清目标与验收范围',
  gap: '核对已有需求与缺口',
  prototype: '核对原型和交互',
  mapping: '核对字段与接口映射',
  plan: '补齐代码实施计划',
  implement: '核对现有计划后实施',
  diagnose: '复现和定位',
  measure: '测量基线与瓶颈',
  verify: '直接核实候选并实测',
  maintenance: '本地 Git 维护，直接派一名开发岗',
  research: '先做只读方案比较',
  amend: '只核对原单差异',
}

const priorities: [string, keyof typeof ENTRIES][] = [
  ['plan', 'implement'],
  ['architecture', 'plan'],
  ['contract', 'mapping'],
  ['sql', 'mapping'],
  ['prototype', 'prototype'],
  ['requirements', 'gap'],
]
export interface Planning {
  materials?: Record<string, string>
  workType?: string
  exposure?: string
  operation?: string
  branch?: string
  newBranch?: string
  workflowTag?: string
  workflowKind?: import('../engine/workflow-policy').WorkflowKind
  smallBatch?: boolean
  independentRequired?: boolean
  documentOnly?: boolean
  risk?: string
  size?: string
  hasUI?: boolean
  reviewMode?: string
  requiredSteps?: string[]
  reviewSteps?: string[]
  reviewReason?: string
}
type WorkType = 'delivery' | 'diagnose' | 'measure' | 'verify' | 'research' | 'amend' | 'maintenance'
function isWorkType(work: string): work is WorkType {
  return ['delivery', 'diagnose', 'measure', 'verify', 'research', 'amend', 'maintenance'].includes(work)
}

export function options(x: Planning): Planning {
  const fields = x.workType === 'maintenance' ? [...FIELDS, 'operation', 'branch', 'newBranch'] : FIELDS
  return Object.fromEntries(Object.entries(x).filter(([key]) => fields.includes(key)))
}
export function route(x: Planning) {
  ensure(
    x.workflowKind === undefined || x.workflowKind === 'api' || x.workflowKind === 'prototype',
    'workflowKind 仅用于原型或接口修复',
  )
  const { materials: docs = {}, workType = 'delivery', exposure = 'normal' } = x
  ensure(
    docs &&
      typeof docs === 'object' &&
      !Array.isArray(docs) &&
      Object.keys(docs).every((k) => DOCUMENTS.includes(k)),
    '材料类型不在支持范围',
  )
  const materials = Object.fromEntries(Object.entries(docs).map(([k, v]) => [k, safeText(v, 480)]))
  if (!isWorkType(workType) || !['low', 'normal', 'high'].includes(exposure))
    throw new ValueError('核实工作类型及影响范围')
  if (workType === 'maintenance') {
    ensure(
      ['history', 'createBranch', 'inspect'].includes(x.operation ?? '') &&
        !x.smallBatch &&
        exposure !== 'high' &&
        !x.independentRequired,
      '维护仅支持本地历史整理、从当前 HEAD 新建分支或核查',
    )
    return {
      workType,
      entry: workType,
      label: ENTRIES.maintenance,
      materials: {},
      exposure,
      operation: x.operation,
      branch: safeText(x.branch, 150),
      ...(x.operation === 'createBranch' && { newBranch: safeText(x.newBranch, 150) }),
    }
  }
  const entry =
    workType === 'delivery'
      ? (priorities.find(([k]) => Object.hasOwn(materials, k))?.[1] ?? 'scope')
      : workType
  return { workType, exposure, materials, entry, label: ENTRIES[entry] }
}

export function preview(x: Planning) {
  const r = route(x)
  const { size, steps }: { size: string; steps: string[] } = policy(x)
  const design =
    r.workType === 'research' &&
    x.documentOnly === true &&
    r.exposure !== 'high' &&
    !x.independentRequired &&
    !x.smallBatch &&
    x.risk !== 'high'
  const independent =
    !design && (r.exposure === 'high' || ['L', 'XL'].includes(size) || !!x.independentRequired)
  return {
    ...r,
    size,
    steps,
    independent,
    reuse: Object.keys(r.materials),
    ...(design && { verification: 'design', role: '架构师', validation: 'source' }),
  }
}

interface Profile {
  model?: string
  effort?: string
}
interface EngineTask {
  stage: string
  rounds?: number
  review?: { size?: string; steps?: string[] }
  strategy?: Planning
}
export function engine(t: EngineTask, role: string, config: { profiles?: Record<string, Profile> }) {
  const size = t.review?.size
  const deep =
    ['diagnose', 'escalate'].includes(t.stage) ||
    (t.rounds ?? 0) >= 2 ||
    role === '架构师' ||
    t.strategy?.workType === 'diagnose' ||
    t.strategy?.exposure === 'high' ||
    ((size === 'L' || size === 'XL') && t.stage === 'plan')
  const tier = deep ? 'deep' : size === 'S' || role === '文档工程师' ? 'light' : 'standard'
  const args: string[] = []
  const profile = config.profiles?.[tier]
  if (role === 'Worker' && nonempty(profile?.model)) {
    if (typeof profile?.model !== 'string' || !/^[a-zA-Z0-9][\w.:/-]{0,120}$/.test(profile.model))
      throw new ValueError('核对模型配置')
    args.push('--model', profile.model)
    if (profile.effort) {
      ensure(/^[a-zA-Z0-9_-]{1,30}$/.test(profile.effort), '核对推理级别')
      args.push('--effort', safeText(profile.effort, 32))
    }
  }
  return { tier, args, source: args.length ? 'configured' : 'inherit' }
}
