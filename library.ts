import { check, skillId, valid, normalize } from './engine/skill-contract'
export { catalog, check, skillId } from './engine/skill-contract'
import type { Storage, Input, Mount } from './host/types'
import {
  readFile,
  readdir,
  realpath,
  lstat,
  mkdir,
  writeFile,
  rename,
  unlink,
  cp,
  symlink,
} from 'node:fs/promises'
import { join, dirname, relative, isAbsolute } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('./skills/', import.meta.url))
export const skillRoot = root
const digest = (text: string) => createHash('sha256').update(text).digest('hex')
const pathFor = (folder: string, id: string) => join(folder, id, 'SKILL.md')
async function maybe(f: string) {
  try {
    return normalize(await readFile(f, 'utf8'))
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw e
  }
}
export async function mounts(home: string) {
  const dir = join(home, '.orca', 'bots'),
    rows = []
  for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    if (!entry.isDirectory()) continue
    try {
      const base = join(dir, entry.name)
      const bot = JSON.parse(await readFile(join(base, 'bot.json'), 'utf8'))
      if (!bot.name || !bot.id) continue
      const skills = [],
        shared = []
      const privateSkills: Record<string, string> = {}
      const installed = await readdir(join(base, 'skills')).catch(() => [])
      for (const id of installed.filter((name) => valid(name) || skillId(name))) {
        const m = await realpath(pathFor(join(base, 'skills'), id)).catch(() => null)
        if (!m) continue
        const rel = relative(join(home, '.orca-rd', 'teams'), m).split(/[\\/]/)
        if (
          rel.length === 4 &&
          /^[a-f0-9]{32}$/.test(rel[0]) &&
          rel[1] === 'skills' &&
          rel[2] === id &&
          rel[3] === 'SKILL.md'
        )
          privateSkills[id] = rel[0]
        else if (!valid(id)) continue
        skills.push(id)
        if (m === (await realpath(pathFor(join(home, '.agents', 'skills'), id)).catch(() => null)))
          shared.push(id)
      }
      rows.push({
        name: bot.name,
        id: bot.id,
        skills,
        shared,
        ...(Object.keys(privateSkills).length ? { privateSkills } : {}),
      })
    } catch {
      /* Missing or unreadable local descriptor. */
    }
  }
  return rows
}

export function library(home: string, storage: Storage, onSchedulerInstall?: () => Promise<void>) {
  const active = join(home, '.agents', 'skills')
  async function read(id: string) {
    if (!valid(id)) throw Error('unknown')
    const builtin = check(id, await maybe(pathFor(root, id)))
    const f = pathFor(active, id)
    const resolved = await realpath(f).catch(() => null)
    const rel = resolved ? relative(active, resolved) : ''
    if (resolved && (isAbsolute(rel) || rel.startsWith('..') || rel !== join(id, 'SKILL.md')))
      throw Error('external link')
    const local = await maybe(f)
    const override = await storage.get('skill.' + id)
    const text = override?.text ?? builtin
    return {
      id,
      builtin,
      text,
      local,
      custom: text !== builtin,
      rev: digest(JSON.stringify([builtin, local, text])),
    }
  }
  async function update({
    id,
    rev,
    op,
    text,
  }: {
    id: string
    rev: string
    op: string
    text?: string | null
  }) {
    const current = await read(id)
    if (!rev || rev !== current.rev) return { conflict: true }
    if (op === 'reset') await storage.delete('skill.' + id)
    else if (op === 'save') {
      const clean = check(id, text)
      if (clean === current.builtin) await storage.delete('skill.' + id)
      else await storage.set('skill.' + id, { text: clean })
    } else throw Error('invalid operation')
    return read(id)
  }
  async function apply({ id, rev, confirmed, missingOnly }: Input) {
    const value = await read(id)
    if (!confirmed || rev !== value.rev || (missingOnly && value.local !== null)) return { conflict: true }
    const text = check(id, value.text),
      target = pathFor(active, id)
    await mkdir(active, { recursive: true })
    if ((await realpath(active)) !== active) throw Error('redirected skill root')
    if (value.local === null) {
      if (await lstat(dirname(target)).catch(() => null)) throw Error('existing skill directory')
      const stage = join(active, '.podweft-' + randomUUID())
      await cp(join(root, id), stage, { recursive: true, force: false, errorOnExist: true })
      await writeFile(join(stage, 'SKILL.md'), text)
      await rename(stage, dirname(target))
      if (id === 'rd-orchestrator') await onSchedulerInstall?.()
    } else if (text !== value.local) {
      const tmp = target + '.' + randomUUID() + '.tmp'
      try {
        await writeFile(tmp, text, { flag: 'wx' })
        if ((await read(id)).rev !== rev) return { conflict: true }
        await rename(tmp, target)
      } finally {
        await unlink(tmp).catch(() => {})
      }
    }
    return read(id)
  }
  return { read, update, apply }
}
// Only change one exact directory link. Never traverse or delete a bot-owned skill.
export async function setMount(home: string, { botId, id, attach, confirmed }: Mount) {
  if (!valid(id) || confirmed !== true || typeof attach !== 'boolean' || typeof botId !== 'string')
    throw Error('invalid request')
  const dir = await botSkills(home, botId, attach)
  const local = join(home, '.agents', 'skills', id),
    link = join(dir, id)
  if ((await realpath(local)) !== local) throw Error('unexpected path')
  if (!(await maybe(join(local, 'SKILL.md')))) throw Error('missing skill')
  const stat = await lstat(link).catch((e) => {
    if (e.code !== 'ENOENT') throw e
  })
  if (attach) {
    if (stat) throw Error('already exists')
    await symlink(local, link, process.platform === 'win32' ? 'junction' : 'dir')
  } else {
    if (!stat?.isSymbolicLink() || (await realpath(link)) !== local) throw Error('not shared')
    await unlink(link)
  }
  return { changed: true }
}

export async function botSkills(home: string, botId: string, create = false) {
  const agents = join(home, '.orca', 'bots')
  const roots: string[] = []
  for (const entry of await readdir(agents, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const base = join(agents, entry.name)
    try {
      if (JSON.parse(await readFile(join(base, 'bot.json'), 'utf8')).id === botId) roots.push(base)
    } catch {
      /* unrelated Bot */
    }
  }
  if (roots.length !== 1 || (await realpath(roots[0])) !== roots[0]) throw Error('unknown Bot')
  const dir = join(roots[0], 'skills')
  if (create) await mkdir(dir, { recursive: true })
  if ((await realpath(dir)) !== dir) throw Error('redirected directory')
  return dir
}
