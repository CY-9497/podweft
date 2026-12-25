let firstRun = false
let activeRequest = 0,
  saveQueue = Promise.resolve(),
  stale = false,
  loadNotice = '',
  saving = 0,
  pendingRefresh = false
async function persist() {
  if (!version && !rosterReady)
    try {
      await getBots()
    } catch {
      stale = true
      render()
      return
    }
  const settings = structuredClone({ teams, templates })
  saving++
  saveQueue = saveQueue
    .then(async () => {
      if (stale) return
      const result = await ask('save', { version, settings })
      if (result.conflict) throw Error('conflict')
      version = result.version
      toast('已保存到插件的团队配置')
    })
    .catch(() => {
      stale = true
      render()
    })
    .finally(() => saving--)
  return saveQueue
}
function selectedPicker() {
  return B('切换需求', 'pickTicketMenu', 'tiny', 'chev')
}
function render() {
  document.documentElement.lang = language === 'en' ? 'en' : 'zh-CN'
  document.body.classList.toggle('isrun', page === 1)
  document.body.classList.toggle('enlarge', page === 1 && full)
  const title = [1, 7].includes(page) && selected ? selected.title : tr(nav[page])
  const subtitle = [
    '本机协调台账 · 各团队共用当前事项记录',
    selected ? `${selected.project} · ${tr(selected.phase)} · ${dt(selected.updated)}` : '暂无选择',
    '分组不转发任务 · 绑定只保存在插件',
    '保存团队的目标岗位与现有 Bot 绑定',
    '编辑团队流程模板 · 不触发实际派工',
    '团队配置、本机挂载和内置 Skill 版本',
    '本机项目、账号池与资源占用',
    selected ? selected.project + ' · ' + tr('效能分析') : '按真实派工与本机可归属用量统计',
    '跨项目查看任务状态与执行时间',
  ][page]
  $('#app').innerHTML =
    `<aside>${brand}${B(esc(tr(teams[team])) + ' ' + I('chev'), 'teams', 'team')}${[8, 1, 2, 3, 4, 5, 6, 7].map((i) => ([8, 2, 6].includes(i) ? `<label>${tr(i === 8 ? '工作空间' : i === 2 ? '团队设计' : '管理')}</label>` : '') + `<button title="${tr(nav[i])}" aria-label="${tr(nav[i])}" data-a="go:${i}" class="${page === i ? 'current' : ''}">${I(ico[i])}<span>${tr(nav[i])}</span></button>`).join('')}<div class="grow"></div><div class="foot"><i class="light"></i>　本机 · Podweft 0.1</div></aside>
 <main><header class="bar line"><div class="row">${B(esc(tr(teams[team])) + I('chev'), 'teams', 'ghost')}<span class="pathtext"> / ${tr(nav[page])}</span></div><div class="controls">${B(language === 'zh' ? 'EN' : '中文', 'language', 'ghost')}${B('刷新', 'refresh', 'ghost', 'reset')}${B('', 'theme', 'ghost', 'moon')}</div></header>
 <article>${stale ? `<div class="rule">配置保存失败或其他窗口已更新，当前更改未保存。${B('重新读取', 'reloadConfig', 'tiny')}</div>` : ''}${loadNotice ? `<div class="rule">${esc(tr(loadNotice))}</div>` : ''}
 <div class="bar intro"><div><h1>${esc(title)}</h1><p>${esc(tr(subtitle))}</p></div><div class="controls">${page === 1 || page === 7 ? selectedPicker() : page === 5 ? chip(allSkills.length + ui(' 个内置 Skill', ' bundled Skills'), 'ok') : ''}</div></div>
 ${loading ? '<div class="box pad" role="status">正在加载「' + tr(nav[page]) + '」…</div>' : [null, report, Org.screen, Org.screen, wf, matrix, resourceView, metrics, boardView][page]()}</article></main>`
  if (page === 1) edges()
  if (page === 6) {
    const tab = $('.resbox .tabs .sel')
    if (tab) tab.parentNode.scrollLeft = Math.max(0, tab.offsetLeft - tab.parentNode.offsetLeft - 10)
  }
  if (page === 5 && capTab === 2) $('.skillmenu .pick')?.scrollIntoView({ block: 'nearest' })
  if (page === 2 || page === 3) Org.paint()
  document.querySelectorAll('button:not([title])').forEach((b) => {
    b.title =
      b.textContent.trim() ||
      { play: timer ? '暂停' : '播放', restart: '从头开始', theme: '切换主题' }[b.dataset.a] ||
      '查看'
  })
}
function handleError() {
  if (loading) {
    loading = false
    loadNotice = '读取未完成，请点击刷新'
    render()
  }
  toast('操作未完成，请检查本机配置、文件和权限后再试。')
}
let loading = false,
  botsPromise,
  rosterReady = false,
  sharedMounts = null
function loadMountNames() {
  return ask('shared')
    .then((rows) => {
      sharedMounts = rows
      const tag = $('.affected')
      if (page === 5 && capTab === 2 && tag) tag.textContent = tr('已挂载') + ' ' + tr(affectedBots())
    })
    .catch(() => {
      sharedMounts = null
    })
}
function defaultOwners() {
  const owners = names.map((n) => botList.find((b) => b.name === n)?.id || null)
  const advisors = botList
    .filter((b) => b.name.endsWith('项目技术负责人'))
    .sort((a, b) => a.name.localeCompare(b.name))
  for (let i = 0; i < 2; i++) owners[i + 8] = advisors[i]?.id || null
  return owners
}
function getBots(force = false) {
  if (!force && rosterReady) return Promise.resolve()
  if (force && botsPromise) return botsPromise.then(() => getBots(true))
  if (!botsPromise)
    botsPromise = (
      force ? ask('bots', { refresh: true }) : ask('directory').catch(() => ask('bots', { refresh: true }))
    )
      .then((bots) => {
        const initial = !rosterReady
        botList = bots
        rosterReady = true
        sharedMounts = bots
        if (initial && !version && !saving) {
          const defaults = defaultOwners()
          for (const t of templates) for (const r of t.roles) r.bot = defaults[Number(r.id.slice(1))] || ''
        }
      })
      .finally(() => (botsPromise = null))
  return botsPromise
}
const upgradeTeam = (t) => Model.upgrade(t, names, kind, groups)
let mountStatus = '正在读取本机目录',
  mountCheck,
  catalogPending
function getCatalog(force = false) {
  if (!force && allSkills.length) return Promise.resolve()
  if (!catalogPending)
    catalogPending = ask('catalog')
      .then((rows) => {
        allSkills = rows
      })
      .finally(() => (catalogPending = null))
  return catalogPending
}
function checkRoster(force = false) {
  if (mountCheck) return mountCheck
  mountStatus = '本机目录已加载 · 后台核对 Orca 状态'
  const hint = $('#syncHint')
  if (hint) hint.textContent = mountStatus
  mountCheck = ask('bots', { refresh: force })
    .then((rows) => {
      botList = rows
      sharedMounts = rows
      rosterReady = true
      mountStatus = 'Orca 状态已核对'
      return true
    })
    .catch(() => {
      mountStatus = '核对失败，保留本机目录数据'
      return false
    })
    .finally(() => {
      mountCheck = null
      if (page === 5 && capTab === 1 && !modal.open && !loading) {
        const box = $('.capGrid'),
          scroll = box?.scrollLeft,
          top = box?.scrollTop
        const search = document.activeElement?.id === 'capQuery' ? document.activeElement : null
        const caret = search?.selectionStart
        render()
        if (search) {
          $('#capQuery').focus({ preventScroll: true })
          $('#capQuery').setSelectionRange(caret, caret)
        }
        if ($('.capGrid')) {
          $('.capGrid').scrollLeft = scroll || 0
          $('.capGrid').scrollTop = top || 0
        }
      }
    })
  return mountCheck
}
async function openTicket(id, force = false, seq = ++activeRequest) {
  const prior = selected?.item === id
  if (!prior) {
    selected = null
    feed = []
    if (!loading) {
      loading = true
      render()
    }
  }
  try {
    const c = await ask(page === 7 ? 'detail' : 'run', { item: id, force }).catch(() => null)
    if (seq !== activeRequest) return
    if (!c || c.item !== id) {
      selected = null
      feed = []
      loadNotice = '暂时无法读取当前事项，请刷新或重新选择'
      return
    }
    selected = { ...c, metricsReady: page === 7 }
    feed = Model.timeline(c)
    step = Math.max(0, feed.length - 1)
    if (!prior) {
      more = false
      logType = 0
    }
  } finally {
    if (seq === activeRequest) loading = false
  }
}
async function refresh(force = true) {
  const target = page,
    seq = ++activeRequest
  loadNotice = ''
  const current = () => seq === activeRequest && page === target
  if ([1, 7, 8].includes(target)) {
    if (force || !data.length || target === 8) {
      const list = await ask('list', { force }).catch(() => null)
      if (!current()) return
      if (list) data = list.cards
      if (list) firstRun = Boolean(list.missing)
      if (!list) loadNotice = '本机台账不可用，请检查 Python 和调度目录。'
    }
    if ([1, 7].includes(target)) {
      const id =
        selected?.item ||
        data.find((t) => t.active)?.item ||
        data.find((t) => t.attempts)?.item ||
        data[0]?.item
      if (id) {
        await openTicket(id, force, seq)
        if (!current()) return
      }
    }
  } else if (target === 6) {
    const result = await ask('resources').catch(() => null)
    if (!current()) return
    resourceData = result
  } else if (target === 5) {
    const tasks = [getCatalog(force)]
    if (capTab === 1) tasks.push(getBots(false))
    if (capTab === 2) loadMountNames()
    await Promise.all(tasks)
    if (current() && capTab === 1) checkRoster(force)
    if (!current()) return
    loading = false
    if (capTab === 2 && allSkills.length && !dirtySkill() && (force || !skillDetail))
      return loadSkill(
        Math.max(
          0,
          allSkills.findIndex((s) => s.id === skillDetail?.id),
        ),
      )
  } else if ([2, 3].includes(target)) {
    await Promise.all([getBots(force), getCatalog(force)])
    if (!current()) return
  }
  loading = false
  render()
}
function guard(action) {
  if (Org.dirty() && ['team', 'teams', 'go', 'refresh'].includes(action)) {
    toast('请先保存或取消当前编辑')
    return true
  }
  if (
    dirtySkill() &&
    ['capTab', 'skill', 'team', 'teams', 'go', 'refresh', 'useLocal', 'reloadConfig'].includes(action)
  ) {
    toast('当前 Skill 还有修改。请先保存或放弃本次编辑。')
    return true
  }
  if (draft && ['team', 'teams', 'go'].includes(action)) {
    toast('请先保存或取消流程编辑')
    return true
  }
  return false
}
async function click(e) {
  const b = e.target.closest('[data-a]')
  if (!b) return
  const [a, raw, arg] = b.dataset.a.split(':'),
    n = Number(raw)
  if (guard(a === 'language' ? 'refresh' : a)) return
  if (['setup', 'starterOffer', 'starterSkills', 'starterSave'].includes(a)) {
    if (!guard('teams')) return setupAction(a)
    return
  }
  if (a === 'language') {
    if (draft || formBusy || modal.open) return
    language = (await ask('language', { language: language === 'zh' ? 'en' : 'zh' })).language
    render()
    return
  }
  if (a === 'close') return formBusy ? undefined : modal.close()
  if (a === 'dismiss') return $('#drawer').close()
  if (a === 'theme') {
    document.body.classList.toggle('dark')
    return
  }
  if (page === 6 && resourceAction(a, n) !== false) return
  if (a !== 'play') stop()
  if (
    page === 4 &&
    [
      'flow',
      'newFlow',
      'cloneFlow',
      'editFlow',
      'dropFlow',
      'confirmDrop',
      'choose',
      'cancelFlow',
      'saveFlow',
      'addStep',
      'peerStep',
      'rmStep',
      'upStep',
      'downStep',
    ].includes(a)
  )
    return flowAction(a, n, +arg)
  switch (a) {
    case 'reloadConfig':
      return boot()
    case 'initialize':
      if (!firstRun) return
      b.disabled = true
      try {
        await ask('initialize')
        return await refresh()
      } catch {
        loadNotice = '初始化失败，请检查本机目录写入权限和 Python 环境。'
        render()
        return
      }
    case 'refresh':
      if ([2, 3, 5].includes(page) && !saving && !stale) {
        const current = await ask('settings')
        if (current.version !== version && current.settings) {
          teams.splice(0, teams.length, ...current.settings.teams)
          templates.splice(0, templates.length, ...current.settings.templates.map(upgradeTeam))
          version = current.version
          team = Math.min(team, teams.length - 1)
          cfg = templates[team]
        }
      }
      return refresh()
    case 'go':
      ++readSeq
      full = false
      if (page !== n) Org.sync()
      page = n
      window.scrollTo(0, 0)
      activeRequest++
      loadNotice = ''
      loading =
        (n === 7 && !selected?.metricsReady) ||
        ([1, 7].includes(n) && !selected) ||
        (n === 6 && !resourceData) ||
        ([2, 3].includes(n) && (!rosterReady || !allSkills.length))
      if (loading || [1, 5, 6, 7, 8].includes(n)) {
        render()
        return refresh(false)
      }
      break
    case 'open':
      page = 1
      view = 0
      window.scrollTo(0, 0)
      await openTicket(n)
      break
    case 'turn':
      positions.set(arg, n)
      if (arg === 'pick') {
        $('#pickRows').innerHTML = pickerRows()
        return
      }
      break
    case 'pickTicketMenu':
      return showPicker()
    case 'pickStatus':
      pickStatus = n
      positions.delete('pick')
      $('#pickRows').innerHTML = pickerRows()
      return
    case 'pickTicket':
      modal.close()
      return openTicket(n).then(render)
    case 'mode':
      mode = n
      break
    case 'status':
      statusFilter = statusFilter === n ? -1 : n
      if (n === -1) mode = 1
      resetPages()
      break
    case 'week':
      positions.delete('dates')
      week = n ? week + n : 0
      break
    case 'span':
      positions.delete('dates')
      span = n ? 14 : 7
      break
    case 'clear':
      resetPages()
      statusFilter = -1
      query = filterProject = ''
      week = 0
      break
    case 'teams':
      return dialog(
        '团队配置',
        B(ui('一键组建研发团队', 'Set up team'), 'setup', 'primary', 'tree') +
          teams
            .map((name, i) =>
              B(
                esc(tr(name)) + (team === i ? ui(' · 当前', ' · current') : ''),
                'team:' + i,
                team === i ? 'pick' : '',
                'tree',
              ),
            )
            .join('') +
          `<form class="stack" id="duplicate"><input required maxlength="38" name="name" placeholder="${tr('新团队名称')}"><button>${tr('复制当前团队')}</button></form><p>${tr('团队之间独立保存目标配置。原生 Bot 和本机调度规则保持原状。')}</p>`,
      )
    case 'team':
      await ask('chooseTeam', { index: n })
      team = n
      cfg = templates[n]
      modal.close()
      showFlow(0)
      break
    case 'view':
      view = n
      break
    case 'play':
      play()
      break
    case 'end':
      step = Math.max(0, feed.length - 1)
      break
    case 'restart':
      step = 0
      break
    case 'minus':
      zoom = Math.max(0.8, zoom - 0.1)
      break
    case 'plus':
      zoom = Math.min(1.5, zoom + 0.1)
      break
    case 'more':
      more = !more
      break
    case 'ghostFull':
      full = !full
      window.scrollTo(0, 0)
      break
    case 'owner':
      return details(-1)
    case 'event':
      return details(n)
    case 'locate':
      $('#drawer').close()
      view = 0
      step = feed.findIndex((e) => e.index === n)
      break
    case 'chat': {
      const chat = sel < 0 ? selected.coordinator : feed.find((e) => e.index === sel)?.chat
      const res = await ask('chat', { item: selected.item, chat })
      if (!res.opened) {
        $('#drawer').close()
        toast('原会话不可用或已关闭')
      }
      return
    }
    case 'rtab':
      if (n === 2) {
        resetAccounts()
        accountSearch = accountFilter = poolFilter = ''
      }
      resourceTab = n
      break
    case 'capTab':
      ++readSeq
      capTab = n
      render()
      return refresh(false)
    case 'skill':
      if (capTab !== 2) loadMountNames()
      return loadSkill(n)
    case 'reviewMount':
      await saveQueue
      if (!version) await persist()
      if (!stale) {
        const target = cfg
        const [, verified] = await Promise.all([getCatalog(true), checkRoster(true)])
        if (page !== 5 || capTab !== 1 || cfg !== target) return
        if (!verified) return toast('核对失败，请稍后重试')
        showMounts()
      }
      return
    case 'mount':
      return confirmMount(n, +arg)
    case 'link':
      return linkSkill(n, +arg)
    case 'resetMatrix':
      return dialog(
        '恢复默认能力',
        `<p>${language === 'en' ? 'Reset default role assignments for this team? Custom roles, Skill files and Bot folders stay unchanged.' : `仅重置「${esc(tr(teams[team]))}」的内置岗位勾选，保留自定义岗位、Skill 正文、Bot 目录或其他团队。`}</p><div class="endrow">${B('取消', 'close')}${B('确认恢复', 'resetMatrixYes', 'primary')}</div>`,
      )
    case 'resetMatrixYes':
      Model.reset(cfg, grants)
      modal.close()
      persist()
      break
    case 'compare':
      return compareSkill()
    case 'useLocal':
      skillDraft = skillDetail.local
      break
    case 'discard':
      skillDraft = skillDetail.text
      break
    case 'saveSkill':
      return editSkill('save')
    case 'resetSkill':
      return dialog(
        '恢复单个 Skill',
        `<p>${language === 'en' ? 'Reset this plugin Skill and discard unsaved edits? Local files remain unchanged.' : `仅还原插件内的 ${esc(skillDetail.id)}，将丢弃该项自定义内容及未保存编辑。本机共享文件和其他 Skill 不变。`}</p><div class="endrow">${B('取消', 'close')}${B('确认恢复', 'restore', 'primary')}</div>`,
      )
    case 'restore':
      modal.close()
      return editSkill('reset')
    case 'applySkill':
      if (dirtySkill()) return toast('请先保存或放弃编辑')
      await loadMountNames()
      if (!sharedMounts) return toast('未能读取共享目录，请刷新后重试')
      return dialog(
        '应用到本机共享目录',
        `<p>${language === 'en' ? `Write ~/.agents/skills/${esc(skillDetail.id)}/SKILL.md? First installation copies supporting files. Existing scripts are preserved. Linked Bots · ${esc(tr(affectedBots()))}` : `将写入 ~/.agents/skills/${esc(skillDetail.id)}/SKILL.md。${skillDetail.local === null ? '首次安装还会复制配套文件。' : '原文件内容会替换，配套脚本保持原状。'}</p><p>当前已识别的共享岗位为 ${esc(affectedBots())}。后续派工需核对指南版本。`}</p><div class="endrow">${B('取消', 'close')}${B('确认写入共享目录', 'writeLocal', 'primary')}</div>`,
      )
    case 'writeLocal':
      modal.close()
      return editSkill('apply')
  }
  render()
}
document.addEventListener('click', (e) => click(e).catch(handleError))
document.addEventListener('submit', (e) => {
  e.preventDefault()
  if (e.target.id === 'newFlow') return openFlow()
  if (e.target.id === 'duplicate') {
    const name = e.target.elements.name.value.trim()
    if (!name || teams.includes(name)) return
    teams.push(name)
    cfg = structuredClone(cfg)
    delete cfg.starter
    templates.push(cfg)
    team = teams.length - 1
    modal.close()
    showFlow(0)
    const copyIndex = team
    persist()
      .then(() => {
        if (!stale && team === copyIndex) return ask('chooseTeam', { index: copyIndex })
      })
      .catch(handleError)
    render()
  }
})
document.addEventListener('compositionend', (e) => {
  if (['accountSearch', 'filterProject', 'findTask'].includes(e.target.id))
    e.target.dispatchEvent(new Event('input', { bubbles: true }))
})
document.addEventListener('input', (e) => {
  const el = e.target
  if (el.id === 'capQuery') {
    capabilityQuery = el.value
    document
      .querySelectorAll('.capGrid tbody tr')
      .forEach((tr, i) => (tr.hidden = !matchesCapability(allSkills[i])))
    return
  }
  if (el.id === 'skillText') skillDraft = el.value
  if (el.id === 'pickSearch') {
    pickQuery = el.value
    positions.delete('pick')
    $('#pickRows').innerHTML = pickerRows()
  }
  if (['findTask', 'filterProject'].includes(el.id) && !e.isComposing) {
    if (el.id === 'findTask') query = el.value
    else filterProject = el.value
    resetPages()
    const k = el.selectionStart,
      id = '#' + el.id
    render()
    $(id).focus()
    $(id).setSelectionRange(k, k)
  }
  if (page === 4 && draft) {
    draftUpdate()
    if (el.id === 'nodeName') $('.stage.activecard b').textContent = el.value || '未命名'
  }
  if (el.id === 'range') {
    stop()
    $('.filament').style.setProperty('--pos', (100 * el.value) / (feed.length - 1) + '%')
    $('.play .mono').textContent = dt(feed[+el.value].ts)
  }
})
document.addEventListener('change', (e) => {
  const el = e.target
  if (el.id === 'range') {
    stop()
    step = +el.value
  } else if (el.id === 'speed') {
    const running = timer
    stop()
    speed = +el.value
    if (running) play()
  } else if (el.id === 'logType') logType = +el.value
  else if (el.id === 'nodeKind' || el.id === 'nodeOwner') return flowAction('nodeChange')
  else if (el.dataset.k) {
    const row = cfg.roles[+el.dataset.r].skills,
      key = allSkills[+el.dataset.k].id
    cfg.roles[+el.dataset.r].skills = el.checked ? [...row, key] : row.filter((v) => v !== key)
    persist()
  } else return
  render()
})
window.addEventListener('resize', edges)
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && full && !document.querySelector('dialog[open]')) {
    full = false
    render()
  }
})
async function boot() {
  stale = false
  const [state, pref] = await Promise.all([ask('settings'), ask('language').catch(() => null)])
  language = pref?.language === 'en' ? 'en' : 'zh'
  if (!state.version) rosterReady = false
  version = state.version
  Org.sync()
  const first = seed()
  first.defs = defaults(first)
  teams.splice(0, teams.length, ...(state.settings?.teams || ['研发团队']))
  templates.splice(0, templates.length, ...(state.settings?.templates || [first]).map(upgradeTeam))
  team = state.selected >= 0 && state.selected < templates.length ? state.selected : 0
  cfg = templates[team]
  showFlow(0)
  loading = true
  render()
  getCatalog().catch(() => {})
  await refresh(false)
}
async function showTaskBoard() {
  if (!cfg) return
  if (Org.dirty()) return toast('请先保存或取消当前编辑')
  if (draft || formBusy || document.querySelector('dialog[open] form') || (page === 5 && dirtySkill())) {
    toast('请保存或取消编辑后再打开看板')
    return
  }
  stop()
  ++readSeq
  for (const d of document.querySelectorAll('dialog[open]')) d.close()
  Org.sync()
  page = 8
  mode = 0
  full = false
  week = 0
  span = 7
  statusFilter = -1
  query = filterProject = ''
  positions.delete('dates')
  positions.delete('requests')
  loadNotice = ''
  loading = !data.length
  window.scrollTo(0, 0)
  render()
  await refresh(false)
}
async function init() {
  $('#app').textContent = '正在核对团队配置…'
  document.body.classList.toggle('dark', document.documentElement.classList.contains('dark'))
  orca.on('theme', (t) => document.body.classList.toggle('dark', t.colorScheme === 'dark'))
  orca.plugin.on('pw.showTeam', ({ section }) => {
    if (
      !cfg ||
      !['organization', 'roles', 'skills', 'metrics'].includes(section) ||
      Org.dirty() ||
      dirtySkill() ||
      draft ||
      modal.open ||
      formBusy
    )
      return
    const target = { organization: 2, roles: 3, skills: 5, metrics: 7 }[section]
    document.querySelector('[data-a="go:' + target + '"]')?.click()
  })
  orca.plugin.on('pw.showBoard', () => showTaskBoard().catch(handleError))
  orca.plugin.on('pw.resourcesChanged', () => {
    if (page === 6 && !formBusy && !document.querySelector('dialog[open]')) refresh(false).catch(handleError)
  })
  orca.plugin.on('pw.changed', () => {
    if (
      !cfg ||
      loading ||
      timer ||
      pendingRefresh ||
      ![1, 6, 7, 8].includes(page) ||
      document.querySelector('dialog[open]') ||
      document.activeElement?.tagName === 'INPUT'
    )
      return
    if (page === 1 && step < feed.length - 1) return
    if (page === 6) {
      if (formBusy) return
      pendingRefresh = true
      refresh(false)
        .catch(handleError)
        .finally(() => (pendingRefresh = false))
      return
    }
    pendingRefresh = true
    ask('list')
      .then(async (result) => {
        if (loading || timer || (page === 1 && step < feed.length - 1)) return
        data = result.cards
        if ((page === 1 || page === 7) && selected) await openTicket(selected.item)
        if ([1, 7, 8].includes(page)) render()
      })
      .catch(handleError)
      .finally(() => (pendingRefresh = false))
  })
  await boot()
}
init().catch(async (err) => {
  console.error('startup', err.name, err.code || '', err instanceof ReferenceError ? err.message : '')
  $('#app').innerHTML = '<p class="pad">Podweft 加载失败，请检查 Orca 插件权限和本机依赖。</p>'
})
