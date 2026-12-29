import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { state } from '../src/ui/state'
import { setLanguage } from '../src/ui/i18n'

vi.mock('../src/app', () => ({ render: vi.fn() }))
let runs: typeof import('../src/runs')
beforeAll(async () => {
  // The panel registers dialog listeners on import. Render the views without a browser or host.
  vi.stubGlobal('HTMLDialogElement', class {})
  vi.stubGlobal('document', { querySelector: () => new EventTarget(), querySelectorAll: () => [] })
  try {
    runs = await import('../src/runs')
  } finally {
    vi.unstubAllGlobals()
  }
})
afterEach(() => {
  state.selected = null
  state.firstRun = false
  runs.resetPages()
  setLanguage('zh')
})

it('keeps setup available after initialization and removes only the create-ledger action', async () => {
  const board = () => renderToString(h('main', [runs.emptyBoard()]))
  state.firstRun = true
  const first = await board()
  expect(first).toContain('data-a="initialize"')
  expect(first).toContain('data-a="setup"')
  state.firstRun = false
  const ready = await board()
  expect(ready).not.toContain('data-a="initialize"')
  expect(ready).toContain('data-a="setup"')
  expect(ready).toContain('data-a="go:3"')
})

it('keeps usage totals across pages and escapes role names, sources, and diagnostics', async () => {
  setLanguage('en')
  state.selected = {
    item: 7,
    stage: 'active',
    title: 'Run',
    project: 'Demo',
    phase: 'Work',
    updated: '',
    closed: false,
    active: 1,
    attempts: 11,
    coordinator: null,
    flow: [],
    history: [],
    fails: 0,
    known: 11,
    partial: true,
    unlinked: 0,
    tokens: 1200,
    attention: true,
    issues: ['<b>issue</b>'],
    metricsReady: true,
    roles: Array.from({ length: 11 }, (_, index) => ({
      role: '<em>QA</em>',
      chat: 'c' + index,
      attempts: 1,
      seconds: 10,
      usage:
        index === 10 ? null : { total: 120, inputs: 100, outputs: 20, cached: 40, sources: ['<i>log</i>'] },
      gap: 'Missing source',
    })),
  }
  const metrics = () => renderToString(h('main', [runs.metrics()]))
  const first = await metrics()
  expect(first).toContain('1,200 · 100.0%')
  expect(first).toContain('Cached · 40.0%')
  expect(first).toContain('Coverage 10 / 11 chats')
  expect(first).toContain('data-a="turn:1:metrics7"')
  expect(first).toContain('&lt;em&gt;QA&lt;/em&gt;')
  expect(first).toContain('&lt;b&gt;issue&lt;/b&gt;')
  expect(first.match(/&lt;i&gt;log&lt;\/i&gt;/g)).toHaveLength(10)
  expect(first).not.toContain('Missing source')
  runs.positions.set('metrics7', 1)
  const second = await metrics()
  expect(second).toContain('1,200 · 100.0%')
  expect(second).toContain('11–11 / 11')
  expect(second).toContain('Missing source')
  expect(second).not.toContain('&lt;i&gt;log&lt;/i&gt;')
})
