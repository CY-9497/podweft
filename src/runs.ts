import { state } from './ui/state'
import {
  chip,
  esc,
  duration,
  B,
  tabs,
  dt,
  empty,
  dialog,
  $,
  find,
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
import { ui } from './setup'
import { render } from './app'
import { Model, type BoardItem } from './model'
import type { RunRole, ActivityCount, UsageCount } from './ui/contracts'
import { tr, language } from './ui/i18n'
const stageBadge = (t: BoardItem) =>
  chip(esc(tr(t.phase)), ['dim', '', 'warn', t.stage === 'done' ? 'ok' : 'dim'][Model.bucket(t)])
const fmt = (s?: number | null) =>
  s != null && Number.isFinite(s) ? s.toLocaleString('zh-CN') : tr('未采集')
const stop = () => {
  if (state.timer != null) clearInterval(state.timer)
  state.timer = null
}
const recent = () => state.feed.slice(0, state.step + 1)

const positions = new Map<string, number>()
function part<T>(rows: T[], key: string, limit = 15) {
  const result = Model.slice(rows, positions.get(key) || 0, limit)
  const { start, pageCount, index } = result
  const control = (label: string, i: number, disabled: boolean) =>
    `<button type="button" class="tiny ghost" data-a="turn:${i}:${key}" ${disabled ? 'disabled' : ''}>${tr(label)}</button>`
  const pager =
    pageCount <= 1
      ? ''
      : `<nav class="pager"><small>${start + 1}–${start + result.rows.length} / ${rows.length}</small><div>${control('首页', 0, !index)}${control('上一页', index - 1, !index)}<span>${index + 1} / ${pageCount}</span>${control('下一页', index + 1, index + 1 === pageCount)}${control('末页', pageCount - 1, index + 1 === pageCount)}</div></nav>`
  return { ...result, pager }
}
function resetPages() {
  positions.clear()
}
function emptyBoard() {
  const wizard = B(ui('一键组建研发团队', 'Set up team'), 'setup', 'primary', 'tree')
  if (state.firstRun)
    return `<section class="box pad stack"><h2>${tr('开始使用 Podweft')}</h2>
  <p>${tr('可以先探索团队模板和内置 Skill。要管理本机资源，请先创建空台账。')}</p>
  <div class="controls">${wizard}${B('查看组织架构', 'go:2')}${B('浏览能力中心', 'go:5')}</div>
  <h3>${tr('本机调度台账')}</h3>
  <p>${language === 'en' ? 'Creates ~/.orca-rd/state.sqlite only if absent. No Bots, accounts or tasks are created. A compatible coordinator supplies live tasks.' : '将在用户目录创建 ~/.orca-rd/state.sqlite，已有文件保持不变。不会创建 Bot、导入账号或发起派工。配置资源后，实际任务由配套调度器写入。'}</p>
  <div class="controls">${B('创建空台账', 'initialize', 'primary')}</div></section>`
  if (!state.data.length && !state.loadNotice)
    return `<section class="box pad stack"><h2>${tr('台账已就绪')}</h2><p>${tr('前往资源中心配置环境和项目，按需添加账号。调度器登记首个需求后，时间线将在这里显示。')}</p><div class="controls">${wizard}${B('配置资源', 'go:6', 'primary')}${B('绑定岗位', 'go:3')}</div></section>`
}

function pickerRows() {
  const matches = Model.find(state.data, state.pickQuery, '').filter(
    (t) => !state.pickStatus || (state.pickStatus === 1 ? !t.closed : t.closed),
  )
  const partList = part(matches, 'pick', 8)
  return `<div class="bar"><small>匹配 ${matches.length} 项需求</small>${tabs(['全部', '未结束', '已结束'], state.pickStatus, 'pickStatus')}</div>${partList.rows.map((t) => `<button class="taskLink ${t.item === state.selected?.item ? 'pick' : ''}" data-a="pickTicket:${t.item}"><div><b>${esc(t.title)}</b><small>${esc(t.project)} · ${dt(t.updated)}</small></div>${stageBadge(t)}</button>`).join('') || empty('没有匹配的需求')}${partList.pager}`
}
function showPicker() {
  positions.delete('pick')
  state.pickQuery = ''
  state.pickStatus = 0
  dialog(
    '切换需求',
    `<input type="search" id="pickSearch" aria-label="${tr('搜索需求')}" placeholder="${tr('输入需求、项目或进展')}"><div id="pickRows">${pickerRows()}</div>`,
  )
  $('#pickSearch').focus()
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
    render()
  }, 1700 / state.speed)
}
function replay() {
  const c = state.selected
  if (!c) return
  const { feed, step, view, zoom, speed, full, more, logType } = state
  return {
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
    title: c.title,
    language,
    history: c.history,
    pendingNotice: c.pendingNotice,
    health: c.health,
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
function report() {
  return empty('从看板选择一项需求查看协作记录。')
}
function details(n: number) {
  const selected = state.selected
  if (!selected) return
  const e = state.feed.find((e) => e.index === n),
    d = $<HTMLDialogElement>('#drawer')
  state.sel = n
  const p = selected.roles.find((r) => r.chat && r.chat === (e ? e.chat : selected.coordinator))
  const rows = e ? (state.view === 2 ? state.feed : recent()).filter((x) => x.id === e.id) : []
  d.innerHTML = `<div class="bar line pad15"><h2>${tr(e ? '会话与交付' : '需求详情')}</h2>${B('关闭', 'dismiss', 'ghost')}</div>
 <div class="inspect"><h2>${esc(e?.role || selected.title)}</h2>${
   e
     ? `<div class="note">${dt(e.ts)} · ${esc(tr(e.label))}<p>${esc(e.work)}</p><p>${esc(e.note)}</p></div>`
     : facts([
         ['当前阶段', esc(tr(selected.phase))],
         ['最近更新', dt(selected.updated)],
         ['验收', esc(selected.verdict || '暂无结论')],
       ]) + `<p>${esc(selected.next)}</p>`
 }
 ${p?.openable ? B('打开原会话', 'chat', 'primary', 'bot') : chip('原会话不可定位', 'dim')}
 ${e ? B('在协作图中定位', 'locate:' + n, 'tiny') : ''}
 ${rows
   .reverse()
   .map(
     (q) =>
       `<button class="entry ${q.index === n ? 'chosen' : ''}" data-a="event:${q.index}"><small>${dt(q.ts)} · ${esc(tr(q.label))} ${q.round ? '第 ' + q.round + ' 轮' : ''}</small>${esc(q.note || q.work)}</button>`,
   )
   .join('')}</div>`
  if (!d.open) d.showModal()
  d.scrollTop = 0
}
function metrics() {
  if (!state.selected) return empty('请先选择需求')
  const s = state.selected,
    roles = s.roles || [],
    indexed = roles.filter(
      (r): r is RunRole & { activity: NonNullable<RunRole['activity']> } => !!r.activity,
    ),
    used = roles.filter((r) => r.usage)
  const sum = (arr: RunRole[], k: ActivityCount) => arr.reduce((n, r) => n + (r.activity?.[k] || 0), 0)
  const tools = sum(indexed, 'tools'),
    turns = sum(indexed, 'turns')
  const longest = roles.filter((r) => r.seconds > 0).sort((a, b) => b.seconds - a.seconds)[0]
  const busiest = indexed
    .filter((r) => r.activity.tools)
    .sort((a, b) => b.activity.tools - a.activity.tools)[0]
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
  const repeat = [...groups].sort((a, b) => b.repeat - a.repeat)[0]
  if (language !== 'en') {
    if (failure?.failed)
      tips.push([
        '工具失败 · ' + failure.role,
        failure.failed +
          ' / ' +
          failure.tools +
          ' 次调用报告失败（' +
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
          longest.attempts +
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
        busiest.activity.tools +
          ' 次，占已记录调用的 ' +
          Math.round((busiest.activity.tools * 100) / tools) +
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
        'Tool failures · ' + tr(failure.role),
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
        busiest.activity.tools + ' calls. Check for duplicate searches and tests.',
      ])
    if (!tips.length) tips.push(['Insufficient history', 'Select a request with recorded replies.'])
  }
  const list = part(roles, 'metrics' + s.item, 10)
  return `<div class="stack">${stats([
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
      used.length +
        ' / ' +
        count +
        ui(' 个会话', ' chats') +
        (partial ? ui(' · 部分统计', ' · partial') : ''),
    ],
  ])}
 <section class="box pad stack">
 <div class="bar"><h2>${tr('岗位用量占比')}</h2><small>${tr('按已统计 Token 排序')}</small></div>
 ${
   used.length
     ? `<div class="usageSplit">${(
         [
           ['输入', inputs],
           [ui('其中缓存 · ', 'Cached · ') + pct(cached, inputs), cached],
           ['输出', totals(used, 'outputs')],
           ['其中推理', totals(used, 'reasoning')],
         ] as const
       )
         .map(([label, n]) => `<div class="insight"><small>${tr(label)}</small><b>${fmt(n)}</b></div>`)
         .join('')}</div>
 ${groups
   .map(
     (
       g,
     ) => `<div class="metricsRow"><div class="bar"><b>${esc(tr(g.role))}</b><span>${fmt(g.total)} · ${pct(g.total, s.tokens)}</span></div>
 ${g.total && s.tokens ? progress((100 * g.total) / s.tokens) : ''}
 <small>${ui('覆盖 ', 'Coverage ')}${g.measured.length} / ${g.rows.length}${ui(' 个会话 · 工具调用 ', ' chats · Calls ')}${g.rows.some((r) => r.activity) ? fmt(g.tools) : '—'} · ${ui('失败', 'Failures')} ${g.rows.some((r) => Number.isFinite(r.activity?.failed)) ? fmt(g.failed) : '—'} · ${ui('重复读取', 'Repeated reads')} ${g.rows.some((r) => Number.isFinite(r.activity?.repeat)) ? fmt(g.repeat) : '—'}</small></div>`,
   )
   .join('')}
 <p>${ui('缓存已包含在输入中，推理已包含在输出中。占比按已知用量计算，不代表费用或工作质量。分项缺失时不估算。', 'Input includes cached tokens and output includes reasoning. Shares reflect measured usage only, not cost or quality.')}</p>`
     : empty('缺少可归属的用量，请查看下方会话明细')
 }
 <p>${language === 'en' ? `${count} linked chats · ${count - used.length} unmeasured · ${s.unlinked || 0} unlinked assignments · ${snapshots} snapshots` : `已关联 ${count} 个会话，${count - used.length} 个缺少用量。另有 ${s.unlinked || 0} 次派工未关联会话。已保存 ${snapshots} 个结单快照。`}</p>
 </section>
 <section class="box pad stack"><div class="bar"><h2>${tr('执行观察与建议')}</h2>${B('查看协作图', 'open:' + s.item, 'tiny', 'run')}</div><div class="grid">${tips.map(([t, d]) => `<div class="insight"><b>${esc(t)}</b><p>${esc(d)}</p></div>`).join('')}</div></section>
 <section class="box pad stack"><h2>${tr('岗位与会话明细')}</h2>
 <p>${ui('按线程去重，核对 Codex 本地索引、用量日志和 Orca 缓存。上下文峰值不累加。工具按会话统计，重复读取仅计算识别到的相同读取请求，可能含需求外操作。', 'Threads are counted once across Codex and Orca. Peak context is not cumulative. Tool counts include the entire chat.')}</p>
 ${
   list.rows
     .map((r) => {
       const u = r.usage,
         a = r.activity
       return `<div class="metricsRow"><div class="bar"><b>${esc(tr(r.role))}　·　${r.attempts} ${tr('派工次数')}</b><span>${ui('已结束派工', 'Completed')} ${r.seconds ? duration(r.seconds) : '—'}</span></div>
 ${progress(longest ? (100 * r.seconds) / longest.seconds : 0)}
 <div class="bar"><span>${ui('工具', 'Calls')} ${a ? fmt(a.tools) : '—'} · ${ui('对话', 'Turns')} ${a ? fmt(a.turns) : '—'} · ${ui('上下文峰值', 'Peak context')} ${a?.peak ? fmt(a.peak) : '—'}</span><b>${u ? fmt(u.total) + ' Token' + (u.partial ? ui('（部分）', ' (partial)') : '') : tr('累计 Token') + ' —'}</b></div>
 <small>${u ? tr('输入') + ' ' + fmt(u.inputs) + ui(' · 其中缓存 ', ' · Cached ') + fmt(u.cached) + ui(' · 输出 ', ' · Output ') + fmt(u.outputs) + ' · ' + esc((u.sources || []).map(tr).join(' / ')) + (u.snapshot ? ui(' · 结单快照采集于 ', ' · Snapshot ') + dt(u.snapshot) : '') + (u.partial ? ui(' · 部分线程未归属', ' · Partial') : '') : esc(tr(r.gap || '未关联原会话'))}</small></div>`
     })
     .join('') || empty('未发现岗位记录')
 }${list.pager}</section></div>`
}
function edges() {
  const c = find('.loom')
  if (!c || innerWidth <= 855) return
  const svg = c.querySelector('.paths'),
    lead = c.querySelector<HTMLElement>('.leadbox'),
    rect = (b: HTMLElement) => [
      b.offsetLeft,
      b.offsetTop + b.offsetHeight / 2,
      b.offsetWidth,
      b.offsetHeight,
    ],
    nodes = [...c.querySelectorAll<HTMLElement>('.member')],
    n = nodes.length
  if (!lead || !svg) return
  let [x, y, w, h] = rect(lead)
  svg.querySelectorAll('.route,.bead').forEach((e) => e.remove())
  for (let [i, b] of nodes.entries()) {
    const r = Number(b.dataset.rid)
    const artifact = c.querySelector<HTMLElement>('.artifact[data-rid="' + r + '"]')
    if (!artifact) continue
    const [u, v, l] = rect(b),
      [X] = rect(artifact),
      s = Number(b.dataset.state),
      p = x + w,
      mid = y + (i - (n - 1) / 2) * Math.min(39, h / (n + 1)),
      A = p + (u - p) * 0.48,
      B = p + (u - p) * 0.52
    const path = `M${p + 2} ${mid} C${A} ${mid},${B} ${v},${u - 8} ${v}`,
      done = s > 0,
      clr = stroke[s]
    const bead =
      !s && !matchMedia('(prefers-reduced-motion:reduce)').matches
        ? `<circle class="bead" r="3.7" data-rid="${r}" fill="var(--blue)"><animateMotion path="${path}" dur="2s" repeatCount="indefinite"/></circle>`
        : ''
    svg.insertAdjacentHTML(
      'beforeend',
      `<path class="route ${done ? '' : 'live'}" data-rid="${r}" style="--state:var(--${clr})" d="${path}" marker-${done ? 'start' : 'end'}="url(#${clr})"/>${bead}<path class="route ${done ? '' : 'live'}" data-rid="${r}" style="--state:var(--${clr})" d="M${u + l + 6} ${v} H${X - 7}" marker-end="url(#${clr})"/>`,
    )
  }
}
function highlight(r?: string) {
  const c = find('.loom')
  if (!c || innerWidth <= 570) return
  c.classList.toggle('filtered', !!r)
  c.querySelectorAll<HTMLElement>('[data-rid]').forEach((el) =>
    el.classList.toggle('lit', el.dataset.rid === r),
  )
}
for (const name of ['mouseover', 'focusin', 'mouseout', 'focusout'])
  document.addEventListener(name, (e) => {
    const el =
      name === 'mouseover' || name === 'focusin'
        ? e.target
        : e instanceof FocusEvent || e instanceof MouseEvent
          ? e.relatedTarget
          : null
    highlight(el instanceof Element ? el.closest<HTMLElement>('[data-rid]')?.dataset.rid : undefined)
  })
export {
  replay,
  stop,
  positions,
  part,
  report,
  metrics,
  emptyBoard,
  edges,
  pickerRows,
  showPicker,
  resetPages,
  play,
  details,
}
