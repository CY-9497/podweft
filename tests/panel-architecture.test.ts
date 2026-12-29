import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { msg, tr, setLanguage, messages } from '../src/ui/i18n'
import { renderToString } from 'vue/server-renderer'
import { h } from 'vue'
import { highlightLines } from '../src/ui/content'
afterEach(() => setLanguage('zh'))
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
