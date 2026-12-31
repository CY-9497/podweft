import { bindingMessage } from './ui/organization'
import { tr, language, setLanguage, ui, msg, type MessageKey } from './ui/i18n'
import { h, render as renderVue } from 'vue'
import { confirmPush } from './ui/review-panel'
import { scopeDialog } from './ui/team-dialog'
import { state, currentTeam, Page, pages, isPage, among, type PageId } from './ui/state'
import type { LegacyTeam, Team, PanelRequests } from './ui/contracts'
import {
  teams,
  templates,
  ask,
  toast,
  dt,
  I,
  $,
  find,
  names,
  kind,
  groups,
  modal,
  dialog,
  B,
  grants,
  seed,
} from './shared'
import { replay, stop, positions, report, metrics, emptyBoard, resetPages, play, details } from './runs'
import { pickerRows, showPicker } from './ui/ticket-picker'
import { recoveryMessage } from './ui/recovery'
import { publishAuthority, ticketDialog } from './ui/authority-dialog'
import { Org } from './organization'
import {
  workflowPage,
  upgradeIntegration,
  affectedBots,
  dirtySkill,
  loadSkill,
  flowAction,
  showFlow,
  showMounts,
  confirmMount,
  linkSkill,
  compareSkill,
  previewScheduler,
  applyScheduler,
  editSkill,
  openFlow,
  defaults,
} from './team'
import { resourceView, resourceAction, resetAccounts } from './resources'
import { setupAction, showSetupProblem } from './setup'
import { Model } from './model'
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
      if ('conflict' in result) {
        if (result.reason) toast(bindingMessage(result.reason))
        throw Error('conflict')
      }
      state.version = result.version
      state.teamMigrationPending = false
      toast(msg('已保存到插件的团队配置'))
    })
    .catch(() => {
      state.stale = true
      render()
    })
    .finally(() => state.saving--)
  return state.saveQueue
}
// Navigation IDs are also used by host commands. Match by name so adding a
// Vue view cannot shift one of the remaining editor callbacks by an index.
function editorBody(page: PageId) {
  if (among(page, Page.Board, Page.Run, Page.Metrics) && (state.schema || state.loadNotice)) return null
  switch (page) {
    case Page.Run:
      return report()
    case Page.Organization:
    case Page.Roles:
      return Org.screen()
    case Page.Metrics:
      return metrics()
    case Page.Board:
      return emptyBoard()
  }
}
function pageHeading() {
  const { page, selected } = state
  const { title, subtitle } = pages[page]
  if (selected && page === Page.Run) {
    const context = [selected.team, selected.project].filter(Boolean).join(' · ')
    return { title: selected.title, subtitle: `${context} · ${tr(selected.phase)} · ${dt(selected.updated)}` }
  }
  if (selected && page === Page.Metrics)
    return { title: selected.title, subtitle: selected.project + ' · ' + msg(title) }
  return { title: msg(title), subtitle: msg(subtitle) }
}
// Vue reuses button elements across language and selection changes. Keep
// generated tooltips in sync without replacing explicit titles such as dates.
const generatedTitles = new WeakMap<HTMLButtonElement, string>()
function render() {
  document.documentElement.lang = language === 'en' ? 'en' : 'zh-CN'
  document.body.classList.toggle('isrun', state.page === Page.Run)
  document.body.classList.toggle('enlarge', state.page === Page.Run && state.full)
  const board =
    state.page === Page.Board && !loading && !!state.data.length
      ? {
          cards: state.data,
          teams,
          team: state.filterTeam,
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
  const run = state.page === Page.Run && !loading ? replay() : undefined
  const skillsPage =
    state.page === Page.Skills && !loading
      ? {
          roles: currentTeam().roles,
          diagnostics: state.diagnostics,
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
  const workflows = state.page === Page.Workflows && !loading ? workflowPage() : undefined
  const resources = state.page === Page.Resources && !loading ? resourceView() : undefined
  const body = loading || board || run ? undefined : editorBody(state.page)
  paint($('#app'), {
    page: state.page,
    language,
    team: teams[state.team],
    ...pageHeading(),
    stale: state.stale,
    notice: state.loadNotice,
    schema: state.schema,
    symbol: I,
    loading,
    skills: state.allSkills.length,
    board,
    firstTask:
      state.page === Page.Board && !loading && state.firstTask?.team === teams[state.team]
        ? state.firstTask
        : undefined,
    body,
    run,
    skillsPage,
    workflows,
    resources,
  })
  if (state.page === Page.Resources) {
    const tab = find('.resbox .tabs .sel')
    if (tab?.parentElement)
      tab.parentElement.scrollLeft = Math.max(0, tab.offsetLeft - tab.parentElement.offsetLeft - 10)
  }
  if (state.page === Page.Skills && state.capTab === 2)
    find('.skillmenu .pick')?.scrollIntoView({ block: 'nearest' })
  if (state.page === Page.Organization || state.page === Page.Roles) Org.paint()
  document.querySelectorAll<HTMLButtonElement>('#app button').forEach((button) => {
    if (button.hasAttribute('title') && generatedTitles.get(button) !== button.title) return
    const title = button.getAttribute('aria-label') || button.textContent.trim() || msg('查看')
    if (button.title !== title) button.title = title
    generatedTitles.set(button, title)
  })
}
function handleError() {
  if (loading) {
    loading = false
    state.loadNotice = '读取未完成，请点击刷新'
    render()
  }
  toast(msg('操作未完成，请检查本机配置、文件和权限后再试。'))
}
let loading = false,
  botsPromise: Promise<void> | null = null,
  rosterReady = false
function loadMountNames() {
  return ask('shared')
    .then((rows) => {
      state.sharedMounts = rows
      if (state.page === Page.Skills && state.capTab === 2 && !loading) render()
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
function getBots(force = false): Promise<void> {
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
const upgradeTeam = (t: Team | LegacyTeam): Team => {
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
let mountCheck: Promise<boolean> | null = null,
  catalogPending: Promise<void> | null = null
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
  if (state.page === Page.Skills && state.capTab === 1 && !loading) render()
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
      if (state.page === Page.Skills && state.capTab === 1 && !modal.open && !loading) {
        const box = find('.capGrid'),
          scroll = box?.scrollLeft,
          top = box?.scrollTop
        const search =
          document.activeElement instanceof HTMLInputElement && document.activeElement.id === 'capQuery'
            ? document.activeElement
            : null
        const caret = search?.selectionStart
        render()
        if (search) {
          $('#capQuery').focus({ preventScroll: true })
          $<HTMLInputElement>('#capQuery').setSelectionRange(caret ?? null, caret ?? null)
        }
        if (find('.capGrid')) {
          $('.capGrid').scrollLeft = scroll || 0
          $('.capGrid').scrollTop = top || 0
        }
      }
    })
  return mountCheck
}
async function openTicket(id: number, force = false, seq = ++activeRequest, liveUpdate = false) {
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
    const c = await ask(state.page === Page.Metrics ? 'detail' : 'run', { item: id, force }).catch(() => null)
    if (seq !== activeRequest) return
    if (!c || c.item !== id) {
      state.selected = null
      state.feed = []
      state.loadNotice = '暂时无法读取当前事项，请刷新或重新选择'
      return
    }
    const preserve =
      liveUpdate &&
      prior &&
      state.page === Page.Run &&
      (state.timer != null || state.step < state.feed.length - 1)
    state.selected = { ...c, metricsReady: state.page === Page.Metrics }
    state.feed = Model.timeline(c)
    const end = Math.max(0, state.feed.length - 1)
    state.step = preserve ? Math.min(state.step, end) : end
    if (!prior) {
      state.more = false
      state.logType = 0
    }
  } finally {
    if (seq === activeRequest) {
      loading = false
      if (liveDirty) queueMicrotask(flushLive)
    }
  }
}
// All refresh paths must drop stale details when the ledger is unreadable.
// In particular, a schema error is neither a fresh install nor an empty ledger.
function receiveList(list: ReturnType<PanelRequests['list']> | null) {
  state.schema = list?.schema
  state.data = list?.cards ?? []
  state.firstTask = list?.first
  state.firstRun = !!list?.missing
  state.loadNotice = list ? '' : '本机台账不可用，请检查本机调度目录和 SQLite 文件。'
  if (!list || list.schema || list.missing) {
    state.selected = null
    state.feed = []
    stop()
  }
}
// Only empty ledgers need an installation probe. Do not delay populated
// boards, or carry an old probe across navigation and newer requests.
async function boardReadiness(seq: number) {
  const info = await ask('setupPreview').catch(() => null)
  if (seq === activeRequest && state.page === Page.Board)
    state.boardSetup = info
      ? { readiness: info.readiness, available: info.hosts.filter((h) => h.unique).map((h) => h.id) }
      : null
}
const needsProbe = () => !state.data.length && !state.firstRun && !state.loadNotice && !state.schema
let boardDirty = false,
  liveDirty = false
// Keep the trailing change while the current read is in flight. In
// particular reserve and attach can emit separate events a second apart.
async function flushLive() {
  const target = state.page
  if (
    !liveDirty ||
    !among(target, Page.Run, Page.Metrics) ||
    !state.cfg ||
    pendingRefresh ||
    loading ||
    document.querySelector('dialog[open]') ||
    document.activeElement?.tagName === 'INPUT'
  )
    return
  pendingRefresh = true
  liveDirty = false
  const seq = activeRequest
  const current = () => seq === activeRequest && target === state.page
  try {
    const list = await ask('list').catch(() => null)
    if (!current()) return
    receiveList(list)
    if (list && !list.schema && !list.missing && state.selected) {
      await openTicket(state.selected.item, false, seq, true)
    }
    if (current()) render()
  } catch {
    if (current()) handleError()
  } finally {
    pendingRefresh = false
    if (liveDirty) void flushLive()
    if (boardDirty) void flushBoard()
  }
}
async function flushBoard() {
  if (
    !boardDirty ||
    !state.cfg ||
    state.page !== Page.Board ||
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
    const list = await ask('list', { force: true }).catch(() => null)
    if (state.page !== Page.Board || seq !== activeRequest) return
    if (document.querySelector('dialog[open]') || document.activeElement?.tagName === 'INPUT') {
      boardDirty = true
      return
    }
    receiveList(list)
    if (needsProbe()) {
      await boardReadiness(seq)
      if (state.page !== Page.Board || seq !== activeRequest) return
    }
    render()
  } catch {
    if (state.page === Page.Board && seq === activeRequest) handleError()
  } finally {
    pendingRefresh = false
    if (liveDirty) void flushLive()
    if (boardDirty) void flushBoard()
  }
}

async function refresh(force = true) {
  const target = state.page,
    seq = ++activeRequest
  state.loadNotice = ''
  const current = () => seq === activeRequest && state.page === target
  if (target === Page.Board) boardDirty = false
  liveDirty = false
  if (among(target, Page.Run, Page.Metrics, Page.Board)) {
    if (force || !state.data.length || target === Page.Board) {
      const list = await ask('list', { force }).catch(() => null)
      if (!current()) return
      receiveList(list)
      if (target === Page.Board && needsProbe()) {
        await boardReadiness(seq)
        if (!current()) return
      }
    }
    if (among(target, Page.Run, Page.Metrics)) {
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
  } else if (target === Page.Workflows) {
    const [status, diagnostic] = await Promise.all([
      ask('workflow', { selected: teams[state.team] }).catch(() => null),
      ask('diagnostics').catch(() => null),
    ])
    if (!current()) return
    state.workflowReady = diagnostic?.scripts === 'match'
    if (!state.workflowBusy) state.workflow = status
  } else if (target === Page.Resources) {
    const result = await ask('resources').catch(() => null)
    if (!current()) return
    state.resourceData = result
  } else if (target === Page.Skills) {
    const tasks = [
      getCatalog(force),
      ask('diagnostics')
        .catch(() => null)
        .then((value) => {
          if (current()) state.diagnostics = value
        }),
    ]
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
  } else if (among(target, Page.Organization, Page.Roles)) {
    await Promise.all([getBots(force), getCatalog(force)])
    if (!current()) return
  }
  loading = false
  render()
  if (liveDirty) void flushLive()
  if (target === Page.Board && boardDirty) void flushBoard()
}
function guard(action: string) {
  if (Org.dirty() && ['team', 'teams', 'go', 'refresh'].includes(action)) {
    toast(msg('请先保存或取消当前编辑'))
    return true
  }
  if (
    dirtySkill() &&
    [
      'capTab',
      'skill',
      'team',
      'teams',
      'go',
      'refresh',
      'useLocal',
      'reloadConfig',
      'schedulerPreview',
      'schedulerApply',
    ].includes(action)
  ) {
    toast(msg('当前 Skill 还有修改。请先保存或放弃本次编辑。'))
    return true
  }
  if (state.draft && ['team', 'teams', 'go'].includes(action)) {
    toast(msg('请先保存或取消流程编辑'))
    return true
  }
  return false
}
const confirmation = (label: MessageKey, action: string) =>
  h('div', { class: 'endrow' }, [B(msg('取消'), 'close'), B(msg(label), action, 'primary')])
async function click(e: MouseEvent) {
  if (!(e.target instanceof Element)) return
  const b = e.target.closest<HTMLElement>('[data-a]')
  if (!b?.dataset.a) return
  const [a, raw, arg] = b.dataset.a.split(':'),
    n = Number(raw)
  if (guard(a === 'language' ? 'refresh' : a)) return
  if (
    b.closest('.onboarding') &&
    ['starterTask', 'starterOffer', 'starterSkills', 'publishScope'].includes(a) &&
    modal.querySelector('[data-role-dirty="true"]')
  ) {
    return showSetupProblem(msg('请先保存岗位名称和 Bot 绑定，再继续。'))
  }
  if (['setup', 'starterOffer', 'starterSkills', 'starterSave', 'starterTask', 'starterSwitch'].includes(a)) {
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
  if (b.closest('.onboarding') && ['go', 'open'].includes(a)) modal.close()
  if (a === 'dismiss') return $<HTMLDialogElement>('#drawer').close()
  if (state.page === Page.Resources && resourceAction(a, n) !== false) return
  if (a !== 'play') stop()
  if (state.page === Page.Workflows && flowAction(a, n, +arg) !== false) return
  switch (a) {
    case 'reviewerOffer': {
      if (Org.dirty()) return toast(msg('请先保存岗位'))
      dialog(msg('申请创建审查 Bot'), [
        h(
          'p',
          msg(
            '将向本团队入口 Bot 的新聊天发出一次请求，可能消耗模型额度。请在原生卡确认创建后刷新并绑定岗位。',
          ),
        ),
        B(msg('确认发送申请'), 'confirmReviewer', 'primary'),
      ])
      return
    }
    case 'confirmReviewer': {
      const button = b as HTMLButtonElement
      button.disabled = true
      await state.saveQueue
      const { result } = await ask('reviewerOffer', {
        team: state.team,
        name: teams[state.team],
        version: state.version,
        confirmed: true,
        language,
      })
      modal.close()
      return toast(
        result === 'sent'
          ? msg('已发申请，请核对原生卡')
          : result === 'pending'
            ? msg('请先核对负责人原聊天，勿重发')
            : msg('核实负责人绑定及已有同名 Bot'),
      )
    }
    case 'pushPlan':
      return confirmPush(n, refresh)
    case 'publishScope': {
      if (Org.dirty()) return toast(msg('请先保存岗位'))
      const setup = !!b.closest('.onboarding')
      if (!state.version || state.teamMigrationPending) await persist()
      return scopeDialog(() => (setup ? setupAction('setup') : refresh()))
    }
    case 'publishAuthority':
      if (Org.dirty()) return toast(msg('请先保存岗位授权再发布'))
      if (!state.version) await persist()
      return publishAuthority()
    case 'authority': {
      const card =
        state.page === Page.Run && state.selected?.item === n
          ? state.selected
          : state.data.find((t) => t.item === n)
      if (card) return ticketDialog(card, () => refresh())
      return
    }
    case 'reloadConfig':
      return boot()
    case 'initialize':
      if (!state.firstRun) return
      if (b instanceof HTMLButtonElement) b.disabled = true
      try {
        await ask('initialize')
        return await refresh()
      } catch {
        state.loadNotice = '初始化失败，请检查本机调度目录写入权限。'
        render()
        return
      }
    case 'refresh':
      if (
        among(state.page, Page.Organization, Page.Roles, Page.Workflows, Page.Skills) &&
        !state.draft &&
        !state.saving &&
        !state.stale
      ) {
        const current = await ask('settings')
        if (current.version !== state.version && current.settings) {
          teams.splice(0, teams.length, ...current.settings.teams)
          templates.splice(0, templates.length, ...current.settings.templates.map(upgradeTeam))
          state.version = current.version
          state.teamMigrationPending = current.settings.templates.some((team) => team.schema !== 2)
          state.team = Math.min(state.team, teams.length - 1)
          state.cfg = templates[state.team]
          showFlow(0)
        }
      }
      return refresh()
    case 'go':
      if (!isPage(n)) return
      ++state.readSeq
      state.full = false
      if (state.page !== n) Org.sync()
      state.page = n
      window.scrollTo(0, 0)
      activeRequest++
      state.loadNotice = ''
      loading =
        (n === Page.Metrics && !state.selected?.metricsReady) ||
        (among(n, Page.Run, Page.Metrics) && !state.selected) ||
        (n === Page.Resources && !state.resourceData) ||
        (among(n, Page.Organization, Page.Roles) && (!rosterReady || !state.allSkills.length))
      if (
        loading ||
        among(n, Page.Run, Page.Workflows, Page.Skills, Page.Resources, Page.Metrics, Page.Board)
      ) {
        render()
        return refresh(false)
      }
      break
    case 'open':
      state.page = Page.Run
      state.view = 0
      window.scrollTo(0, 0)
      await openTicket(n)
      break
    case 'turn':
      positions.set(arg, n)
      if (arg === 'pick') {
        pickerRows(n)
        return
      }
      break
    case 'pickTicketMenu':
      return showPicker()
    case 'pickStatus':
      state.pickStatus = n
      positions.delete('pick')
      pickerRows()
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
      state.query = state.filterTeam = state.filterProject = ''
      state.week = 0
      return refresh(true)
    case 'teams':
      return dialog(msg('团队配置'), [
        B(msg('一键组建研发团队'), 'setup', 'primary', 'tree'),
        B(msg('发布岗位绑定'), 'publishScope'),
        ...teams.map((name, i) =>
          B(
            tr(name) + (state.team === i ? msg(' · 当前') : ''),
            'team:' + i,
            state.team === i ? 'pick' : '',
            'tree',
          ),
        ),
        h('form', { class: 'stack', id: 'duplicate' }, [
          h('input', { required: true, maxlength: 38, name: 'name', placeholder: msg('新团队名称') }),
          h('button', msg('复制当前团队')),
          h(
            'button',
            { name: 'blank', value: 'true', title: msg('新团队保留岗位、流程和能力配置，清空 Bot 绑定。') },
            msg('新建空白团队'),
          ),
        ]),
        h('p', msg('切换团队只改变编辑对象。新单按入口 Bot 匹配团队，共用入口时可指定团队。')),
      ])
    case 'team':
      await ask('chooseTeam', { index: n })
      state.team = n
      state.flowMode = 'guided'
      state.flowScope = 'default'
      state.cfg = templates[n]
      modal.close()
      showFlow(0)
      if (state.page === Page.Workflows) {
        state.workflow = null
        return refresh()
      }
      break
    case 'axis':
      state.fullAxis = !!n
      break
    case 'view':
      if (n >= 2) state.step = Math.max(0, state.feed.length - 1)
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
      $<HTMLDialogElement>('#drawer').close()
      state.view = 0
      state.step = state.feed.findIndex((e) => e.index === n)
      break
    case 'recover': {
      const item = state.selected?.item
      const row = state.selected?.recovery?.find((row) => row.key === raw)
      const action = arg === 'inbox' && row?.inbox ? 'inbox' : row?.action
      if (state.page !== Page.Run || !item || !action || action !== arg || !(b instanceof HTMLButtonElement))
        return
      b.disabled = true
      try {
        const result = await ask('recovery', { item, key: raw, action }).catch(() => ({
          status: 'unavailable' as const,
        }))
        if (state.page !== Page.Run || state.selected?.item !== item) return
        const message = recoveryMessage(result.status, action)
        if (message) toast(message)
        if (result.status === 'changed' || result.status === 'verified') await refresh()
      } finally {
        b.disabled = false
      }
      return
    }
    case 'chat': {
      if (!state.selected) return
      const chat =
        state.sel < 0 ? state.selected.coordinator : state.feed.find((e) => e.index === state.sel)?.chat
      const res = chat && (await ask('chat', { item: state.selected.item, chat }))
      if (!res || !res.opened) {
        $<HTMLDialogElement>('#drawer').close()
        toast(msg('原会话不可用或已关闭'))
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
      if (b.closest('.syncOwner')) modal.close()
      if (state.capTab !== 2) loadMountNames()
      return loadSkill(n)
    case 'reviewMount':
      await state.saveQueue
      if (!state.version) await persist()
      if (!state.stale) {
        const target = state.cfg
        const [, verified] = await Promise.all([getCatalog(true), checkRoster(true)])
        if (state.page !== Page.Skills || state.capTab !== 1 || state.cfg !== target) return
        if (!verified) return toast(msg('核对失败，请稍后重试'))
        showMounts()
      }
      return
    case 'mount':
      return confirmMount(n, +arg)
    case 'link':
      return linkSkill(n, +arg)
    case 'resetMatrix':
      return dialog(msg('恢复默认能力'), [
        h(
          'p',
          ui(
            '仅重置「' +
              tr(teams[state.team]) +
              '」的内置岗位勾选，保留自定义岗位、Skill 正文、Bot 目录或其他团队。',
            'Reset default role assignments for this team? Custom roles, Skill files and Bot folders stay unchanged.',
          ),
        ),
        confirmation('确认恢复', 'resetMatrixYes'),
      ])
    case 'resetMatrixYes':
      Model.reset(currentTeam(), grants)
      modal.close()
      persist()
      break
    case 'compare':
      return compareSkill()
    case 'schedulerPreview':
      return previewScheduler()
    case 'schedulerApply':
      modal.close()
      return applyScheduler(raw, arg === 'idle')
    case 'schedulerCancel':
      if (!(await ask('schedulerCancel', { id: raw })))
        return toast(msg('内容已在其他窗口改变，请保留修改并刷新后再试。'))
      if (!dirtySkill()) return refresh(true)
      state.diagnostics = await ask('diagnostics')
      break
    case 'useLocal':
      if (state.skillDetail?.local != null) state.skillDraft = state.skillDetail.local
      break
    case 'discard':
      if (state.skillDetail) state.skillDraft = state.skillDetail.text
      break
    case 'saveSkill':
      return editSkill('save')
    case 'resetSkill':
      if (!state.skillDetail) return
      return dialog(msg('恢复单个 Skill'), [
        h(
          'p',
          ui(
            '仅还原插件内的 ' +
              state.skillDetail.id +
              '，将丢弃该项自定义内容及未保存编辑。本机共享文件和其他 Skill 不变。',
            'Reset this plugin Skill and discard unsaved edits? Local files remain unchanged.',
          ),
        ),
        confirmation('确认恢复', 'restore'),
      ])
    case 'restore':
      modal.close()
      return editSkill('reset')
    case 'applySkill':
      if (dirtySkill()) return toast(msg('请先保存或放弃编辑'))
      await loadMountNames()
      if (!state.skillDetail) return
      if (!state.sharedMounts) return toast(msg('未能读取共享目录，请刷新后重试'))
      return dialog(msg('应用到本机共享目录'), [
        h(
          'p',
          ui(
            '将写入 ~/.agents/skills/' +
              state.skillDetail.id +
              '/SKILL.md。' +
              (state.skillDetail.local === null
                ? '首次安装还会复制配套文件。'
                : '原文件内容会替换，配套脚本保持原状。'),
            'Write ~/.agents/skills/' +
              state.skillDetail.id +
              '/SKILL.md? First installation copies supporting files. Existing scripts are preserved.',
          ),
        ),
        h(
          'p',
          ui(
            '当前已识别的共享岗位为 ' + tr(affectedBots()) + '。后续派工需核对指南版本。',
            'Linked Bots · ' + tr(affectedBots()),
          ),
        ),
        confirmation('确认写入共享目录', 'writeLocal'),
      ])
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
    state.cfg = structuredClone(currentTeam())
    delete state.cfg.starter
    if (e instanceof SubmitEvent && e.submitter instanceof HTMLButtonElement && e.submitter.name === 'blank')
      for (const role of state.cfg.roles) role.bot = ''
    templates.push(state.cfg)
    state.team = teams.length - 1
    modal.close()
    showFlow(0)
    if (state.page === Page.Workflows) state.workflow = null
    const copyIndex = state.team
    persist()
      .then(() => {
        if (!state.stale && state.team === copyIndex) {
          if (state.page === Page.Workflows) void refresh()
          return ask('chooseTeam', { index: copyIndex })
        }
      })
      .catch(handleError)
    render()
  }
})
document.addEventListener('compositionend', (e) => {
  if (e.target instanceof HTMLInputElement && ['filterProject', 'findTask'].includes(e.target.id))
    e.target.dispatchEvent(new Event('input', { bubbles: true }))
})
document.addEventListener('input', (e) => {
  const el = e.target
  if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) return
  if (el.id === 'capQuery') {
    state.capabilityQuery = el.value
    render()
    return
  }
  if (el.id === 'skillText') state.skillDraft = el.value
  if (el.id === 'pickSearch') {
    state.pickQuery = el.value
    positions.delete('pick')
    pickerRows()
  }
  if (['findTask', 'filterProject'].includes(el.id) && !(e instanceof InputEvent && e.isComposing)) {
    if (el.id === 'findTask') state.query = el.value
    else state.filterProject = el.value
    resetPages()
    const k = el.selectionStart,
      id = '#' + el.id
    render()
    $(id).focus()
    $<HTMLInputElement>(id).setSelectionRange(k, k)
  }
  if (el.id === 'range') stop()
})
document.addEventListener('change', (e) => {
  const el = e.target
  if (!(el instanceof HTMLInputElement || el instanceof HTMLSelectElement)) return
  if (el.id === 'filterTeam') {
    state.filterTeam = el.value
    state.filterProject = ''
    resetPages()
    render()
    return
  }
  if (el.id === 'speed') {
    const running = state.timer
    stop()
    state.speed = +el.value
    if (running) play()
  } else if (el.id === 'logType') state.logType = +el.value
  else if (el.dataset.k && el.dataset.r && el instanceof HTMLInputElement) {
    const role = currentTeam().roles[+el.dataset.r]
    const skill = state.allSkills[+el.dataset.k]
    if (!role || !skill || !role.on) return
    role.skills = el.checked ? [...role.skills, skill.id] : role.skills.filter((v) => v !== skill.id)
    persist()
  } else return
  render()
})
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
  state.teamMigrationPending = !!saved.settings?.templates.some((team) => team.schema !== 2)
  Org.sync()
  state.roleTemplates = saved.profiles || { zh: [], en: [] }
  const first = seed()
  first.defs = defaults(first)
  teams.splice(0, teams.length, ...(saved.settings?.teams || ['研发团队']))
  templates.splice(0, templates.length, ...(saved.settings?.templates || [first]).map(upgradeTeam))
  for (const team of templates) if (upgradeIntegration(team)) state.teamMigrationPending = true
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
  if (Org.dirty()) return toast(msg('请先保存或取消当前编辑'))
  if (
    state.draft ||
    state.formBusy ||
    document.querySelector('dialog[open] form') ||
    (state.page === Page.Skills && dirtySkill())
  ) {
    toast(msg('请保存或取消编辑后再打开看板'))
    return
  }
  stop()
  ++state.readSeq
  for (const d of document.querySelectorAll<HTMLDialogElement>('dialog[open]')) d.close()
  Org.sync()
  state.page = Page.Board
  state.mode = 0
  state.full = false
  state.week = 0
  state.span = 7
  state.statusFilter = -1
  state.query = state.filterTeam = state.filterProject = ''
  positions.delete('dates')
  positions.delete('requests')
  state.loadNotice = ''
  loading = !state.data.length
  window.scrollTo(0, 0)
  render()
  await refresh(false)
}
async function init() {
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
    const target = {
      organization: Page.Organization,
      roles: Page.Roles,
      skills: Page.Skills,
      metrics: Page.Metrics,
    }[section]
    document.querySelector<HTMLButtonElement>('[data-a="go:' + target + '"]')?.click()
  })
  orca.plugin.on('pw.showBoard', () => showTaskBoard().catch(handleError))
  orca.plugin.on('pw.schedulerChanged', async () => {
    if (state.page !== Page.Skills) return
    if (!dirtySkill() && !modal.open) return refresh(true).catch(handleError)
    state.diagnostics = await ask('diagnostics').catch(() => null)
    render()
  })
  orca.plugin.on('pw.resourcesChanged', () => {
    if (state.page === Page.Resources && !state.formBusy && !document.querySelector('dialog[open]'))
      refresh(false).catch(handleError)
  })
  function resumeReads() {
    if (boardDirty) void flushBoard()
    if (liveDirty) void flushLive()
  }
  document.addEventListener('focusout', () => {
    if (boardDirty || liveDirty) setTimeout(resumeReads, 0)
  })
  document.addEventListener('close', resumeReads, true)
  orca.plugin.on('pw.changed', () => {
    if (state.page === Page.Board) {
      boardDirty = true
      void flushBoard()
    } else if (among(state.page, Page.Run, Page.Metrics)) {
      liveDirty = true
      void flushLive()
    } else if (
      state.page === Page.Resources &&
      state.cfg &&
      !pendingRefresh &&
      !loading &&
      !state.formBusy &&
      !document.querySelector('dialog[open]') &&
      document.activeElement?.tagName !== 'INPUT'
    ) {
      pendingRefresh = true
      refresh(false)
        .catch(handleError)
        .finally(() => {
          pendingRefresh = false
          resumeReads()
        })
    }
  })
  await boot()
  await flushBoard()
}
init().catch(async (err) => {
  console.error('startup', err.name, err.code || '', err instanceof ReferenceError ? err.message : '')
  $('#app').replaceChildren()
  renderVue(h('div', { role: 'alert' }, msg('Podweft 加载失败，请检查 Orca 插件权限和本机依赖。')), $('#app'))
})
export { render, persist, refresh, handleError, upgradeTeam, getBots, getCatalog }
