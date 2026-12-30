import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { catalog, check } from '../library'
import { skillGuide, schedulerFileLabels } from '../src/ui/guides'
import { msg, setLanguage } from '../src/ui/i18n'
import { Page, pages } from '../src/ui/state'
import { actInput, eventInput, testInput } from '../scheduler/inputs'
import { parse } from '../scheduler/runtime'
import { join } from 'node:path'
describe('CLI inputs', () => {
  it('validates command fields before contacting a host without leaking input values', () => {
    expect(() => actInput({ action: 'dispatch', role: 'A', jointCheck: [], note: 'do-not-echo' })).toThrow(
      /jointCheck/,
    )
    expect(() => actInput({ action: 'review', ref: 'id', confirmed: 'yes' })).toThrow(/confirmed/)
    expect(() =>
      eventInput({ op: 'reserve', item: 2, event: 'e', role: 'test', job: 'xx', accountCount: 'two' }),
    ).toThrow(/accountCount/)
    expect(() => eventInput({ item: -1, op: 'note', event: 'e' })).toThrow(/item/)
    expect(() => actInput({ action: 'decide', candidate: 'v', result: ' PASS ', reviewed: true })).toThrow(
      /result/,
    )
    expect(() =>
      testInput({ results: { c1: { via: 'ui', actual: 'secret-material', status: 'FAIL' } } }),
    ).toThrow(/results.c1.evidence/)
    try {
      testInput({ results: { c1: { via: 'ui', actual: 'secret-material', status: 'FAIL' } } })
    } catch (e) {
      expect(String(e)).not.toContain('secret-material')
    }
  })
  it('accepts extension fields, explicit false, and lossless integer values', () => {
    const raw = parse(
      '{"action":"review","job":"dev","ref":"msg_1","confirmed":true,"completed":false,"extension":{"stamp":134123456789012347}}',
    )
    expect(actInput(raw)).toEqual(raw)
    expect(eventInput({ op: 'note', event: 'e', item: 1, extra: true })).toMatchObject({ extra: true })
    const test = { results: { c: { status: 'BLOCKED', via: 'api', actual: '缺环境', evidence: '页面状态' } } }
    expect(testInput(test)).toEqual(test)
  })
})
it('translates every page title, default subtitle and navigation section', () => {
  try {
    for (const id of Object.values(Page)) {
      const { title, subtitle, section } = pages[id]
      for (const key of [title, subtitle, ...(section ? [section] : [])]) {
        setLanguage('zh')
        expect(msg(key), title).toMatch(/\p{Script=Han}/u)
        setLanguage('en')
        expect(msg(key), key).toMatch(/[a-z]/i)
        expect(msg(key), key).not.toMatch(/\p{Script=Han}/u)
      }
    }
  } finally {
    setLanguage('zh')
  }
})
it('ships one valid Skill per catalog entry and documents its plugin entry and build commands', () => {
  expect(readdirSync('skills').sort()).toEqual(Object.keys(catalog).sort())
  expect(Object.keys(skillGuide).sort()).toEqual(Object.keys(catalog).sort())
  for (const name of Object.keys(catalog)) check(name, readFileSync(join('skills', name, 'SKILL.md'), 'utf8'))
  const manifest = JSON.parse(readFileSync('orca-plugin.json', 'utf8'))
  const readme = readFileSync('README.md', 'utf8')
  expect(manifest.manifestVersion).toBe(2)
  for (const m of [
    manifest.main,
    'src/panel.js',
    'engine.cjs',
    'npm run build:check',
    'agent:read',
    'storage:own',
  ])
    expect(readme).toContain(m)
})

it('names each file shown in scheduler details in both languages', () => {
  const files = [
    'SKILL.md',
    ...['references', 'scripts'].flatMap((dir) =>
      readdirSync(join('skills', 'rd-orchestrator', dir))
        .filter((f) => /\.(?:md|cjs|js|mjs|ps1)$/.test(f))
        .map((f) => dir + '/' + f),
    ),
  ]
  expect(Object.keys(schedulerFileLabels).sort()).toEqual(files.sort())
  try {
    for (const key of Object.values(schedulerFileLabels)) {
      setLanguage('zh')
      expect(msg(key)).toMatch(/\p{Script=Han}/u)
      setLanguage('en')
      expect(msg(key)).toMatch(/[a-z]/i)
      expect(msg(key)).not.toMatch(/\p{Script=Han}/u)
    }
  } finally {
    setLanguage('zh')
  }
})
it('routes routine dispatch to real reference sections while retaining consent and uncertain-delivery rules', () => {
  const base = join('skills', 'rd-orchestrator')
  const skill = readFileSync(join(base, 'SKILL.md'), 'utf8')
  const actions = readFileSync(join(base, 'references', 'actions.md'), 'utf8')
  const sections = [...skill.matchAll(/\]\(references\/actions\.md#([^)]+)\)/g)].map(([, name]) => name)
  expect(sections).toContain('日常操作')
  for (const name of sections) expect(actions.split(/\r?\n/)).toContain('### ' + name)
  expect(skill).toContain('只有用户明确同意本次操作')
  expect(skill).toContain('同一次通知未知时先核对原消息')
  expect(skill).not.toMatch(/日常协调先读.*actions\.md/)
})
