import { roleKey } from '../../engine/role-binding'
import { B, chip, esc, teams, templates } from '../shared'
import { language } from './i18n'
import { state, Page } from './state'
import type { SetupPreview } from './contracts'
import type { Parity } from '../../host/diagnostics'

const ui = (zh: string, en: string) => (language === 'en' ? en : zh)
type Readiness = SetupPreview['readiness']
const step = (n: number, title: string, body: string) =>
  `<section class="startStep"><h3><b>${n}</b>${title}</h3>${body}</section>`

export function checks(s: Readiness) {
  const parity = (p: Parity) =>
    ({
      match: ui('一致', 'Match'),
      different: ui('有差异', 'Different'),
      missing: ui('缺失', 'Missing'),
      unknown: ui('待核实', 'Unknown'),
    })[p]
  const ready = ui('可用', 'Ready')
  const check = (label: string, ok: boolean, value: string) =>
    `<div><small>${label}</small>${chip(esc(value), ok ? 'ok' : 'warn')}</div>`
  return step(
    1,
    ui('安装检查', 'Installation checks'),
    `<div class="startChecks">
    ${check('Orca · Worker', true, ui('已连接', 'Connected'))}
    ${check('Orca CLI', s.cli, s.cli ? ready : ui('不可用', 'Unavailable'))}
    ${check('Node.js ≥ 22.16', s.nodeReady, s.node || ui('未检出', 'Not found'))}
    ${check(ui('本机台账', 'Local ledger'), s.ledger === 'ready', s.ledger === 'ready' ? ready : s.ledger === 'missing' ? ui('待创建', 'Not created') : ui('读取失败', 'Unreadable'))}
    ${check('rd-orchestrator', s.parity.skill === 'match', parity(s.parity.skill))}
    ${check(ui('配套脚本', 'Scripts'), s.parity.scripts === 'match', parity(s.parity.scripts))}
  </div>
  <p>${ui('宿主要求 Orca ≥ 1.4.291。Node.js 取自插件环境的 PATH，Bot 环境可能不同。', 'Requires Orca ≥ 1.4.291. Node.js is checked on the plugin PATH. Bot environments may differ.')}</p>
  ${!s.cli ? '<p class="startWarn">' + ui('请检查当前 Orca 实例的 CLI 和权限，确认 orca bot list --json 可用后重新检查。', 'Check the CLI and permissions for this Orca instance. Verify orca bot list --json and check again.') + '</p>' : ''}
  ${!s.nodeReady ? '<p class="startWarn">' + ui('安装或升级 Node.js，确认 node --version 后重启 Orca。', 'Install or upgrade Node.js, check node --version and restart Orca.') + '</p>' : ''}
  ${s.ledger === 'unknown' ? '<p class="startWarn">' + ui('请检查 ~/.orca-rd/state.sqlite 的格式和读取权限。保留原文件。', 'Check the format and permissions of ~/.orca-rd/state.sqlite. Keep the original file.') + '</p>' : ''}`,
  )
}

export function roster(info: SetupPreview) {
  const s = info.readiness
  const statuses: Record<string, string> = {
    missing: ui('待创建', 'Missing'),
    ready: ui('可复用', 'Available'),
    paused: ui('已暂停', 'Paused'),
    ambiguous: ui('同名冲突', 'Ambiguous'),
    unavailable: ui('绑定失效', 'Unavailable'),
  }
  const active = templates[s.index]
  const rows = info.rows
    .map((r, i) => {
      const role = active?.roles.find((v) => v.id === r.id)
      const locked = !!role?.bot || (!!active && (!role?.on || roleKey(role) !== r.name))
      const label = ui(r.name, r.en)
      const good = r.state === 'ready'
      const matches = info.hosts.filter((b) =>
        i === 0 ? b.name === r.name && b.unique : b.name !== info.rows[0].name && b.unique,
      )
      const options = matches
        .map(
          (b) =>
            `<option value="${esc(b.id)}" ${good && b.id === r.bot ? 'selected' : ''}>${esc(b.name)}</option>`,
        )
        .join('')
      const status =
        locked && !role?.on
          ? ui('未启用', 'Inactive')
          : good && role?.bot
            ? ui('已绑定', 'Linked')
            : statuses[r.state]
      return `<label class="startRole"><span>${esc(label)}</span>
    <select id="setup-${esc(r.id)}" aria-label="${esc(label)}" ${locked || !matches.length ? 'disabled' : ''}>
      <option value="">${ui('未绑定', 'Unlinked')}</option>${options}
    </select>${chip(status, good && !!role?.bot ? 'ok' : 'dim')}</label>`
    })
    .join('')
  const linked =
    active?.roles.filter(
      (v) => v.on && v.bot && info.rows.some((r) => r.id === v.id && r.bot === v.bot && r.state === 'ready'),
    ).length ?? 0
  const save =
    s.index < 0 ? ui('一键建立团队', 'Create team template') : ui('刷新并绑定岗位', 'Refresh and link roles')
  const switchTeam = s.index >= 0 && state.team !== s.index
  return step(
    2,
    ui('绑定已有 Bot', 'Link existing Bots'),
    `
    <p>${ui('负责人须为唯一启用的「研发总负责人」。再选一个专业岗位即可，例如架构师。其他岗位可留空。', 'Use one active lead named 研发总负责人 and a specialist such as an architect. Other roles are optional.')}</p>
    ${
      s.cli
        ? `<details ${linked < 2 ? 'open' : ''}><summary>${esc(teams[s.index] || 'Podweft')} · ${ui('核心岗位已绑定', 'Core roles linked')} ${linked} / ${info.rows.length}</summary>
    <div class="setupRows">${rows}</div>
    <p>${ui('仅列出名称唯一且启用的 Bot。保存会补建空台账，首次另建团队与五套流程。已有绑定仅在岗位配置中修改。', 'Only uniquely named active Bots are listed. Saving creates a missing ledger and a separate team with five workflows. Change existing links in Roles.')}</p>
    <div class="controls">${s.ledger !== 'unknown' ? B(save, 'starterSave', 'primary') : ''}${active && !switchTeam ? B(ui('编辑岗位', 'Edit roles'), 'go:' + Page.Roles) : ''}</div></details>`
        : `<p>${ui('请先恢复 CLI 后重新检查岗位。', 'Restore the CLI and recheck the roster.')}</p>`
    }
    ${switchTeam ? B(ui('切换到建队模板', 'Switch to starter team'), 'starterSwitch') : ''}
    ${s.cli && info.rows[0].state !== 'ready' ? '<p class="startWarn">' + ui('在 Orca 的 Bots 页面创建或启用唯一的 Codex Bot「研发总负责人」，然后重新检查。', 'Create or enable one Codex Bot named 研发总负责人 in Orca Bots, then check again.') + '</p>' : ''}
    ${!s.ownerMatches ? '<p class="startWarn">' + ui('当前负责人和台账属主不一致，请核对原 Bot。', 'The lead differs from the ledger owner. Check the original Bot.') + '</p>' : ''}`,
  )
}

export function continueSetup(info: SetupPreview) {
  const s = info.readiness
  const linked = s.index >= 0 && state.team === s.index
  const mismatch =
    [s.parity.skill, s.parity.scripts].some((v) => v === 'different' || v === 'unknown') ||
    (s.parity.skill === 'match' && s.parity.scripts === 'missing')
  return (
    step(
      3,
      ui('挂载能力并发布绑定', 'Link Skills and publish bindings'),
      `
    <p>${ui('仅补充缺少的共享 Skill 和目录链接。保留已有文件。挂载影响使用同一 Bot 的所有团队。', 'Adds missing shared Skills and links. Existing files are kept. Other teams using the same Bot also see these links.')}</p>
    <div class="controls">
    ${linked && s.cli ? B(ui('安装并挂载缺失能力', 'Install and link missing Skills'), 'starterSkills') : ''}
    ${linked && s.cli && s.ledger === 'ready' ? B(ui('发布岗位绑定', 'Publish bindings'), 'publishScope') : ''}
    ${B(ui('能力中心', 'Skills'), 'go:' + Page.Skills, 'ghost')}</div>
    <p>${s.leadLinked ? ui('负责人已挂载调度器', 'Lead linked to coordinator') : ui('负责人待挂载 rd-orchestrator', 'Lead needs rd-orchestrator')} · ${ui('可试用的专业岗位', 'Eligible specialists')} ${s.specialists.length} · ${s.published ? ui('已发布', 'Published') : ui('绑定待发布', 'Publish bindings')}</p>
    ${!s.specialists.length ? '<p>' + ui('专业岗位需要挂载 context-manager。实施运维岗位需要真实项目，不能用于此任务。', 'A specialist needs context-manager. Operations requires a real project and cannot take this task.') + '</p>' : ''}
    ${mismatch ? '<p class="startWarn">' + ui('请在能力中心核对本机和内置版本。已有脚本不自动覆盖，请保留自定义内容后手工核对 scripts 目录。', 'Compare local and bundled versions in Skills. Existing scripts are preserved. Review the scripts folder manually before replacing custom content.') + '</p>' : ''}`,
    ) +
    step(
      4,
      ui('配置项目（可跳过）', 'Set up a project (optional)'),
      `
      <p>${ui('已登记项目', 'Registered projects')} · ${s.projects ?? '—'} · ${ui('实际研发先添加环境，再配置工作区与分支。只读首单可跳过。', 'For development, add an environment, workspace and branches. Skip this for the first task.')}</p>
      ${B(ui('配置资源', 'Set up resources'), 'go:' + Page.Resources)}`,
    ) +
    step(5, ui('首次只读任务', 'First read-only task'), firstTask(info))
  )
}

function firstTask(info: SetupPreview) {
  const { first, canStart, specialists, index } = info.readiness
  const board = B(ui('查看任务看板', 'View board'), 'go:' + Page.Board)
  if (first) {
    const status = first.received
      ? ui('已收到关联回执', 'Linked receipt recorded')
      : first.stopped
        ? ui('任务已停止或受阻，未核实回执', 'Stopped or blocked. No confirmed receipt.')
        : first.assigned
          ? ui('已派工，等待回执', 'Assigned. Awaiting receipt.')
          : first.item
            ? ui('已登记，等待派工', 'Registered. Awaiting assignment.')
            : first.delivery === 'sent'
              ? ui('请求已发送，等待台账登记', 'Request sent. Awaiting registration.')
              : ui('发送结果未确认，请先核对负责人聊天', 'Delivery unconfirmed. Check the lead chat.')
    return `<b role="status">${first.item ? '#' + first.item + ' · ' : ''}${status}</b>
    <p>${esc(first.team)} · ${ui('每个台账只发一次。重新检查可读取最新记录。', 'One request per ledger. Recheck to read the latest records.')}</p>
    <div class="controls">${first.item ? B(ui('核对派工与回执', 'Review handoff and receipt'), 'open:' + first.item, 'primary') : ''}${board}${B(ui('重新检查', 'Check again'), 'setup')}</div>`
  }
  const options = info.rows
    .filter((r) => specialists.includes(r.id))
    .map(
      (r) =>
        `<option value="${r.id}">${esc(ui(r.name, r.en))} · ${esc(info.hosts.find((b) => b.id === r.bot)?.name)}</option>`,
    )
    .join('')
  return `<p>${ui('请一个岗位计算两天分别收到 17 和 25 张工单的合计并列算式。仅记录真实 Orca 事项、派工与回执，不访问业务项目。', 'One specialist adds 17 and 25 tickets and shows the arithmetic. Only the Orca task, handoff and receipt are recorded. No project access.')}</p>
   ${
     canStart && index === state.team
       ? `<select id="firstRole" aria-label="${ui('执行岗位', 'Specialist')}">${options}</select>
   <label><input type="checkbox" id="firstConsent"> ${ui('确认向研发总负责人新聊天发送一次任务，由其派工。可能消耗模型额度。', 'Send one request to a new 研发总负责人 chat for assignment. This may use model credits.')}</label>
   ${B(ui('发送首次任务', 'Send first task'), 'starterTask', 'primary')}`
       : '<p>' +
         ui(
           '请完成安装、绑定、挂载与发布后重新检查。',
           'Complete installation, linking and publication, then check again.',
         ) +
         '</p>'
   }
   <div class="controls">${B(ui('重新检查', 'Check again'), 'setup')}${board}</div>`
}
