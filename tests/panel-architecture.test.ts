import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { msg, tr, setLanguage, messages } from '../src/ui/i18n'
import { renderToString } from 'vue/server-renderer'
import { h } from 'vue'
import { highlightLines } from '../src/ui/content'
import { changedLines } from '../src/ui/scheduler-diff'
import { versionBadges } from '../src/ui/scheduler-status'
afterEach(() => setLanguage('zh'))
it('preserves actual line numbers across insertions and repeated lines', () => {
  expect(changedLines({ local: 'a\na\nx\nend', builtin: 'extra\na\na\ny\nend' })).toEqual([
    { side: 'builtin', line: 1, value: 'extra' },
    { side: 'local', line: 3, value: 'x' },
    { side: 'builtin', line: 4, value: 'y' },
  ])
  expect(changedLines({ local: null, builtin: 'a\n\nb' })).toHaveLength(3)
  expect(changedLines({ local: 'extra\na\na\nx', builtin: 'a\na\ny' }).map((x) => x.value)).toEqual([
    'extra',
    'x',
    'y',
  ])
})
it('separates locally edited references from real upgrades in both languages', () => {
  const data = {
    skill: 'match',
    scripts: 'match',
    references: 'different',
    versions: { references: { custom: 4, update: 1 } },
  } as const
  expect(versionBadges(data).map((item) => item.text)).toEqual([
    '已是最新',
    '已是最新',
    '可更新（1）',
    '已自定义（4）',
  ])
  setLanguage('en')
  expect(versionBadges(data).map((item) => item.text)).toEqual([
    'Up to date',
    'Up to date',
    'Update available (1)',
    'Customized (4)',
  ])
})
it('renders dynamic labels and marked differences as text, preserving line breaks', async () => {
  const sample = '<tag>预算&项目</tag>\n\nnext'
  const html = await renderToString(
    h(
      'pre',
      highlightLines(sample, (line) => line === 'next'),
    ),
  )
  expect(html).toBe('<pre>&lt;tag&gt;预算&amp;项目&lt;/tag&gt;\n\n<mark>next</mark></pre>')
})
it('keeps translations typed and user labels intact', () => {
  setLanguage('en')
  expect(msg('任务看板')).toBe('Task board')
  expect(tr('My <team>')).toBe('My <team>')
  for (const [k, v] of Object.entries(messages)) {
    expect(v.trim(), k).toBeTruthy()
    expect(tr(k)).toBe(v)
  }
  setLanguage('zh')
  expect(msg('任务看板')).toBe('任务看板')
})
it('renders panel content with Vue, without raw markup escape hatches', () => {
  const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts'))
  const offenders = files.filter((f) =>
    /\b(?:innerHTML|outerHTML|insertAdjacentHTML|v-html|createContextualFragment|DOMParser)\b|\.(?:innerText|textContent)\s*=(?!=)|<[a-z]+(?: class=| id=| data-a=)|<\/(?:div|button|p|form|span|label|textarea|svg)>/u.test(
      readFileSync(join('src', f), 'utf8'),
    ),
  )
  expect(offenders).toEqual([])
})
