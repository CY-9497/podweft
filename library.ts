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
export const catalog = {
  'rd-orchestrator': '研发调度',
  'context-manager': '上下文管理',
  'resource-manager': '资源管理',
  'requirement-manager': '需求管理',
  'approval-manager': '审批管理',
  'architecture-design': '架构设计',
  'implementation-plan': '实施计划',
  'prototype-design': '原型设计',
  'project-onboarding': '项目接手',
  'code-review': '代码审查',
  'quality-gate': '质量验收',
  'environment-diagnosis': '环境诊断',
  'fault-diagnosis': '故障诊断',
  'task-recovery': '任务恢复',
  'progress-report': '进度汇报',
  'opensource-integration': '开源集成',
}
const digest = (text: string) => createHash('sha256').update(text).digest('hex')
const normalize = (text: string) => text.replace(/^\uFEFF/, '').replaceAll('\r\n', '\n')
const pathFor = (folder: string, id: string) => join(folder, id, 'SKILL.md')
const valid = (id: unknown) => typeof id === 'string' && Object.hasOwn(catalog, id)
async function maybe(f: string) {
  try {
    return normalize(await readFile(f, 'utf8'))
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw e
  }
}
export function check(id: string, raw: unknown) {
  if (!valid(id) || typeof raw !== 'string' || raw.length > 58000) throw Error('invalid skill')
  const text = normalize(raw)
  const parts = /^---\n([\s\S]*?)\n---\n([\s\S]+)$/.exec(text)
  if (
    !parts ||
    !parts[2].trim() ||
    parts[1].match(/^name:[ \t]*(.+)$/m)?.[1].trim() !== id ||
    !/^description:[ \t]+\S/m.test(parts[1]) ||
    parts[1].match(/^name:/gm)?.length !== 1 ||
    parts[1].match(/^description:/gm)?.length !== 1
  )
    throw Error('invalid metadata')
  return text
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
      for (const id of Object.keys(catalog)) {
        const m = await realpath(pathFor(join(base, 'skills'), id)).catch(() => null)
        if (!m) continue
        skills.push(id)
        if (m === (await realpath(pathFor(join(home, '.agents', 'skills'), id)).catch(() => null)))
          shared.push(id)
      }
      rows.push({ name: bot.name, id: bot.id, skills, shared })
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
  const agents = join(home, '.orca', 'bots')
  const roots = []
  for (const entry of await readdir(agents, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const root = join(agents, entry.name)
    try {
      if (JSON.parse(await readFile(join(root, 'bot.json'), 'utf8')).id === botId) roots.push(root)
    } catch {
      /* Unrelated Bot */
    }
  }
  if (roots.length !== 1) throw Error('unknown Bot')
  const dir = join(roots[0], 'skills'),
    local = join(home, '.agents', 'skills', id),
    link = join(dir, id)
  if ((await realpath(roots[0])) !== roots[0] || (await realpath(local)) !== local)
    throw Error('unexpected path')
  if (!(await maybe(join(local, 'SKILL.md')))) throw Error('missing skill')
  if (attach) await mkdir(dir, { recursive: true })
  if ((await realpath(dir)) !== dir) throw Error('redirected directory')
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
