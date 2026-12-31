import { bindingIssue, type RoleBinding } from '../../engine/binding-policy'
import { ui, msg } from './i18n'
import { h, defineComponent, reactive, type VNodeChild } from 'vue'
import { B, chip, teams, templates } from '../shared'
import { state, Page } from './state'
import type { SetupPreview } from './contracts'
import { versionBadges } from './scheduler-status'

type Readiness = SetupPreview['readiness']
const step = (n: number, title: string, body: VNodeChild[]) =>
  h('section', { class: 'startStep' }, [h('h3', [h('b', n), title]), ...body])
const warning = (text: string) => h('p', { class: 'startWarn' }, text)

export function checks(s: Readiness, linkedLead = false) {
  const ready = msg('就绪')
  const labels = {
    ready,
    limited: msg('功能受限'),
    incompatible: msg('不兼容'),
    missing: msg('缺失'),
    unavailable: msg('不可用'),
  }
  const check = (label: string, value: string, tone: string, detail = '', issues?: string[]) =>
    h('div', { class: 'checkRow' }, [
      h('div', { class: 'checkLabel' }, [
        h('span', label),
        detail ? h('small', detail) : null,
        issues?.length ? h('small', { class: 'checkIssue' }, issues.join(', ')) : null,
      ]),
      chip(value, tone),
    ])
  const database = (name: string, probe: Readiness['compatibility']['state'], file = '') => {
    if (probe.status === 'missing' && file)
      return check(
        name,
        file === 'state.sqlite' ? msg('待创建') : ui('未检测到', 'Not detected'),
        'dim',
        file,
      )
    const meta = [file, probe.userVersion == null ? '' : 'user_version ' + probe.userVersion].filter(Boolean)
    return check(
      name,
      labels[probe.status],
      probe.status === 'ready' ? 'ok' : 'warn',
      meta.join(' · '),
      probe.issues,
    )
  }
  const cli = s.compatibility?.cli
  const ledger = s.compatibility?.state
  const items = s.compatibility?.items
  const sessions = s.compatibility?.sessions
  const capabilities: Record<keyof NonNullable<NonNullable<typeof sessions>['features']>, string> = {
    activity: ui('执行时长与调用记录', 'Execution time and calls'),
    threads: ui('Token 归属', 'Token attribution'),
    notices: ui('原生派工归属', 'Native assignment attribution'),
    context: ui('上下文提醒', 'Context warnings'),
    signals: ui('派工诊断', 'Assignment diagnostics'),
    settlement: ui('工作区交接所需的停止状态', 'Settled state for workspace handoff'),
  }
  return step(1, msg('安装检查'), [
    h('div', { class: 'startChecks' }, [
      check('Orca · Worker', msg('已连接'), 'ok'),
      check(
        'Orca CLI',
        cli ? labels[cli.status] : s.cli ? ready : labels.unavailable,
        s.cli ? 'ok' : 'warn',
        cli?.version,
        cli?.issue ? [cli.issue] : [],
      ),
      check(
        'Node.js',
        s.nodeReady ? ready : s.node ? msg('不兼容') : msg('未检出'),
        s.nodeReady ? 'ok' : 'warn',
        [s.node, '≥ 22.16'].filter(Boolean).join(' · '),
      ),
      ledger
        ? database(msg('本机台账'), ledger, 'state.sqlite')
        : check(
            msg('本机台账'),
            s.ledger === 'ready' ? ready : s.ledger === 'missing' ? msg('待创建') : msg('读取失败'),
            s.ledger === 'ready' ? 'ok' : 'warn',
            'state.sqlite',
          ),
      items ? database(msg('事项库'), items, 'bot-items.sqlite') : null,
      sessions
        ? database(ui('会话库', 'Session database'), {
            ...sessions,
            issues: sessions.issues.map((key) =>
              Object.hasOwn(capabilities, key) ? capabilities[key as keyof typeof capabilities] : key,
            ),
          })
        : null,
      ...versionBadges(s.parity).map((item) => check(item.label, item.text, item.tone)),
    ]),
    h(
      'p',
      msg(
        '宿主要求 Orca ≥ 1.4.291。插件检查 PATH，macOS 还检查 Homebrew 常用目录。请在 Bot 环境核对 Node.js 版本。',
      ),
    ),
    sessions && sessions.status !== 'ready'
      ? warning(
          ui(
            '会话库部分信息不可用。可继续使用看板和正常派工。无法核实会话已停止时，保留工作区占用。',
            'Some session data is unavailable. The board and normal dispatch remain usable. A workspace stays reserved until the session is confirmed idle.',
          ),
        )
      : null,
    cli?.status === 'incompatible'
      ? warning(msg('Orca CLI 的返回字段不兼容。请核对 Orca 和 CLI 版本后重新检查。'))
      : !s.cli
        ? warning(msg('请检查当前 Orca 实例的 CLI 和权限，确认 orca bot list --json 可用后重新检查。'))
        : null,
    !s.nodeReady ? warning(msg('安装或升级 Node.js，确认 node --version 后重启 Orca。')) : null,
    s.parity.skill === 'missing'
      ? h(
          'p',
          ui(
            '核心指南、调度引擎和参考文档随 rd-orchestrator 一起安装。保存入口绑定后，在第 3 步安装并挂载。',
            'The guide, scheduler and references come with rd-orchestrator. Save the lead binding, then install in step 3.',
          ),
        )
      : null,
    linkedLead && s.parity.skill === 'missing'
      ? h('div', { class: 'controls' }, [B(msg('安装并挂载缺失能力'), 'starterSkills', 'primary')])
      : null,
    items?.status === 'missing'
      ? h(
          'p',
          ui(
            '事项库由 Orca 管理，不影响建队。创建首个原生事项后重新检查。若仍未检测到，事项状态暂时无法同步。',
            'Orca manages the item database. Continue setup and recheck after creating an Orca item. Item sync is unavailable until detected.',
          ),
        )
      : items && items.status !== 'ready'
        ? warning(
            items.status === 'limited'
              ? msg('事项库仅支持同步状态。可以继续设置团队。')
              : msg('无法从事项库同步状态。可以继续设置团队。'),
          )
        : null,
    ledger?.status === 'limited'
      ? warning(msg('仍可查看历史看板。当前台账不支持首次任务，请保留原文件并核对台账结构。'))
      : s.ledger === 'unknown'
        ? warning(msg('请检查 ~/.orca-rd/state.sqlite 的格式和读取权限。保留原文件。'))
        : null,
  ])
}

export function roster(info: SetupPreview) {
  const s = info.readiness
  const active = templates[s.index]
  const hosts = info.hosts.filter((b) => b.unique)
  const peers = active ? templates.filter((t) => t !== active).map((t) => t.roles) : []
  const roles: RoleBinding[] = info.rows.map(
    (r) => active?.roles.find((v) => v.id === r.id) ?? { id: r.id, name: r.name, on: true },
  )
  const labels = info.rows.map((r) => (r.label && r.label !== r.name ? r.label : ui(r.name, r.en)))
  const names = reactive([...labels])
  const selection = reactive(roles.map((r) => r.bot || ''))
  const others = active?.roles.filter((v) => !roles.some((r) => r.id === v.id)) ?? []
  const current = () => [...roles.map((r, i) => ({ ...r, bot: selection[i] })), ...others]
  const issue = (i: number, bot: string) => bindingIssue({ ...roles[i], on: true, bot }, current(), peers)
  for (const [i, r] of info.rows.entries()) {
    if (!active && !selection[i] && roles[i].on && r.state === 'ready' && !issue(i, r.bot))
      selection[i] = r.bot
  }
  const row = (i: number) => {
    const r = info.rows[i],
      role = roles[i],
      label = labels[i]
    const current = selection[i]
    const unavailable = !!current && !hosts.some((b) => b.id === current)
    const invalid = unavailable || !!issue(i, current)
    const dirty = current !== (role.bot || '') || names[i].trim() !== label
    const status = !role.on
      ? msg('未启用')
      : invalid
        ? msg('绑定失效')
        : dirty
          ? msg('待保存')
          : current
            ? msg('已绑定')
            : msg('未绑定')
    return h('div', { class: 'startRole', key: r.id, 'data-role-dirty': dirty }, [
      h('input', {
        id: 'setupName-' + r.id,
        type: 'text',
        required: true,
        value: names[i],
        'aria-label': msg('岗位名称') + ' · ' + ui(r.name, r.en),
        title: msg('调度职能') + ' · ' + ui(r.name, r.en),
        placeholder: ui(r.name, r.en),
        onInput: (event: Event) => {
          if (event.target instanceof HTMLInputElement) names[i] = event.target.value
        },
      }),
      h(
        'select',
        {
          id: 'setup-' + r.id,
          'aria-label': msg('绑定 Orca Bot') + ' · ' + (names[i] || label),
          disabled: !role.on || (!hosts.length && !current),
          value: selection[i],
          onChange: (e: Event) => {
            if (!(e.target instanceof HTMLSelectElement)) return
            const id = e.target.value
            if (id && issue(i, id)) {
              e.target.value = selection[i]
              return
            }
            selection[i] = id
          },
        },
        [
          h('option', { value: '' }, msg('暂不绑定')),
          unavailable ? h('option', { value: current, disabled: true }, msg('原绑定未找到')) : null,
          ...hosts.map((b) => {
            const why = issue(i, b.id)
            const hint =
              why === 'entry'
                ? msg('入口 Bot 不能兼任执行岗位')
                : why === 'independent'
                  ? msg('独立测试和代码审查须单独绑定')
                  : why
                    ? msg('其他岗位已占用，需显式允许兼任')
                    : ''
            return h(
              'option',
              { key: b.id, value: b.id, disabled: !!why },
              b.name + (hint ? ' · ' + hint : ''),
            )
          }),
        ],
      ),
      chip(status, invalid ? 'warn' : dirty ? 'pending' : current && role.on ? 'ok' : 'dim'),
    ])
  }
  const lead = info.rows.findIndex((r) => r.id === 'r0')
  const jobs = info.rows.map((_, i) => i).filter((i) => i !== lead)
  const Rows = defineComponent(() => () => [
    h('section', { class: 'setupLead' }, [
      h('strong', msg('团队入口')),
      h('small', msg('接收需求并派工。入口 Bot 不能兼任执行岗位。')),
      lead < 0 ? warning(msg('请先绑定团队入口')) : row(lead),
    ]),
    h('section', { class: 'setupSpecialists' }, [
      h('strong', msg('专业岗位')),
      h('small', msg('首单选一个即可，其余可留空。')),
      ...jobs.map(row),
    ]),
  ])
  const linked =
    active?.roles.filter(
      (v) => v.on && v.bot && info.rows.some((r) => r.id === v.id && r.bot === v.bot && r.state === 'ready'),
    ).length ?? 0
  const Summary = defineComponent(() => () => {
    const chosen = selection.filter(
      (id, i) => roles[i].on && hosts.some((b) => b.id === id) && !issue(i, id),
    ).length
    return h('summary', [
      (teams[s.index] || 'Podweft') + ' · ' + msg('已选择') + ' ' + chosen + ' / ' + info.rows.length,
      active ? ' · ' + msg('已绑定') + ' ' + linked : null,
    ])
  })
  if (s.cli && !hosts.length)
    return h('section', { class: 'startStep' }, [
      h('h3', ui('先准备入口 Bot', 'Set up the first Bot')),
      h('div', { class: 'firstBot stack' }, [
        h(
          'strong',
          info.hosts.length
            ? ui('Bot 名称重复，请先在 Orca 改为唯一名称。', 'Rename duplicate Bots in Orca first.')
            : ui('当前没有可绑定的 Bot', 'No active Bot is available'),
        ),
        h(
          'p',
          ui(
            '在 Orca 左侧「Bots」旁点击「＋」，创建一个 Codex Bot，或启用已有 Bot。建议命名为「研发总负责人」。',
            'Click + next to Bots in Orca to create a Codex Bot, or enable an existing one. Use a unique name.',
          ),
        ),
        h(
          'p',
          ui(
            '返回这里刷新，选择团队入口并保存。之后可由入口 Bot 申请其他岗位，逐张确认创建卡。',
            'Refresh here, select the lead and save. You can then request other Bots through the lead and accept their cards in Orca.',
          ),
        ),
        s.index >= 0
          ? h('p', ui('已保留团队配置，刷新不会重复建队。', 'Your saved team will be reused.'))
          : null,
        B(ui('已准备好，刷新 Bot 列表', 'Refresh Bot list'), 'setup', 'primary'),
      ]),
    ])
  const save = s.index < 0 ? msg('一键建立团队') : msg('保存修改')
  const switchTeam = s.index >= 0 && state.team !== s.index
  return step(2, msg('绑定已有 Bot'), [
    h(
      'p',
      active?.general
        ? ui(
            '左侧填写岗位名称，右侧选择 Orca Bot。执行岗改名后需重新发布岗位绑定和相关流程。',
            'Choose a role name and an Orca Bot. Republish the bindings and affected workflows after renaming contributors.',
          )
        : msg('左侧可改岗位名称，右侧选择 Orca Bot。改名不会改变调度职能或 Bot 名称。'),
    ),
    s.cli
      ? h('details', { open: true }, [
          h(Summary),
          h('div', { class: 'setupRows' }, [h(Rows)]),
          h('div', { class: 'setupError', role: 'alert' }),
          h('p', msg('保存后更新团队配置，发布绑定后新需求生效。')),
          h('div', { class: 'controls' }, [
            s.ledger !== 'unknown' ? B(save, 'starterSave', 'primary') : null,
            active && !switchTeam ? B(msg('编辑岗位'), 'go:' + Page.Roles) : null,
          ]),
        ])
      : h('p', msg('请先恢复 CLI 后重新检查岗位。')),
    switchTeam ? B(msg('切换到建队模板'), 'starterSwitch') : null,
    s.cli && !linked
      ? h(
          'p',
          ui(
            '请至少选择团队入口。保存只绑定已有 Bot，不会自动创建 Bot。',
            'Choose a lead. Saving links existing Bots only.',
          ),
        )
      : null,
    !s.ownerMatches ? warning(msg('入口绑定已变化，请重新发布岗位绑定。')) : null,
  ])
}

export function continueSetup(info: SetupPreview) {
  const s = info.readiness
  const linked = s.index >= 0 && state.team === s.index
  const mismatch = versionBadges(s.parity).some(
    (v) =>
      v.state !== 'match' &&
      !(v.state === 'custom' && v.group === 'references') &&
      !(v.state === 'missing' && s.parity.skill === 'missing'),
  )
  return [
    step(3, msg('挂载能力并发布绑定'), [
      h(
        'p',
        templates[s.index]?.general
          ? ui(
              '为独用 Bot 安装通用团队指引，缺少调度器时补装共享工具。已有链接不替换，自定义内容请在能力中心单独应用。',
              'Install general guides for dedicated Bots and any missing shared scheduler. Existing links are preserved. Apply custom drafts separately in Skills.',
            )
          : ui(
              '只补充独用 Bot 缺少的共享链接。请到能力中心单独应用团队草稿。',
              'Only missing shared links on dedicated Bots are installed. Apply custom team drafts in Skills.',
            ),
      ),
      h('div', { class: 'controls' }, [
        linked && s.cli ? B(msg('安装并挂载缺失能力'), 'starterSkills') : null,
        linked && s.cli && s.ledger === 'ready' ? B(msg('发布岗位绑定'), 'publishScope') : null,
        B(msg('能力中心'), 'go:' + Page.Skills, 'ghost'),
      ]),
      h('p', [
        s.leadLinked ? msg('负责人已挂载调度器') : msg('负责人待挂载 rd-orchestrator'),
        ' · ',
        msg('可试用的专业岗位'),
        ' ',
        s.specialists.length,
        ' · ',
        s.published ? msg('已发布') : msg('绑定待发布'),
      ]),
      s.sharedGuides?.length
        ? warning(
            ui(
              '以下能力仍使用共享指引。请在「能力中心 → Skill 管理」核对并应用到独用 Bot。',
              'These Skills still use shared guides. Review and apply them to dedicated Bots in Manage Skills.',
            ) +
              ' ' +
              s.sharedGuides.join(', '),
          )
        : null,
      !s.specialists.length
        ? h(
            'p',
            templates[s.index]?.general
              ? ui(
                  '请为一个业务岗位挂载 context-manager，再试用首单。',
                  'Link context-manager to a contributor to try the first task.',
                )
              : msg('专业岗位需要挂载 context-manager。实施运维岗位需要真实项目，不能用于此任务。'),
          )
        : null,
      mismatch && s.parity.skill !== 'missing' ? warning(msg('请在能力中心查看版本详情。')) : null,
    ]),
    templates[s.index]?.general
      ? step(4, msg('业务流程'), [
          h(
            'p',
            ui(
              '在流程编排中发布默认流程或标签规则。首次只读任务可以跳过这一步。',
              'Publish a default or tagged workflow in Workflows. The first read-only task can skip this step.',
            ),
          ),
          B(msg('流程编排'), 'go:' + Page.Workflows),
        ])
      : step(4, msg('配置项目（可跳过）'), [
          h('p', [
            msg('已登记项目'),
            ' · ',
            s.projects ?? '—',
            ' · ',
            msg('实际研发先添加环境，再配置工作区与分支。只读首单可跳过。'),
          ]),
          B(msg('配置资源'), 'go:' + Page.Resources),
        ]),
    step(5, msg('首次只读任务'), firstTask(info)),
  ]
}

function firstTask(info: SetupPreview) {
  const { first, canStart, specialists, index, compatibility } = info.readiness
  const compatible =
    !compatibility || (compatibility.state.status === 'ready' && compatibility.cli.status === 'ready')
  const board = B(msg('查看任务看板'), 'go:' + Page.Board)
  if (first) {
    const status = first.received
      ? msg('已收到关联回执')
      : first.stopped
        ? msg('任务已停止或受阻，未核实回执')
        : first.assigned
          ? msg('已派工，等待回执')
          : first.item
            ? msg('已登记，等待派工')
            : first.delivery === 'sent'
              ? msg('请求已发送，等待台账登记')
              : msg('发送结果未确认，请先核对负责人聊天')
    return [
      h('b', { role: 'status' }, (first.item ? '#' + first.item + ' · ' : '') + status),
      h('p', [first.team, ' · ', msg('每个团队只发一次。重新检查可读取最新记录。')]),
      h('div', { class: 'controls' }, [
        first.item ? B(msg('核对派工与回执'), 'open:' + first.item, 'primary') : null,
        board,
        B(msg('重新检查'), 'setup'),
      ]),
    ]
  }
  const options = info.rows
    .filter((r) => specialists.includes(r.id))
    .map((r) =>
      h('option', { key: r.id, value: r.id }, [
        r.label && r.label !== r.name ? r.label : ui(r.name, r.en),
        ' · ',
        info.hosts.find((b) => b.id === r.bot)?.name,
      ]),
    )
  return [
    h(
      'p',
      msg(
        '请一个岗位计算两天分别收到 17 和 25 张工单的合计并列算式。仅记录真实 Orca 事项、派工与回执，不访问业务项目。',
      ),
    ),
    ...(canStart && compatible && index === state.team
      ? [
          h('select', { id: 'firstRole', 'aria-label': msg('执行岗位') }, options),
          h('label', [
            h('input', { type: 'checkbox', id: 'firstConsent' }),
            ' ',
            msg('确认向本团队入口 Bot 的新聊天发送一次任务，由其派工。可能消耗模型额度。'),
          ]),
          B(msg('发送首次任务'), 'starterTask', 'primary'),
        ]
      : [h('p', msg('请完成安装、绑定、挂载与发布后重新检查。'))]),
    h('div', { class: 'controls' }, [B(msg('重新检查'), 'setup'), board]),
  ]
}
