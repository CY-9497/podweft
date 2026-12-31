import { bindingIssue } from '../engine/binding-policy'
import { language, msg, ui } from './ui/i18n'
import { h, render as renderVue } from 'vue'
import { state, Page } from './ui/state'
import { modal, templates, dialog, ask, B, $, find, teams, seed, toast } from './shared'
import { switchWorkspace, getBots, getCatalog, render, upgradeTeam } from './app'
import { defaults } from './team'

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
  const hosts = info.hosts.filter((b) => b.unique)
  if (!hosts.length) return null
  const host = hosts.find((b) => b.id === info.rows.find((r) => r.id === 'r0')?.bot) ?? hosts[0]
  return h('details', { class: 'startOffer', open: hosts.length === 1 && !info.pending }, [
    h('summary', msg('可选 · 申请缺少的 Bot')),
    h('div', { class: 'stack' }, [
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
    ]),
  ])
}

async function setupTeam(message = '', fallback = '', afterSave = false) {
  const title = msg('安装检查与首次协作')
  dialog(title, msg('正在核对本机 Bot…'))
  const info = await ask('setupPreview', { team: state.team })
  if (!modal.open) return
  setupInfo = info
  const needsBot = info.readiness.cli && !info.hosts.some((b) => b.unique)
  dialog(
    title,
    h('div', { class: 'onboarding stack' }, [
      h('div', { class: 'bar' }, [
        h('p', msg('检查与保存不会发消息。')),
        B(msg('重新检查'), 'setup', 'tiny'),
      ]),
      message && !afterSave ? h('div', { class: 'rule', role: 'status' }, message) : null,
      needsBot ? roster(info) : null,
      checks(
        info.readiness,
        info.readiness.cli &&
          info.readiness.index === state.team &&
          !!templates[state.team]?.roles.some(
            (r) => r.on && r.id === 'r0' && r.bot && info.hosts.some((b) => b.unique && b.id === r.bot),
          ),
      ),
      needsBot ? null : roster(info),
      afterSave ? h('div', { class: 'rule savedBindings', role: 'status' }, message) : null,
      offer(info),
      fallback ? h('p', msg('仅在确认未送达后复制到 Bot 聊天。')) : null,
      fallback ? h('textarea', { readonly: true, value: fallback }) : null,
      ...(needsBot ? [] : continueSetup(info)),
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
      await switchWorkspace(index)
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
        team: state.team,
        version: state.version,
        host,
        language: templates[starterIndex()]?.profileLanguage || language,
        missing: info.rows.filter((r) => r.state === 'missing').map((r) => r.id),
        retry: retry === true,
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
    const lead = info.rows.findIndex((r) => r.id === 'r0')
    if (lead >= 0 && !selected[lead] && !templates[starterIndex()]?.roles.some((r) => r.id === 'r0' && r.bot))
      return showSetupProblem(ui('先选择团队入口 Bot，再保存绑定。', 'Select a lead Bot before saving.'))
    const otherNames =
      templates[starterIndex()]?.roles
        .filter((v) => !info.rows.some((r) => r.id === v.id))
        .map((r) => r.name) ?? []
    const allNames = [...otherNames, ...labels]
    if (labels.some((label) => !label) || new Set(allNames).size !== allNames.length)
      return showSetupProblem(msg('岗位名称不能为空，同一团队内不能重名。'))
    const latest = await ask('setupPreview', { team: state.team })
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
    state.page = Page.Board
    await switchWorkspace(next.index, false, false)
    const nextStep = !selected[lead]
      ? ui('请选择团队入口。', 'Select the team lead.')
      : next.bound === 1
        ? ui('请绑定一个专业 Bot，或申请创建缺少的 Bot。', 'Link a specialist or request missing Bots.')
        : ui('请在第 3 步核对能力并发布绑定。', 'Check Skills and publish bindings in step 3.')
    await setupTeam(
      msg('已保存团队。已绑定核心岗位 ') + next.bound + ' / ' + latest.rows.length + ' · ' + nextStep,
      '',
      true,
    )
    if (modal.open) modal.querySelector('.savedBindings')?.scrollIntoView({ block: 'start' })
  } catch {
    dialog(msg('团队设置未完成'), msg('请检查 Orca CLI 和配置版本，刷新后重试。'))
  } finally {
    setupBusy = false
    for (const b of modal.querySelectorAll('button')) b.disabled = false
  }
}
export { setupAction }
