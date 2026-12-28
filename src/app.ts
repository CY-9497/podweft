import { state } from './ui/state'
import {
  teams,
  templates,
  ask,
  toast,
  nav,
  dt,
  I,
  $,
  ico,
  brand,
  names,
  kind,
  groups,
  modal,
  dialog,
  B,
  esc,
  grants,
  seed,
} from './shared'
import {
  replay,
  stop,
  positions,
  report,
  metrics,
  emptyBoard,
  edges,
  pickerRows,
  showPicker,
  resetPages,
  play,
  details,
} from './runs'
import { Org } from './organization'
import {
  wf,
  affectedBots,
  dirtySkill,
  loadSkill,
  flowAction,
  showFlow,
  showMounts,
  confirmMount,
  linkSkill,
  compareSkill,
  editSkill,
  openFlow,
  draftUpdate,
  defaults,
} from './team'
import { resourceView, resourceAction, resetAccounts } from './resources'
import { setupAction, ui } from './setup'
import { Model } from './model'
import { tr, language, setLanguage } from './ui/i18n'
import { matchesCapability } from './ui/skills'
import { paint } from './ui/shell'
let activeRequest = 0,
  pendingRefresh = false
async function persist() {
  if (!state.version && !rosterReady)
    try {
      await getBots()
    } catch {
      state.stale = true
      render()
      return
    }
  const settings = structuredClone({ teams, templates })
  state.saving++
  state.saveQueue = state.saveQueue
    .then(async () => {
      if (state.stale) return
      const result = await ask('save', { version: state.version, settings })
      if (result.conflict) throw Error('conflict')
      state.version = result.version
      toast('已保存到插件的团队配置')
    })
    .catch(() => {
      state.stale = true
      render()
    })
    .finally(() => state.saving--)
  return state.saveQueue
}
function render() {
  document.documentElement.lang = language === 'en' ? 'en' : 'zh-CN'
  document.body.classList.toggle('isrun', state.page === 1)
  document.body.classList.toggle('enlarge', state.page === 1 && state.full)
  const title = [1, 7].includes(state.page) && state.selected ? state.selected.title : tr(nav[state.page])
  const subtitle = [
    '本机协调台账 · 各团队共用当前事项记录',
    state.selected
      ? `${state.selected.project} · ${tr(state.selected.phase)} · ${dt(state.selected.updated)}`
      : '暂无选择',
    '分组不转发任务 · 绑定只保存在插件',
    '保存团队的目标岗位与现有 Bot 绑定',
    '编辑团队流程模板 · 不触发实际派工',
    '团队配置、本机挂载和内置 Skill 版本',
    '本机项目、账号池与资源占用',
    state.selected ? state.selected.project + ' · ' + tr('效能分析') : '按真实派工与本机可归属用量统计',
    '跨项目查看任务状态与执行时间',
  ][state.page]

  const board =
    state.page === 8 && !loading && !state.firstRun && (state.data.length || state.loadNotice)
      ? {
          cards: state.data,
          mode: state.mode,
          query: state.query,
          project: state.filterProject,
          filter: state.statusFilter,
          week: state.week,
          span: state.span,
          language,
          pageIndex: positions.get(state.mode === 0 ? 'dates' : 'requests') || 0,
          date: dt,
          overviewIcon: I('overview'),
        }
      : undefined
  const run = state.page === 1 && !loading ? replay() : undefined
  const skillsPage =
    state.page === 5 && !loading
      ? {
          roles: state.cfg.roles,
          language,
          capTab: state.capTab,
          capabilityQuery: state.capabilityQuery,
          skillDetail: state.skillDetail,
          skillDraft: state.skillDraft,
          allSkills: state.allSkills,
          mountStatus: state.mountStatus,
          botList: state.botList,
          affected: state.skillDetail ? affectedBots() : '',
          reset: I('reset'),
        }
      : undefined
  const body =
    loading || board || run || skillsPage
      ? undefined
      : [null, report, Org.screen, Org.screen, wf, null, resourceView, metrics, emptyBoard][state.page]()
  paint($('#app'), {
    page: state.page,
    language,
    nav,
    icons: ico,
    team: teams[state.team],
    title,
    subtitle,
    stale: state.stale,
    notice: state.loadNotice,
    brand,
    symbol: I,
    loading,
    skills: state.allSkills.length,
    board,
    body,
    run,
    skillsPage,
  })
  if (state.page === 1) edges()
  if (state.page === 6) {
    const tab = $('.resbox .tabs .sel')
    if (tab) tab.parentNode.scrollLeft = Math.max(0, tab.offsetLeft - tab.parentNode.offsetLeft - 10)
  }
  if (state.page === 5 && state.capTab === 2) $('.skillmenu .pick')?.scrollIntoView({ block: 'nearest' })
  if (state.page === 2 || state.page === 3) Org.paint()
  document.querySelectorAll<HTMLButtonElement>('button:not([title])').forEach((b) => {
    b.title =
      b.textContent.trim() ||
      { play: state.timer ? '暂停' : '播放', restart: '从头开始' }[b.dataset.a] ||
      '查看'
  })
}
function handleError() {
  if (loading) {
    loading = false
    state.loadNotice = '读取未完成，请点击刷新'
    render()
  }
  toast('操作未完成，请检查本机配置、文件和权限后再试。')
}
let loading = false,
  botsPromise,
  rosterReady = false
function loadMountNames() {
  return ask('shared')
    .then((rows) => {
      state.sharedMounts = rows
      const tag = $('.affected')
      if (state.page === 5 && state.capTab === 2 && tag)
        tag.textContent = tr('已挂载') + ' ' + tr(affectedBots())
    })
    .catch(() => {
      state.sharedMounts = null
    })
}
function defaultOwners() {
  const owners = names.map((n) => {
    const matches = state.botList.filter((b) => b.name === n && !b.paused)
    return matches.length === 1 ? matches[0].id : null
  })
  return owners
}
function getBots(force = false) {
  if (!force && rosterReady) return Promise.resolve()
  if (force && botsPromise) return botsPromise.then(() => getBots(true))
  if (!botsPromise)
    botsPromise = (
      force || !state.version
        ? ask('bots', { refresh: force })
        : ask('directory').catch(() => ask('bots', { refresh: true }))
    )
      .then((bots) => {
        const initial = !rosterReady
        state.botList = bots
        rosterReady = true
        state.sharedMounts = bots
        if (initial && !state.version && !state.saving) {
          const defaults = defaultOwners()
          for (const t of templates) for (const r of t.roles) r.bot = defaults[Number(r.id.slice(1))] || ''
        }
      })
      .finally(() => (botsPromise = null))
  return botsPromise
}
const upgradeTeam = (t): NonNullable<typeof state.cfg> => {
  // Preserve previously saved advisor rows, but do not seed them in new teams.
  if (t.schema !== 2 && t.owners?.length > names.length) {
    return Model.upgrade(
      t,
      [...names, '平台一技术顾问', '平台二技术顾问'],
      [...kind, 'design', 'design'],
      [...groups, '项目顾问'],
    )
  }
  return Model.upgrade(t, names, kind, groups)
}
let mountCheck, catalogPending
function getCatalog(force = false) {
  if (!force && state.allSkills.length) return Promise.resolve()
  if (!catalogPending)
    catalogPending = ask('catalog')
      .then((rows) => {
        state.allSkills = rows
      })
      .finally(() => (catalogPending = null))
  return catalogPending
}
function checkRoster(force = false) {
  if (mountCheck) return mountCheck
  state.mountStatus = '本机目录已加载 · 后台核对 Orca 状态'
  const hint = $('#syncHint')
  if (hint) hint.textContent = state.mountStatus
  mountCheck = ask('bots', { refresh: force })
    .then((rows) => {
      state.botList = rows
      state.sharedMounts = rows
      rosterReady = true
      state.mountStatus = 'Orca 状态已核对'
      return true
    })
    .catch(() => {
      state.mountStatus = '核对失败，保留本机目录数据'
      return false
    })
    .finally(() => {
      mountCheck = null
      if (state.page === 5 && state.capTab === 1 && !modal.open && !loading) {
        const box = $('.capGrid'),
          scroll = box?.scrollLeft,
          top = box?.scrollTop
        const search =
          document.activeElement?.id === 'capQuery' ? (document.activeElement as HTMLInputElement) : null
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
  const prior = state.selected?.item === id
  if (!prior) {
    state.selected = null
    state.feed = []
    if (!loading) {
      loading = true
      render()
    }
  }
  try {
    const c = await ask(state.page === 7 ? 'detail' : 'run', { item: id, force }).catch(() => null)
    if (seq !== activeRequest) return
    if (!c || c.item !== id) {
      state.selected = null
      state.feed = []
      state.loadNotice = '暂时无法读取当前事项，请刷新或重新选择'
      return
    }
    state.selected = { ...c, metricsReady: state.page === 7 }
    state.feed = Model.timeline(c)
    state.step = Math.max(0, state.feed.length - 1)
    if (!prior) {
      state.more = false
      state.logType = 0
    }
  } finally {
    if (seq === activeRequest) loading = false
  }
}
let boardDirty = false
async function flushBoard() {
  if (
    !boardDirty ||
    !state.cfg ||
    state.page !== 8 ||
    pendingRefresh ||
    loading ||
    document.querySelector('dialog[open]') ||
    document.activeElement?.tagName === 'INPUT'
  )
    return
  pendingRefresh = true
  boardDirty = false
  const seq = activeRequest
  try {
    const list = await ask('list', { force: true })
    if (state.page !== 8 || seq !== activeRequest) return
    if (document.querySelector('dialog[open]') || document.activeElement?.tagName === 'INPUT') {
      boardDirty = true
      return
    }
    state.data = list.cards
    state.firstRun = Boolean(list.missing)
    state.loadNotice = ''
    render()
  } catch {
    if (state.page === 8 && seq === activeRequest) handleError()
  } finally {
    pendingRefresh = false
    if (boardDirty) void flushBoard()
  }
}

async function refresh(force = true) {
  const target = state.page,
    seq = ++activeRequest
  state.loadNotice = ''
  const current = () => seq === activeRequest && state.page === target
  if (target === 8) boardDirty = false
  if ([1, 7, 8].includes(target)) {
    if (force || !state.data.length || target === 8) {
      const list = await ask('list', { force }).catch(() => null)
      if (!current()) return
      if (list) state.data = list.cards
      if (list) state.firstRun = Boolean(list.missing)
      if (!list) state.loadNotice = '本机台账不可用，请检查本机调度目录和 SQLite 文件。'
    }
    if ([1, 7].includes(target)) {
      const id =
        state.selected?.item ||
        state.data.find((t) => t.active)?.item ||
        state.data.find((t) => t.attempts)?.item ||
        state.data[0]?.item
      if (id) {
        await openTicket(id, force, seq)
        if (!current()) return
      }
    }
  } else if (target === 6) {
    const result = await ask('resources').catch(() => null)
    if (!current()) return
    state.resourceData = result
  } else if (target === 5) {
    const tasks = [getCatalog(force)]
    if (state.capTab === 1) tasks.push(getBots(false))
    if (state.capTab === 2) loadMountNames()
    await Promise.all(tasks)
    if (current() && state.capTab === 1) checkRoster(force)
    if (!current()) return
    loading = false
    if (state.capTab === 2 && state.allSkills.length && !dirtySkill() && (force || !state.skillDetail))
      return loadSkill(
        Math.max(
          0,
          state.allSkills.findIndex((s) => s.id === state.skillDetail?.id),
        ),
      )
  } else if ([2, 3].includes(target)) {
    await Promise.all([getBots(force), getCatalog(force)])
    if (!current()) return
  }
  loading = false
  render()
  if (target === 8 && boardDirty) void flushBoard()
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
  if (state.draft && ['team', 'teams', 'go'].includes(action)) {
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
    if (state.draft || state.formBusy || modal.open) return
    setLanguage((await ask('language', { language: language === 'zh' ? 'en' : 'zh' })).language)
    render()
    return
  }
  if (a === 'close') return state.formBusy ? undefined : modal.close()
  if (a === 'dismiss') return $('#drawer').close()
  if (state.page === 6 && resourceAction(a, n) !== false) return
  if (a !== 'play') stop()
  if (
    state.page === 4 &&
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
      if (!state.firstRun) return
      b.disabled = true
      try {
        await ask('initialize')
        return await refresh()
      } catch {
        state.loadNotice = '初始化失败，请检查本机调度目录写入权限。'
        render()
        return
      }
    case 'refresh':
      if ([2, 3, 5].includes(state.page) && !state.saving && !state.stale) {
        const current = await ask('settings')
        if (current.version !== state.version && current.settings) {
          teams.splice(0, teams.length, ...current.settings.teams)
          templates.splice(0, templates.length, ...current.settings.templates.map(upgradeTeam))
          state.version = current.version
          state.team = Math.min(state.team, teams.length - 1)
          state.cfg = templates[state.team]
        }
      }
      return refresh()
    case 'go':
      ++state.readSeq
      state.full = false
      if (state.page !== n) Org.sync()
      state.page = n
      window.scrollTo(0, 0)
      activeRequest++
      state.loadNotice = ''
      loading =
        (n === 7 && !state.selected?.metricsReady) ||
        ([1, 7].includes(n) && !state.selected) ||
        (n === 6 && !state.resourceData) ||
        ([2, 3].includes(n) && (!rosterReady || !state.allSkills.length))
      if (loading || [1, 5, 6, 7, 8].includes(n)) {
        render()
        return refresh(false)
      }
      break
    case 'open':
      state.page = 1
      state.view = 0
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
      state.pickStatus = n
      positions.delete('pick')
      $('#pickRows').innerHTML = pickerRows()
      return
    case 'pickTicket':
      modal.close()
      return openTicket(n).then(render)
    case 'mode':
      state.mode = n
      break
    case 'status':
      state.statusFilter = state.statusFilter === n ? -1 : n
      resetPages()
      break
    case 'week':
      positions.delete('dates')
      state.week = n ? state.week + n : 0
      break
    case 'span':
      positions.delete('dates')
      state.span = n ? 14 : 7
      break
    case 'clear':
      resetPages()
      state.statusFilter = -1
      state.query = state.filterProject = ''
      state.week = 0
      return refresh(true)
    case 'teams':
      return dialog(
        '团队配置',
        B(ui('一键组建研发团队', 'Set up team'), 'setup', 'primary', 'tree') +
          teams
            .map((name, i) =>
              B(
                esc(tr(name)) + (state.team === i ? ui(' · 当前', ' · current') : ''),
                'team:' + i,
                state.team === i ? 'pick' : '',
                'tree',
              ),
            )
            .join('') +
          `<form class="stack" id="duplicate"><input required maxlength="38" name="name" placeholder="${tr('新团队名称')}"><button>${tr('复制当前团队')}</button></form><p>${tr('团队之间独立保存目标配置。原生 Bot 和本机调度规则保持原状。')}</p>`,
      )
    case 'team':
      await ask('chooseTeam', { index: n })
      state.team = n
      state.cfg = templates[n]
      modal.close()
      showFlow(0)
      break
    case 'axis':
      state.fullAxis = !!n
      break
    case 'view':
      state.view = n
      break
    case 'play':
      play()
      break
    case 'end':
      state.step = Math.max(0, state.feed.length - 1)
      break
    case 'restart':
      state.step = 0
      break
    case 'minus':
      state.zoom = Math.max(0.8, state.zoom - 0.1)
      break
    case 'plus':
      state.zoom = Math.min(1.5, state.zoom + 0.1)
      break
    case 'more':
      state.more = !state.more
      break
    case 'ghostFull':
      state.full = !state.full
      window.scrollTo(0, 0)
      break
    case 'owner':
      return details(-1)
    case 'event':
      return details(n)
    case 'locate':
      $('#drawer').close()
      state.view = 0
      state.step = state.feed.findIndex((e) => e.index === n)
      break
    case 'chat': {
      const chat =
        state.sel < 0 ? state.selected.coordinator : state.feed.find((e) => e.index === state.sel)?.chat
      const res = await ask('chat', { item: state.selected.item, chat })
      if (!res.opened) {
        $('#drawer').close()
        toast('原会话不可用或已关闭')
      }
      return
    }
    case 'rtab':
      if (n === 2) {
        resetAccounts()
        state.accountSearch = state.accountFilter = state.poolFilter = ''
      }
      state.resourceTab = n
      break
    case 'capTab':
      ++state.readSeq
      state.capTab = n
      render()
      return refresh(false)
    case 'skill':
      if (state.capTab !== 2) loadMountNames()
      return loadSkill(n)
    case 'reviewMount':
      await state.saveQueue
      if (!state.version) await persist()
      if (!state.stale) {
        const target = state.cfg
        const [, verified] = await Promise.all([getCatalog(true), checkRoster(true)])
        if (state.page !== 5 || state.capTab !== 1 || state.cfg !== target) return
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
        `<p>${language === 'en' ? 'Reset default role assignments for this team? Custom roles, Skill files and Bot folders stay unchanged.' : `仅重置「${esc(tr(teams[state.team]))}」的内置岗位勾选，保留自定义岗位、Skill 正文、Bot 目录或其他团队。`}</p><div class="endrow">${B('取消', 'close')}${B('确认恢复', 'resetMatrixYes', 'primary')}</div>`,
      )
    case 'resetMatrixYes':
      Model.reset(state.cfg, grants)
      modal.close()
      persist()
      break
    case 'compare':
      return compareSkill()
    case 'useLocal':
      state.skillDraft = state.skillDetail.local
      break
    case 'discard':
      state.skillDraft = state.skillDetail.text
      break
    case 'saveSkill':
      return editSkill('save')
    case 'resetSkill':
      return dialog(
        '恢复单个 Skill',
        `<p>${language === 'en' ? 'Reset this plugin Skill and discard unsaved edits? Local files remain unchanged.' : `仅还原插件内的 ${esc(state.skillDetail.id)}，将丢弃该项自定义内容及未保存编辑。本机共享文件和其他 Skill 不变。`}</p><div class="endrow">${B('取消', 'close')}${B('确认恢复', 'restore', 'primary')}</div>`,
      )
    case 'restore':
      modal.close()
      return editSkill('reset')
    case 'applySkill':
      if (dirtySkill()) return toast('请先保存或放弃编辑')
      await loadMountNames()
      if (!state.sharedMounts) return toast('未能读取共享目录，请刷新后重试')
      return dialog(
        '应用到本机共享目录',
        `<p>${language === 'en' ? `Write ~/.agents/skills/${esc(state.skillDetail.id)}/SKILL.md? First installation copies supporting files. Existing scripts are preserved. Linked Bots · ${esc(tr(affectedBots()))}` : `将写入 ~/.agents/skills/${esc(state.skillDetail.id)}/SKILL.md。${state.skillDetail.local === null ? '首次安装还会复制配套文件。' : '原文件内容会替换，配套脚本保持原状。'}</p><p>当前已识别的共享岗位为 ${esc(affectedBots())}。后续派工需核对指南版本。`}</p><div class="endrow">${B('取消', 'close')}${B('确认写入共享目录', 'writeLocal', 'primary')}</div>`,
      )
    case 'writeLocal':
      modal.close()
      return editSkill('apply')
  }
  render()
}
document.addEventListener('click', (e) => click(e).catch(handleError))
document.addEventListener('submit', (e) => {
  if (!(e.target instanceof HTMLFormElement)) return
  e.preventDefault()
  if (e.target.id === 'newFlow') return openFlow()
  if (e.target.id === 'duplicate') {
    const name = String(new FormData(e.target).get('name') || '').trim()
    if (!name || teams.includes(name)) return
    teams.push(name)
    state.cfg = structuredClone(state.cfg)
    delete state.cfg.starter
    templates.push(state.cfg)
    state.team = teams.length - 1
    modal.close()
    showFlow(0)
    const copyIndex = state.team
    persist()
      .then(() => {
        if (!state.stale && state.team === copyIndex) return ask('chooseTeam', { index: copyIndex })
      })
      .catch(handleError)
    render()
  }
})
document.addEventListener('compositionend', (e) => {
  if (
    e.target instanceof HTMLInputElement &&
    ['accountSearch', 'filterProject', 'findTask'].includes(e.target.id)
  )
    e.target.dispatchEvent(new Event('input', { bubbles: true }))
})
document.addEventListener('input', (e) => {
  const el = e.target as HTMLInputElement
  if (el.id === 'capQuery') {
    state.capabilityQuery = el.value
    document
      .querySelectorAll<HTMLTableRowElement>('.capGrid tbody tr')
      .forEach((tr, i) => (tr.hidden = !matchesCapability(state.allSkills[i], state.capabilityQuery)))
    return
  }
  if (el.id === 'skillText') state.skillDraft = el.value
  if (el.id === 'pickSearch') {
    state.pickQuery = el.value
    positions.delete('pick')
    $('#pickRows').innerHTML = pickerRows()
  }
  if (['findTask', 'filterProject'].includes(el.id) && !(e as InputEvent).isComposing) {
    if (el.id === 'findTask') state.query = el.value
    else state.filterProject = el.value
    resetPages()
    const k = el.selectionStart,
      id = '#' + el.id
    render()
    $(id).focus()
    $(id).setSelectionRange(k, k)
  }
  if (state.page === 4 && state.draft) {
    draftUpdate()
    if (el.id === 'nodeName') $('.stage.activecard b').textContent = el.value || '未命名'
  }
  if (el.id === 'range') {
    stop()
    $('.filament').style.setProperty('--pos', (100 * Number(el.value)) / (state.feed.length - 1) + '%')
    $('.play .mono').textContent = dt(state.feed[+el.value].ts)
  }
})
document.addEventListener('change', (e) => {
  const el = e.target as HTMLInputElement
  if (el.id === 'range') {
    stop()
    state.step = +el.value
  } else if (el.id === 'speed') {
    const running = state.timer
    stop()
    state.speed = +el.value
    if (running) play()
  } else if (el.id === 'logType') state.logType = +el.value
  else if (el.id === 'nodeKind' || el.id === 'nodeOwner') return flowAction('nodeChange')
  else if (el.dataset.k) {
    const row = state.cfg.roles[+el.dataset.r].skills,
      key = state.allSkills[+el.dataset.k].id
    state.cfg.roles[+el.dataset.r].skills = el.checked ? [...row, key] : row.filter((v) => v !== key)
    persist()
  } else return
  render()
})
window.addEventListener('resize', edges)
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && state.full && !document.querySelector('dialog[open]')) {
    state.full = false
    render()
  }
})
async function boot() {
  state.stale = false
  const [saved, pref] = await Promise.all([ask('settings'), ask('language').catch(() => null)])
  setLanguage(pref?.language)
  if (!saved.version) rosterReady = false
  state.version = saved.version
  Org.sync()
  state.roleTemplates = saved.profiles || { zh: [], en: [] }
  const first = seed()
  first.defs = defaults(first)
  teams.splice(0, teams.length, ...(saved.settings?.teams || ['研发团队']))
  templates.splice(0, templates.length, ...(saved.settings?.templates || [first]).map(upgradeTeam))
  state.team = saved.selected >= 0 && saved.selected < templates.length ? saved.selected : 0
  state.cfg = templates[state.team]
  showFlow(0)
  loading = true
  render()
  getCatalog().catch(() => {})
  await refresh(false)
}
async function showTaskBoard() {
  if (!state.cfg) return
  if (Org.dirty()) return toast('请先保存或取消当前编辑')
  if (
    state.draft ||
    state.formBusy ||
    document.querySelector('dialog[open] form') ||
    (state.page === 5 && dirtySkill())
  ) {
    toast('请保存或取消编辑后再打开看板')
    return
  }
  stop()
  ++state.readSeq
  for (const d of document.querySelectorAll<HTMLDialogElement>('dialog[open]')) d.close()
  Org.sync()
  state.page = 8
  state.mode = 0
  state.full = false
  state.week = 0
  state.span = 7
  state.statusFilter = -1
  state.query = state.filterProject = ''
  positions.delete('dates')
  positions.delete('requests')
  state.loadNotice = ''
  loading = !state.data.length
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
      !state.cfg ||
      !['organization', 'roles', 'skills', 'metrics'].includes(section) ||
      Org.dirty() ||
      dirtySkill() ||
      state.draft ||
      modal.open ||
      state.formBusy
    )
      return
    const target = { organization: 2, roles: 3, skills: 5, metrics: 7 }[section]
    document.querySelector<HTMLButtonElement>('[data-a="go:' + target + '"]')?.click()
  })
  orca.plugin.on('pw.showBoard', () => showTaskBoard().catch(handleError))
  orca.plugin.on('pw.resourcesChanged', () => {
    if (state.page === 6 && !state.formBusy && !document.querySelector('dialog[open]'))
      refresh(false).catch(handleError)
  })
  document.addEventListener('focusout', () => {
    if (boardDirty) setTimeout(flushBoard, 0)
  })
  document.addEventListener('close', flushBoard, true)
  orca.plugin.on('pw.changed', () => {
    if (state.page === 8) {
      boardDirty = true
      void flushBoard()
      return
    }
    if (
      !state.cfg ||
      loading ||
      state.timer ||
      pendingRefresh ||
      ![1, 6, 7].includes(state.page) ||
      document.querySelector('dialog[open]') ||
      document.activeElement?.tagName === 'INPUT'
    )
      return
    if (state.page === 1 && state.step < state.feed.length - 1) return
    if (state.page === 6) {
      if (state.formBusy) return
      pendingRefresh = true
      refresh(false)
        .catch(handleError)
        .finally(() => {
          pendingRefresh = false
          void flushBoard()
        })
      return
    }
    pendingRefresh = true
    ask('list')
      .then(async (result) => {
        if (
          loading ||
          state.timer ||
          state.page === 8 ||
          (state.page === 1 && state.step < state.feed.length - 1)
        )
          return
        state.data = result.cards
        if ((state.page === 1 || state.page === 7) && state.selected) await openTicket(state.selected.item)
        if ([1, 7].includes(state.page)) render()
      })
      .catch(handleError)
      .finally(() => {
        pendingRefresh = false
        void flushBoard()
      })
  })
  await boot()
  await flushBoard()
}
init().catch(async (err) => {
  console.error('startup', err.name, err.code || '', err instanceof ReferenceError ? err.message : '')
  $('#app').innerHTML = '<p class="pad">Podweft 加载失败，请检查 Orca 插件权限和本机依赖。</p>'
})
export { render, persist, refresh, handleError, upgradeTeam, getBots, getCatalog }
