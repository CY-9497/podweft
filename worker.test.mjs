import { assert, mountWorker, test } from 'orca/testing'
import { mkdtemp, mkdir, writeFile, readFile, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as main from './worker.mjs'
import { catalog, library, setMount, mounts, check } from './library.mjs'
import { createRequire } from 'node:module'
const Model = createRequire(import.meta.url)('./src/model.js')
async function rejects(action) {
  let failed = false
  try {
    await action()
  } catch {
    failed = true
  }
  assert.equal(failed, true)
}
async function fixture(fn) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'pw-skills-')))
  const storage = new Map()
  try {
    await fn(root, library(root, storage))
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}
test('15 built-in skills, single override and reset are independent of local and other skills', () =>
  fixture(async (root, ref) => {
    assert.equal(Object.keys(catalog).length, 15)
    for (const id of Object.keys(catalog)) assert.equal((await ref.read(id)).local, null)
    const a = await ref.read('fault-diagnosis'),
      b = await ref.read('prototype-design')
    const edited = await ref.update({ ...a, op: 'save', text: a.text + '\n自定义回归步骤' })
    assert.equal(edited.custom, true)
    const second = await ref.update({ ...b, op: 'save', text: b.text + '\n其他岗位' })
    assert.equal((await ref.update({ ...a, op: 'reset' })).conflict, true)
    assert.equal((await ref.apply({ ...edited, confirmed: false })).conflict, true)
    const applied = await ref.apply({ ...edited, confirmed: true })
    assert.equal(applied.local, edited.text)
    const reset = await ref.update({ ...applied, op: 'reset' })
    assert.equal(reset.text, a.builtin)
    assert.equal(reset.local, edited.text)
    assert.equal((await ref.read(b.id)).text, second.text)
    await writeFile(join(root, '.agents', 'skills', a.id, 'SKILL.md'), 'external edit')
    assert.equal((await ref.apply({ ...reset, confirmed: true })).conflict, true)
    await rejects(() => ref.read('../rd-orchestrator'))
    await rejects(() => check(a.id, b.text))
    await rejects(() => ref.update({ ...second, op: 'save', text: 'broken' }))
  }))
test('temporary Bot uses only explicit shared links, independent contents survive', () =>
  fixture(async (root, lib) => {
    const id = 'architecture-design',
      botId = 'sample'
    const bot = join(root, '.orca', 'bots', 'tech')
    await mkdir(bot, { recursive: true })
    await writeFile(join(bot, 'bot.json'), JSON.stringify({ name: '设计', id: botId }))
    const initial = await lib.read(id)
    await lib.apply({ ...initial, confirmed: true })
    const target = join(root, '.agents', 'skills', id)
    const arg = { botId, id, attach: true, confirmed: true }
    await rejects(() => setMount(root, { ...arg, confirmed: false }))
    await setMount(root, arg)
    assert.deepEqual((await mounts(root))[0].shared, [id])
    await setMount(root, { ...arg, attach: false })
    assert.equal(await readFile(join(target, 'SKILL.md'), 'utf8'), initial.builtin)
    const folder = join(bot, 'skills', id)
    await mkdir(folder)
    await writeFile(join(folder, 'SKILL.md'), 'mine')
    await rejects(() => setMount(root, { ...arg, attach: false }))
    assert.equal(await readFile(join(folder, 'SKILL.md'), 'utf8'), 'mine')
  }))
test('reset leaves the other team and immutable defaults intact', () => {
  const original = [['a'], ['b']],
    t = { skills: [[], []], owners: ['bot'] },
    other = { skills: [['z']] }
  Model.reset(t, original)
  assert.deepEqual(t.skills, original)
  t.skills[0].push('c')
  assert.deepEqual(original, [['a'], ['b']])
  assert.deepEqual(other.skills, [['z']])
  assert.deepEqual(t.owners, ['bot'])
})
test('same role with distinct chats stays distinct, replies bind to original send', () => {
  const send = { kind: 'send', role: 'dev', chat: 'one' }
  const rows = Model.timeline({
    flow: [
      send,
      { kind: 'reply', send: 0 },
      send,
      { ...send, chat: 'two' },
      { kind: 'stopped', send: 2 },
      { kind: 'verdict', result: 'FAIL' },
    ],
  })
  assert.equal(rows[2].round, 2)
  assert.equal(rows[3].round, 1)
  assert.equal(rows[4].id, rows[0].id)
  assert.equal(rows[5].issue, true)
})
test('Orca host mock stores only versioned profiles and skill-specific overrides', async () => {
  const w = await mountWorker(main)
  assert.equal((await w.request('pw.language', {})).language, 'zh')
  assert.equal((await w.request('pw.language', { language: 'en' })).language, 'en')
  assert.equal((await w.request('pw.language', {})).language, 'en')
  const source = await w.request('pw.read', { id: 'fault-diagnosis' })
  const edit = await w.request('pw.update', {
    id: source.id,
    rev: source.rev,
    op: 'save',
    text: source.text + '\nNew',
  })
  assert.equal(edit.custom, true)
  const reset = await w.request('pw.update', { id: edit.id, rev: edit.rev, op: 'reset' })
  assert.equal(reset.text, source.builtin)
  const payload = { version: 0, settings: { teams: ['test'], templates: [{}] } }
  assert.equal((await w.request('pw.save', payload)).version, 1)
  assert.equal((await w.request('pw.save', payload)).conflict, true)
  await rejects(() => w.request('pw.resource-save', { kind: 'pool', confirmed: false }))
  await rejects(() => w.request('pw.resource-save', { kind: 'unknown', confirmed: true }))
  await rejects(() => w.request('pw.run', { item: 0 }))
  await rejects(() => w.request('pw.detail', { item: -1 }))
  await rejects(() => w.request('pw.apply', { id: 'fault-diagnosis', confirmed: false }))
  assert.equal((await w.request('pw.chat', { item: 1, chat: 'not-a-chat' })).opened, false)
})
test('all tickets remain searchable beyond the old cap; paging clamps after filtering', () => {
  const rows = Array.from({ length: 1251 }, (_, i) => ({
    title: 'Demand ' + i,
    project: 'Office',
    phase: '验收',
  }))
  assert.equal(Model.find(rows, '1250 office', 'Off')[0].title, 'Demand 1250')
  assert.equal(Model.slice(rows, 0, 15).rows.length, 15)
  assert.equal(Model.slice(rows, 200, 15).rows.length, 6)
  assert.equal(Model.slice([], 99, 15).index, 0)
})
test('status bar always opens the native panel and restores the board on repeated clicks', async () => {
  const calls = []
  const run = async (...args) => {
    calls.push(args.join(' '))
    return { kind: 'panel' }
  }
  const panels = {
    post: async (name) => {
      calls.push(name)
    },
  }
  for (let i = 0; i < 2; i++) assert.equal((await main.showBoard(run, panels, 'local.podweft')).opened, true)
  assert.equal(
    calls.join('|'),
    Array(2).fill('plugin open local.podweft --panel podweft|pw.showBoard').join('|'),
  )
})
test('parallel intervals follow the original dispatch through alerts and out-of-order replies', () => {
  const rows = Model.timeline({
    flow: [
      { kind: 'send', chat: 'same', role: '测试', ts: '2026-12-25T00:00:00Z' },
      { kind: 'send', chat: 'same', role: '测试', ts: '2026-12-25T00:00:01Z' },
      { kind: 'alert', send: 0, ts: '2026-12-25T00:00:02Z' },
      { kind: 'reply', send: 1, ts: '2026-12-25T00:00:04Z' },
      { kind: 'reply', send: 0, ts: '2026-12-25T01:20:00Z' },
      { kind: 'send', role: '开发', ts: '2026-12-25T02:00:00Z' },
    ],
  })
  const intervals = Model.intervals(rows)
  assert.equal(intervals.length, 3)
  assert.equal(intervals[0].end.index, 4)
  assert.equal(intervals[1].end.index, 3)
  assert.equal(intervals[2].start, 100)
  assert.equal(intervals[2].end, undefined)
  assert.equal(Model.intervals(rows.slice(0, 3))[0].end, undefined)
  assert.equal(Model.intervals(rows.slice(0, 1))[0].width, 0)
  assert.equal(Model.intervals([]).length, 0)
})

test('migrate old team settings once without changing identities across groups, flow and grants', () => {
  const legacy = {
    groups: [0, 1, 2],
    owners: ['lead', 'one', 'two'],
    enabled: [true, false, true],
    duties: ['a', 'b', 'c'],
    skills: [['x'], [], ['z']],
    defs: [{ name: 'custom', steps: [[{ owner: 2 }, { owner: 0 }]] }],
  }
  const cfg = Model.upgrade(legacy, ['Lead', 'A', 'B'], ['lead', 'front', 'back'], ['root', 'left', 'right'])
  assert.equal(cfg.roles[1].on, false)
  assert.equal(cfg.roles[2].bot, 'two')
  assert.equal(cfg.roles[2].group, 'g2')
  assert.equal(cfg.defs[0].steps[0][0].owner, 'r2')
  assert.equal(legacy.defs[0].steps[0][0].owner, 2)
  cfg.roles.splice(1, 1)
  cfg.roles.push({ id: 'custom', skills: ['new'] })
  assert.equal(cfg.roles.find((r) => r.id === cfg.defs[0].steps[0][0].owner).bot, 'two')
  Model.reset(cfg, [[], [], ['q']])
  assert.deepEqual(
    cfg.roles.map((r) => r.skills),
    [[], ['q'], ['new']],
  )
  assert.deepEqual(Model.upgrade(cfg), cfg)
  assert.equal(Model.canMove(cfg.groups, 'g1', 'g1'), false)
  cfg.groups[1].parent = 'g1'
  assert.equal(Model.canMove(cfg.groups, 'g1', 'g2'), false)
  assert.equal(Model.canMove(cfg.groups, 'g2', ''), true)
})
test('the board follows the active publisher and refuses ambiguous copies', async () => {
  const plugin = (owner, status) => ({
    pluginKey: owner + '.podweft',
    commands: [{ id: 'podweft.open' }],
    panels: [{ id: 'podweft' }],
    status,
  })
  for (const owner of ['local', 'example-org']) {
    const key = await main.boardKey(async () => ({
      plugins: [plugin(owner, 'running'), plugin('other', 'disabled')],
    }))
    await main.showBoard(
      async (_, action, target) => {
        assert.equal(action, 'open')
        assert.equal(target, owner + '.podweft')
        return { opened: true }
      },
      { post: async () => {} },
      key,
    )
  }
  await rejects(() =>
    main.boardKey(async () => ({ plugins: [plugin('local', 'running'), plugin('org', 'running')] })),
  )
})
import { core, inventory, installSkills, propose } from './provision.mjs'
const sampleBots = () => core.map(([name], i) => ({ name, id: 'bot-' + i, skills: [] }))
test('starter is additive, repeatable and excludes advisors and ambiguous or paused Bots', () => {
  const bots = sampleBots()
  bots[1].paused = true
  bots.push({ ...bots[3], id: 'duplicate' })
  const rows = inventory(bots)
  assert.equal(rows[1].state, 'paused')
  assert.equal(rows[3].state, 'ambiguous')
  const current = { teams: ['Custom'], templates: [{ roles: [] }] }
  const next = Model.starter(current, rows, () => ({
    roles: [...rows, { id: 'r8', name: 'Advisor' }].map(({ id, name }) => ({
      id,
      name,
      bot: '',
      on: true,
      group: 'g',
    })),
    groups: [{ id: 'g' }, { id: 'advisors' }],
  }))
  assert.equal(current.teams.length, 1)
  assert.equal(next.settings.templates[1].roles.length, 8)
  assert.equal(next.settings.templates[1].groups.length, 1)
  assert.equal(next.bound, 6)
  next.settings.templates[1].roles[2].bot = 'manual'
  const refreshed = Model.starter(next.settings, inventory(sampleBots()), () => {
    throw Error('unexpected clone')
  })
  assert.equal(refreshed.settings.teams.length, 2)
  assert.equal(refreshed.bound, 7)
  assert.equal(refreshed.settings.templates[1].roles[2].bot, 'manual')
})
test('one confirmed handoff requests only missing native cards and partial acceptance does not duplicate them', async () => {
  const bots = sampleBots().slice(0, 1),
    storage = new Map(),
    sent = []
  const run = async (...args) => {
    if (args[0] === 'bot') return { bots }
    sent.push(args)
  }
  const input = {
    host: bots[0].id,
    confirmed: true,
    missing: inventory(bots)
      .slice(1)
      .map((r) => r.id),
  }
  await rejects(() => propose(run, storage, { ...input, confirmed: false }))
  assert.equal((await propose(run, storage, input)).sent, 7)
  const args = sent[0]
  assert.equal(args[args.indexOf('--chat') + 1], 'new')
  assert.equal(args.at(-1).split('orca bot create --offer').length - 1, 7)
  assert.equal(args.at(-1).includes('--name "研发总负责人"'), false)
  bots.push(sampleBots()[1])
  assert.equal((await propose(run, storage, input)).changed, true)
  assert.equal((await propose(run, storage, { ...input, missing: input.missing.slice(1) })).pending, true)
  assert.equal(sent.length, 1)
})
test('fresh local Skill installation preserves overrides and becomes a no-op on the next run', () =>
  fixture(async (home, api) => {
    const bots = sampleBots()
    const team = {
      starter: true,
      roles: inventory(bots).map((r) => ({
        ...r,
        on: true,
        skills: r.id === 'r0' ? Object.keys(catalog) : ['context-manager'],
      })),
    }
    for (const bot of bots) {
      const dir = join(home, '.orca', 'bots', bot.id)
      await mkdir(dir, { recursive: true })
      await writeFile(join(dir, 'bot.json'), JSON.stringify(bot))
    }
    const mount = (input) => setMount(home, input)
    const result = await installSkills({ team, bots, api, mount, confirmed: true })
    assert.equal(result.failed.length, 0)
    assert.equal(result.installed, 15)
    assert.equal(result.linked, 22)
    const id = 'context-manager'
    const path = join(home, '.agents', 'skills', id, 'SKILL.md')
    const text = (await readFile(path, 'utf8')) + '\nlocal edit'
    await writeFile(path, text)
    const retry = await installSkills({ team, bots: await mounts(home), api, mount, confirmed: true })
    assert.equal(retry.existing, 22)
    assert.equal(retry.linked, 0)
    assert.equal(await readFile(path, 'utf8'), text)
  }))
