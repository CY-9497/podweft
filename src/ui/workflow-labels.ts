import type { WorkflowScope, WorkflowMode } from '../../engine/workflow-policy'
import type { WorkflowStatus } from './contracts'
import { msg, type MessageKey } from './i18n'

const scopes = {
  default: '默认交付',
  small: '小改与合批',
  large: '大需求与高风险',
  prototype: '原型设计',
  api: '接口修复',
  verify: '专项黑盒测试',
} as const satisfies Record<WorkflowScope, MessageKey>
const modes = { smart: '智能调度', guided: '引导流程', strict: '严格流程' } as const satisfies Record<
  WorkflowMode,
  MessageKey
>
export const modeText = (key: WorkflowMode) => msg(modes[key])
export const scopeText = (key: WorkflowScope) => msg(scopes[key])
export const activeRule = (status: WorkflowStatus, scope: WorkflowScope) =>
  scope === 'default' ? (status.active ?? undefined) : status.routes?.[scope]
export function ruleText(status: WorkflowStatus, scope: WorkflowScope) {
  const rule = activeRule(status, scope)
  return rule
    ? [msg(scopes[scope]), rule.name, modeText(rule.mode), rule.revision].join(' · ')
    : scopeText(scope) + ' · ' + modeText('smart')
}
