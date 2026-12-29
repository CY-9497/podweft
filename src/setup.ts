import { state, Page } from './ui/state'
import { modal, templates, dialog, ask, esc, B, $, find, teams, seed, toast } from './shared'
import { getBots, getCatalog, render, upgradeTeam, refresh } from './app'
import { defaults, showFlow } from './team'
import { Org } from './organization'
import { Model } from './model'
import { checks, roster, continueSetup } from './ui/onboarding'
import { language } from './ui/i18n'
import type { SetupPreview } from './ui/contracts'
const ui = (zh: string, en: string) => (language === 'en' ? en : zh)
let setupInfo: SetupPreview | undefined,
  setupBusy = false
modal.addEventListener('cancel', (event) => {
  if (setupBusy && modal.querySelector('button:disabled')) event.preventDefault()
})
const starterIndex = () => templates.findIndex((t) => t.starter === true)
async function setupTeam(message = '', fallback = '') {
  const title = ui('安装检查与首次协作', 'Setup and first task')
  dialog(title, ui('正在核对本机 Bot…', 'Checking local Bots…'))
  const info = await ask('setupPreview')
  if (!modal.open) return
  setupInfo = info
  const missing = info.rows.filter((r) => r.state === 'missing')
  const hosts = info.hosts
  const options = hosts
    .map(
      (b) =>
        '<option value="' +
        esc(b.id) +
        '" ' +
        (b.name === info.rows[0].name ? 'selected' : '') +
        '>' +
        esc(b.name) +
        '</option>',
    )
    .join('')
  const proposal =
    missing.length && info.readiness.cli
      ? hosts.length
        ? `<h3>${ui('申请创建缺少的 Bot', 'Request missing Bots')}</h3><p>${ui('选择发起 Bot。点击后会向其新聊天发送一次建队请求，可能消耗模型额度。请在 Orca 逐张确认创建卡，再回来刷新绑定。卡片使用摘要，完整规范可在岗位配置中对比后应用。', 'Choose a host Bot. Sending one request to a new chat may use model credits. Accept each card in Orca, then refresh bindings here. Cards use summaries. Review and apply full instructions in Roles.')}</p><select id="setupHost" aria-label="Bot">${options}</select>
  ${info.pending ? '<label><input type="checkbox" id="retryOffers">' + ui('核对过聊天，确认需要重新申请', 'I checked the chat and want to retry') + '</label>' : ''}
  ${B(ui('发送创建申请', 'Send creation request') + ' · ' + missing.length, 'starterOffer')}`
        : `<div class="rule">${ui('暂无可用 Bot。请在 Orca 的 Bots 页面新建一个名为「研发总负责人」的 Codex Bot 或启用已有 Bot，然后刷新。', 'No active Bot. In Orca, create a Codex Bot named 研发总负责人 or enable an existing Bot, then refresh.')}</div>`
      : ''
  dialog(
    title,
    `<div class="onboarding stack">
    <div class="bar"><p>${ui('检查与保存不会发消息。', 'Checks and saves send no messages.')}</p>${B(ui('重新检查', 'Check again'), 'setup', 'tiny')}</div>
    ${message ? '<div class="rule" role="status">' + esc(message) + '</div>' : ''}
    ${checks(info.readiness)}
    ${roster(info)}
    ${proposal ? '<details class="startOffer"><summary>' + ui('可选 · 申请缺少的 Bot', 'Optional · Request missing Bots') + '</summary><div class="stack">' + proposal + '</div></details>' : ''}
    ${fallback ? '<p>' + ui('仅在确认未送达后复制到 Bot 聊天。', 'Paste into a Bot chat only after verifying non-delivery.') + '</p><textarea readonly>' + esc(fallback) + '</textarea>' : ''}
    ${continueSetup(info)}
    </div>`,
  )
  modal.scrollTop = 0
  if (info.readiness.first && !message)
    modal.querySelector('.startStep:last-child')?.scrollIntoView({ block: 'nearest' })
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
      return await setupTeam(
        out.sent
          ? ''
          : ui(
              '未确认发送，请核对状态和原聊天。',
              'Delivery not confirmed. Check the status and original chat.',
            ),
      )
    }
    const selected = info.rows.map((r) => $<HTMLSelectElement>('#setup-' + r.id).value)
    if (action === 'starterOffer') {
      if (info.rows.some((r, i) => selected[i] && selected[i] !== r.bot))
        return toast(
          ui(
            '请先保存已有 Bot 的绑定，再申请缺失岗位。',
            'Save your Bot selections before requesting missing roles.',
          ),
        )
      const retry = find<HTMLInputElement>('#retryOffers')?.checked
      if (info.pending && !retry)
        return await setupTeam(ui('请先核对已有申请', 'Check the previous request first'))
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
          ? ui(
              '已发送请求，等待 Bot 提议和用户确认。',
              'Request sent. Wait for proposals and accept the cards.',
            )
          : out.uncertain
            ? ui('发送结果未确认，请先检查聊天。', 'Delivery unconfirmed. Check the chat first.')
            : ui('名单或提议状态已更新，请核对。', 'Review the updated roster or previous request.'),
        out.body,
      )
    }
    if (action === 'starterSkills') {
      const result = await ask('setupSkills', {
        team: starterIndex(),
        version: state.version,
        confirmed: true,
      })
      if ('busy' in result)
        return await setupTeam(ui('有在途任务，请稍后安装', 'Wait for running tasks to finish'))
      await Promise.all([getBots(true), getCatalog(true)])
      render()
      return await setupTeam(
        ui('安装 / 新挂载 / 已有 / 未完成', 'Installed / Linked / Existing / Unfinished') +
          ' · ' +
          [result.installed, result.linked, result.existing, result.failed.length].join(' / ') +
          ' ' +
          result.failed.join(', '),
      )
    }
    if (action !== 'starterSave') return
    const latest = await ask('setupPreview')
    if (
      !latest.readiness.cli ||
      latest.readiness.version !== state.version ||
      JSON.stringify(info.rows) !== JSON.stringify(latest.rows) ||
      JSON.stringify(info.hosts) !== JSON.stringify(latest.hosts)
    )
      return await setupTeam(ui('名单已变化，请重新核对', 'Roster changed. Check again.'))
    const bindings = latest.rows.map((r, i) => {
      const choice = latest.hosts.find(
        (b) => b.id === selected[i] && b.unique && (i === 0) === (b.name === latest.rows[0].name),
      )
      return { ...r, bot: choice?.id ?? '', state: choice ? 'ready' : 'missing' }
    })
    await ask('initialize')
    state.firstRun = false
    const next = Model.starter({ teams, templates }, bindings, () => {
      const t = seed()
      t.profileLanguage = language
      t.defs = defaults(t)
      return upgradeTeam(t)
    })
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
    await setupTeam(
      ui('已保存团队。已绑定核心岗位 ', 'Team saved. Core roles linked: ') +
        next.bound +
        ' / ' +
        latest.rows.length,
    )
  } catch {
    dialog(
      ui('团队设置未完成', 'Setup incomplete'),
      ui(
        '请检查 Orca CLI 和配置版本，刷新后重试。',
        'Check Orca CLI and the configuration version, then refresh.',
      ),
    )
  } finally {
    setupBusy = false
    for (const b of modal.querySelectorAll('button')) b.disabled = false
  }
}
export { ui, setupAction }
