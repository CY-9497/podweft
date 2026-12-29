import { ensure, nonempty } from './collections'
import type { TransitionTask } from './transition-types'

export const LABELS: Record<string, string> = {
  requirements: '需求范围',
  prototype: '交互原型',
  experience: '需求与原型',
  architecture: '架构取舍',
  solution: '技术设计与代码实施计划',
  change: '增量变更',
  repair: '新修复方案',
  operations: '环境更新',
  workflow: '流程节点确认',
}
export const FIELDS = ['size', 'hasUI', 'reviewMode', 'reviewSteps', 'requiredSteps', 'reviewReason']
interface ReviewOptions {
  size?: string
  hasUI?: boolean
  reviewMode?: string
  reviewSteps?: string[]
  requiredSteps?: string[]
  reviewReason?: string
  workType?: string
  smallBatch?: boolean
  op?: string
}
export function options(x: ReviewOptions): ReviewOptions {
  return Object.fromEntries(Object.entries(x).filter(([k]) => FIELDS.includes(k)))
}

// Review mode can add gates but never remove a mandatory one. Change,
// repair, operations and workflow approvals have their own request paths.
export function policy(x: ReviewOptions) {
  if (x.workType === 'maintenance') {
    ensure(
      !nonempty(x.requiredSteps) &&
        !nonempty(x.reviewSteps) &&
        (x.reviewMode === undefined || x.reviewMode === 'smart') &&
        (x.size === undefined || x.size === 'S') &&
        !x.hasUI,
      '维护不承接产品审批或功能改动，单独关联原事项',
    )
    x = { ...x, size: 'S', hasUI: false }
  }
  const {
    size = x.smallBatch ? 'S' : 'M',
    hasUI = true,
    reviewMode: mode = 'smart',
    reviewSteps: chosen = [],
    requiredSteps: forced = [],
    reviewReason: reason = '',
  } = x
  ensure(['S', 'M', 'L', 'XL'].includes(size) && typeof hasUI === 'boolean', '规模或界面标识无效')
  ensure(!x.smallBatch || ['S', 'M'].includes(size), '大需求不能借小项合办跳过评审')
  ensure(['smart', 'staged', 'specified', 'auto'].includes(mode), '审批模式无效')
  for (const list of [chosen, forced])
    ensure(
      Array.isArray(list) &&
        list.every(
          (k) => Object.hasOwn(LABELS, k) && !['change', 'repair', 'operations', 'workflow'].includes(k),
        ),
      '审批节点无效',
    )
  ensure(mode !== 'specified' || chosen.length, '按需审批需指定节点')
  if (mode === 'auto' || mode === 'specified')
    ensure(String(reason || '').trim(), '核实用户明确选择的审批方式')
  const normal = hasUI ? ['requirements', 'prototype', 'solution'] : ['requirements', 'solution']
  const smart =
    size === 'XL' ? normal : size === 'L' ? [hasUI ? 'experience' : 'requirements', 'solution'] : []
  const defaults = mode === 'smart' ? smart : mode === 'staged' ? normal : []
  const requested = new Set([...defaults, ...chosen, ...forced])
  if (requested.has('experience') && (requested.has('requirements') || requested.has('prototype'))) {
    requested.delete('experience')
    requested.add('requirements')
    if (hasUI) requested.add('prototype')
  }
  const accepted: NonNullable<TransitionTask['review']>['accepted'] = {}
  return {
    size,
    classified: Object.hasOwn(x, 'size'),
    hasUI,
    mode,
    steps: Object.keys(LABELS).filter((k) => requested.has(k)),
    required: forced,
    reason,
    accepted,
  }
}
