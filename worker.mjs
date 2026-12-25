import { inventory, propose, installSkills } from './provision.mjs'
import { execFile } from 'node:child_process'
import { watch } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { library, catalog, mounts, setMount } from './library.mjs'

const execute = promisify(execFile),
  home = homedir()
const cli =
  process.env.ORCA_CLI_COMMAND ||
  join(process.env.LOCALAPPDATA || join(home, 'AppData', 'Local'), 'Programs/orca/resources/bin/orca.exe')
const here = (f) => fileURLToPath(new URL(f, import.meta.url))
const options = { encoding: 'utf8', windowsHide: true, timeout: 18000, maxBuffer: 16 * 1024 * 1024 }
async function local(op, ...argv) {
  const input = op === 'resource-save' ? JSON.stringify(argv.shift()) : null
  const args = ['-I', '-B', '-X', 'utf8', here('./bridge.py'), op, ...argv]
  for (const python of [join(home, '.local', 'bin', 'python3.11.exe'), 'python3.11', 'python']) {
    try {
      const call = execute(python, args, options)
      if (input !== null) {
        call.child.stdin.on('error', () => {})
        call.child.stdin.end(input, 'utf8')
      }
      return JSON.parse((await call).stdout)
    } catch (e) {
      if (e.code !== 'ENOENT') break
    }
  }
  throw Error('无法读取台账，请检查 Python 3.11 和本地配置。')
}
async function orcaCli(...argv) {
  const result = JSON.parse((await execute(cli, [...argv, '--json'], options)).stdout)
  if (!result.ok) throw Error('Orca CLI unavailable')
  return result.result
}
const checkItem = (item) => {
  if (!Number.isSafeInteger(item) || item <= 0) throw Error('invalid item')
  return String(item)
}
export async function boardKey(run) {
  const { plugins } = await run('plugin', 'list')
  const matches = plugins.filter(
    (p) =>
      p.pluginKey?.endsWith('.podweft') &&
      p.commands?.some((c) => c.id === 'podweft.open') &&
      p.panels?.some((v) => v.id === 'podweft'),
  )
  const running = matches.filter((p) => p.status === 'running')
  const candidates = running.length ? running : matches
  if (candidates.length !== 1) throw Error('请在 Orca 插件设置中仅启用一份 Podweft')
  return candidates[0].pluginKey
}
export async function showBoard(run, panels, key) {
  const result = await run('plugin', 'open', key, '--panel', 'podweft')
  if (result?.opened === false) throw Error('无法打开 Podweft 右侧面板')
  // A new panel already boots the board. A kept panel needs explicit navigation.
  await panels.post('pw.showBoard', {})
  return { opened: true }
}
let timer, watcher
export default function activate(orca) {
  let queue = Promise.resolve()
  let pendingBots,
    botCache = null,
    checkedAt = 0
  function serial(work) {
    const result = queue.then(work)
    queue = result.catch(() => {})
    return result
  }
  const api = library(home, orca.storage)
  const handle = (key, fn) => orca.panels.handle('pw.' + key, fn)
  const notify = (event, data) => Promise.resolve(orca.panels.post(event, data)).catch(() => {})
  const reads = new Map()
  function cached(key, force, request) {
    const old = reads.get(key)
    if (old && (!old.ready || (!force && Date.now() - old.time < 15000))) return old.pending
    const cell = { time: Date.now(), ready: false }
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
    if (reads.size > 15) reads.delete(reads.keys().next().value)
    return cell.pending
  }
  handle('setupPreview', async () => {
    const { bots } = await orcaCli('bot', 'list')
    const rows = inventory(bots)
    const last = await orca.storage.get('setup-pending')
    const pending = rows.some((r) => r.state === 'missing' && last?.key?.includes(r.id))
    return { rows, hosts: bots.filter((b) => !b.paused).map(({ name, id }) => ({ name, id })), pending }
  })
  handle('setupOffer', (input) => serial(() => propose(orcaCli, orca.storage, input)))
  handle('setupSkills', (input) =>
    serial(async () => {
      const saved = await orca.storage.get('configuration')
      if (!saved || saved.version !== input.version || input.confirmed !== true)
        throw Error('refresh required')
      if ((await local('available')) !== true) return { busy: true }
      const [{ bots }, dirs] = await Promise.all([orcaCli('bot', 'list'), mounts(home)])
      const result = await installSkills({
        team: saved.settings.templates[input.team],
        bots: bots.map((b) => ({ ...b, skills: dirs.find((d) => d.id === b.id)?.skills || [] })),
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
      const result = await local('initialize')
      watchLedger()
      reads.clear()
      return result
    }),
  )
  handle('list', (input) => cached('list', input?.force, () => local('list')))
  handle('run', ({ item, force }) =>
    cached('run:' + checkItem(item), force, () => local('run', String(item))),
  )
  handle('detail', ({ item }) => local('detail', checkItem(item)))
  handle('resources', () => local('resources'))
  handle('resource-save', (payload) =>
    serial(async () => {
      if (payload?.confirmed !== true || !['project', 'pool', 'env', 'account'].includes(payload.kind))
        throw Error('invalid operation')
      const reply = await local('resource-save', payload)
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
      const [available, bots] = await Promise.all([orcaCli('bot', 'list'), mounts(home)])
      botCache = available.bots.map(({ id, name, paused }) => {
        const mapped = bots.find((b) => b.id === id && b.name === name)
        return {
          id,
          name,
          paused,
          known: !!mapped,
          skills: mapped?.skills || [],
          shared: mapped?.shared || [],
        }
      })
      checkedAt = Date.now()
      return botCache
    })().finally(() => {
      pendingBots = null
    })
    return pendingBots
  })
  handle('catalog', async () =>
    Promise.all(
      Object.entries(catalog).map(async ([id, name]) => {
        try {
          const value = await api.read(id)
          return {
            id,
            name,
            custom: value.custom,
            local: value.local === null ? '缺失' : value.text === value.local ? '一致' : '有差异',
          }
        } catch {
          return { id, name, local: '待核实' }
        }
      }),
    ),
  )
  handle('read', ({ id }) => api.read(id))
  handle('update', (payload) => serial(() => api.update(payload)))
  handle('apply', (payload) =>
    serial(async () => {
      if (payload.confirmed !== true) throw Error('confirm required')
      if ((await local('available')) !== true) return { busy: true }
      return api.apply(payload)
    }),
  )
  handle('mount', (payload) =>
    serial(async () => {
      const saved = await orca.storage.get('configuration')
      const team = saved?.settings?.templates?.[payload.team]
      const roles =
        team?.roles ??
        team?.owners?.map((bot, i) => ({ id: 'r' + i, bot, on: team.enabled[i], skills: team.skills[i] }))
      const role = roles?.find((r) => r.id === payload.role)
      if (
        !role ||
        saved.version !== payload.version ||
        !role.on ||
        !role.bot ||
        role.bot !== payload.botId ||
        role.skills.includes(payload.id) !== payload.attach ||
        roles.some((r) => r.on && r.bot === role.bot && r.skills.includes(payload.id)) !== payload.attach
      )
        return { conflict: true }
      if ((await local('available')) !== true) return { busy: true }
      const native = await orcaCli('bot', 'list')
      if (!native.bots.some((b) => b.id === payload.botId && !b.paused)) throw Error('unknown bot')
      const result = await setMount(home, payload)
      botCache = null
      reads.delete('directory')
      return result
    }),
  )
  handle('language', async (input) => {
    if (['zh', 'en'].includes(input?.language)) await orca.storage.set('language', input.language)
    return { language: (await orca.storage.get('language')) === 'en' ? 'en' : 'zh' }
  })
  handle('settings', async () => ({
    ...((await orca.storage.get('configuration')) || { version: 0 }),
    selected: (await orca.storage.get('selectedTeam')) ?? 0,
  }))
  handle('chooseTeam', async ({ index }) => {
    if (!Number.isSafeInteger(index) || index < 0) throw Error('invalid team')
    await orca.storage.set('selectedTeam', index)
    return { selected: index }
  })
  handle('save', ({ version, settings }) =>
    serial(async () => {
      const current = await orca.storage.get('configuration')
      if (version !== (current?.version || 0)) return { conflict: true }
      if (
        !Array.isArray(settings?.teams) ||
        !Array.isArray(settings?.templates) ||
        settings.teams.length !== settings.templates.length
      )
        throw Error('invalid settings')
      const next = { version: version + 1, settings }
      await orca.storage.set('configuration', next)
      return { version: next.version }
    }),
  )
  handle('chat', async ({ item, chat }) => {
    if (typeof chat !== 'string' || !/^[a-f0-9-]{36}$/i.test(chat)) return { opened: false }
    return local('open', checkItem(item), chat)
  })
  let key
  const openBoard = async () => {
    key ??= await boardKey(orcaCli)
    return showBoard(orcaCli, orca.panels, key)
  }
  handle('studio', openBoard)
  handle('teamView', async ({ section }) => {
    if (!['organization', 'roles', 'skills', 'metrics'].includes(section)) throw Error('unknown section')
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
        if (!/^state\.sqlite(?:-wal)?$/.test(file || '')) return
        reads.clear()
        if (timer) return
        timer = setTimeout(() => {
          timer = null
          notify('pw.changed', {})
          local('snapshot').catch(() => {})
        }, 650)
      })
      local('snapshot').catch(() => {})
      watcher.on('error', () => {
        watcher?.close()
        watcher = null
      })
    } catch {
      /* The panel also offers a refresh button before initial setup. */
    }
  }
  watchLedger()
}
export function deactivate() {
  clearTimeout(timer)
  timer = null
  watcher?.close()
  watcher = null
}
