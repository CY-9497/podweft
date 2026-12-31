import { tr, language, ui, msg } from './ui/i18n'
import { Fragment, h, render, type VNodeChild } from 'vue'
import { diagnoseEmptyBoard } from './ui/empty-board'
import { pager } from './ui/board'
import { state } from './ui/state'
import {
  chip,
  duration,
  B,
  dt,
  empty,
  $,
  stroke,
  I,
  face,
  names,
  themes,
  docIcon,
  facts,
  stats,
  progress,
} from './shared'
import { render as refreshPanel } from './app'
import { Model } from './model'
import type { RunCard, RunRole, ActivityCount, UsageCount } from './ui/contracts'
import { decisionAnalysis, recordPageKey } from './ui/decision-log'
import { summarizeSignals } from '../engine/call-signals'
const fmt = (s?: number | null) =>
  s != null && Number.isFinite(s) ? s.toLocaleString('zh-CN') : msg('未采集')
const stop = () => {
  if (state.timer != null) clearInterval(state.timer)
  state.timer = null
}
const recent = () => state.feed.slice(0, state.step + 1)

const positions = new Map<string, number>()
function part<T>(rows: T[], key: string, limit = 15) {
  const result = Model.slice(rows, positions.get(key) || 0, limit)
  return { ...result, pager: pager(result, key, rows.length) }
}
function resetPages() {
  positions.clear()
}
function emptyBoard(): VNodeChild {
  const wizard = B(msg('安装检查与首次协作'), 'setup', 'primary', 'tree')
  if (state.firstRun) {
    return h('section', { class: 'box pad stack' }, [
      h('h2', msg('开始使用 Podweft')),
      h(
        'p',
        msg('检查 Orca 和 Node.js，绑定负责人和一名专业 Bot，再确认发送首个只读任务。无需项目，也可先浏览。'),
      ),
      h('div', { class: 'controls' }, [
        wizard,
        B(msg('查看组织架构'), 'go:2'),
        B(msg('浏览能力中心'), 'go:5'),
      ]),
      h('h3', msg('本机调度台账')),
      h(
        'p',
        msg(
          '将在用户目录创建 ~/.orca-rd/state.sqlite，已有文件保持不变。不会创建 Bot、导入账号或发起派工。配置资源后，实际任务由配套调度器写入。',
        ),
      ),
      h('div', { class: 'controls' }, [B(msg('创建空台账'), 'initialize', 'primary')]),
    ])
  }
  if (state.data.length || state.loadNotice || state.schema) return null
  const r = state.boardSetup?.readiness ?? null
  const available = new Set(state.boardSetup?.available)
  const kind = diagnoseEmptyBoard(
    r,
    state.cfg?.roles.filter((role) => available.has(role.bot)) ?? [],
    state.team,
  )
  const titles = {
    unknown: msg('安装状态待核实'),
    env: msg('环境未就绪'),
    roles: msg('岗位配置未完成'),
    tasks: msg('没有任务'),
  }
  const prompts = {
    unknown: ui(
      '暂时无法读取安装信息。请打开安装检查或刷新看板。',
      'Setup information is unavailable. Open setup or refresh the board.',
    ),
    env: ui('请在安装检查中处理以下项目。', 'Resolve these items in setup.'),
    roles: ui(
      '检查负责人和至少一名专业岗位的 Bot 绑定、Skill 挂载与团队发布状态。',
      'Check Bot assignments, linked Skills and team publication for the lead and at least one specialist.',
    ),
    tasks: ui(
      '台账中还没有需求。可在负责人主聊天提交需求，或在安装检查中体验首次协作。',
      'The ledger is empty. Send a request to the lead or try your first task in setup.',
    ),
  }
  const issues = r
    ? [
        r.ledger !== 'ready' && msg('本机台账'),
        !r.cli && 'Orca CLI',
        !r.nodeReady && 'Node.js ≥ 22.16',
        r.parity.skill !== 'match' && 'rd-orchestrator',
        r.parity.scripts !== 'match' && msg('配套脚本'),
      ].filter((issue): issue is string => !!issue)
    : []
  return h('section', { class: 'box pad stack', 'data-empty': kind }, [
    h('h2', titles[kind]),
    h('p', prompts[kind]),
    issues.length
      ? h(
          'div',
          { class: 'controls' },
          issues.map((issue) => chip(issue, 'warn')),
        )
      : null,
    h('div', { class: 'controls' }, [wizard, B(msg('绑定岗位'), 'go:3'), B(msg('配置资源'), 'go:6')]),
  ])
}

function play() {
  if (state.timer) {
    stop()
    return
  }
  if (state.step >= state.feed.length - 1) state.step = 0
  state.timer = window.setInterval(() => {
    state.step++
    if (state.step >= state.feed.length - 1) stop()
    refreshPanel()
  }, 1700 / state.speed)
}
function replay() {
  const c = state.selected
  if (!c) return
  const { feed, step, view, zoom, speed, full, more, logType } = state
  return {
    item: c.item,
    seek(index: number) {
      stop()
      state.step = index
      refreshPanel()
    },
    recordPage: positions.get(recordPageKey(c.item, view)) ?? 0,
    authority: c.authority,
    decisionLog: c.decisionLog,
    decisionStats: c.decisionStats,
    feed,
    step,
    view,
    zoom,
    speed,
    full,
    more,
    logType,
    playing: !!state.timer,
    live: !!c.active && !c.closed,
    fullAxis: state.fullAxis,
    phase: c.phase,
    stage: c.stage,
    closed: !!c.closed,
    verdict: c.verdict ?? null,
    externalClosure: !!c.externalClosure,
    updated: c.updated,
    title: c.title,
    language,
    history: c.history,
    pendingNotice: c.pendingNotice,
    health: c.health,
    recovery: c.recovery,
    audit: c.audit,
    workflow: c.workflow,
    date: dt,
    duration,
    symbol: I,
    face,
    artifact: docIcon,
    names,
    themes,
    stroke,
  }
}
function report(): VNodeChild {
  return empty(msg('从看板选择一项需求查看协作记录。'))
}
function details(n: number) {
  const selected = state.selected
  if (!selected) return
  const e = state.feed.find((e) => e.index === n),
    d = $<HTMLDialogElement>('#drawer')
  state.sel = n
  const p = selected.roles.find((r) => r.chat && r.chat === (e ? e.chat : selected.coordinator))
  const rows = e ? (state.view === 2 ? state.feed : recent()).filter((x) => x.id === e.id) : []
  const body = h(Fragment, [
    h('div', { class: 'bar line pad15' }, [
      h('h2', e ? msg('会话与交付') : msg('需求详情')),
      B(msg('关闭'), 'dismiss', 'ghost'),
    ]),
    h('div', { class: 'inspect' }, [
      h('h2', e?.role || selected.title),
      e
        ? h('div', { class: 'note deliveryBody' }, [
            h('small', dt(e.ts) + ' · ' + tr(e.label)),
            e.work && e.work !== e.note
              ? h('section', [h('b', ui('派工说明', 'Assignment')), h('p', e.work)])
              : null,
            e.note
              ? h('section', [
                  h('b', e.kind === 'verdict' ? ui('验收依据', 'Review evidence') : tr(e.label)),
                  h('p', e.note),
                ])
              : null,
          ])
        : [
            facts([
              ['当前阶段', tr(selected.phase)],
              ['最近更新', dt(selected.updated)],
              ['验收', selected.verdict || msg('暂无结论')],
            ]),
            h('p', selected.next),
          ],
      p?.openable ? B(msg('打开原会话'), 'chat', 'primary', 'bot') : chip(msg('原会话不可定位'), 'dim'),
      e ? B(msg('在协作图中定位'), 'locate:' + n, 'tiny') : null,
      ...rows
        .reverse()
        .map((q) =>
          h(
            'button',
            { key: q.index, class: ['entry', { chosen: q.index === n }], 'data-a': 'event:' + q.index },
            [
              h(
                'small',
                dt(q.ts) +
                  ' · ' +
                  tr(q.label) +
                  (q.round ? ui(' 第 ' + q.round + ' 轮', ' Round ' + q.round) : ''),
              ),
              q.note || q.work,
            ],
          ),
        ),
    ]),
  ])
  render(body, d)
  if (!d.open) {
    d.addEventListener(
      'close',
      () => {
        if (!d.open) render(null, d)
      },
      { once: true },
    )
    d.showModal()
  }
  d.scrollTop = 0
}
function roleDetail(role: RunRole, longest: number, card: RunCard) {
  const { usage, activity } = role
  const tokenSummary = usage
    ? fmt(usage.total) + ' Token' + (usage.partial ? msg('（部分）') : '')
    : msg('累计 Token') + ' —'
  const sources = usage
    ? [
        msg('输入') + ' ' + fmt(usage.inputs),
        msg('其中缓存 ') + fmt(usage.cached),
        msg('输出 ') + fmt(usage.outputs),
        (usage.sources || []).map(tr).join(' / '),
        usage.snapshot ? msg('结单快照采集于 ') + dt(usage.snapshot) : '',
        usage.partial ? msg('部分线程未归属') : '',
      ]
        .filter(Boolean)
        .join(' · ')
    : role.sharedUsage
      ? ui(
          '跨阶段会话，Token 无法准确拆分，仅计入全部阶段。',
          'Shared chat. Tokens are counted only in All phases.',
        )
      : tr(role.gap || '未关联原会话')
  const lead = role.coordinator
  const label = lead
    ? ui('需求协调', 'Coordination')
    : role.direct
      ? ui('原生直派', 'Native dispatch')
      : role.attempts
        ? ui('收到 ' + role.attempts + ' 次派工', role.attempts + ' assigned')
        : ui('仅关联会话', 'Linked only')
  const elapsed = lead
    ? ui('协调用时 ', 'Coordination time ') +
      (role.coordination?.seconds != null ? duration(role.coordination.seconds) : msg('未采集'))
    : role.direct
      ? ui('收到 ' + role.attempts + ' 次派工', role.attempts + ' assigned')
      : role.current
        ? ui('执行中', 'In progress') +
          (role.runningSeconds != null ? ' · ' + duration(role.runningSeconds) : '')
        : role.measured || role.seconds
          ? ui('累计派工耗时 ', 'Assignment time ') + duration(role.seconds)
          : role.attempts
            ? ui('耗时未采集', 'Duration unavailable')
            : ui('未收到派工', 'No assignments')
  return h('div', { class: 'metricsRow' }, [
    h('div', { class: 'bar' }, [h('b', tr(role.role) + ' · ' + label), h('span', elapsed)]),
    lead
      ? h(
          'small',
          ui(
            '本范围发出 ' +
              card.attempts +
              ' 次派工 · 已确认回执 ' +
              fmt(card.replies) +
              (card.directCount ? ' · 直派有回复 ' + fmt(card.nativeReplies) : ''),
            card.attempts +
              ' sent · ' +
              fmt(card.replies) +
              ' confirmed replies' +
              (card.directCount ? ' · ' + fmt(card.nativeReplies) + ' native requests answered' : ''),
          ),
        )
      : null,
    role.direct
      ? h(
          'small',
          role.measured
            ? ui('派工至最近回复 ', 'Time to latest reply ') +
                duration(role.seconds) +
                ui(' · 终态未登记', ' · Completion unrecorded')
            : ui('缺少可关联的回复时间', 'Reply time unavailable'),
        )
      : null,
    role.current && role.measured
      ? h('small', ui('此前累计派工耗时 ', 'Prior assignment time ') + duration(role.seconds))
      : null,
    !lead && !role.direct && role.seconds && longest ? progress((100 * role.seconds) / longest) : null,
    h('div', { class: 'bar' }, [
      h(
        'span',
        [
          msg('工具') + ' ' + (activity ? fmt(activity.tools) : '—'),
          msg('对话') + ' ' + (activity ? fmt(activity.turns) : '—'),
          msg('上下文峰值') + ' ' + (activity?.peak ? fmt(activity.peak) : '—'),
        ].join(' · '),
      ),
      h('b', tokenSummary),
    ]),
    h('small', sources),
  ])
}
function metrics(): VNodeChild {
  if (!state.selected) return empty(msg('请先选择需求'))
  const original = state.selected
  const stages = original.phaseGroups ?? []
  const selectionKey = 'scope' + original.item
  const selected = Math.min(stages.length, positions.get(selectionKey) ?? 0)
  const group = stages[selected - 1]
  const s: RunCard = group ? { ...original, ...group, attention: false, wait: 0 } : original,
    roles = s.roles || [],
    indexed = roles.filter(
      (r): r is RunRole & { activity: NonNullable<RunRole['activity']> } => !!r.activity,
    ),
    used = roles.filter((r) => r.usage)
  const sum = (arr: RunRole[], k: ActivityCount) => arr.reduce((n, r) => n + (r.activity?.[k] || 0), 0)
  const tools = sum(indexed, 'tools'),
    turns = sum(indexed, 'turns')
  const longest = roles
    .filter((r) => !r.direct && !r.coordinator && r.seconds > 0)
    .sort((a, b) => b.seconds - a.seconds)[0]
  const retry = roles.filter((r) => r.attempts > 1).sort((a, b) => b.attempts - a.attempts)[0]
  const count = s.known || 0,
    partial = s.partial || used.length < count || s.unlinked
  const tips = []
  const totals = (rows: RunRole[], k: UsageCount) => {
    if (!rows.length) return null
    let total = 0
    for (const row of rows) {
      const value = row.usage?.[k]
      if (value == null || !Number.isFinite(value)) return null
      total += value
    }
    return total
  }
  const byRole = new Map<string, RunRole[]>()
  for (const r of roles) {
    const values = byRole.get(r.role) ?? []
    values.push(r)
    byRole.set(r.role, values)
  }
  const groups = [...byRole]
    .map(([role, rows]) => {
      const measured = rows.filter((r) => r.usage)
      return {
        role,
        rows,
        measured,
        total: totals(measured, 'total'),
        failed: sum(rows, 'failed'),
        repeat: sum(rows, 'repeat'),
        tools: sum(rows, 'tools'),
      }
    })
    .sort((a, b) => (b.total ?? 0) - (a.total ?? 0))
  const pct = (a: number | null, b: number | null) =>
    a != null && Number.isFinite(a) && b ? ((a * 100) / b).toFixed(1) + '%' : '—'
  const inputs = totals(used, 'inputs'),
    cached = totals(used, 'cached')
  const snapshots = used.filter((r) => r.usage?.snapshot).length
  const failure = [...groups].sort((a, b) => b.failed - a.failed)[0]
  const busiest = groups.filter((g) => g.tools).sort((a, b) => b.tools - a.tools)[0]
  const repeat = [...groups].sort((a, b) => b.repeat - a.repeat)[0]
  if (language !== 'en') {
    if (failure?.failed)
      tips.push([
        '非零退出或失败 · ' + failure.role,
        failure.failed +
          ' / ' +
          failure.tools +
          ' 次调用返回非零或失败（' +
          pct(failure.failed, failure.tools) +
          '）。先核对退出码和命令环境，搜索无匹配等情况也可能返回非零。',
      ])
    if (repeat?.repeat)
      tips.push([
        '相同读取操作 · ' + repeat.role,
        '同一会话内重复 ' + repeat.repeat + ' 次。若文件未变，可沿用已读片段。修改后复核属于正常操作。',
      ])
    if (s.attention || s.wait)
      tips.push(['先处理阻塞', s.issues?.[0] || '存在资源排队，请核对占用及释放情况。'])
    if (s.fails)
      tips.push([
        ui('验收未通过 ' + s.fails + ' 次', s.fails + ' failed checks'),
        '将未通过的验收条件和复现步骤一起交给修复岗位，下一轮优先复验这些条件。',
      ])
    if (longest)
      tips.push([
        '已结束派工中累计耗时最长 · ' + longest.role,
        duration(longest.seconds) +
          '，共 ' +
          (longest.measured ?? longest.attempts) +
          ' 次派工。可在协作图核对等待交接和实际执行的分布。',
      ])
    if (retry)
      tips.push([
        '重复派工 · ' + retry.role,
        '同一会话收到 ' +
          retry.attempts +
          ' 次派工。核对是否为正常分批交付，若反复补充同一信息，可在首次派工附上操作路径和验收标准。',
      ])
    if (busiest)
      tips.push([
        '工具调用最多 · ' + busiest.role,
        busiest.tools +
          ' 次，占已记录调用的 ' +
          Math.round((busiest.tools * 100) / tools) +
          '%。建议先检查重复检索和重复验证，再判断能否合并。',
      ])
    if (!tips.length) tips.push(['暂无足够执行记录', '可切换到已有派工回执的需求查看具体耗时和建议。'])
  } else {
    if (s.attention || s.wait)
      tips.push(['Resolve blockers', s.issues?.[0] || 'Check waiting assignments and resource availability.'])
    if (s.fails)
      tips.push([
        'Failed checks · ' + s.fails,
        'Send the failed criteria and reproduction steps to the assignee. Retest those criteria first.',
      ])
    if (failure?.failed)
      tips.push([
        'Nonzero exits or failures · ' + tr(failure.role),
        failure.failed +
          ' of ' +
          failure.tools +
          ' calls. Check exit codes before treating search misses as failures.',
      ])
    if (repeat?.repeat)
      tips.push([
        'Repeated reads · ' + tr(repeat.role),
        repeat.repeat + ' identical reads. Reuse unchanged sections when possible.',
      ])
    if (longest)
      tips.push([
        'Longest total · ' + tr(longest.role),
        duration(longest.seconds) + ' across completed assignments. Check handoff delays in the graph.',
      ])
    if (retry)
      tips.push([
        'Repeated assignments · ' + tr(retry.role),
        retry.attempts + ' assignments in one chat. Check for missing context or planned batches.',
      ])
    if (busiest)
      tips.push([
        'Most tool calls · ' + tr(busiest.role),
        busiest.tools + ' calls. Check for duplicate searches and tests.',
      ])
    if (!tips.length) tips.push(['Insufficient history', 'Select a request with recorded replies.'])
  }
  const signals = summarizeSignals(indexed, language === 'en')
  if (signals?.recommendations.length) {
    tips.push([
      ui('检索与测试准备', 'Search and test setup'),
      signals.recommendations.join(language === 'en' ? ' ' : ''),
    ])
  }
  const suffix = group ? s.item + '_' + selected : String(s.item)
  const list = part(roles, 'metrics' + suffix, 10)
  const phases = original.phaseActivity ?? []
  const rows = group ? group.indexes.map((i) => phases[i]) : phases
  const phaseList = part(rows, 'calls' + suffix, 5)
  const totalCalls = (row: (typeof phases)[number]) => Object.values(row.calls).reduce((sum, n) => sum + n, 0)
  const maximum = rows.reduce((max, row) => Math.max(max, totalCalls(row)), 1)
  const phaseTotal = (g: (typeof stages)[number]) =>
    g.indexes.some((i) => Object.keys(phases[i].calls).length)
      ? fmt(g.indexes.reduce((n, i) => n + totalCalls(phases[i]), 0))
      : msg('未采集')
  const names = [ui('全部阶段', 'All phases'), ...stages.map((g) => g.label)]
  const aggregate = (group ? [group] : stages.slice(-5)).map((g) => g.label + '  ' + phaseTotal(g))
  const prior = stages[selected - 2]
  const comparison =
    group && prior
      ? h(
          'small',
          { class: 'phaseComparison' },
          [
            ui('与上一阶段对照', 'Previous → current'),
            prior.label + ' → ' + group.label,
            ui('派工 ', 'Assignments ') + prior.attempts + ' → ' + group.attempts,
            ui('调用 ', 'Calls ') + phaseTotal(prior) + ' → ' + phaseTotal(group),
            ui('活跃 ', 'Active ') +
              duration(prior.timing?.seconds) +
              ' → ' +
              duration(group.timing?.seconds),
            ui('各阶段任务量和难度不同。', 'Scope and complexity may differ.'),
          ].join(' · '),
        )
      : null
  const choose = (i: number) => {
    positions.set(selectionKey, i)
    refreshPanel()
  }
  const filter =
    stages.length > 1
      ? h(
          'nav',
          { class: 'phaseTabs', 'aria-label': ui('按阶段筛选', 'Filter by phase') },
          names.length <= 6
            ? names.map((name, i) =>
                h(
                  'button',
                  { type: 'button', 'aria-pressed': i === selected, onClick: () => choose(i) },
                  name,
                ),
              )
            : [
                h(
                  'select',
                  {
                    value: selected,
                    'aria-label': ui('按阶段筛选', 'Filter by phase'),
                    onChange: (e: Event) => choose(Number((e.target as HTMLSelectElement).value)),
                  },
                  names.map((name, i) => h('option', { value: i }, name)),
                ),
              ],
        )
      : null
  const summary = stats([
    [
      '需求跨度',
      duration(s.timing?.seconds),
      s.timing?.seconds == null
        ? '无可归属的执行时段'
        : s.timing.partial
          ? '不含等待时间 · 部分记录'
          : '不含等待时间 · 并行去重',
    ],
    ['派工次数', s.attempts, ui('验收未通过 ' + s.fails + ' 次', s.fails + ' failed checks')],
    [
      '工具调用',
      indexed.length ? fmt(tools) : '—',
      indexed.length
        ? ui(
            turns + ' 轮 · ' + indexed.length + ' 个会话有记录',
            turns + ' turns · ' + indexed.length + ' chats',
          )
        : '没有可归属的运行记录',
    ],
    [
      '累计 Token',
      used.length ? fmt(s.tokens) : '—',
      used.length + ' / ' + count + msg(' 个会话') + (partial ? msg(' · 部分统计') : ''),
    ],
  ])
  const split = [
    ['输入', inputs],
    [msg('其中缓存 · ') + pct(cached, inputs), cached],
    ['输出', totals(used, 'outputs')],
    ['其中推理', totals(used, 'reasoning')],
  ] as const
  const usage = h('section', { class: 'box pad stack' }, [
    h('div', { class: 'bar' }, [h('h2', msg('岗位用量占比')), h('small', msg('按已统计 Token 排序'))]),
    used.length
      ? [
          h(
            'div',
            { class: 'usageSplit' },
            split.map(([label, n]) =>
              h('div', { class: 'insight' }, [h('small', tr(label)), h('b', fmt(n))]),
            ),
          ),
          ...groups.map((g) => {
            const calls = g.rows.some((r) => r.activity) ? fmt(g.tools) : '—'
            const failed = g.rows.some((r) => Number.isFinite(r.activity?.failed)) ? fmt(g.failed) : '—'
            const repeated = g.rows.some((r) => Number.isFinite(r.activity?.repeat)) ? fmt(g.repeat) : '—'
            return h('div', { class: 'metricsRow', key: g.role }, [
              h('div', { class: 'bar' }, [
                h('b', tr(g.role)),
                h('span', fmt(g.total) + ' · ' + pct(g.total, s.tokens)),
              ]),
              g.total && s.tokens ? progress((100 * g.total) / s.tokens) : null,
              h(
                'small',
                [
                  msg('覆盖 ') + g.measured.length + ' / ' + g.rows.length + msg(' 个会话'),
                  msg('工具调用 ') + calls,
                  msg('失败 ') + failed,
                  msg('重复读取 ') + repeated,
                ].join(' · '),
              ),
            ])
          }),
          h(
            'p',
            msg(
              '缓存已包含在输入中，推理已包含在输出中。占比按已知用量计算，不代表费用或工作质量。分项缺失时不估算。',
            ),
          ),
        ]
      : empty(msg('缺少可归属的用量，请查看下方会话明细')),
    h(
      'p',
      ui(
        `已关联 ${count} 个会话，${count - used.length} 个缺少用量。另有 ${s.unlinked || 0} 次派工未关联会话。已保存 ${snapshots} 个结单快照。`,
        `${count} linked chats · ${count - used.length} unmeasured · ${s.unlinked || 0} unlinked assignments · ${snapshots} snapshots`,
      ),
    ),
  ])
  return h('div', { class: 'stack' }, [
    filter,
    summary,
    comparison,
    rows.length || s.directCount
      ? h('section', { class: 'box pad stack' }, [
          rows.length
            ? h('details', { class: 'phaseBreakdown', key: s.item }, [
                h('summary', [
                  h('b', ui('各阶段工具调用', 'Tool calls by phase')),
                  h('small', ui(rows.length + ' 条明细', rows.length + ' entries')),
                  h(
                    'span',
                    { class: 'phaseTotals' },
                    !group && stages.length > 5
                      ? [ui('最近 3 个阶段', 'Latest 3 phases'), ...aggregate.slice(-3)].join('   ·   ')
                      : aggregate.join('   ·   '),
                  ),
                ]),
                ...phaseList.rows.map((row) =>
                  h('div', { class: 'phaseLine', key: row.version }, [
                    h('b', 'v' + row.version + ' · ' + row.label),
                    h('strong', Object.keys(row.calls).length ? fmt(totalCalls(row)) : msg('未采集')),
                    progress((totalCalls(row) * 100) / maximum),
                    h(
                      'small',
                      [
                        ...Object.entries(row.calls).map(([role, n]) => tr(role) + ' ' + fmt(n)),
                        ...(row.channels?.length
                          ? [ui('回执渠道 ', 'Reported via ') + row.channels.join(' + ')]
                          : []),
                        ...(row.temporary === 'pending'
                          ? [ui('临时副本待清理', 'Temporary copy pending cleanup')]
                          : []),
                        ...(row.result ? [row.result] : []),
                      ].join(' · '),
                    ),
                  ]),
                ),
                phaseList.pager,
              ])
            : null,
          s.directCount
            ? h(
                'small',
                ui(
                  '含 ' + s.directCount + ' 次原生直派。按请求去重，最近回复不代表验收通过。',
                  s.directCount + ' native assignments included. A reply does not imply acceptance.',
                ),
              )
            : null,
          s.phasePartial
            ? h('small', ui('部分会话缺少可归属的时间记录。', 'Some chats lack timestamped records.'))
            : null,
          roles.some((r) => r.sharedUsage)
            ? h(
                'small',
                ui(
                  '仅统计能归属到本阶段的 Token。跨阶段会话的用量请查看全部阶段。',
                  'Only attributable tokens are shown. See All phases for shared chats.',
                ),
              )
            : null,
        ])
      : null,
    group ? null : decisionAnalysis(s.decisionStats, duration),
    usage,
    h('section', { class: 'box pad stack' }, [
      h('div', { class: 'bar' }, [
        h('h2', msg('执行观察与建议')),
        B(msg('查看协作图'), 'open:' + s.item, 'tiny', 'run'),
      ]),
      s.wallSeconds != null && s.otherSeconds != null
        ? h(
            'small',
            ui(
              '自然跨度 ' + duration(s.wallSeconds) + '，其中等待或未观测 ' + duration(s.otherSeconds) + '。',
              'Elapsed ' +
                duration(s.wallSeconds) +
                ' including ' +
                duration(s.otherSeconds) +
                ' waiting or unobserved.',
            ),
          )
        : null,
      signals
        ? h(
            'small',
            { class: 'callSignals' },
            [
              ui('可分析会话 ', 'Analyzed chats ') + signals.coverage + ' / ' + count,
              ui('相同内容 ', 'Identical outputs ') + signals.duplicateContent,
              ui('检索无匹配 ', 'Search misses ') + signals.searchMiss,
              ui('测试非零或失败 ', 'Nonzero or failed checks ') + signals.testExit,
              ui('其他异常退出 ', 'Other failed calls ') + signals.unclassified,
              ...(signals.maxLookupsBeforeTest != null
                ? [
                    ui('首次识别测试前检索最多 ', 'Most reads before a detected check ') +
                      signals.maxLookupsBeforeTest,
                  ]
                : []),
              ui(
                '仅按可识别命令和输出归类，测试可能包含预期失败。',
                'Based on identifiable commands and outputs. Some checks are expected to fail.',
              ),
            ].join(' · '),
          )
        : null,
      h(
        'div',
        { class: 'grid' },
        tips.map(([title, text]) => h('div', { class: 'insight' }, [h('b', title), h('p', text)])),
      ),
    ]),
    h('section', { class: 'box pad stack' }, [
      h('h2', msg('岗位与会话明细')),
      h(
        'p',
        msg(
          '按线程去重，核对 Codex 本地索引、用量日志和 Orca 缓存。上下文峰值不累加。工具按会话统计，重复读取仅计算识别到的相同读取请求，可能含需求外操作。',
        ),
      ),
      list.rows.length
        ? list.rows.map((role) => roleDetail(role, longest?.seconds || 0, s))
        : empty(msg('未发现岗位记录')),
      list.pager,
    ]),
  ])
}
export { replay, stop, positions, part, report, metrics, emptyBoard, resetPages, play, details }
