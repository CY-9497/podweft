import { h } from 'vue'
import { language } from './i18n'
import type { AuditSummary } from '../../engine/audit-summary'
const ui = (zh: string, en: string) => (language === 'en' ? en : zh)
export function reviewPanel(a?: AuditSummary) {
  if (!a) return null
  const labels: Record<string, string> = {
    pending: ui('待审查', 'Pending'),
    blocked: ui('须修复', 'Fix needed'),
    passed: ui('已通过', 'Passed'),
    skipped: ui('未启用或无须审查', 'Skipped'),
    decision: ui('待负责人裁决', 'Lead decision'),
  }
  const states: Record<string, string> = {
    approved: ui('已授权，待原审查会话执行', 'Approved for the original review chat'),
    running: ui('推送结果待核实', 'Check push result'),
    pushed: ui('已推送', 'Pushed'),
    revoked: ui('已撤销授权', 'Revoked'),
    unknown: ui('结果不明，请核实远端', 'Unknown, check the remote'),
  }
  return h('div', { class: 'auditSummary', style: { width: '100%', overflowWrap: 'anywhere' } }, [
    h('b', ui('代码审查 · ', 'Code review · ') + labels[a.status] + '  ' + a.head),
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
          a.stamp ? ui('查看或撤销授权', 'Review or revoke') : ui('核对推送清单', 'Check push plan'),
        )
      : null,
  ])
}
export async function confirmPush(item: number, refresh: () => Promise<void>) {
  const { ask, dialog, esc, modal, toast } = await import('../shared')
  let plan
  try {
    plan = await ask('pushPlan', { item })
  } catch {
    return toast(
      ui(
        '无法生成推送清单，请核对验收版本、分支和其他提交',
        'Check the accepted revision, branch and unverified commits',
      ),
    )
  }
  const approved = plan.approved
  const action = approved ? ui('撤销授权', 'Revoke') : ui('仅授权本次推送', 'Authorize this push')
  dialog(
    ui('个人分支交付', 'Personal branch delivery'),
    '<b>' +
      esc(plan.project) +
      ' · ' +
      esc(plan.destination) +
      ' · ' +
      esc(plan.remote) +
      ' / ' +
      esc(plan.branch) +
      '</b><p>' +
      ui('本地跟踪基线', 'Tracking base') +
      '　' +
      esc(plan.base.slice(0, 12)) +
      '</p>' +
      plan.commits.map((c) => '<code>' + esc(c) + '</code>').join('') +
      '<p>' +
      ui(
        '仅允许原审查会话执行一次。授权不会唤醒 Bot、合并公共分支或部署。审查会话执行前会再次查询真实远端。',
        'One attempt from the original reviewer. No Bot wake-up, merge or deployment. The reviewer checks the live remote first.',
      ) +
      '</p><code>rd.cjs publish ' +
      item +
      '</code><button id="grantPush" class="primary">' +
      action +
      '</button>',
  )
  const button = modal.querySelector<HTMLButtonElement>('#grantPush')!
  button.onclick = async () => {
    button.disabled = true
    try {
      await ask('pushConsent', { item, digest: plan.digest, confirmed: true, revoke: approved })
      modal.close()
      toast(
        approved
          ? ui('授权已撤销', 'Revoked')
          : ui('已授权，请在原审查会话执行推送', 'Approved for the original review chat'),
      )
      await refresh()
    } catch {
      toast(ui('状态已变化，请刷新后核对', 'State changed. Please refresh'))
      button.disabled = false
    }
  }
}
