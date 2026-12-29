export const PHASES: Record<string, string> = {
  integrate: '待集成',
  queued: '排队',
  plan: '方案',
  build: '开发',
  test: '验收',
  fix: '返工',
  diagnose: '定位',
  escalate: '负责人裁决',
  blocked: '阻塞',
  paused: '暂停',
  decision: '待决策',
  done: '完成',
  canceled: '取消',
}
export const ENGINEERS = new Set<string>(['前端工程师', '后端工程师'])
export const REVIEWER = '代码审查工程师'
export const QA = '测试工程师'
export const OPS = '实施运维工程师'
export const SPECIALISTS = new Set<string>([
  ...ENGINEERS,
  QA,
  REVIEWER,
  OPS,
  '需求分析师',
  '架构师',
  '文档工程师',
])
