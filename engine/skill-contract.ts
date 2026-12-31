export const catalog = {
  'rd-orchestrator': '研发调度',
  'context-manager': '上下文管理',
  'resource-manager': '资源管理',
  'requirement-manager': '需求管理',
  'approval-manager': '审批管理',
  'architecture-design': '架构设计',
  'implementation-plan': '实施计划',
  'prototype-design': '原型设计',
  'project-onboarding': '项目接手',
  'code-review': '代码审查',
  'quality-gate': '质量验收',
  'environment-diagnosis': '环境诊断',
  'fault-diagnosis': '故障诊断',
  'task-recovery': '任务恢复',
  'progress-report': '进度汇报',
  'opensource-integration': '开源集成',
}
export const normalize = (text: string) => text.replace(/^\uFEFF/, '').replaceAll('\r\n', '\n')
export const skillId = (id: string) =>
  /^[a-z][a-z0-9-]{0,59}$/.test(id) && !/^(?:con|nul|prn|aux|lpt\d|com\d)$/.test(id)
export const valid = (id: unknown) => typeof id === 'string' && Object.hasOwn(catalog, id)
export function check(id: string, raw: unknown, team = false) {
  if (!(team ? skillId(id) : valid(id)) || typeof raw !== 'string' || raw.length > 58000)
    throw Error('invalid skill')
  const text = normalize(raw)
  const parts = /^---\n([\s\S]*?)\n---\n([\s\S]+)$/.exec(text)
  if (
    !parts ||
    !parts[2].trim() ||
    parts[1].match(/^name:[ \t]*(.+)$/m)?.[1].trim() !== id ||
    !/^description:[ \t]+\S/m.test(parts[1]) ||
    parts[1].match(/^name:/gm)?.length !== 1 ||
    parts[1].match(/^description:/gm)?.length !== 1
  )
    throw Error('invalid metadata')
  return text
}
