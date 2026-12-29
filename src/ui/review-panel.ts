import { msg } from './i18n'
import { h } from 'vue'
import type { AuditSummary } from '../../engine/audit-summary'

export function reviewPanel(a?: AuditSummary) {
  if (!a) return null
  const labels: Record<string, string> = {
    pending: msg('待审查'),
    blocked: msg('须修复'),
    passed: msg('已通过'),
    skipped: msg('未启用或无须审查'),
    decision: msg('待负责人裁决'),
  }
  const states: Record<string, string> = {
    approved: msg('已授权，待原审查会话执行'),
    running: msg('推送结果待核实'),
    pushed: msg('已推送'),
    revoked: msg('已撤销授权'),
    unknown: msg('结果不明，请核实远端'),
  }
  return h('div', { class: 'auditSummary', style: { width: '100%', overflowWrap: 'anywhere' } }, [
    h('b', msg('代码审查 · ') + labels[a.status] + '  ' + a.head),
    h('p', a.reason),
    a.evidence ? h('small', a.evidence) : null,
    ...a.findings.map((f) =>
      h('details', [
        h('summary', f.level + ' · ' + f.file + ':' + f.line + '　' + f.problem),
        h('p', f.evidence),
        h('p', f.suggestion),
      ]),
    ),
    a.publication ? h('p', states[a.publication]) : null,
    a.available && !['pushed', 'running', 'unknown'].includes(a.publication ?? '')
      ? h(
          'button',
          { class: 'tiny', 'data-a': 'pushPlan:' + a.item },
          a.stamp ? msg('查看或撤销授权') : msg('核对推送清单'),
        )
      : null,
  ])
}
export async function confirmPush(item: number, refresh: () => Promise<void>) {
  const { ask, dialog, modal, toast } = await import('../shared')
  let plan
  try {
    plan = await ask('pushPlan', { item })
  } catch {
    return toast(msg('无法生成推送清单，请核对验收版本、分支和其他提交'))
  }
  const approved = plan.approved
  const action = approved ? msg('撤销授权') : msg('仅授权本次推送')
  dialog(msg('个人分支交付'), [
    h('b', [plan.project, plan.destination, plan.remote + ' / ' + plan.branch].join(' · ')),
    h('p', msg('本地跟踪基线') + '　' + plan.base.slice(0, 12)),
    ...plan.commits.map((c) => h('code', c)),
    h(
      'p',
      msg(
        '仅允许原审查会话执行一次。授权不会唤醒 Bot、合并公共分支或部署。审查会话执行前会再次查询真实远端。',
      ),
    ),
    h('code', 'rd.cjs publish ' + item),
    h('button', { id: 'grantPush', class: 'primary' }, action),
  ])
  const button = modal.querySelector<HTMLButtonElement>('#grantPush')!
  button.onclick = async () => {
    button.disabled = true
    try {
      await ask('pushConsent', { item, digest: plan.digest, confirmed: true, revoke: approved })
      modal.close()
      toast(approved ? msg('授权已撤销') : msg('已授权，请在原审查会话执行推送'))
      await refresh()
    } catch {
      toast(msg('状态已变化，请刷新后核对'))
      button.disabled = false
    }
  }
}
