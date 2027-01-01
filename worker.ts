import { otherOwners, teamLibrary, validateIds, teamKey } from './host/team-skills'
import { newBindingIssue } from './engine/binding-policy'
import { decodeRequest, type PanelKey, type Payload } from './host/panel-input'
import { requestReviewer } from './host/reviewer'
import { previewPush, authorizePush, revokePush } from './engine/publication'
import { publishTeam, teamSettings } from './engine/team-scope'
import { roleProfiles } from './host/profiles'
import { teamAuthority, ticketAuthority } from './engine/authority-store'
import { workflowSettings } from './engine/workflow'
import { propose, installSkills } from './host/provision'
import { onboarding, firstTask, firstProgress } from './host/onboarding'
import { syncDuty } from './host/role-sync'
import { diagnostics } from './host/diagnostics'
import { schedulerSync } from './host/scheduler-sync'
import { fileURLToPath } from 'node:url'
import { createOrcaCli, orcaProfile } from './host/cli'
import { watch, existsSync, type FSWatcher } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { Host, Panels, Role, Bot } from './host/types'
import { locations, withDb, initialize, any, type Row, type Cli } from './engine/store'
import { checkDatabase } from './engine/schema'
import { readCards, snapshot, openChat } from './engine/ledger'
import { recoverHandoff } from './host/recovery'
import { resourceView, saveResources } from './engine/resources'
import { configFailure } from './engine/config-errors'
import { Invalid } from './engine/config'
import { nativeEvent } from './engine/native'
import { library, catalog, mounts, setMount } from './library'

const checkItem = (item: number) => {
  if (!Number.isSafeInteger(item) || item <= 0) throw Error('invalid item')
  return item
}
export async function boardKey(run: Cli) {
  const plugins: Row[] = (await run('plugin', 'list')).plugins
  const matches = plugins.filter(
    (p) =>
      p.pluginKey?.endsWith('.podweft') &&
      p.commands?.some((c: Row) => c.id === 'podweft.open') &&
      p.panels?.some((v: Row) => v.id === 'podweft'),
  )
  const running = matches.filter((p) => p.status === 'running')
  const candidates = running.length ? running : matches
  if (candidates.length !== 1) throw Error('请在 Orca 插件设置中仅启用一份 Podweft')
  return candidates[0].pluginKey
}
export async function showBoard(run: Cli, panels: Pick<Panels, 'post'>, key: string) {
  const result = await run('plugin', 'open', key, '--panel', 'podweft')
  if (result?.opened === false) throw Error('无法打开 Podweft 右侧面板')
  // A new panel already boots the board. A kept panel needs explicit navigation.
  await panels.post('pw.showBoard', {})
  return { opened: true }
}
let dispose: (() => void) | undefined
export default function activate(orca: Host) {
  return start(orca, { ...locations(homedir()), cache: orcaProfile() }, createOrcaCli())
}
export function start(orca: Host, paths: ReturnType<typeof locations>, run: Cli) {
  dispose?.()
  const home = paths.home
  let timer: NodeJS.Timeout | undefined,
    statusTimer: NodeJS.Timeout | undefined,
    subscription: { dispose(): void } | undefined,
    itemTimer: NodeJS.Timeout | undefined,
    watcher: FSWatcher | undefined,
    itemWatcher: FSWatcher | undefined
  let initial: NodeJS.Timeout | undefined
  const dispatchTimers = new Map<number, { deadline: number; timer: NodeJS.Timeout }>()
  let stopped = false
  dispose = () => {
    stopped = true
    for (const entry of dispatchTimers.values()) clearTimeout(entry.timer)
    dispatchTimers.clear()
    clearTimeout(initial)
    clearTimeout(statusTimer)
    clearTimeout(timer)
    clearTimeout(itemTimer)
    watcher?.close()
    itemWatcher?.close()
    subscription?.dispose()
  }
  function available() {
    return !existsSync(paths.db) || withDb(paths.db, (db) => !db.tickets().some((t) => any(t.jobs)))
  }
  function freeze() {
    try {
      snapshot(paths)
    } catch {
      orca.log('用量快照暂不可用')
    }
  }
  let queue: Promise<unknown> = Promise.resolve()
  let pendingBots: Promise<Bot[]> | null = null,
    botCache: Bot[] | null = null,
    checkedAt = 0
  function serial<T>(work: () => Promise<T>) {
    const result = queue.then(work)
    queue = result.catch(() => {})
    return result
  }
  const skillRoot = fileURLToPath(new URL('./skills/rd-orchestrator/', import.meta.url))
  const scheduler = schedulerSync(paths, skillRoot, orca.storage, undefined, () => stopped)
  const syncChanged = () => notify('pw.schedulerChanged', {})
  async function resumeSync() {
    if (await scheduler.resume()) void syncChanged()
  }
  const syncError = () => orca.log('请在能力中心核对待同步的调度器版本。')
  const restored = serial(async () => {
    await scheduler.restore()
    await resumeSync()
  }).catch(syncError)
  const api = library(home, orca.storage, () =>
    scheduler.recordInstall().catch(() => orca.log('调度器已安装，版本记录未保存')),
  )
  const handle = <K extends PanelKey>(key: K, fn: (payload: Payload<K>) => unknown) =>
    orca.panels.handle('pw.' + key, (raw) => {
      // Older panels handle stale role or mount requests as a conflict.
      let payload: Payload<K>
      try {
        payload = decodeRequest(key, raw)
      } catch (err) {
        if (key === 'roleDuty' || key === 'mount') return { conflict: true }
        if (key === 'recovery') return { status: 'changed' }
        if (key === 'workflow') return { ...workflowSettings(paths.db), ...configFailure('workflow_stale') }
        throw err
      }
      return fn(payload)
    })
  const notify = (event: string, data: Row) => Promise.resolve(orca.panels.post(event, data)).catch(() => {})
  const reads = new Map<string, { time: number; ready: boolean; pending: Promise<unknown> }>()
  function cached(key: string, force: boolean, request: () => Promise<unknown>) {
    const old = reads.get(key)
    if (!force && old && (!old.ready || Date.now() - old.time < 15000)) return old.pending
    const cell = { time: Date.now(), ready: false, pending: Promise.resolve<unknown>(null) }
    cell.pending = request().then(
      (value) => {
        cell.ready = true
        return value
      },
      (err) => {
        if (reads.get(key) === cell) reads.delete(key)
        throw err
      },
    )
    reads.set(key, cell)
    if (reads.size > 15) reads.delete(reads.keys().next().value!)
    return cell.pending
  }
  // Local one-shot recheck, never a host poll or a dispatch retry. Reads
  // before the deadline cannot extend it. A successful attach cancels it.
  function watchDispatch(item: number, deadline?: number) {
    const old = dispatchTimers.get(item)
    if (stopped || old?.deadline === deadline) return
    if (old) {
      clearTimeout(old.timer)
      dispatchTimers.delete(item)
    }
    if (deadline === undefined) return
    const timer = setTimeout(
      () => {
        if (stopped || dispatchTimers.get(item)?.timer !== timer) return
        dispatchTimers.delete(item)
        for (const key of reads.keys()) if (key === 'list' || key.startsWith('list:')) reads.delete(key)
        void readRun(item, true)
          .catch(() => orca.log('派工状态暂时无法读取，请刷新后核对原事项。'))
          .finally(() => {
            if (!stopped) void notify('pw.changed', {})
          })
      },
      Math.max(0, deadline - Date.now()),
    )
    dispatchTimers.set(item, { deadline, timer })
  }
  function readRun(item: number, force: boolean) {
    return cached('run:' + checkItem(item), force, async () =>
      readCards(paths, 'run', item, undefined, watchDispatch),
    )
  }
  handle('setupPreview', ({ team }) => onboarding(paths, orca.storage, run, skillRoot, team))
  handle('firstTask', (input) =>
    serial(async () => {
      const result = await firstTask(paths, orca.storage, run, input, skillRoot)
      for (const key of reads.keys()) if (key === 'list' || key.startsWith('list:')) reads.delete(key)
      notify('pw.changed', {})
      return result
    }),
  )
  handle('reviewerOffer', (input) =>
    serial(async () => ({
      result: await requestReviewer(run, orca.storage, await orca.storage.get('configuration'), input),
    })),
  )
  handle('setupOffer', (input) => serial(() => propose(run, orca.storage, input)))
  handle('setupSkills', (input) =>
    serial(async () => {
      const saved = await orca.storage.get('configuration')
      if (!saved || saved.version !== input.version || input.confirmed !== true)
        throw Error('refresh required')
      if (!available()) return { busy: true }
      const [{ bots }, dirs] = await Promise.all([run('bot', 'list'), mounts(home)])
      const selected = saved.settings.teams[input.team]
      const lib = await teamLibrary(paths, orca.storage, selected)
      const result = await installSkills({
        guideFor: (id) =>
          lib.isGuide(id)
            ? async (bot) => {
                const draft = await lib.read(id, false)
                if ('conflict' in (await lib.apply(id, draft.rev, true, bot)))
                  throw Error('review team guide')
              }
            : undefined,
        sharedAllowed: async (bot, id) => {
          if (otherOwners(paths, saved.settings, selected, bot).length) return false
          const draft = await lib.read(id, false)
          return !draft.custom && !draft.extra
        },
        team: saved.settings.templates[input.team],
        bots: bots.map((b: Bot) => ({ ...b, skills: dirs.find((d) => d.id === b.id)?.skills || [] })),
        api,
        mount: (payload) => setMount(home, payload),
        confirmed: true,
      })
      reads.delete('directory')
      botCache = null
      return result
    }),
  )
  handle('initialize', () =>
    serial(async () => {
      const result = initialize(paths)
      watchLedger()
      reads.clear()
      return result
    }),
  )
  handle('list', (input) =>
    cached(input.selected ? 'list:' + input.selected : 'list', !!input.force, async () => {
      let list
      try {
        list = readCards(paths, 'list', undefined, undefined, watchDispatch)
      } catch {
        // Diagnose only a failed read. Never forward raw SQLite/JSON errors
        // or treat an unreadable ledger as an empty new installation.
        const schema = checkDatabase(paths.db, 'state')
        if (schema.status === 'incompatible' || schema.status === 'limited') return { cards: [], schema }
        throw Error('本机台账读取失败，请保留原文件，在安装检查中核对权限、格式和记录。')
      }
      if (input.selected && list && 'cards' in list && list.cards) {
        const cards = list.cards.filter((card) => 'team' in card && card.team === input.selected)
        return { ...list, cards, first: firstProgress(paths, input.selected) }
      }
      const first = firstProgress(paths, input.selected)
      return first ? { ...list, first } : list
    }),
  )
  const scopedCard = (card: unknown, team?: string) =>
    team && (!card || typeof card !== 'object' || !('team' in card) || card.team !== team) ? null : card
  handle('run', async ({ item, force, selected }) => scopedCard(await readRun(item, !!force), selected))
  handle('detail', ({ item, selected }) =>
    scopedCard(readCards(paths, 'detail', checkItem(item), undefined, watchDispatch), selected),
  )
  handle('recovery', (input) =>
    serial(async () => {
      checkItem(input?.item)
      const result = await recoverHandoff(paths, input, run)
      reads.clear()
      if (result.status === 'verified') await notify('pw.changed', {})
      return result
    }),
  )
  handle('resources', () => {
    try {
      return resourceView(paths)
    } catch (e) {
      return e instanceof Invalid ? configFailure(e.code, e.item) : configFailure('config_read')
    }
  })
  handle('resource-save', (payload) =>
    serial(async () => {
      let reply
      try {
        reply = saveResources(paths, payload)
      } catch (e) {
        return e instanceof Invalid ? configFailure(e.code, e.item) : configFailure('config_write')
      }
      if (reply.saved) notify('pw.resourcesChanged', {})
      return reply
    }),
  )
  handle('directory', () =>
    cached('directory', false, async () => {
      const rows = await mounts(home)
      if (!rows.length) throw Error('无法读取本机岗位目录')
      return rows.map((r) => ({ ...r, known: true }))
    }),
  )
  handle('shared', () => mounts(home).then((rows) => rows.map(({ name, shared }) => ({ name, shared }))))
  handle('bots', async (payload) => {
    if (!payload?.refresh && botCache && Date.now() - checkedAt < 15000) return botCache
    if (pendingBots) return pendingBots
    pendingBots = (async () => {
      const [available, bots] = await Promise.all([run('bot', 'list'), mounts(home)])
      botCache = available.bots.map(({ id, name, paused }: Bot) => {
        const mapped = bots.find((b) => b.id === id && b.name === name)
        return {
          id,
          name,
          paused,
          known: !!mapped,
          skills: mapped?.skills || [],
          shared: mapped?.shared || [],
          ...(mapped?.privateSkills ? { privateSkills: mapped.privateSkills } : {}),
        }
      })
      checkedAt = Date.now()
      return botCache!
    })().finally(() => {
      pendingBots = null
    })
    return pendingBots
  })
  handle('diagnostics', async () => {
    await restored
    // A user refresh can recover a missed filesystem event without a poller.
    if (scheduler.status()?.state === 'waiting') {
      watchLedger()
      await serial(resumeSync).catch(syncError)
    }
    const data = await diagnostics(home, skillRoot, orca.storage)
    const pending = scheduler.status()
    return pending ? { ...data, pending } : data
  })
  handle('schedulerPreview', () => scheduler.preview())
  handle('schedulerReviewEntry', ({ rev }) => scheduler.reviewEntry(rev))
  handle('schedulerFile', (input) => scheduler.inspect(input))
  handle('schedulerReset', (input) => serial(() => scheduler.resetFile(input)))
  handle('schedulerApply', (input) =>
    serial(async () => {
      const result = await scheduler.apply(input)
      if (result === 'queued') {
        watchLedger()
        await resumeSync()
      }
      return result
    }),
  )
  handle('schedulerCancel', ({ id }) => serial(() => scheduler.cancel(id)))
  const scoped = (selected: string) => teamLibrary(paths, orca.storage, selected)
  handle('createSkill', ({ id, selected, description }) =>
    serial(async () => (await scoped(selected)).create(id, description)),
  )
  handle('catalog', async ({ selected }) => {
    const lib = selected ? await scoped(selected) : null
    const mounted = await lib?.mountedIds()
    return Promise.all(
      (lib?.ids ?? Object.keys(catalog)).map(async (id) => {
        const name =
          lib?.isGuide(id) && id === 'rd-orchestrator'
            ? '团队调度'
            : Object.hasOwn(catalog, id)
              ? catalog[id as keyof typeof catalog]
              : id
        try {
          const value = lib ? await lib.read(id, false) : await api.read(id)
          return {
            id,
            name,
            custom: value.custom,
            ...('tags' in value
              ? {
                  tags: value.tags,
                  extra: value.extra,
                  guide: value.guide,
                  retained: value.retained || !!mounted?.has(id),
                }
              : {}),
            local: value.local === null ? '缺失' : value.text === value.local ? '一致' : '有差异',
          }
        } catch {
          return { id, name, local: '待核实', retained: true, guide: !!lib?.isGuide(id) }
        }
      }),
    )
  })
  handle('read', async ({ id, selected }) => (selected ? (await scoped(selected)).read(id) : api.read(id)))
  handle('update', (payload) =>
    serial(async () =>
      payload.selected
        ? (await scoped(payload.selected)).update(payload)
        : (await orca.storage.get('configuration'))?.settings?.teams?.length > 1
          ? { conflict: true }
          : api.update(payload),
    ),
  )
  handle('apply', (payload) =>
    serial(async () => {
      if (payload.id === 'rd-orchestrator' ? scheduler.occupied() : !available()) return { busy: true }
      if (!payload.selected && payload.id === 'rd-orchestrator' && payload.missingOnly) {
        const skill = await api.read(payload.id)
        if (scheduler.status() || skill.local !== null || skill.custom) return { conflict: true }
        return api.apply(payload)
      }
      if (payload.selected) {
        const lib = await scoped(payload.selected)
        const result = await lib.apply(payload.id, payload.rev)
        botCache = null
        reads.delete('directory')
        return result
      }
      if ((await orca.storage.get('configuration'))?.settings?.teams?.length > 1) return { conflict: true }
      return api.apply(payload)
    }),
  )
  handle('mount', (payload) =>
    serial(async () => {
      const saved = await orca.storage.get('configuration')
      const team = saved?.settings?.templates?.[payload.team]
      const roles =
        team?.roles ??
        team?.owners?.map((bot: string, i: number) => ({
          id: 'r' + i,
          bot,
          on: team.enabled[i],
          skills: team.skills[i],
        }))
      const role = roles?.find((r: Role) => r.id === payload.role)
      if (
        !role ||
        saved.version !== payload.version ||
        !role.on ||
        !role.bot ||
        role.bot !== payload.botId ||
        role.skills.includes(payload.id) !== payload.attach ||
        roles.some((r: Role) => r.on && r.bot === role.bot && r.skills.includes(payload.id)) !==
          payload.attach
      )
        return { conflict: true }
      if (!available()) return { busy: true }
      const native = await run('bot', 'list')
      if (!native.bots.some((b: Bot) => b.id === payload.botId && !b.paused)) throw Error('unknown bot')
      const selected = saved.settings.teams[payload.team]
      if (otherOwners(paths, saved.settings, selected, payload.botId).length) return { conflict: true }
      const lib = await scoped(selected)
      const item = await lib.read(payload.id)
      if (payload.attach && (item.custom || item.extra || item.guide)) return { conflict: true }
      const result =
        !payload.attach && (await lib.detach(payload.botId, payload.id))
          ? { changed: true }
          : await setMount(home, payload)
      botCache = null
      reads.delete('directory')
      return result
    }),
  )
  handle('language', async (input) => {
    if (input.language) await orca.storage.set('language', input.language)
    return { language: (await orca.storage.get('language')) === 'en' ? 'en' : 'zh' }
  })
  handle('pushPlan', ({ item }) => previewPush(paths.db, checkItem(item)))
  handle('pushConsent', ({ item, digest, confirmed, revoke }) =>
    serial(async () => {
      const out =
        revoke === true
          ? revokePush(paths.db, checkItem(item), digest)
          : authorizePush(paths.db, checkItem(item), digest, confirmed)
      reads.clear()
      notify('pw.changed', {})
      return out
    }),
  )
  handle('teamSettings', async ({ name }) => teamSettings(paths.db, name))
  handle('publishScope', (input) =>
    serial(async () => {
      const saved = await orca.storage.get('configuration')
      const team = saved?.settings?.teams?.[input.team]
      if (team) {
        const roles: Role[] = saved.settings.templates[input.team].roles ?? []
        for (const row of await mounts(home)) {
          if (
            roles.some((r) => r.on && r.bot === row.id) &&
            Object.values(row.privateSkills ?? {}).some((id) => id !== teamKey(saved.settings, team))
          )
            return { revision: input.revision, error: 'conflict' }
        }
      }
      return publishTeam(paths.db, saved, input, (await run('bot', 'list')).bots ?? [])
    }),
  )
  handle('teamAuthority', (input) =>
    serial(async () =>
      teamAuthority(
        paths.db,
        await orca.storage.get('configuration'),
        'team' in input ? input : undefined,
        'selected' in input ? input.selected : undefined,
      ),
    ),
  )
  handle('ticketAuthority', (input) =>
    serial(async () => {
      const reply = ticketAuthority(paths, input)
      if (!('error' in reply)) {
        reads.clear()
        notify('pw.changed', {})
      }
      return reply
    }),
  )
  handle('workflow', (input) =>
    serial(async () => {
      const saved = await orca.storage.get('configuration')
      return workflowSettings(
        paths.db,
        saved,
        'team' in input ? input : undefined,
        'selected' in input ? input.selected : undefined,
      )
    }),
  )
  handle('settings', async () => {
    const saved = structuredClone(await orca.storage.get('configuration'))
    // Resolve the same legacy key as the Skill editor without migrating files on read.
    if (saved?.settings)
      for (const [i, name] of saved.settings.teams.entries())
        saved.settings.templates[i].teamId ??= teamKey(saved.settings, name)
    return {
      profiles: { zh: roleProfiles('zh'), en: roleProfiles('en') },
      ...(saved ?? { version: 0 }),
      selected: (await orca.storage.get('selectedTeam')) ?? 0,
      all: await orca.storage.get('allTeams'),
    }
  })
  handle('roleDuty', (input) =>
    serial(async () => {
      const saved = await orca.storage.get('configuration')
      const role = saved?.settings?.templates?.[input.team]?.roles?.find((r: Role) => r.id === input.role)
      const writing = input.action === 'apply'
      if (
        (saved?.version ?? 0) !== input.version ||
        !input.botId ||
        (saved && role?.bot !== input.botId) ||
        (writing && !role)
      )
        return { conflict: true }
      const bots: Bot[] = (await run('bot', 'list')).bots
      const bot = bots.find((b) => b.id === input.botId)
      if (!bot) throw Error('unknown bot')
      if (writing && !available()) return { busy: true }
      if (writing && otherOwners(paths, saved.settings, saved.settings.teams[input.team], input.botId).length)
        return { conflict: true }
      return syncDuty(home, bot, { ...input, duty: role?.duty })
    }),
  )
  handle('chooseTeam', async ({ index, all }) => {
    await orca.storage.set('allTeams', !!all)
    await orca.storage.set('selectedTeam', index)
    return { selected: index }
  })
  handle('save', ({ version, settings }) =>
    serial(async () => {
      const current = await orca.storage.get('configuration')
      if (version !== (current?.version || 0)) return { conflict: true }
      if (settings.teams.length !== settings.templates.length) throw Error('invalid settings')
      const reason = newBindingIssue(settings.templates, current?.settings?.templates)
      if (reason) return { conflict: true, reason }
      if (!validateIds(settings, current?.settings)) return { conflict: true }
      const next = { version: version + 1, settings }
      await orca.storage.set('configuration', next)
      return { version: next.version }
    }),
  )
  handle('chat', async ({ item, chat }) => {
    if (typeof chat !== 'string' || !/^[a-f0-9-]{36}$/i.test(chat)) return { opened: false }
    return { opened: await openChat(paths, checkItem(item), chat, run) }
  })
  let key: string | undefined
  const openBoard = async () => {
    key ??= await boardKey(run)
    return showBoard(run, orca.panels, key!)
  }
  handle('studio', openBoard)
  handle('teamView', async ({ section }) => {
    await orca.panels.post('pw.showTeam', { section })
    return { section }
  })
  orca.commands.register('podweft.open', async () => {
    await openBoard()
  })
  function watchLedger() {
    if (watcher) return
    try {
      watcher = watch(join(home, '.orca-rd'), { persistent: false }, (_, file) => {
        if (!/^state\.sqlite(?:-wal|-journal)?$/.test(file || '')) return
        reads.clear()
        clearTimeout(initial)
        if (timer) return
        timer = setTimeout(() => {
          timer = undefined
          // The journal can change before COMMIT. Discard any result read
          // in that gap, even if the host misses the final file event.
          reads.clear()
          notify('pw.changed', {})
          freeze()
          if (scheduler.status()?.state === 'waiting') void serial(resumeSync).catch(syncError)
        }, 650)
      })
      initial = setTimeout(freeze, 800)
      watcher.on('error', () => {
        watcher?.close()
        watcher = undefined
      })
    } catch {
      /* The panel also offers a refresh button before initial setup. */
    }
  }
  watchLedger()
  // Terminal activity is only an invalidation hint. It cannot release work,
  // dispatch a message, or stand in for a verified native item transition.
  try {
    if (!orca.grantedCapabilities || orca.grantedCapabilities.includes('agent:read'))
      subscription = orca.events?.on('agent.status.changed', (event) => {
        if (stopped || !['working', 'waiting', 'blocked', 'done'].includes(event?.state)) return
        if (!existsSync(paths.db)) return
        reads.clear()
        if (timer || itemTimer || statusTimer) return
        statusTimer = setTimeout(() => {
          statusTimer = undefined
          notify('pw.changed', {})
        }, 650)
      })
  } catch {
    // Older hosts still have both file watchers and manual refresh.
  }
  let reconciling = false,
    changedAgain = false
  async function reconcileNative() {
    if (stopped) return
    if (reconciling) {
      changedAgain = true
      return
    }
    reconciling = true
    try {
      do {
        changedAgain = false
        try {
          const result = await nativeEvent(paths, run)
          if (stopped) return
          if (result.unavailable || result.held?.length)
            orca.log('原生事项仍有占用或证据不足，保留工作区待核实。')
          if (result.released?.length) {
            reads.clear()
            notify('pw.changed', {})
          }
        } catch {
          // Handle an event received during this attempt even when it failed.
          // Without a new event we never repeat an uncertain notification.
          if (!stopped) orca.log('原生事项核对或通知结果待确认。请在原负责人会话核实后再续办。')
        }
      } while (changedAgain && !stopped)
    } finally {
      reconciling = false
    }
  }
  try {
    itemWatcher = watch(paths.cache, { persistent: false }, (_, file) => {
      if (!/^bot-items\.sqlite(?:-wal|-journal)?$/.test(file || '')) return
      reads.clear()
      if (itemTimer) return
      itemTimer = setTimeout(() => {
        itemTimer = undefined
        notify('pw.changed', {})
        void reconcileNative()
      }, 650)
    })
    itemWatcher.on('error', () => itemWatcher?.close())
  } catch {
    // Manual refresh also checks the current native status.
  }
}
export function deactivate() {
  dispose?.()
  dispose = undefined
}
