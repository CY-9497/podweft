import { LabelEditor, labels, parseTags } from './ui/labels'
import { valid as bundledSkill } from '../engine/skill-contract'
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
const isReport = () => among(state.page, Page.Board, Page.Run, Page.Metrics)
const selectedTeam = () => teams[state.team]
const reportTeam = () => (state.allTeams ? undefined : selectedTeam())
const workspaceKey = () => (state.allTeams ? '*' : (currentTeam().teamId ?? 'team:' + selectedTeam()))
const belongs = (t: import('./model').BoardItem) =>
  state.allTeams ||
  (t.teamId && currentTeam().teamId ? t.teamId === currentTeam().teamId : t.team === selectedTeam())
const view = () => ({
  item: state.selected?.item ?? state.restoreItem,
  query: state.query,
  statusFilter: state.statusFilter,
  week: state.week,
  span: state.span,
  mode: state.mode,
  view: state.view,
  filterTeam: state.filterTeam,
  filterProject: state.filterProject,
  flow: state.flow,
  capTab: state.capTab,
  positions: [...positions],
  scroll: window.scrollY,
  page: state.page,
})
const views = new Map<string, ReturnType<typeof view>>()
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
          scoped: !state.allTeams,
          team: state.allTeams ? state.filterTeam : '',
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
          general: currentTeam().general,
          showEngineering: state.showEngineering,
          diagnostics: state.diagnostics,
          language,
          capTab: state.capTab,
          capabilityQuery: state.capabilityQuery,
          skillTags: state.skillTags,
          editTags: (value: string) => {
            if (state.skillTags === value) return
            state.skillTags = value
            render()
          },
          selectTag: selectSkillTag,
          skillTagFilter: state.skillTagFilter,
          teamId: currentTeam().teamId,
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
    team:
      state.page === Page.Resources
        ? ui('全局共享', 'Shared globally')
        : state.allTeams && isReport()
          ? msg('全部团队')
          : selectedTeam(),
    ...pageHeading(),
    stale: state.stale,
    notice: state.loadNotice,
    schema: state.schema,
    symbol: I,
    loading,
    skills: state.allSkills.length,
    board,
    firstTask:
      state.page === Page.Board && !state.allTeams && !loading && state.firstTask?.team === teams[state.team]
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
          for (const r of templates[0].roles) r.bot = defaults[Number(r.id.slice(1))] || ''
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
  if (catalogPending) return catalogPending
  const selected = selectedTeam()
  const pending = ask('catalog', { selected })
    .then((rows) => {
      if (selected === selectedTeam()) state.catalogRows = rows
    })
    .finally(() => {
      if (catalogPending === pending) catalogPending = null
    })
  catalogPending = pending
  return pending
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
    const c = await ask(state.page === Page.Metrics ? 'detail' : 'run', {
      item: id,
      force,
      selected: reportTeam(),
    }).catch(() => null)
    if (seq !== activeRequest) return
    if (!c || c.item !== id || !belongs(c)) {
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
  state.data = (list?.cards ?? []).filter(belongs)
  if (state.selected && !state.data.some((t) => t.item === state.selected?.item)) {
    stop()
    state.selected = null
    state.feed = []
  }
  state.firstTask = list?.first
  state.firstRun = !!list?.missing
  state.loadNotice = list ? '' : '任务列表加载失败，请刷新重试。若仍失败，请打开安装检查。'
  if (!list || list.schema || list.missing) {
    state.selected = null
    state.feed = []
    stop()
  }
}
// Only empty ledgers need an installation probe. Do not delay populated
// boards, or carry an old probe across navigation and newer requests.
async function boardReadiness(seq: number) {
  const info = await ask('setupPreview', { team: state.team }).catch(() => null)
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
    const list = await ask('list', { force: false, selected: reportTeam() }).catch(() => null)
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
    const list = await ask('list', { force: true, selected: reportTeam() }).catch(() => null)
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
      const list = await ask('list', { force, selected: reportTeam() }).catch(() => null)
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
        state.data.find((t) => t.item === state.restoreItem)?.item ||
        state.data.find((t) => t.active)?.item ||
        state.data.find((t) => t.attempts)?.item ||
        state.data[0]?.item
      if (id) {
        state.restoreItem = 0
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
    if (state.capTab === 2 && state.allSkills.length && !dirtySkill())
      return loadSkill(
        Math.max(
          0,
          state.allSkills.findIndex((s) =>
            state.skillTagFilter && !state.skillDetail?.tags?.includes(state.skillTagFilter)
              ? s.tags?.includes(state.skillTagFilter)
              : s.id === state.skillDetail?.id,
          ),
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
async function switchWorkspace(index: number, all = false, remember = true) {
  if (!templates[index] || state.formBusy || state.workflowBusy) return
  if (remember) views.set(workspaceKey(), view())
  const seq = ++activeRequest
  ++state.readSeq
  stop()
  if (modal.open) modal.close()
  await state.saveQueue
  if (seq !== activeRequest || state.stale) return
  await ask('chooseTeam', { index, all })
  if (seq !== activeRequest) return
  Org.sync()
  state.team = index
  state.allTeams = all
  state.cfg = templates[index]
  if (all && !isReport() && state.page !== Page.Resources) state.page = Page.Board
  const v = views.get(workspaceKey())
  state.restoreItem = v?.item ?? 0
  state.query = v?.query ?? ''
  state.statusFilter = v?.statusFilter ?? -1
  state.filterTeam = v?.filterTeam ?? ''
  state.filterProject = v?.filterProject ?? ''
  state.week = v?.week ?? 0
  state.span = v?.span ?? 7
  state.mode = v?.mode ?? 0
  state.view = v?.view ?? 0
  positions.clear()
  for (const [k, n] of v?.positions ?? []) positions.set(k, n)
  state.selected = null
  state.feed = []
  state.data = []
  state.firstTask = undefined
  state.boardSetup = null
  state.full = false
  state.workflow = null
  state.flowMode = 'guided'
  state.flowScope = 'default'
  state.capTab = v?.capTab ?? 0
  state.skillDetail = null
  state.skillDraft = ''
  state.skillTags = ''
  state.skillTagFilter = ''
  state.capabilityQuery = ''
  state.catalogRows = []
  state.showEngineering = false
  catalogPending = null
  showFlow(v && currentTeam().defs[v.flow] ? v.flow : 0)
  loading = true
  render()
  await refresh(true)
  if (state.team === index && state.allTeams === all)
    window.scrollTo(0, v?.page === state.page ? v.scroll : 0)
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
      'showEngineering',
      'schedulerPreview',
      'schedulerApply',
      'installScheduler',
      'confirmSchedulerInstall',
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
      if (
        state.allTeams &&
        !among(n, Page.Board, Page.Run, Page.Metrics, Page.Resources) &&
        teams.length > 1
      ) {
        return dialog(
          msg('选择要编辑的团队'),
          teams.map((name, i) => B(name, 'editTeam:' + i + ':' + n)),
        )
      }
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
        B(
          currentTeam().general ? msg('安装检查与首次协作') : msg('一键组建研发团队'),
          'setup',
          'primary',
          'tree',
        ),
        B(msg('发布岗位绑定'), 'publishScope'),
        B(msg('全部团队'), 'teamAll', state.allTeams ? 'pick' : '', 'board'),
        B(msg('团队标签'), 'editTeamTags'),
        h(
          'small',
          ui(
            '标签用于分类，实际派工依照已发布的绑定。',
            'Tags organize teams. Published bindings control assignments.',
          ),
        ),
        ...teams.map((name, i) => {
          const current = !state.allTeams && state.team === i
          return h('button', { 'data-a': 'team:' + i, class: ['teamOption', { pick: current }] }, [
            I('tree'),
            h('span', { class: 'teamOptionName' }, tr(name)),
            labels(templates[i].tags, true),
            current ? h('small', msg(' · 当前')) : null,
          ])
        }),
        h('form', { class: 'stack', id: 'duplicate' }, [
          h('input', { required: true, maxlength: 38, name: 'name', placeholder: msg('新团队名称') }),
          h('button', msg('复制当前团队')),
          h('button', { name: 'general', value: 'true' }, msg('新建通用团队')),
          h(
            'small',
            ui(
              '通用团队仅预选负责人调度和业务岗上下文管理。复制团队时，专属 Skill 需在新团队重新配置。',
              'General teams start with coordination and context management. Configure private Skills again when copying a team.',
            ),
          ),
          h(
            'button',
            { name: 'blank', value: 'true', title: msg('新团队保留岗位、流程和能力配置，清空 Bot 绑定。') },
            msg('新建空白团队'),
          ),
        ]),
        h(
          'p',
          ui(
            '切换后看板、运行记录和效能分析跟随团队。资源全局共享。新单按已发布的入口 Bot 分配。',
            'Board, runs and metrics follow the team. Resources are shared. Published lead Bots route new work.',
          ),
        ),
      ])
    case 'editTeamTags': {
      const team = currentTeam()
      let tags = team.tags?.join(', ') ?? ''
      return dialog(msg('团队标签') + ' · ' + selectedTeam(), [
        h(LabelEditor, {
          id: 'teamTags',
          label: msg('团队标签'),
          value: tags,
          change: (value: string) => {
            tags = value
          },
        }),
        h(
          'button',
          {
            class: 'primary',
            'data-a': 'saveTeamTags',
            onClick: async (e: Event) => {
              e.stopPropagation()
              if (team !== currentTeam()) return
              team.tags = parseTags(tags)
              modal.close()
              await persist()
              render()
            },
          },
          msg('保存修改'),
        ),
      ])
    }
    case 'editTeam':
      if (!isPage(+arg)) return
      state.page = +arg as typeof state.page
      return switchWorkspace(n)
    case 'teamAll':
      return switchWorkspace(state.team, true)
    case 'team':
      return switchWorkspace(n)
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
    case 'showEngineering': {
      if (!currentTeam().general) return
      ++state.readSeq
      state.showEngineering = !state.showEngineering
      state.skillTagFilter = ''
      state.capabilityQuery = ''
      if (state.capTab === 2 && !state.allSkills.some((s) => s.id === state.skillDetail?.id)) {
        state.skillDetail = null
        state.skillDraft = state.skillTags = ''
        if (state.allSkills.length) return loadSkill(0)
      }
      break
    }
    case 'capTab':
      ++state.readSeq
      state.capTab = n
      render()
      return refresh(false)
    case 'skill':
      if (b.closest('.syncOwner') || b.closest('#modal')) modal.close()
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
      if (currentTeam().general) {
        for (const r of currentTeam().roles)
          if (r.id === 'r0' || r.id === 'contributor')
            r.skills = [r.id === 'r0' ? 'rd-orchestrator' : 'context-manager']
      } else Model.reset(currentTeam(), grants)
      modal.close()
      await persist()
      break
    case 'compare':
      return compareSkill()
    case 'installScheduler':
      return dialog(ui('安装完整调度器', 'Install scheduler bundle'), [
        h(
          'p',
          ui(
            '将内置指南、可执行脚本及参考文档安装到本机共享目录。不会覆盖已有目录、应用团队草稿、挂载 Bot 或发送消息。',
            'Install the bundled guide, executable scripts and references in the shared directory. This leaves existing directories, team drafts and Bot links untouched and sends no messages.',
          ),
        ),
        h('code', '~/.agents/skills/rd-orchestrator/'),
        h('div', { class: 'endrow' }, [
          B(msg('取消'), 'close'),
          B(ui('确认安装', 'Confirm installation'), 'confirmSchedulerInstall', 'primary'),
        ]),
      ])
    case 'confirmSchedulerInstall': {
      const id = 'rd-orchestrator'
      modal.close()
      const result = await ask('read', { id })
        .then(({ rev }) => ask('apply', { id, rev, confirmed: true, missingOnly: true }))
        .catch(() => null)
      await refresh(true)
      if (result && 'busy' in result)
        return toast(msg('有岗位正在执行，未更新共享文件。请在派工结束后再应用。'))
      const d = state.diagnostics
      if (
        !result ||
        'conflict' in result ||
        !d ||
        d.skill !== 'match' ||
        d.scripts !== 'match' ||
        d.references !== 'match'
      )
        return toast(
          ui(
            '未确认完整安装。请检查共享目录、已有自定义文件及写入权限。',
            'Installation not verified. Check the shared directory, custom files and write permissions.',
          ),
        )
      return toast(
        ui(
          '调度器已安装并复检。下一步请在首次协作中绑定 Bot 并挂载能力。',
          'Installation verified. Link Bots and mount Skills in setup.',
        ),
      )
    }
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
      if (state.skillDetail) {
        state.skillDraft = state.skillDetail.text
        state.skillTags = state.skillDetail.tags?.join(', ') ?? ''
      }
      break
    case 'newSkill':
      if (dirtySkill()) return toast(msg('请先保存或放弃编辑'))
      return dialog(msg('新增团队 Skill'), [
        h('input', {
          id: 'newSkillId',
          maxlength: 60,
          placeholder: ui('英文标识，例如 content-editor', 'ID, e.g. content-editor'),
        }),
        h('input', {
          id: 'newSkillDescription',
          maxlength: 240,
          placeholder: ui('用一句话说明何时使用', 'When to use this Skill'),
        }),
        B(msg('确认'), 'createSkill', 'primary'),
      ])
    case 'createSkill': {
      const id = $<HTMLInputElement>('#newSkillId').value.trim()
      const result = await ask('createSkill', {
        selected: selectedTeam(),
        id,
        description: $<HTMLInputElement>('#newSkillDescription').value.trim(),
      })
      if (!result.created)
        return toast(
          ui(
            '使用未占用的小写英文标识和非空描述，可含数字和短横线',
            'Use an available lowercase slug and a nonempty description',
          ),
        )
      modal.close()
      state.skillTagFilter = ''
      await getCatalog(true)
      return loadSkill(state.allSkills.findIndex((s) => s.id === id))
    }
    case 'saveSkill':
      return editSkill('save')
    case 'resetSkill':
      if (!state.skillDetail) return
      return dialog(msg('恢复单个 Skill'), [
        h(
          'p',
          ui(
            '仅还原当前团队的 ' +
              state.skillDetail.id +
              '，将丢弃当前团队的编辑。已挂载内容需再次应用才会更新。',
            'Reset this team’s draft? Apply separately to update mounted copies.',
          ),
        ),
        confirmation('确认恢复', 'restore'),
      ])
    case 'restore':
      modal.close()
      return editSkill('reset')
    case 'applySkill':
      if (dirtySkill()) return toast(msg('请先保存或放弃编辑'))
      if (!state.skillDetail) return
      return dialog(msg('应用到团队岗位'), [
        h('b', selectedTeam() + ' · ' + state.skillDetail.id),
        h(
          'p',
          ui(
            '仅更新以下独用 Bot 的团队副本。已有会话可能需要重新载入。',
            'Update team copies for these dedicated Bots. Existing chats may need to reload.',
          ),
        ),
        state.skillDetail.guide
          ? h(
              'p',
              ui(
                '将本团队独用 Bot 的同名共享链接切换为通用团队指引，保留共享目录。',
                'Dedicated Bots will use the general team guide instead of any shared link with this ID. Shared files stay intact.',
              ),
            )
          : null,
        h('p', state.skillDetail.targets?.join('、')),
        confirmation('确认', 'writeLocal'),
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
    views.set(workspaceKey(), view())
    teams.push(name)
    state.cfg = structuredClone(currentTeam())
    state.cfg.teamId = crypto.randomUUID().replaceAll('-', '')
    // A copy must not depend on whether the source catalog is loaded. Keep node
    // requirements visible so a copied flow cannot silently drop a required Skill.
    for (const r of state.cfg.roles) r.skills = r.skills.filter(bundledSkill)
    delete state.cfg.tags
    if (
      e instanceof SubmitEvent &&
      e.submitter instanceof HTMLButtonElement &&
      e.submitter.name === 'general'
    ) {
      const t = state.cfg
      const leader = t.roles.find((r) => r.id === 'r0')!
      const group = t.groups[0] ?? { id: 'roles', color: '#347d72' }
      t.groups = [{ ...group, name: ui('执行岗位', 'Contributors'), parent: '' }]
      t.roles = [
        {
          ...leader,
          authority: undefined,
          allowShared: undefined,
          delivery: undefined,
          roleKey: '研发总负责人',
          name: ui('团队负责人', 'Team lead'),
          bot: '',
          skills: ['rd-orchestrator'],
          peers: [],
          duty: ui(
            '按已发布的业务流程协调交付，核实原消息回执。',
            'Coordinate the published workflow and verify replies.',
          ),
        },
        {
          id: 'contributor',
          name: ui('业务专员', 'Contributor'),
          roleKey: 'custom',
          group: group.id,
          bot: '',
          icon: 'doc',
          on: true,
          skills: ['context-manager'],
          duty: ui(
            '按流程节点交付成果并回复本次原消息。',
            'Deliver the assigned work and reply to the original question.',
          ),
        },
      ]
      t.general = true
      t.roles[0].on = true
      if (t.roles[0]) t.roles[0].group = group.id
      t.defs = [
        {
          name: ui('业务协作', 'Business workflow'),
          tags: ['business'],
          steps: [
            [
              {
                label: ui('交付成果', 'Deliver'),
                kind: 0,
                owner: 'contributor',
                work: ui('提交本次成果和核对依据', 'Submit work and evidence'),
                fail: 1,
              },
            ],
            [{ label: ui('确认成果', 'Approve'), kind: 1, owner: 'user', work: '', fail: 0 }],
          ],
        },
      ]
    }
    delete state.cfg.starter
    if (e instanceof SubmitEvent && e.submitter instanceof HTMLButtonElement && e.submitter.name === 'blank')
      for (const role of state.cfg.roles) role.bot = ''
    templates.push(state.cfg)
    const copyIndex = teams.length - 1
    modal.close()
    persist()
      .then(() => switchWorkspace(copyIndex, false, false))
      .catch(handleError)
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
  state.allTeams = saved.all ?? teams.length === 1
  ++state.readSeq
  state.skillDetail = null
  state.skillDraft = ''
  state.skillTags = ''
  state.catalogRows = []
  state.showEngineering = false
  catalogPending = null
  state.data = []
  state.selected = null
  state.feed = []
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
function selectSkillTag(value: string) {
  if (dirtySkill()) return toast(msg('请先保存或放弃编辑'))
  if (state.skillTagFilter === value) value = ''
  state.skillTagFilter = value
  ++state.readSeq
  if (state.capTab === 2 && value && !state.skillDetail?.tags?.includes(value)) {
    const i = state.allSkills.findIndex((skill) => skill.tags?.includes(value))
    if (i >= 0) void loadSkill(i).catch(handleError)
  }
  render()
}
export { switchWorkspace, render, persist, refresh, handleError, upgradeTeam, getBots, getCatalog }
