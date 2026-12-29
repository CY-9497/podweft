import { confirmPush } from './ui/review-panel'
import { scopeDialog } from './ui/team-dialog'
import { state, currentTeam, Page, pages, isPage, among, type PageId } from './ui/state'
import type { LegacyTeam, Team } from './ui/contracts'
import {
  teams,
  templates,
  ask,
  toast,
  dt,
  I,
  $,
  find,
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
  resetPages,
  play,
  details,
} from './runs'
import { pickerRows, showPicker } from './ui/ticket-picker'
import { recoveryMessage } from './ui/recovery'
import { publishAuthority, ticketDialog } from './ui/authority-dialog'
import { Org } from './organization'
import {
  workflowPage,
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
      if ('conflict' in result) throw Error('conflict')
      state.version = result.version
      state.teamMigrationPending = false
      toast('已保存到插件的团队配置')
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
function render() {
  document.documentElement.lang = language === 'en' ? 'en' : 'zh-CN'
  document.body.classList.toggle('isrun', state.page === Page.Run)
  document.body.classList.toggle('enlarge', state.page === Page.Run && state.full)
  const title =
    among(state.page, Page.Run, Page.Metrics) && state.selected
      ? state.selected.title
      : tr(pages[state.page].title)
  const subtitles: Record<PageId, string> = {
    [Page.Run]: state.selected
      ? `${[state.selected.team, state.selected.project].filter(Boolean).join(' · ')} · ${tr(state.selected.phase)} · ${dt(state.selected.updated)}`
      : '暂无选择',
    [Page.Organization]: ui(
      '分组只用于展示 · 发布绑定后用于新需求',
      'Groups are visual · Publish bindings for new work',
    ),
    [Page.Roles]: ui('编辑后发布岗位绑定 · 在途任务保留原设置', 'Publish role bindings for future requests'),
    [Page.Workflows]: '编辑团队流程模板 · 不触发实际派工',
    [Page.Skills]: '团队配置、本机挂载和内置 Skill 版本',
    [Page.Resources]: '本机项目、账号池与资源占用',
    [Page.Metrics]: state.selected
      ? state.selected.project + ' · ' + tr('效能分析')
      : '按真实派工与本机可归属用量统计',
    [Page.Board]: '跨项目查看任务状态与执行时间',
  }

  const board =
    state.page === Page.Board && !loading && !state.firstRun && (state.data.length || state.loadNotice)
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
    title,
    subtitle: subtitles[state.page],
    stale: state.stale,
    notice: state.loadNotice,
    brand,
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
  if (state.page === Page.Run) edges()
  if (state.page === Page.Resources) {
    const tab = find('.resbox .tabs .sel')
    if (tab?.parentElement)
      tab.parentElement.scrollLeft = Math.max(0, tab.offsetLeft - tab.parentElement.offsetLeft - 10)
  }
  if (state.page === Page.Skills && state.capTab === 2)
    find('.skillmenu .pick')?.scrollIntoView({ block: 'nearest' })
  if (state.page === Page.Organization || state.page === Page.Roles) Org.paint()
  document.querySelectorAll<HTMLButtonElement>('button:not([title])').forEach((b) => {
    b.title =
      b.textContent.trim() ||
      tr(
        b.dataset.a === 'play'
          ? state.timer
            ? '暂停'
            : '播放'
          : b.dataset.a === 'restart'
            ? '从头开始'
            : '查看',
      )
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
  botsPromise: Promise<void> | null = null,
  rosterReady = false
function loadMountNames() {
  return ask('shared')
    .then((rows) => {
      state.sharedMounts = rows
      const tag = find('.affected')
      if (state.page === Page.Skills && state.capTab === 2 && tag)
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
  const hint = find('#syncHint')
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
async function openTicket(id: number, force = false, seq = ++activeRequest) {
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
    state.selected = { ...c, metricsReady: state.page === Page.Metrics }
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
    const list = await ask('list', { force: true })
    if (state.page !== Page.Board || seq !== activeRequest) return
    if (document.querySelector('dialog[open]') || document.activeElement?.tagName === 'INPUT') {
      boardDirty = true
      return
    }
    state.data = list.cards
    state.firstTask = list.first
    state.firstRun = Boolean(list.missing)
    state.loadNotice = ''
    render()
  } catch {
    if (state.page === Page.Board && seq === activeRequest) handleError()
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
  if (target === Page.Board) boardDirty = false
  if (among(target, Page.Run, Page.Metrics, Page.Board)) {
    if (force || !state.data.length || target === Page.Board) {
      const list = await ask('list', { force }).catch(() => null)
      if (!current()) return
      if (list) state.data = list.cards
      state.firstTask = list?.first
      if (list) state.firstRun = Boolean(list.missing)
      if (!list) state.loadNotice = '本机台账不可用，请检查本机调度目录和 SQLite 文件。'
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
    const status = await ask('workflow', { selected: teams[state.team] }).catch(() => null)
    if (!current()) return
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
  if (target === Page.Board && boardDirty) void flushBoard()
}
function guard(action: string) {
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
async function click(e: MouseEvent) {
  if (!(e.target instanceof Element)) return
  const b = e.target.closest<HTMLElement>('[data-a]')
  if (!b?.dataset.a) return
  const [a, raw, arg] = b.dataset.a.split(':'),
    n = Number(raw)
  if (guard(a === 'language' ? 'refresh' : a)) return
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
      if (Org.dirty()) return toast(ui('请先保存岗位', 'Save the role first'))
      dialog(
        ui('申请创建审查 Bot', 'Request reviewer Bot'),
        '<p>' +
          ui(
            '将向已绑定的研发总负责人新聊天发出一次请求，可能消耗模型额度。请在原生卡确认创建后刷新并绑定岗位。',
            'Send one request to a new lead chat. Model charges may apply. Accept the native card, refresh and link the role.',
          ) +
          '</p>' +
          B(ui('确认发送申请', 'Send request'), 'confirmReviewer', 'primary'),
      )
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
          ? ui('已发申请，请核对原生卡', 'Request sent. Check the native card')
          : result === 'pending'
            ? ui('请先核对负责人原聊天，勿重发', 'Check the original chat before retrying')
            : ui('核实负责人绑定及已有同名 Bot', 'Check the lead binding and existing reviewer Bots'),
      )
    }
    case 'pushPlan':
      return confirmPush(n, refresh)
    case 'publishScope': {
      if (Org.dirty()) return toast(ui('请先保存岗位', 'Save role changes first'))
      const setup = !!b.closest('.onboarding')
      if (!state.version || state.teamMigrationPending) await persist()
      return scopeDialog(() => (setup ? setupAction('setup') : refresh()))
    }
    case 'publishAuthority':
      if (Org.dirty()) return toast(ui('请先保存岗位授权再发布', 'Save the role before publishing'))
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
      return dialog(
        '团队配置',
        B(ui('一键组建研发团队', 'Set up team'), 'setup', 'primary', 'tree') +
          B(ui('发布岗位绑定', 'Publish role bindings'), 'publishScope') +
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
          `<form class="stack" id="duplicate"><input required maxlength="38" name="name" placeholder="${tr('新团队名称')}"><button>${tr('复制当前团队')}</button></form><p>${tr(ui('切换团队只改变编辑对象。新单使用已发布的默认团队或受理时指定的团队。', 'Switching changes the editor only. New work uses the published default or the team specified at intake.'))}</p>`,
      )
    case 'team':
      await ask('chooseTeam', { index: n })
      state.team = n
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
        if (state.page !== Page.Skills || state.capTab !== 1 || state.cfg !== target) return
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
      Model.reset(currentTeam(), grants)
      modal.close()
      persist()
      break
    case 'compare':
      return compareSkill()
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
      if (!state.skillDetail) return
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
    state.cfg = structuredClone(currentTeam())
    delete state.cfg.starter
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
    document
      .querySelectorAll<HTMLTableRowElement>('.capGrid tbody tr')
      .forEach((tr, i) => (tr.hidden = !matchesCapability(state.allSkills[i], state.capabilityQuery)))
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
  if (el.id === 'range') {
    stop()
    $('.filament').style.setProperty('--pos', (100 * Number(el.value)) / (state.feed.length - 1) + '%')
    $('.play .mono').textContent = dt(state.feed[+el.value].ts)
  }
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
  if (el.id === 'range') {
    stop()
    state.step = +el.value
  } else if (el.id === 'speed') {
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
  state.teamMigrationPending = !!saved.settings?.templates.some((team) => team.schema !== 2)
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
    (state.page === Page.Skills && dirtySkill())
  ) {
    toast('请保存或取消编辑后再打开看板')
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
    const target = {
      organization: Page.Organization,
      roles: Page.Roles,
      skills: Page.Skills,
      metrics: Page.Metrics,
    }[section]
    document.querySelector<HTMLButtonElement>('[data-a="go:' + target + '"]')?.click()
  })
  orca.plugin.on('pw.showBoard', () => showTaskBoard().catch(handleError))
  orca.plugin.on('pw.resourcesChanged', () => {
    if (state.page === Page.Resources && !state.formBusy && !document.querySelector('dialog[open]'))
      refresh(false).catch(handleError)
  })
  document.addEventListener('focusout', () => {
    if (boardDirty) setTimeout(flushBoard, 0)
  })
  document.addEventListener('close', flushBoard, true)
  orca.plugin.on('pw.changed', () => {
    if (state.page === Page.Board) {
      boardDirty = true
      void flushBoard()
      return
    }
    if (
      !state.cfg ||
      loading ||
      state.timer ||
      pendingRefresh ||
      !among(state.page, Page.Run, Page.Resources, Page.Metrics) ||
      document.querySelector('dialog[open]') ||
      document.activeElement?.tagName === 'INPUT'
    )
      return
    if (state.page === Page.Run && state.step < state.feed.length - 1) return
    if (state.page === Page.Resources) {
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
          state.page === Page.Board ||
          (state.page === Page.Run && state.step < state.feed.length - 1)
        )
          return
        state.data = result.cards
        if ((state.page === Page.Run || state.page === Page.Metrics) && state.selected)
          await openTicket(state.selected.item)
        if (among(state.page, Page.Run, Page.Metrics)) render()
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
  $('#app').textContent = 'Podweft 加载失败，请检查 Orca 插件权限和本机依赖。'
})
export { render, persist, refresh, handleError, upgradeTeam, getBots, getCatalog }
