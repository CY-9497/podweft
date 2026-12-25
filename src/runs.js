let feed = [],
  mode = 0,
  query = '',
  statusFilter = -1,
  week = 0,
  span = 7,
  filterProject = '',
  sel = 0,
  logType = 0
const statuses = ['待开始', '进行中', '待处理', '已结束'],
  hues = ['#8090ac', 'var(--accent)', 'var(--amber)', 'var(--teal)']
const dateOf = (s) => new Date(s).getTime(),
  shortDate = (s) => (s ? dt(s).split(' ')[0] : '—')
const stageBadge = (t) =>
  chip(esc(tr(t.phase)), ['dim', '', 'warn', t.stage === 'done' ? 'ok' : 'dim'][Model.bucket(t)])
const fmt = (s) => (Number.isFinite(s) ? s.toLocaleString('zh-CN') : tr('未采集'))
const stop = () => {
  clearInterval(timer)
  timer = null
}
const recent = () => feed.slice(0, step + 1)
const elapsed = (start, end) => duration(Math.max(0, (dateOf(end) - dateOf(start)) / 1000))

const positions = new Map()
function part(rows, key, limit = 15) {
  const result = Model.slice(rows, positions.get(key) || 0, limit)
  const { start, pageCount, index } = result
  const control = (label, i, disabled) =>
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
function filters() {
  const projects = [...new Set(data.map((t) => t.project).filter(Boolean))]
  return `<div class="controls searchrow"><input id="filterProject" type="search" list="projectNames" placeholder="${tr('全部项目')}" aria-label="${tr('筛选项目')}" value="${esc(filterProject)}"><datalist id="projectNames">${projects
    .filter((n) => n.toLowerCase().includes(filterProject.toLowerCase()))
    .slice(0, 30)
    .map((p) => `<option value="${esc(p)}"></option>`)
    .join(
      '',
    )}</datalist><input id="findTask" type="search" aria-label="${tr('搜索需求')}" placeholder="${tr('搜索需求或进展')}" value="${esc(query)}">${B('重置', 'clear', 'ghost')}</div>`
}
function taskList(rows) {
  const partList = part(rows, 'requests')
  return `<div class="requests"><div class="reqline head"><span>${ui('需求与进展', 'Requests')} · ${rows.length}</span><span>${tr('项目')}</span><span>${tr('当前阶段')}</span><span>${tr('派工')}</span><span>${tr('最近更新')}</span></div>${partList.rows.map((t) => `<button class="reqline" data-a="open:${t.item}"><span><b>${esc(t.title)}</b><small>${esc(t.next || t.execution || '—')}</small></span><span>${esc(t.project || '—')}</span><span>${stageBadge(t)}</span><span>${t.attempts} ${ui('次', '')}</span><small>${dt(t.updated)}</small></button>`).join('') || empty('没有匹配的需求，请调整筛选条件。')}</div>${partList.pager}`
}
function boardView() {
  const wizard = B(ui('一键组建研发团队', 'Set up team'), 'setup', 'primary', 'tree')
  if (firstRun)
    return `<section class="box pad stack"><h2>${tr('开始使用 Podweft')}</h2>
  <p>${tr('可以先探索团队模板和内置 Skill。要管理本机资源，请先创建空台账。')}</p>
  <div class="controls">${wizard}${B('查看组织架构', 'go:2')}${B('浏览能力中心', 'go:5')}</div>
  <h3>${tr('本机调度台账')}</h3>
  <p>${language === 'en' ? 'Creates ~/.orca-rd/state.sqlite only if absent. No Bots, accounts or tasks are created. A compatible coordinator supplies live tasks.' : '将在用户目录创建 ~/.orca-rd/state.sqlite，已有文件保持不变。不会创建 Bot、导入账号或发起派工。配置资源后，实际任务由配套调度器写入。'}</p>
  <div class="controls">${B('创建空台账', 'initialize', 'primary')}</div></section>`
  if (!data.length && !loadNotice)
    return `<section class="box pad stack"><h2>${tr('台账已就绪')}</h2><p>${tr('前往资源中心配置环境和项目，按需添加账号。调度器登记首个需求后，时间线将在这里显示。')}</p><div class="controls">${wizard}${B('配置资源', 'go:6', 'primary')}${B('绑定岗位', 'go:3')}</div></section>`
  const list = Model.find(data, query, filterProject)
  const rows = list.filter((t) => statusFilter < 0 || Model.bucket(t) === statusFilter)
  return `<div class="tally">${[-1, 1, 2, 0, 3].map((s) => `<button style="--hue:${hues[s < 0 ? 1 : s]}" class="${statusFilter === s ? 'activecard' : ''}" data-a="status:${s}">${s < 0 ? I('overview') : '<span class="light"></span>'}${tr(s < 0 ? '全部需求' : statuses[s])}<strong>${s < 0 ? list.length : list.filter((t) => Model.bucket(t) === s).length}</strong></button>`).join('')}</div>
 <section class="box schedule"><div class="bar line filterbar">${tabs(['时间线', '需求列表'], mode, 'mode')}${filters()}</div>
 ${mode === 0 ? timeline(rows) : taskList(rows)}</section>`
}
function timeline(rows) {
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const days = Array.from({ length: span + 1 }, (_, i) => {
    const d = new Date(today)
    d.setDate(d.getDate() + week * 7 - ((today.getDay() + 6) % 7) + i)
    return d
  })
  const end = +days.pop(),
    from = +days[0],
    now = Date.now()
  const visible = rows.filter(
    (t) => dateOf(t.created || t.updated) < end && (t.closed ? dateOf(t.updated) : now) >= from,
  )
  const view = part(visible, 'dates', 12)
  const cls = (d) => (+d === +today ? 'today' : [0, 6].includes(d.getDay()) ? 'weekend' : '')
  return `<div class="bar period line"><div class="controls">${B('‹', 'week:-1', 'ghost')}<b>${shortDate(from)} — ${shortDate(end - 1)}</b>${B('›', 'week:1', 'ghost')}${B('本周', 'week:0', 'tiny')}</div>${tabs(['一周', '两周'], span === 7 ? 0 : 1, 'span')}</div>
 <div class="scroller"><div class="planGrid calendar${span === 14 ? ' fortnight' : ''}" style="--days:${span};--axis:${span * 79}px"><div class="lefthead">${language === 'en' ? visible.length + ' requests in view' : '本时段 · ' + visible.length + ' 项需求'}</div><div class="days">${days.map((d) => `<span class="${cls(d)}">${language === 'en' ? ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()] : '周' + '日一二三四五六'[d.getDay()]}<b>${d.getDate()}</b></span>`).join('')}</div>
 ${view.rows
   .map((t) => {
     const start = dateOf(t.created || t.updated),
       finish = t.closed ? dateOf(t.updated) : now
     const pos = (x) => Math.max(0, Math.min(100, ((x - from) * 100) / (end - from)))
     const a = pos(start),
       b = pos(finish),
       w = Math.max(0, b - a)
     const tip = esc(t.title + ' · ' + t.phase + ' · ' + dt(start) + ' — ' + (t.closed ? dt(finish) : '当前'))
     const brief = w < (100 / span) * 0.32
     const color = hues[Model.bucket(t)]
     return `<button class="taskname" data-a="open:${t.item}" title="${tip}"><span><b>${esc(t.title)}</b><small>${esc(t.project || '—')}</small></span></button>
  <div class="slot" style="--hue:${color};--begin:${a}%;--finish:${b}%">${days.map((d) => `<i class="${cls(d)}"></i>`).join('')}
  <button class="rangebar ${brief ? 'point' : ''}" data-a="open:${t.item}" title="${tip}" aria-label="${tip}"><span></span></button>
  <button class="rangeLabel ${(a + b) / 2 >= 50 ? 'before' : ''}" data-a="open:${t.item}" title="${tip}">${esc(tr(t.phase))}</button></div>`
   })
   .join(
     '',
   )}</div></div>${visible.length ? '' : empty('本时段没有匹配需求。可切换日期或查看需求列表。')}${view.pager}<div class="boardhint">${ui('圆点表示短时任务，横线表示需求跨度。悬停查看起止时间，点击查看协作记录。', 'Dots mark short requests. Hover for dates or click to review a run.')}</div>`
}
let pickQuery = '',
  pickStatus = 0
function pickerRows() {
  const matches = Model.find(data, pickQuery, '').filter(
    (t) => !pickStatus || (pickStatus === 1 ? !t.closed : t.closed),
  )
  const partList = part(matches, 'pick', 8)
  return `<div class="bar"><small>匹配 ${matches.length} 项需求</small>${tabs(['全部', '未结束', '已结束'], pickStatus, 'pickStatus')}</div>${partList.rows.map((t) => `<button class="taskLink ${t.item === selected?.item ? 'pick' : ''}" data-a="pickTicket:${t.item}"><div><b>${esc(t.title)}</b><small>${esc(t.project)} · ${dt(t.updated)}</small></div>${stageBadge(t)}</button>`).join('') || empty('没有匹配的需求')}${partList.pager}`
}
function showPicker() {
  positions.delete('pick')
  pickQuery = ''
  pickStatus = 0
  dialog(
    '切换需求',
    `<input type="search" id="pickSearch" aria-label="${tr('搜索需求')}" placeholder="${tr('输入需求、项目或进展')}"><div id="pickRows">${pickerRows()}</div>`,
  )
  $('#pickSearch').focus()
}
function graph() {
  const latest = new Map()
  for (const e of recent()) if (e.kind !== 'verdict') latest.set(e.id, e)
  const nodes = [...latest.values()],
    num = recent().filter((e) => e.sent).length
  return `<div class="fabric"><div class="loom" style="zoom:${zoom};grid-template-rows:25px repeat(${nodes.length || 1},minmax(96px,1fr))"><svg class="paths"><defs>${stroke.map((k) => `<marker id="${k}" markerWidth="7" markerHeight="7" orient="auto-start-reverse" refX="6.5" refY="3.5"><path d="M0 0L7 3.5 0 7 2 3.5Z" fill="var(--${k})"/></marker>`).join('')}</defs></svg>
 <div class="cap">${I('lead')}${ui('需求协调', 'Lead')}</div><div class="cap" style="grid-column:3">${I('bot')}${ui('执行会话', 'Sessions')} <em>${nodes.length}</em></div><div class="cap" style="grid-column:5">${I('doc')}${ui('处理进展与结果', 'Progress and outcomes')}</div>
 <button class="leadbox" data-a="owner" style="grid-row:2/-1"><div class="row bar">${face(0)}<span class="smallstate">${esc(tr(selected.phase))}</span></div><h2>${tr('研发总负责人')}</h2><p>${esc(selected.title)}</p><div class="leadnumbers"><span><b>${num}</b> ${tr('派工')}</span><span><b>${recent().filter((e) => e.kind === 'reply').length}</b> ${tr('回执')}</span></div></button>
 ${
   nodes
     .map((e, i) => {
       const s = e.sent ? 0 : e.issue ? 2 : 1,
         r = Math.max(1, names.indexOf(e.role)),
         style = 'grid-row:' + (i + 2) + ';--state:var(--' + stroke[s] + ');--c:' + themes[r]
       return `<button data-rid="${e.id}" data-state="${s}" data-a="event:${e.index}" class="member ${s === 0 ? 'working' : ''}" style="${style}">${face(r)}<div class="grow"><div class="bar"><h3>${esc(tr(e.role))}</h3><span class="turn">${e.round} ${ui('轮', 'rounds')} ${I('chev')}</span></div><p>${excerpt(e.work, 58)}</p><div class="roleline"><span class="tint">${esc(tr(e.label))}</span> · ${dt(e.ts)}</div></div></button>
 <button data-rid="${e.id}" data-a="event:${e.index}" class="artifact" style="${style}">${docIcon(s)}<div class="grow"><h3>${esc(e.task)} · ${e.sent ? tr('已派发') : esc(tr(e.label))}</h3><p>${excerpt(e.sent ? e.checkpoint || '等待该岗位的进度或终态回执' : e.note, 80)}</p></div>${I('right')}</button>`
     })
     .join('') || '<div class="empty">' + tr('尚无已绑定的岗位派工') + '</div>'
 }
 </div></div><div class="ledger">${ui('蓝色派工　绿色回执　橙色待核实', 'Blue · assigned　Green · reply　Orange · check')} <span class="grow"></span>${tr('点击岗位查看轮次和原会话')}</div>`
}
function receipts() {
  const rows = feed.filter((e) => !e.sent && e.kind !== 'alert')
  return `<div class="pad15 bar"><h2>${tr('全部交付记录')}</h2><small>${rows.length} ${ui('条 · 包含中断与验收结论', 'records including interruptions and reviews')}</small></div>${
    rows
      .reverse()
      .map(
        (e) =>
          `<button class="receiptrow" data-a="event:${e.index}"><small>${dt(e.ts)}</small><b>${esc(tr(e.role))}</b><span>${chip(esc(tr(e.label)), e.issue ? 'warn' : 'ok')}</span><span class="delivertext"><b>${esc(e.result || e.task || '')}</b><p>${esc(e.note)}</p></span>${I('right')}</button>`,
      )
      .join('') || empty('暂无交付记录')
  }`
}
function lanes() {
  const rows = recent(),
    intervals = Model.intervals(rows)
  if (!intervals.length) return empty('暂无派工')
  return `<section class="runIntervals"><div class="bar"><h3>${tr('各轮执行区间')}</h3><small>${intervals.length} ${tr('派工次数')}</small></div>
  <div class="wf axis"><span>${tr('岗位 · 轮次')}</span><div><span>${dt(rows[0].ts)}</span><span>${dt(rows.at(-1).ts)}</span></div><span>${tr('执行时长')}</span></div>
  ${intervals
    .map(({ row, end, start, width }) => {
      const timing = end ? elapsed(row.ts, end.ts) : tr('在途')
      const label = end?.issue ? end.label + ' · ' + timing : timing
      const tip =
        row.role +
        ui(' · 第 ', ' · Round ') +
        row.round +
        ui(' 轮　', ' ') +
        dt(row.ts) +
        ' — ' +
        (end ? dt(end.ts) : '在途') +
        '　' +
        label
      return `<button class="wf ${end?.issue ? 'issue' : end ? 'done' : 'pending'}" data-a="event:${row.index}" title="${esc(tip)}&#10;${excerpt(row.work)}">
      <span class="wfRole">${esc(tr(row.role))} · ${row.round}</span>
      <span class="wfTrack"><i style="--start:${start}%;--width:${width}%"></i></span>
      <span class="wfTime">${esc(label)}</span>
    </button>`
    })
    .join('')}
  <p>${tr('按当前回放范围展示。点击任意一行查看该轮派工与回执。')}</p></section>`
}
function player() {
  let max = feed.length - 1
  if (max <= 0) return ''
  return `<div class="row play">${B('', 'play', 'primary', timer ? 'pause' : 'play')}${B('', 'restart', 'ghost', 'reset')}<div class="seekrail"><div class="filament" style="--pos:${(step * 100) / max}%">${feed.map((e, i) => `<i class="notch ${e.issue ? 'issue' : ''}" style="left:${(100 * i) / max}%"></i>`).join('')}</div><input type="range" id="range" min="0" max="${max}" value="${step}" aria-label="${tr('回放进度')}"><div hidden class="timehint"></div></div><small class="mono">${dt(feed[step]?.ts)}</small><select id="speed" aria-label="${tr('回放速度')}">${[0.5, 1, 2, 4].map((s) => `<option value="${s}" ${s === speed ? 'selected' : ''}>${s}×</option>`).join('')}</select>${B('最新', 'end', 'ghost')}</div>`
}
function play() {
  if (timer) {
    stop()
    return
  }
  if (step >= feed.length - 1) step = 0
  timer = setInterval(() => {
    step++
    if (step >= feed.length - 1) stop()
    render()
  }, 1700 / speed)
}
function report() {
  if (!selected) return empty('从看板选择一项需求查看协作记录。')
  const events = selected.history.filter(
    (e) => !logType || ['attach', 'release', 'verdict'][logType - 1] === e.op,
  )
  return `<div class="board"><section class="box"><div class="bar tools line">${tabs(['协作图', '并行时序', '交付记录'], view, 'view')}<div class="controls">${view === 0 ? B('−', 'minus', 'ghost') + `<small>${Math.round(zoom * 100)}%</small>` + B('＋', 'plus', 'ghost') : ''}${B(full ? '还原' : '全景', 'ghostFull', 'ghost', 'zoom')}</div></div>
 ${[graph, lanes, receipts][view]()}${view === 2 ? '' : player()}</section></div>
 ${
   view === 2
     ? ''
     : `<section class="events box"><div class="bar tools"><h2>${tr('运行动态')}　<small>${tr('最近日志')}</small></h2><div class="controls"><select id="logType">${opt(['全部', '派工', '回执', '裁决'], logType)}</select>${B(more ? '收起' : '展开', 'more', 'ghost')}</div></div>
 ${
   events
     .slice(0, more ? 75 : 5)
     .map(
       (e) =>
         `<div class="record"><small>${dt(e.ts)}</small><b>${esc(e.name)}</b><small>${esc(tr(e.role))}</small><span>${esc(e.note || e.info)}</span></div>`,
     )
     .join('') || empty('暂无记录')
 }</section>`
 }`
}
function details(n) {
  const e = feed.find((e) => e.index === n),
    d = $('#drawer')
  sel = n
  const p = selected.roles.find((r) => r.chat && r.chat === (e ? e.chat : selected.coordinator))
  const rows = e ? (view === 2 ? feed : recent()).filter((x) => x.id === e.id) : []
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
  if (!selected) return empty('请先选择需求')
  const s = selected,
    roles = s.roles || [],
    indexed = roles.filter((r) => r.activity),
    used = roles.filter((r) => r.usage)
  const sum = (arr, k, field) => arr.reduce((n, r) => n + (r[field]?.[k] || 0), 0)
  const tools = sum(indexed, 'tools', 'activity'),
    turns = sum(indexed, 'turns', 'activity')
  const longest = roles.filter((r) => r.seconds > 0).sort((a, b) => b.seconds - a.seconds)[0]
  const busiest = indexed
    .filter((r) => r.activity.tools)
    .sort((a, b) => b.activity.tools - a.activity.tools)[0]
  const retry = roles.filter((r) => r.attempts > 1).sort((a, b) => b.attempts - a.attempts)[0]
  const count = s.known || 0,
    partial = s.partial || used.length < count || s.unlinked
  const tips = []
  const totals = (rows, k) =>
    rows.length && rows.every((r) => Number.isFinite(r.usage[k])) ? sum(rows, k, 'usage') : null
  const byRole = new Map()
  for (const r of roles) {
    if (!byRole.has(r.role)) byRole.set(r.role, [])
    byRole.get(r.role).push(r)
  }
  const groups = [...byRole]
    .map(([role, rows]) => {
      const measured = rows.filter((r) => r.usage)
      return {
        role,
        rows,
        measured,
        total: totals(measured, 'total'),
        failed: sum(rows, 'failed', 'activity'),
        repeat: sum(rows, 'repeat', 'activity'),
        tools: sum(rows, 'tools', 'activity'),
      }
    })
    .sort((a, b) => b.total - a.total)
  const pct = (a, b) => (Number.isFinite(a) && b ? ((a * 100) / b).toFixed(1) + '%' : '—')
  const inputs = totals(used, 'inputs'),
    cached = totals(used, 'cached')
  const snapshots = used.filter((r) => r.usage.snapshot).length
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
    ['需求跨度', duration(s.elapsed), '含等待时间'],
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
     ? `<div class="usageSplit">${[
         ['输入', inputs],
         [ui('其中缓存 · ', 'Cached · ') + pct(cached, inputs), cached],
         ['输出', totals(used, 'outputs')],
         ['其中推理', totals(used, 'reasoning')],
       ]
         .map(([label, n]) => `<div class="insight"><small>${tr(label)}</small><b>${fmt(n)}</b></div>`)
         .join('')}</div>
 ${groups
   .map(
     (
       g,
     ) => `<div class="metricsRow"><div class="bar"><b>${esc(tr(g.role))}</b><span>${fmt(g.total)} · ${pct(g.total, s.tokens)}</span></div>
 ${g.total ? progress((100 * g.total) / s.tokens) : ''}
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
  const c = $('.loom')
  if (!c || innerWidth <= 855) return
  const svg = c.querySelector('.paths'),
    lead = c.querySelector('.leadbox'),
    rect = (b) => [b.offsetLeft, b.offsetTop + b.offsetHeight / 2, b.offsetWidth, b.offsetHeight],
    nodes = [...c.querySelectorAll('.member')],
    n = nodes.length
  if (!lead) return
  let [x, y, w, h] = rect(lead)
  svg.querySelectorAll('.route,.bead').forEach((e) => e.remove())
  for (let [i, b] of nodes.entries()) {
    const r = +b.dataset.rid,
      [u, v, l] = rect(b),
      [X, Y] = rect(c.querySelector('.artifact[data-rid="' + r + '"]')),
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
function highlight(r) {
  const c = $('.loom')
  if (!c || innerWidth <= 570) return
  c.classList.toggle('filtered', !!r)
  c.querySelectorAll('[data-rid]').forEach((el) => el.classList.toggle('lit', el.dataset.rid === r))
}
for (const name of ['mouseover', 'focusin', 'mouseout', 'focusout'])
  document.addEventListener(name, (e) => {
    const el = name === 'mouseover' || name === 'focusin' ? e.target : e.relatedTarget
    highlight(el?.closest?.('[data-rid]')?.dataset.rid)
  })
