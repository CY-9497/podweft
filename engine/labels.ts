export const STAGES: Record<string, string> = {
  queued: '待安排',
  plan: '方案',
  build: '实施',
  test: '验收',
  fix: '修复',
  escalate: '待裁定',
  diagnose: '定位',
  integrate: '集成',
  done: '已完成',
  decision: '待决定',
  blocked: '阻塞',
  canceled: '已取消',
  paused: '暂停',
}
export const NATIVE: Record<string, string> = {
  done: 'done',
  canceled: 'canceled',
  'in-progress': 'native',
  'needs-you': 'decision',
  planned: 'queued',
  waiting: 'blocked',
  paused: 'paused',
}
export const OPS: Record<string, string> = {
  new: '受理需求',
  'restore-case-definitions': '恢复用例定义',
  plan: '确定方案',
  bind: '关联运行',
  workspace: '绑定工作区',
  append: '追加小项',
  change: '登记变更',
  revise: '修订范围',
  candidate: '提交候选',
  review: '提交审批',
  'workflow-skip': '申请调整流程节点',
  answer: '记录答复',
  build: '进入实施',
  verdict: '验收裁定',
  attach: '派工',
  release: '结束执行',
  escalation: '执行异常',
  checked: '核实现场',
  'code-review': '提交代码审查',
  'review-decision': '裁决审查意见',
  commit: '本地提交',
  integrate: '分支集成',
  transfer: '移交协调',
  cleanup: '回收工作区',
  decision: '待决定',
  paused: '暂停',
  blocked: '阻塞',
  resume: '恢复',
  independent: '转独立验收',
  ruling: '负责人裁定',
  route: '确认修复人',
  cancel: '取消',
  reopen: '续办',
  phases: '追加阶段',
  'phase-blocked': '登记阶段阻塞',
  handoff: '登记开发交接',
  checkpoint: '进展',
  unqueue: '退出排队',
  priority: '调整优先级',
  depend: '依赖变化',
  observe: '运行观测',
  guides: '更新约定',
}

import type { Ticket } from './store'
export const LEAD = '研发总负责人',
  ROLES = new Set([
    LEAD,
    '需求分析师',
    '架构师',
    '前端工程师',
    '后端工程师',
    '测试工程师',
    '文档工程师',
    '实施运维工程师',
    '代码审查工程师',
  ])
export const valid = (x: unknown): x is string =>
  typeof x === 'string' && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(x)
export function ownership(t: Ticket) {
  const links = new Map<string, string>()
  for (const c of [t.coordinatorChat, ...(t.coordinatorHistory || [])]) if (valid(c)) links.set(c, LEAD)
  for (const [role, id] of Object.entries(t.chats || {})) if (valid(id)) links.set(id, role)
  return links
}
export function text(s: unknown, n = 120, multiline = false) {
  const v = String(s || '')
    .trim()
    .replace(/\r\n?/g, '\n')
    .replace(multiline ? /[^\S\n]+/g : /\s+/g, ' ')
  if (
    /(?:bearer\s|sk-[a-z0-9_-]{10}|(?:password|passwd|authorization|cookie|token|密码|密钥|api.?key)\s*[=:：]|https?:\/\/[^/\s]*@)/i.test(
      multiline ? v.replace(/\s+/g, ' ') : v,
    )
  )
    return '含敏感信息，已省略'
  return v.replace(/(https?:\/\/[^\s?]+)\?\S+/g, '$1').slice(0, n)
}
function display(s: unknown, n: number, multiline = false) {
  return text(s, n, multiline)
    .replace(/(?:(?<![a-z])[a-z]:[/\\]|file:\/\/\/|\/Users\/|\/home\/)[^\s，。；]*/gi, '本地文件')
    .replace(/https?:\/\/[^\s，。；]+/gi, '链接')
    .replace(
      /[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}|(?:[a-z0-9_]+-)*[0-9a-f]{12,}|(?:msg|ctx|run|chat|dispatch|task)_[\w-]+/gi,
      '',
    )
}
export const title = (s: unknown) => display(s, Infinity).trim().replace(/\s+/g, ' ') || '未命名事项'
function cleanLabel(s: unknown, multiline: boolean) {
  return display(s, multiline ? Infinity : 2400, multiline)
    .replace(/[（(]\s*(?:关联|续|来自|源)?\s*#\d+\s*[）)]/g, '')
    .replace(/#\d+|(?<![a-z0-9])AC[-_]?\d+[a-z]?(?:[/、]\d+[a-z]?)*(?![a-z0-9])/gi, '')
    .replace(multiline ? /[^\S\n]+/g : /\s+/g, ' ')
}
// Details and expanded receipts need the same redaction as compact labels,
// with the entire body and its original paragraph breaks.
export const deliveryText = (s: unknown) => cleanLabel(s, true).trim()
export function label(s: unknown, n = 160) {
  const v = cleanLabel(s, false).replace(/^[ /·，,。；：()（）-]+|[ /·，,。；：()（）-]+$/g, '')
  return v.slice(0, n).trimEnd() + (v.length > n ? '…' : '')
}
export function secs(a?: string, b?: string) {
  const diff = (Date.parse(b || '') - Date.parse(a || '')) / 1000
  return Number.isFinite(diff) ? Math.max(0, Math.trunc(diff)) : null
}
