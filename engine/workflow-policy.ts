// The panel, plugin worker and coordinator share these wire values. An absent
// override inherits the default. An explicit null opts a scenario out of it.
export const workflowScopes = ['default', 'small', 'large', 'prototype', 'api', 'verify'] as const
export const workflowModes = ['smart', 'guided', 'strict'] as const
export type WorkflowScope = (typeof workflowScopes)[number]
export type WorkflowMode = (typeof workflowModes)[number]
export type WorkflowKind = 'prototype' | 'api'
export type WorkflowRule = {
  team: string
  name: string
  revision: string
  mode: Exclude<WorkflowMode, 'smart'>
}
export type Routes<T> = Partial<Record<Exclude<WorkflowScope, 'default'>, T | null>>

export interface IntakeProfile {
  smallBatch?: boolean
  size?: string
  hasUI?: boolean
  workflowTag?: string
  workflowKind?: WorkflowKind
}
export function matchScope(workType: string, profile: IntakeProfile, highRisk: boolean): WorkflowScope {
  if (workType === 'verify') return 'verify'
  if (highRisk || profile.size === 'L' || profile.size === 'XL') return 'large'
  if (profile.workflowKind) return profile.workflowKind
  if (profile.smallBatch) return 'small'
  if (workType === 'amend' && profile.hasUI === false) return 'api'
  return profile.size === 'S' ? 'small' : 'default'
}
