import { state, Page } from './ui/state'
import { modal, templates, dialog, ask, esc, B, chip, $, find, teams, seed } from './shared'
import { getBots, getCatalog, render, upgradeTeam, refresh } from './app'
import { defaults, showFlow } from './team'
import { Org } from './organization'
import { Model } from './model'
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
  const title = ui('一键组建研发团队', 'Set up an engineering team')
  dialog(title, ui('正在核对本机 Bot…', 'Checking local Bots…'))
  const info = await ask('setupPreview')
  if (!modal.open) return
  setupInfo = info
  const missing = info.rows.filter((r) => r.state === 'missing')
  const statuses = {
    missing: ui('待创建', 'Missing'),
    ready: ui('可复用', 'Available'),
    paused: ui('已暂停', 'Paused'),
    ambiguous: ui('同名冲突', 'Ambiguous'),
  }
  const exists = starterIndex() >= 0
  const linked = info.rows.filter(
    (row) =>
      row.state === 'ready' &&
      templates[starterIndex()]?.roles.some(
        (r) => r.id === row.id && r.bot === row.bot && r.on && r.name === row.name,
      ),
  ).length
  const text = ui(
    '8 个核心岗位，含负责人，不含项目顾问。使用固定中文 Bot 名称以兼容调度器。同名且唯一的可用 Bot 会直接绑定，不改已有团队。',
    'Eight roles including a lead, without project advisors. Chinese Bot names match the coordinator. Only unique active matches are linked. Other teams are unchanged.',
  )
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
  const setup = B(
    exists ? ui('刷新并绑定岗位', 'Refresh and link roles') : ui('一键建立团队', 'Create team template'),
    'starterSave',
    'primary',
  )
  const proposal = missing.length
    ? hosts.length
      ? `<h3>${ui('申请创建缺少的 Bot', 'Request missing Bots')}</h3><p>${ui('选择发起 Bot。点击后会向其新聊天发送一次建队请求，可能消耗模型额度。请在 Orca 逐张确认创建卡，再回来刷新绑定。卡片使用摘要，完整规范可在岗位配置中对比后应用。', 'Choose a host Bot. Sending one request to a new chat may use model credits. Accept each card in Orca, then refresh bindings here. Cards use summaries. Review and apply full instructions in Roles.')}</p><select id="setupHost" aria-label="Bot">${options}</select>
  ${info.pending ? '<label><input type="checkbox" id="retryOffers">' + ui('核对过聊天，确认需要重新申请', 'I checked the chat and want to retry') + '</label>' : ''}
  ${B(ui('发送创建申请', 'Send creation request') + ' · ' + missing.length, 'starterOffer')}`
      : `<div class="rule">${ui('暂无可用 Bot。请在 Orca 的 Bots 页面新建一个名为「研发总负责人」的 Codex Bot 或启用已有 Bot，然后刷新。', 'No active Bot. In Orca, create a Codex Bot named 研发总负责人 or enable an existing Bot, then refresh.')}</div>`
    : ''
  dialog(
    title,
    `<p>${text}</p>${message ? '<div class="rule" role="status">' + esc(message) + '</div>' : ''}
  <div class="setupRows">${info.rows.map((r) => `<div class="bar"><span>${esc(ui(r.name, r.en + ' · ' + r.name))}</span>${chip(statuses[r.state], r.state === 'ready' ? 'ok' : 'dim')}</div>`).join('')}</div>
  <p>${ui('建立模板会创建缺失的空台账，保存独立团队和五套流程。重复执行只补充空绑定，不覆盖已有岗位。', 'Creates a missing ledger and a separate team with five workflows. Running again fills empty bindings only.')}</p>
  <div class="controls">${setup}${B(ui('重新检查', 'Check again'), 'setup')}</div>
  ${proposal}
  ${fallback ? '<p>' + ui('若聊天未收到消息，可复制以下内容到一个 Bot 聊天。', 'If delivery failed, paste this into a Bot chat.') + '</p><textarea readonly>' + esc(fallback) + '</textarea>' : ''}
  ${linked ? `<h3>${ui('安装岗位能力', 'Install role Skills')}</h3><p>${ui('仅给模板中已绑定的核心岗位安装缺失的共享 Skill 和目录链接。保留已有文件。挂载对同一 Bot 的所有团队生效。', 'Adds missing shared Skills and links for matched roles only. Existing files are kept. Links affect all teams using the Bot.')}</p>${B(ui('安装并挂载缺失能力', 'Install and link missing Skills'), 'starterSkills')}` : ''}`,
  )
  modal.scrollTop = 0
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
    if (action === 'starterOffer') {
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
    if (state.stale || state.saving) throw Error('stale')
    const latest = await ask('setupPreview')
    if (JSON.stringify(info.rows) !== JSON.stringify(latest.rows))
      return await setupTeam(ui('名单已变化，请重新核对', 'Roster changed. Check again.'))
    await ask('initialize')
    state.firstRun = false
    const next = Model.starter({ teams, templates }, latest.rows, () => {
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
    state.page = Page.Organization
    await refresh(true)
    await setupTeam(
      ui('已保存团队。已绑定核心岗位 ', 'Team saved. Core roles linked: ') + next.bound + ' / 8',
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
