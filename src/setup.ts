import { bindingIssue } from '../engine/binding-policy'
import { language, msg, ui } from './ui/i18n'
import { h, render as renderVue } from 'vue'
import { state, Page } from './ui/state'
import { modal, templates, dialog, ask, B, $, find, teams, seed, toast } from './shared'
import { getBots, getCatalog, render, upgradeTeam, refresh } from './app'
import { defaults, showFlow } from './team'
import { Org } from './organization'
import { Model } from './model'
import { checks, roster, continueSetup } from './ui/onboarding'
import type { SetupPreview } from './ui/contracts'
let setupInfo: SetupPreview | undefined,
  setupBusy = false
modal.addEventListener('cancel', (event) => {
  if (setupBusy && modal.querySelector('button:disabled')) event.preventDefault()
})
const starterIndex = () => setupInfo?.readiness.index ?? -1
function offer(info: SetupPreview) {
  const missing = info.rows.filter((r) => r.state === 'missing')
  if (!missing.length || !info.readiness.cli) return null
  const { hosts } = info
  const host = hosts.find((b) => b.id === info.rows.find((r) => r.id === 'r0')?.bot) ?? hosts[0]
  return h('details', { class: 'startOffer' }, [
    h('summary', msg('可选 · 申请缺少的 Bot')),
    h(
      'div',
      { class: 'stack' },
      host
        ? [
            h('h3', msg('申请创建缺少的 Bot')),
            h(
              'p',
              msg(
                '选择发起 Bot。点击后会向其新聊天发送一次建队请求，可能消耗模型额度。请在 Orca 逐张确认创建卡，再回来刷新绑定。卡片使用摘要，完整规范可在岗位配置中对比后应用。',
              ),
            ),
            h(
              'select',
              { id: 'setupHost', 'aria-label': 'Bot', value: host.id },
              hosts.map((b) => h('option', { key: b.id, value: b.id }, b.name)),
            ),
            info.pending
              ? h('label', [
                  h('input', { type: 'checkbox', id: 'retryOffers' }),
                  msg('核对过聊天，确认需要重新申请'),
                ])
              : null,
            B(msg('发送创建申请') + ' · ' + missing.length, 'starterOffer'),
          ]
        : [h('div', { class: 'rule' }, msg('当前入口没有可用的 Bot，请先在 Orca 创建或启用一个 Bot。'))],
    ),
  ])
}

async function setupTeam(message = '', fallback = '') {
  const title = msg('安装检查与首次协作')
  dialog(title, msg('正在核对本机 Bot…'))
  const info = await ask('setupPreview')
  if (!modal.open) return
  setupInfo = info
  dialog(
    title,
    h('div', { class: 'onboarding stack' }, [
      h('div', { class: 'bar' }, [
        h('p', msg('检查与保存不会发消息。')),
        B(msg('重新检查'), 'setup', 'tiny'),
      ]),
      message ? h('div', { class: 'rule', role: 'status' }, message) : null,
      checks(info.readiness),
      roster(info),
      offer(info),
      fallback ? h('p', msg('仅在确认未送达后复制到 Bot 聊天。')) : null,
      fallback ? h('textarea', { readonly: true, value: fallback }) : null,
      ...continueSetup(info),
    ]),
  )
  modal.scrollTop = 0
  if (info.readiness.first && !message)
    modal.querySelector('.startStep:last-child')?.scrollIntoView({ block: 'nearest' })
}
export function showSetupProblem(message: string) {
  const box = modal.querySelector<HTMLElement>('.setupError')
  if (!box) return
  renderVue(h('span', message), box)
  box.closest('details')?.setAttribute('open', '')
  box.scrollIntoView({ block: 'nearest' })
}
async function setupAction(action: string) {
  if (setupBusy) return
  setupBusy = true
  try {
    if (action === 'setup') return await setupTeam()
    const buttons = modal.querySelectorAll('button')
    for (const b of buttons) b.disabled = true
    const info = setupInfo
    if (!info) return await setupTeam()
    if (state.stale || state.saving || info.readiness.version !== state.version) throw Error('stale')
    if (action === 'starterSwitch') {
      const index = starterIndex()
      if (index < 0) return await setupTeam()
      await ask('chooseTeam', { index })
      state.team = index
      state.cfg = templates[index]
      Org.sync()
      showFlow(0)
      render()
      return await setupTeam()
    }
    if (action === 'starterTask') {
      const consent = $<HTMLInputElement>('#firstConsent')
      if (!consent.checked) {
        consent.required = true
        consent.reportValidity()
        return
      }
      const role = $<HTMLSelectElement>('#firstRole').value
      const out = await ask('firstTask', {
        team: state.team,
        version: state.version,
        revision: info.readiness.revision,
        role,
        language,
        confirmed: true,
      })
      return await setupTeam(out.sent ? '' : msg('未确认发送，请核对状态和原聊天。'))
    }
    const selected = info.rows.map(
      (r) => (document.getElementById('setup-' + r.id) as HTMLSelectElement).value,
    )
    const labels = info.rows.map((r) => {
      const input = document.getElementById('setupName-' + r.id)
      const label = input instanceof HTMLInputElement ? input.value.trim() : ''
      return label === ui(r.name, r.en) && (!r.label || r.label === r.name) ? r.name : label
    })
    if (action === 'starterOffer') {
      if (info.rows.some((r, i) => selected[i] && selected[i] !== r.bot))
        return toast(msg('请先保存已有 Bot 的绑定，再申请缺失岗位。'))
      const retry = find<HTMLInputElement>('#retryOffers')?.checked
      if (info.pending && !retry) return await setupTeam(msg('请先核对已有申请'))
      const host = $<HTMLSelectElement>('#setupHost').value
      const out = await ask('setupOffer', {
        host,
        language: templates[starterIndex()]?.profileLanguage || language,
        missing: info.rows.filter((r) => r.state === 'missing').map((r) => r.id),
        retry,
        confirmed: true,
      })
      return await setupTeam(
        out.sent
          ? msg('已发送请求，等待 Bot 提议和用户确认。')
          : out.uncertain
            ? msg('发送结果未确认，请先检查聊天。')
            : msg('名单或提议状态已更新，请核对。'),
        out.body,
      )
    }
    if (action === 'starterSkills') {
      const result = await ask('setupSkills', {
        team: starterIndex(),
        version: state.version,
        confirmed: true,
      })
      if ('busy' in result) return await setupTeam(msg('有在途任务，请稍后安装'))
      await Promise.all([getBots(true), getCatalog(true)])
      render()
      return await setupTeam(
        msg('安装 / 新挂载 / 已有 / 未完成') +
          ' · ' +
          [result.installed, result.linked, result.existing, result.failed.length].join(' / ') +
          ' ' +
          result.failed.join(', '),
      )
    }
    if (action !== 'starterSave') return
    const otherNames =
      templates[starterIndex()]?.roles
        .filter((v) => !info.rows.some((r) => r.id === v.id))
        .map((r) => r.name) ?? []
    const allNames = [...otherNames, ...labels]
    if (labels.some((label) => !label) || new Set(allNames).size !== allNames.length)
      return showSetupProblem(msg('岗位名称不能为空，同一团队内不能重名。'))
    const latest = await ask('setupPreview')
    if (
      !latest.readiness.cli ||
      latest.readiness.version !== state.version ||
      latest.readiness.index !== info.readiness.index ||
      JSON.stringify(info.rows) !== JSON.stringify(latest.rows) ||
      JSON.stringify(info.hosts) !== JSON.stringify(latest.hosts)
    )
      return await setupTeam(msg('名单已变化，请重新核对'))
    const bindings = latest.rows.map((r, i) => {
      const choice = latest.hosts.find((b) => b.id === selected[i] && b.unique)
      const original = templates[starterIndex()]?.roles.find((v) => v.id === r.id)?.bot
      const bot = choice?.id ?? (selected[i] === original ? original : '')
      return {
        ...r,
        bot: bot || '',
        editedName: labels[i],
        state: choice ? 'ready' : 'missing',
      }
    })
    const next = Model.starter(
      state.version ? { teams, templates } : { teams: [], templates: [] },
      bindings,
      () => {
        const t = seed()
        t.profileLanguage = language
        t.defs = defaults(t)
        return upgradeTeam(t)
      },
      latest.readiness.index,
    )
    const roles = next.settings.templates[next.index].roles
    const others = next.settings.templates.filter((_, idx) => idx !== next.index).map((t) => t.roles)
    if (roles.some((r) => bindingIssue(r, roles, others)) || bindings.some((b, i) => selected[i] && !b.bot)) {
      return showSetupProblem(msg('选择有效且不冲突的 Bot 后再保存。'))
    }
    await ask('initialize')
    state.firstRun = false
    const result = await ask('save', { version: state.version, settings: next.settings })
    if ('conflict' in result) {
      state.stale = true
      render()
      throw Error('conflict')
    }
    state.version = result.version
    state.teamMigrationPending = false
    templates.splice(0, templates.length, ...next.settings.templates)
    teams.splice(0, teams.length, ...next.settings.teams)
    state.team = next.index
    await ask('chooseTeam', { index: state.team }).catch(() => {})
    state.cfg = templates[state.team]
    Org.sync()
    showFlow(0)
    state.page = Page.Board
    await refresh(true)
    await setupTeam(msg('已保存团队。已绑定核心岗位 ') + next.bound + ' / ' + latest.rows.length)
  } catch {
    dialog(msg('团队设置未完成'), msg('请检查 Orca CLI 和配置版本，刷新后重试。'))
  } finally {
    setupBusy = false
    for (const b of modal.querySelectorAll('button')) b.disabled = false
  }
}
export { setupAction }
