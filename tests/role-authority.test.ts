import { afterEach, expect, it, vi } from 'vitest'
import { isVNode, type VNode } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { LEAD } from '../engine/labels'
import { setLanguage } from '../src/ui/i18n'
import { Organization } from '../src/ui/organization'
import type { TeamRole } from '../src/ui/contracts'

// The panel shell requires a real dialog. The role view only needs its SVG path registry.
vi.mock('../src/shared', () => ({ icons: {} }))
afterEach(() => setLanguage('zh'))

function inspector(name: string, authority?: TeamRole['authority']) {
  const role = {
    id: 'r2',
    name,
    on: true,
    group: 'g1',
    icon: 'front',
    bot: '',
    duty: 'Design',
    skills: [],
    authority,
  }
  const change = vi.fn()
  const view = Organization({
    state: {
      team: { schema: 2, roles: [role], groups: [], defs: [] },
      chosen: role.id,
      draft: structuredClone(role),
      sub: 3,
      bots: [],
      skills: [],
      profile: false,
      roles: true,
      mobile: false,
      drawer: true,
      treeMode: 1,
      zoom: 1,
      collapsed: new Set(),
      query: '',
      onAuthorityChange: change,
    },
  })
  function controls(node: unknown): VNode[] {
    if (Array.isArray(node)) return node.flatMap(controls)
    return isVNode(node) ? [node, ...controls(node.children)] : []
  }
  const props = (key: string, value: string) => {
    const el = controls(view).find((node) => String(node.props?.['data-authority-' + key]) === value)
    if (!el?.props) throw Error('Missing ' + key + ' ' + value)
    return el.props
  }
  return { view, props, change }
}

it('starts existing roles at L0 with a separate team publish action', async () => {
  const { view, props } = inspector('前端工程师')
  const html = await renderToString(view)
  expect(html).toContain('决策授权')
  expect(html).toContain('原需求负责人')
  expect(html).toContain('Jenkins')
  expect(html).toContain('data-a="publishAuthority"')
  expect(props('level', '0')['aria-pressed']).toBe(true)
  expect(props('scope', 'technical').disabled).toBe(true)
})

it('limits delegated approvals to the lead at L2', () => {
  for (const [role, level] of [
    ['前端工程师', 2],
    [LEAD, 1],
    [LEAD, 2],
  ] as const) {
    const { props } = inspector(role, { level, scopes: [] })
    expect(props('scope', 'prototype').disabled).toBe(role !== LEAD || level !== 2)
  }
})

it('keeps the chosen scopes on a repeated click, supports an empty selection and resets to L0', () => {
  const original = { level: 2, scopes: ['repair'] } satisfies NonNullable<TeamRole['authority']>
  const { props, change } = inspector(LEAD, original)
  props('level', '2').onClick()
  expect(change).not.toHaveBeenCalled()
  props('scope', 'repair').onChange()
  expect(change).toHaveBeenLastCalledWith({ level: 2, scopes: [] })
  props('level', '1').onClick()
  expect(change).toHaveBeenLastCalledWith(expect.objectContaining({ level: 1 }))
  props('reset', '').onClick()
  expect(change).toHaveBeenLastCalledWith({ level: 0, scopes: [] })
  expect(props('scope', 'repair').checked).toBe(true)
})

it('leaves unavailable categories out when updating the draft and explains the reset', async () => {
  const { props, change, view } = inspector('前端工程师', { level: 2, scopes: [] })
  props('scope', 'prototype').onChange()
  expect(change).not.toHaveBeenCalled()
  expect(await renderToString(view)).toContain('切换等级')
})

it('warns about unmatched role names and translates the editor', async () => {
  setLanguage('en')
  const html = await renderToString(inspector('Custom role').view)
  expect(html).toContain('built-in')
  expect(html).toContain('L0')
  expect(html).not.toMatch(/[\u4e00-\u9fff]/)
})
