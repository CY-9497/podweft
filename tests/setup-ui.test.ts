import { afterEach, expect, it, vi } from 'vitest'
import { h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import type { SetupPreview } from '../src/ui/contracts'
import { setLanguage } from '../src/ui/i18n'
import { checks, roster, continueSetup } from '../src/ui/onboarding'

// Only the host dialog needs a document. Keep these view checks independent of the desktop.
vi.mock('../src/shared', () => ({
  B: (label: string, action: string) => h('button', { 'data-a': action }, label),
  chip: (label: string) => h('span', label),
  teams: [],
  templates: [],
}))

afterEach(() => setLanguage('zh'))

function preview(): SetupPreview {
  return {
    hosts: [
      { id: 'lead', name: '研发总负责人', unique: true },
      { id: 'bot', name: '<Office> & lab', unique: true },
    ],
    rows: [
      {
        id: 'r0',
        name: '研发总负责人',
        label: '研发总负责人',
        en: 'Lead',
        state: 'ready',
        bot: 'lead',
        purpose: '',
      },
      { id: 'r1', name: '架构师', label: '架构师', en: 'Architect', state: 'ready', bot: 'bot', purpose: '' },
    ],
    pending: false,
    readiness: {
      cli: true,
      compatibility: {
        cli: { status: 'ready', version: '1.4.299' },
        state: { status: 'ready', userVersion: 0, issues: [] },
        items: { status: 'limited', userVersion: 3, issues: ['items.uid'] },
        sessions: { status: 'limited', userVersion: 19, issues: ['threads', 'settlement'] },
      },
      node: 'v22.20.0',
      nodeReady: true,
      ledger: 'ready',
      projects: 0,
      parity: { skill: 'match', scripts: 'match', references: 'match' },
      leadLinked: true,
      ownerMatches: true,
      specialists: ['r1'],
      published: true,
      revision: 1,
      canStart: true,
      first: null,
      index: 0,
      version: 0,
    },
  }
}

const view = (info: SetupPreview) =>
  renderToString(h('div', [checks(info.readiness), roster(info), ...continueSetup(info)]))

it('keeps consent available when only item mirroring has restrictions', async () => {
  setLanguage('en')
  const info = preview()
  const html = await view(info)
  expect(html.match(/class="startStep"/g)).toHaveLength(5)
  expect(html).toContain('Orca CLI')
  expect(html).toContain('1.4.299')
  expect(html).toContain('v22.20.0')
  expect(html).toContain('≥ 22.16')
  expect(html).toContain('state.sqlite · user_version 0')
  expect(html).toContain('bot-items.sqlite · user_version 3')
  expect(html).toContain('items.uid')
  expect(html).toContain('Session database')
  expect(html).toContain('Token attribution')
  expect(html).toContain('workspace')
  expect(html).toContain('Only status mirroring')
  expect(html).toContain('&lt;Office&gt; &amp; lab')
  expect(html).toContain('class="setupLead"')
  expect(html).toContain('class="setupSpecialists"')
  expect(html).toContain('id="setupName-r0"')
  expect(html).toContain('value="Lead"')
  expect(html).toContain('Unsaved')
  expect(html).not.toContain('Available')
  expect(html).toContain('id="firstRole"')
  expect(html).toContain('id="firstConsent"')
  for (const status of ['missing', 'incompatible'] as const) {
    info.readiness.compatibility.items = { status, issues: [] }
    expect(await view(info)).toContain('data-a="starterTask"')
  }
})

it('explains a historical ledger and reports CLI field mismatches without offering a first task', async () => {
  const info = preview()
  const state = info.readiness
  state.ledger = 'unknown'
  state.compatibility.state = { status: 'limited', issues: ['events.token'] }
  const limited = await view(info)
  expect(limited).toContain('历史看板')
  expect(limited).toContain('events.token')
  expect(limited).not.toContain('data-a="starterTask"')
  expect(limited).not.toContain('data-a="starterSave"')
  const incompatible = preview()
  incompatible.readiness.cli = false
  incompatible.readiness.compatibility.cli = { status: 'incompatible', issue: 'bots[].id' }
  const html = await view(incompatible)
  expect(html).toContain('bots[].id')
  expect(html).toContain('不兼容')
  expect(html).not.toContain('id="firstConsent"')
})

it('supports old setup previews and renders an existing receipt instead of another send action', async () => {
  const info = preview()
  Reflect.deleteProperty(info.readiness, 'compatibility')
  expect(await view(info)).toContain('id="firstConsent"')
  info.readiness.first = { delivery: 'sent', team: '<team>', item: 12, received: true }
  const html = await view(info)
  expect(html).toContain('&lt;team&gt;')
  expect(html).toContain('data-a="open:12"')
  expect(html).not.toContain('data-a="starterTask"')
})
