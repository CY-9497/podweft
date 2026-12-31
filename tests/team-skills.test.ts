import { it, expect } from 'vitest'
import { join } from 'node:path'
import { mkdirSync, writeFileSync, readFileSync, realpathSync, existsSync, symlinkSync } from 'node:fs'
import { sandbox } from './fixture'
import { library, setMount, mounts } from '../library'
import { teamLibrary, validateIds } from '../host/team-skills'
import type { Settings } from '../host/types'

async function fixture() {
  const p = sandbox()
  const id = 'context-manager'
  const settings: Settings = {
    teams: ['研发', '运营'],
    templates: ['a', 'b'].map((bot) => ({
      roles: [{ id: 'r1', name: '编辑', bot, on: true, group: 'g', icon: '', duty: '', skills: [id] }],
    })),
  }
  expect(validateIds(settings)).toBe(true)
  const records = new Map<string, unknown>([['configuration', { version: 1, settings }]])
  const data = {
    get: async (k: string) => records.get(k),
    set: async (k: string, v: unknown) => records.set(k, v),
    delete: async (k: string) => records.delete(k),
  }
  const global = library(p.home, data)
  const base = await global.read(id)
  await global.apply({ id, confirmed: true, rev: base.rev })
  const path = (bot: string, name = id) => join(p.home, '.orca', 'bots', bot, 'skills', name, 'SKILL.md')
  for (const bot of ['a', 'b']) {
    const dir = join(p.home, '.orca', 'bots', bot)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'bot.json'), JSON.stringify({ name: bot, id: bot }))
    await setMount(p.home, { id, botId: bot, confirmed: true, attach: true })
  }
  return { p, settings, data, global, id, path, team: (k: number) => teamLibrary(p, data, settings.teams[k]) }
}
it('isolates draft tags, real directory links, reset and reapply across teams', async () => {
  const { p, settings, id, path, team, global } = await fixture()
  const a = await team(0),
    b = await team(1)
  const base = await b.read(id)
  const saved = await b.update({
    id,
    op: 'save',
    rev: base.rev,
    text: base.text + '\nOnly B',
    tags: ['运营', '写作'],
  })
  if ('conflict' in saved) throw Error()
  expect((await a.read(id)).custom).toBe(false)
  expect((await (await team(1)).read(id)).tags).toEqual(['运营', '写作'])
  expect(readFileSync(path('b'), 'utf8')).not.toContain('Only B')
  const installed = await b.apply(id, saved.rev)
  expect(installed).toMatchObject({ applied: true })
  if ('conflict' in installed) throw Error()
  expect(await b.apply(id, saved.rev)).toEqual({ conflict: true })
  expect(readFileSync(path('b'), 'utf8')).toContain('Only B')
  expect(readFileSync(path('a'), 'utf8')).not.toContain('Only B')
  expect(realpathSync.native(path('b'))).not.toBe(realpathSync.native(path('a')))
  expect((await mounts(p.home)).find((r) => r.id === 'b')?.privateSkills?.[id]).toBe(
    settings.templates[1].teamId,
  )
  expect((await global.read(id)).text).toBe(base.text)
  const reset = await b.update({ id, op: 'reset', rev: installed.rev })
  if ('conflict' in reset) throw Error()
  expect(readFileSync(path('b'), 'utf8')).toContain('Only B')
  await b.apply(id, reset.rev)
  expect(readFileSync(path('b'), 'utf8')).toBe(base.text)
})
it('does not apply a private draft to a shared Bot, even if the other role is disabled', async () => {
  const { settings, id, path, team } = await fixture()
  settings.templates[0].roles[0].bot = 'b'
  settings.templates[0].roles[0].on = false
  const b = await team(1)
  const item = await b.read(id)
  expect(item).toMatchObject({ conflicts: ['研发'] })
  expect(await b.apply(id, item.rev)).toEqual({ conflict: true })
  expect(realpathSync.native(path('a'))).toBe(realpathSync.native(path('b')))
})
it('creates a team-only Skill and rejects paths, invalid metadata, wrong team revisions and stale drafts', async () => {
  const { path, team, settings, p } = await fixture()
  const b = await team(1)
  const id = 'article-editor'
  for (const name of ['../outside', 'con', 'context-manager'])
    expect(await b.create(name, 'demo')).toEqual({ created: false })
  expect(await b.create(id, 'Use for editorial work')).toEqual({ created: true })
  settings.templates[1].roles[0].skills.push(id)
  const lib = await team(1)
  const v = await lib.read(id)
  await expect((await team(0)).read(id)).rejects.toThrow()
  expect(await lib.apply(id, 'stale')).toEqual({ conflict: true })
  expect(await lib.apply(id, v.rev)).toMatchObject({ applied: true })
  expect(existsSync(path('b', id))).toBe(true)
  expect(existsSync(join(p.home, '.agents', 'skills', id))).toBe(false)
  expect(existsSync(path('a', id))).toBe(false)
})

it('keeps the same user-defined Skill ID independent across teams, including after detach', async () => {
  const { team, path, settings } = await fixture()
  const id = 'weekly-editor'
  for (const i of [0, 1]) {
    settings.templates[i].roles[0].skills.push(id)
    expect(await (await team(i)).create(id, 'Scope ' + i)).toEqual({ created: true })
    const lib = await team(i)
    expect(await lib.apply(id, (await lib.read(id)).rev)).toMatchObject({ applied: true })
  }
  expect(readFileSync(path('a', id), 'utf8')).toContain('Scope 0')
  expect(readFileSync(path('b', id), 'utf8')).toContain('Scope 1')
  const b = await team(1)
  expect(await b.detach('a', id)).toBe(false)
  expect(await b.detach('b', id)).toBe(true)
  expect(existsSync(path('a', id))).toBe(true)
  expect(existsSync(path('b', id))).toBe(false)
})

it('refuses a redirected private directory and never imports another team’s text', async () => {
  const { team, id, p } = await fixture()
  const a = await team(0),
    b = await team(1)
  const item = await a.read(id)
  expect(await a.apply(id, item.rev)).toMatchObject({ applied: true })
  const folder = join(p.base, 'teams', b.key, 'skills')
  mkdirSync(folder, { recursive: true })
  symlinkSync(
    join(p.base, 'teams', a.key, 'skills', id),
    join(folder, id),
    process.platform === 'win32' ? 'junction' : 'dir',
  )
  await expect(b.read(id)).rejects.toThrow('redirected')
  expect(await a.read(id)).toMatchObject({ applied: true })
})

it('keeps general guides independent of global overrides and never silently replaces an older link', async () => {
  const { team, settings, data, path, global, id } = await fixture()
  settings.templates[1].general = true
  const shared = readFileSync(path('a'), 'utf8')
  await data.set('skill.' + id, { text: shared + '\nEngineering override' })
  const general = await team(1)
  const v = await general.read(id)
  expect(v).toMatchObject({ guide: true, applied: false, local: null, inherited: false })
  expect(v.text).toContain('workflowTask')
  expect(v.text).not.toContain('Engineering override')
  expect(await general.apply(id, v.rev, true)).toEqual({ conflict: true })
  expect(readFileSync(path('b'), 'utf8')).toBe(shared)
  expect(await general.apply(id, v.rev)).toMatchObject({ applied: true, local: v.text })
  expect(readFileSync(path('b'), 'utf8')).toBe(v.text)
  expect(readFileSync(path('a'), 'utf8')).toBe(shared)
  expect((await global.read(id)).local).toBe(shared)
  expect((await (await team(0)).read(id)).text).toContain('Engineering override')
  const edit = await general.update({
    id,
    rev: (await general.read(id)).rev,
    op: 'save',
    text: v.text + '\n业务专用',
  })
  if ('conflict' in edit) throw Error()
  expect(await general.apply(id, edit.rev)).toMatchObject({ applied: true })
  const reset = await general.update({ id, rev: (await general.read(id)).rev, op: 'reset' })
  expect(reset).toMatchObject({ text: v.text, applied: false })
  expect(readFileSync(path('b'), 'utf8')).toContain('业务专用')
  expect(readFileSync(path('a'), 'utf8')).toBe(shared)
})

it('provides six small business guides with stable IDs and no embedded engineering procedures', async () => {
  const { team, settings } = await fixture()
  settings.templates[1].general = true
  const lib = await team(1)
  const rows = await Promise.all(lib.ids.map((id) => lib.read(id, false)))
  expect(
    rows
      .filter((r) => r.guide)
      .map((r) => r.id)
      .sort(),
  ).toEqual([
    'approval-manager',
    'context-manager',
    'progress-report',
    'rd-orchestrator',
    'resource-manager',
    'task-recovery',
  ])
  for (const item of rows.filter((r) => r.guide)) {
    expect(item.text).toContain('name: ' + item.id + '\n')
    expect(item.text).not.toMatch(/Jenkins|K8s|Git |技术设计|工作树|前端工程师|测试工程师|研发总负责人/)
    expect(item.text.length).toBeLessThan(2800)
  }
  expect((await lib.read('architecture-design')).text).toBe(
    (await (await team(0)).read('architecture-design')).text,
  )
})
