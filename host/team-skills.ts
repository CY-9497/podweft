import { botSkills, catalog, check, library, mounts, skillId, skillRoot as bundled } from '../library'
import { existsSync } from 'node:fs'
import {
  lstat,
  realpath,
  mkdir,
  symlink,
  unlink,
  readFile,
  rename,
  cp,
  writeFile,
  rm,
} from 'node:fs/promises'
import { join } from 'node:path'
import { digest, uid, withDb, type Paths } from '../engine/store'
import { publishedTeams } from '../engine/team-scope'
import type { Settings, Storage } from './types'

const symlinkType = process.platform === 'win32' ? 'junction' : 'dir'
const info = (path: string) =>
  lstat(path).catch((e) => {
    if (e.code !== 'ENOENT') throw e
    return null
  })
export const legacyId = (name: string) => digest('podweft:team:' + name).slice(0, 32)
type Ids = { teams: string[]; templates: { teamId?: string }[] }
export function teamKey(settings: Ids, name: string) {
  const id = settings.templates[settings.teams.indexOf(name)]?.teamId ?? legacyId(name)
  if (!/^[a-f0-9]{32}$/.test(id)) throw Error('invalid team')
  return id
}
export function validateIds(settings: Ids, prior?: Ids) {
  const keys = new Set<string>()
  for (const [index, name] of settings.teams.entries()) {
    const template = settings.templates[index]
    const id = template.teamId ?? legacyId(name)
    if (!name.trim() || settings.teams.indexOf(name) !== index || keys.has(id) || !/^[a-f0-9]{32}$/.test(id))
      return false
    if (prior?.teams.includes(name) && id !== teamKey(prior, name)) return false
    if (prior?.teams.some((priorName, k) => priorName !== name && prior.templates[k].teamId === id))
      return false
    keys.add(id)
    template.teamId = id
  }
  return !prior || prior.teams.every((name) => settings.teams.includes(name))
}

export function otherOwners(paths: Paths, settings: Settings, selected: string, bot: string) {
  const others = new Set(
    settings.teams.filter(
      (name, k) => name !== selected && settings.templates[k].roles?.some((r) => r.bot === bot),
    ),
  )
  if (existsSync(paths.db))
    withDb(paths.db, (db) => {
      const live = db.all(
        "SELECT DISTINCT json_extract(data,'$.teamScope') scope FROM tickets WHERE json_extract(data,'$.stage') NOT IN ('done','canceled') AND json_extract(data,'$.teamScope') IS NOT NULL",
      )
      for (const scope of [
        ...publishedTeams(db),
        ...live.map((row) => JSON.parse(row.scope) as import('../engine/role-binding').TeamScope),
      ])
        if (scope.team !== selected && Object.values(scope.bots).some((binding) => binding.id === bot))
          others.add(scope.team)
    })
  return [...others]
}

type Draft = { text?: string; tags?: string[]; initial?: string }
const own = (id: string) => Object.hasOwn(catalog, id)
export const businessGuides: ReadonlySet<string> = new Set([
  'context-manager',
  'resource-manager',
  'progress-report',
  'task-recovery',
  'approval-manager',
  'rd-orchestrator',
])
const builtTags = (id: string) => (businessGuides.has(id) ? ['通用协作'] : ['研发'])
const generalFolder = join(bundled, '..', 'general-guides')
export async function teamLibrary(paths: Paths, storage: Storage, selected: string) {
  const saved = (await storage.get('configuration')) as { version: number; settings: Settings } | undefined
  const settings = saved?.settings ?? { teams: [selected], templates: [{ roles: [] }] }
  const index = settings.teams.indexOf(selected)
  if (index < 0) throw Error('unknown team')
  const team = settings.templates[index],
    key = teamKey(settings, selected)
  const isGuide = (id: string) => !!team.general && businessGuides.has(id)
  const prefix = 'teamSkills.' + key
  const drafts: Record<string, Draft> = structuredClone((await storage.get(prefix)) ?? {})
  const base = library(paths.home, storage)
  const folder = join(paths.base, 'teams', key, 'skills')
  const targets = (id: string) => [
    ...new Set(team.roles?.filter((r) => r.on && r.bot && r.skills.includes(id)).map((r) => r.bot) ?? []),
  ]
  const ids = [...new Set([...Object.keys(catalog), ...Object.keys(drafts)])]
  const tags = (id: string) => drafts[id]?.tags ?? (own(id) ? builtTags(id) : ['自定义'])
  async function create(id: string, description: string) {
    if (
      !skillId(id) ||
      Object.hasOwn(Object.prototype, id) ||
      ids.includes(id) ||
      !description.trim() ||
      description.length > 240 ||
      /[\r\n]/.test(description)
    )
      return { created: false }
    drafts[id] = {
      initial:
        '---\nname: ' +
        id +
        '\ndescription: ' +
        JSON.stringify(description.trim()) +
        '\n---\n\n' +
        description.trim() +
        '\n',
    }
    await storage.set(prefix, drafts)
    return { created: true }
  }
  async function read(id: string, details = true) {
    if (!skillId(id) || !ids.includes(id)) throw Error('unknown skill')
    // General teams keep the same stable dispatch IDs but never inherit an engineering prompt.
    const guide = isGuide(id)
    const original = own(id) && !guide ? await base.read(id) : null
    const builtin = guide
      ? check(id, await readFile(join(generalFolder, id + '.md'), 'utf8'))
      : (original?.builtin ?? drafts[id]?.initial)
    if (!builtin) throw Error('missing skill')
    // Existing global overrides remain a read-only inherited baseline.
    const inherited = original?.text ?? builtin
    const text = drafts[id]?.text ?? inherited
    const dest = targets(id)
    const file = join(folder, id, 'SKILL.md')
    const activePath = await realpath(file).catch((e) => {
      if (e.code !== 'ENOENT') throw e
      return null
    })
    if (activePath && activePath !== file) throw Error('redirected skill file')
    const active = activePath ? await readFile(activePath, 'utf8') : null
    const local = guide ? active : (original?.local ?? null)
    const value = {
      id,
      guide,
      retained: !!team.general && (Object.hasOwn(drafts, id) || active !== null),
      text,
      builtin: inherited,
      local,
      extra: !own(id),
      custom: text !== inherited,
      inherited: !!original?.custom,
      tags: tags(id),
      rev: digest(JSON.stringify([key, id, guide, text, inherited, local, tags(id), dest, active])),
    }
    if (!details) return value
    const bots = await mounts(paths.home)
    const conflicts = dest.flatMap((bot) => otherOwners(paths, settings, selected, bot))
    for (const bot of bots)
      if (bot.privateSkills?.[id] === key && !dest.includes(bot.id)) conflicts.push(bot.name)

    const names = dest.map((bot) => bots.find((b) => b.id === bot)?.name ?? bot)

    const applied =
      !!dest.length &&
      dest.every((bot) => {
        const b = bots.find((row) => row.id === bot)
        return b?.privateSkills?.[id] === key
          ? active === text
          : !guide && !!b?.shared.includes(id) && local === text
      })
    return { ...value, applied, targets: names, conflicts: [...new Set(conflicts)] }
  }
  async function update(x: { id: string; rev: string; op: string; text?: string | null; tags?: string[] }) {
    const { id, rev, op } = x
    const before = await read(id, false)
    if (rev !== before.rev) return { conflict: true }
    const entry = { ...drafts[id] }
    if (op === 'reset') {
      delete entry.text
      delete entry.tags
    } else if (op === 'save') {
      const text = check(id, x.text, true)
      if (text !== before.builtin) entry.text = text
      else delete entry.text
      if (x.tags) entry.tags = [...new Set(x.tags.map((x) => x.trim()).filter(Boolean))]
    } else throw Error('unknown op')
    if (Object.keys(entry).length) drafts[id] = entry
    else delete drafts[id]
    await storage.set(prefix, drafts)
    return read(id)
  }
  async function apply(id: string, rev: string, missingOnly = false, onlyBot?: string) {
    const current = await read(id)
    const dest = targets(id)
    if (current.rev !== rev || !dest.length || !('conflicts' in current) || current.conflicts?.length)
      return { conflict: true }
    if (
      missingOnly &&
      (!current.guide || current.custom || (current.local !== null && current.local !== current.text))
    )
      return { conflict: true }
    if (onlyBot && (!missingOnly || !dest.includes(onlyBot))) return { conflict: true }
    const text = check(id, current.text, true)
    const shared = join(paths.home, '.agents', 'skills', id)
    const privateDir = join(folder, id)
    const links: { path: string; original: string | null }[] = []
    for (const bot of onlyBot ? [onlyBot] : dest) {
      const path = join(await botSkills(paths.home, bot, true), id)
      const stat = await info(path)
      if (stat && (missingOnly || !stat.isSymbolicLink())) return { conflict: true }
      const original = stat ? await realpath(path) : null
      if (original && original !== privateDir && original !== shared) return { conflict: true }
      links.push({ path, original })
    }
    for (const dir of [paths.base, join(paths.base, 'teams'), join(paths.base, 'teams', key), folder]) {
      await mkdir(dir, { recursive: true })
      if ((await realpath(dir)) !== dir) throw Error('redirected skill directory')
    }
    const old = await info(privateDir)
    if (old && (!old.isDirectory() || (await realpath(privateDir)) !== privateDir)) return { conflict: true }
    if (missingOnly && old && current.local === null) return { conflict: true }
    const stage = join(folder, '.stage-' + uid())
    const prior = join(folder, '.prior-' + uid())
    const changed: typeof links = []
    let swapped = false
    try {
      // During setup, adding a second recipient must not rewrite the first one's guide.
      if (!missingOnly || !old) {
        if (old || (own(id) && !current.guide))
          await cp(old ? privateDir : join(bundled, id), stage, { recursive: true, verbatimSymlinks: true })
        else await mkdir(stage)
        if ((await info(join(stage, 'SKILL.md')))?.isSymbolicLink()) throw Error('external file')
        await writeFile(join(stage, 'SKILL.md'), text)
        if (current.guide && id === 'rd-orchestrator') {
          const refs = join(stage, 'references')
          await mkdir(refs, { recursive: true })
          if ((await realpath(refs)) !== refs) throw Error('external references')
          const route = join(refs, 'routing.md')
          // Older private copies include the bundled engineering routing note. Replace
          // only an exact stock copy, leaving any user-maintained references in place.
          const existing = await info(route)
          if (!existing)
            await cp(join(generalFolder, 'routing.md'), route, { force: false, errorOnExist: true })
          else if (
            existing.isFile() &&
            (await readFile(route)).equals(await readFile(join(bundled, id, 'references', 'routing.md')))
          )
            await writeFile(route, await readFile(join(generalFolder, 'routing.md')))
        }
        if (old) await rename(privateDir, prior)
        await rename(stage, privateDir)
        swapped = true
      }
      for (const link of links) {
        if (link.original === privateDir) continue
        if (link.original) await unlink(link.path)
        changed.push(link)
        await symlink(privateDir, link.path, symlinkType)
      }
    } catch (error) {
      for (const link of changed.reverse()) {
        if ((await realpath(link.path).catch(() => null)) === privateDir) await unlink(link.path)
        if (link.original) await symlink(link.original, link.path, symlinkType)
      }
      if (swapped) await rename(privateDir, stage)
      if (old && (await info(prior))) await rename(prior, privateDir)
      throw error
    } finally {
      await rm(stage, { force: true, recursive: true })
    }
    if (old && swapped) await rm(prior, { recursive: true })
    return read(id)
  }
  async function detach(botId: string, id: string) {
    if (!ids.includes(id) || !skillId(id)) throw Error('unknown skill')
    const link = join(await botSkills(paths.home, botId), id)
    const stat = await info(link)
    if (!stat?.isSymbolicLink() || (await realpath(link)) !== join(folder, id)) return false
    await unlink(link)
    return true
  }
  async function mountedIds() {
    const ids = new Set<string>()
    if (team.general)
      for (const bot of await mounts(paths.home)) {
        if (team.roles.some((r) => r.bot === bot.id)) for (const id of bot.skills) ids.add(id)
      }
    return ids
  }
  return { ids, key, create, read, update, apply, detach, isGuide, mountedIds }
}
