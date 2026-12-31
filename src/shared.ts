import { h, render, Fragment, type VNodeChild } from 'vue'
import { face, docIcon, themes } from './ui/graphics'
import { state } from './ui/state'
import { msg, tr, language } from './ui/i18n'
import type { LegacyTeam, Team, PanelRequests } from './ui/contracts'

const find = <T extends Element = HTMLElement>(s: string) => document.querySelector<T>(s)
function $<T extends Element = HTMLElement>(s: string): T {
  const element = find<T>(s)
  if (!element) throw new Error('Missing panel control ' + s)
  return element
}
const icons: Record<string, string> = {
  board: 'M3 4h18v16H3zM7 8h6m-3 4h7m-4 4h5',
  overview: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  run: 'M4 5h6v5H4zM14 14h6v5h-6zM10 7h7v4M14 17H7v-4',
  tree: 'M9 2h6v5H9zM3 16h6v5H3zM15 16h6v5h-6zM12 7v5M6 16v-4h12v4',
  bot: 'M4 7h16v13H4zM12 3v4M10 3h4M8 12v2M16 12v2M1 12v4M23 12v4',
  flow: 'M9 4h6v5H9zM3 16h6v5H3zM15 16h6v5h-6zM9 6H6v10M15 6h3v10',
  skill: 'M12 2l3 7 7 3-7 3-3 7-3-7-7-3 7-3zM19 2v5M16.5 4.5h5',
  res: 'M3 3h18v7H3zM3 14h18v7H3zM6 6h1M6 17h1',
  data: 'M3 3v18h18M8 16v-5M13 16V5M18 16V9',
  lead: 'M3 6l5 5 4-8 4 8 5-5-2 12H5zM6 21h12',
  design: 'M3 7l9-5 9 5-9 5zM3 12l9 5 9-5M3 17l9 5 9-5',
  front: 'M3 4h18v16H3zM3 9h18M6 6.5h.2M9 6.5h.2',
  back: 'M7 7l-5 5 5 5M17 7l5 5-5 5M14 4l-4 16',
  qa: 'M12 2l8 4v6q0 6-8 10-8-4-8-10V6zM8 12l3 3 5-6',
  right: 'M9 5l7 7-7 7',
  play: 'M6 4l13 8-13 8z',
  pause: 'M8 5v14M16 5v14',
  clock: 'M12 3a9 9 0 100 18 9 9 0 000-18M12 7v5l4 2',
  chev: 'M6 9l6 6 6-6',
  reset: 'M3 4v6h6M3 10a9 9 0 119 11',
  doc: 'M5 3h10l4 4v14H5zM8 12h8M8 16h5',
  zoom: 'M8 3H3v5M16 3h5v5M3 16v5h5M21 16v5h-5',
}
const I = (k: string) =>
  h(
    'svg',
    {
      class: 'ico',
      'aria-hidden': 'true',
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 1.8,
      'stroke-linejoin': 'round',
      'stroke-linecap': 'round',
    },
    [h('path', { d: icons[k] })],
  )
const B = (s: string, a: string, c = '', i = '') =>
  h('button', { class: c, 'data-a': a }, [i ? I(i) : null, tr(s)])
const chip = (s: string, c = '') => h('span', { class: ['chip', c] }, [h('i', { class: 'light' }), tr(s)])
const facts = (rows: [string, VNodeChild][]) =>
  h(
    'div',
    { class: 'facts' },
    rows.flatMap(([a, b]) => [h('span', tr(a)), h('b', [b])]),
  )
const progress = (n: number) => h('div', { class: 'progress' }, [h('i', { style: { width: n + '%' } })])
const stats = (rows: [string, VNodeChild, string][]) =>
  h(
    'div',
    { class: 'stats' },
    rows.map(([a, b, c]) =>
      h('div', { class: 'box stat' }, [h('p', tr(a)), h('strong', [b]), h('small', tr(c))]),
    ),
  )
const names = [
    '研发总负责人',
    '架构师',
    '前端工程师',
    '后端工程师',
    '测试工程师',
    '实施运维工程师',
    '文档工程师',
    '需求分析师',
  ],
  kind = ['lead', 'design', 'front', 'back', 'qa', 'res', 'doc', 'doc'],
  colors = ['#5274f4', '#9470e1', '#5376f0', '#0aa996', '#d98935', '#a575d9', '#369bba', '#bf6bb2'],
  avatar = (r: number) => h('span', { class: 'avatar', style: { '--c': colors[r] } }, [I(kind[r])])
const groups = ['团队入口', '需求与设计', '技术研发', '质量与交付'],
  duties = Array<string>(names.length).fill('')
const grants = [
  [
    'approval-manager',
    'architecture-design',
    'context-manager',
    'environment-diagnosis',
    'fault-diagnosis',
    'implementation-plan',
    'opensource-integration',
    'progress-report',
    'project-onboarding',
    'prototype-design',
    'quality-gate',
    'rd-orchestrator',
    'requirement-manager',
    'resource-manager',
    'task-recovery',
  ],
  [
    'architecture-design',
    'context-manager',
    'environment-diagnosis',
    'fault-diagnosis',
    'implementation-plan',
    'opensource-integration',
    'project-onboarding',
    'resource-manager',
  ],
  [
    'architecture-design',
    'context-manager',
    'environment-diagnosis',
    'fault-diagnosis',
    'implementation-plan',
    'project-onboarding',
    'prototype-design',
    'resource-manager',
  ],
  [
    'architecture-design',
    'context-manager',
    'environment-diagnosis',
    'fault-diagnosis',
    'implementation-plan',
    'project-onboarding',
    'resource-manager',
  ],
  [
    'context-manager',
    'environment-diagnosis',
    'fault-diagnosis',
    'project-onboarding',
    'quality-gate',
    'resource-manager',
  ],
  ['context-manager', 'environment-diagnosis', 'fault-diagnosis', 'resource-manager', 'task-recovery'],
  ['context-manager', 'progress-report'],
  ['context-manager', 'project-onboarding', 'prototype-design', 'requirement-manager'],
]
let notice: number | undefined
const scenarios = ['完整研发', '小改合批', '专项黑盒测试', '原型设计', '接口修复'],
  forms = [
    '需求分析',
    '原型设计',
    '技术方案',
    '人工确认',
    '前端开发',
    '后端开发',
    '主路径联调',
    '独立验收',
    '验收交付',
    '单岗自测',
  ],
  routes = [
    [0, 1, 2, 3, [4, 5], 6, 7, 8],
    [9, 8],
    [7, 8],
    [1, 3, 8],
    [5, 6, 7, 8],
  ]

function seed(): LegacyTeam & { flows: number[][] } {
  return {
    defs: [],
    groups: [0, 1, 2, 2, 3, 3, 3, 1],
    owners: names.map(() => null),
    duties: duties.map((fallback, i) => state.roleTemplates[language][i]?.duty || fallback),
    defaultsByRole: state.roleTemplates[language],
    skills: grants.map((a) => [...a]),
    flows: routes.map((_, i) => [7, 2, 1, 0, 2, 3, i === 4 ? 3 : 2, 4, 0, 3]),
    enabled: names.map(() => true),
  }
}
const templates: Team[] = [],
  teams: string[] = []

async function ask<K extends keyof PanelRequests>(key: K, ...args: Parameters<PanelRequests[K]>) {
  // The HTML panel bridge requires JSON values even for optional properties.
  // Omit unset fields (including nested team drafts), retaining explicit nulls.
  const payload: object = args[0] ? JSON.parse(JSON.stringify(args[0])) : {}
  return orca.plugin.request<K>(`pw.${key}`, payload)
}
const modal = $<HTMLDialogElement>('#modal')
// Older Chromium builds lack native dialog light dismissal.
if (!('closedBy' in HTMLDialogElement.prototype)) {
  for (const panel of document.querySelectorAll('dialog')) {
    let startedOutside = false
    const outside = (event: MouseEvent) => {
      const box = panel.getBoundingClientRect()
      return (
        event.target === panel &&
        (event.clientX < box.left ||
          event.clientX >= box.right ||
          event.clientY < box.top ||
          event.clientY >= box.bottom)
      )
    }
    panel.addEventListener('pointerdown', (event) => {
      startedOutside = event.button === 0 && outside(event)
    })
    panel.addEventListener('click', (event) => {
      const dismiss = startedOutside && outside(event)
      startedOutside = false
      if (dismiss && panel.dispatchEvent(new Event('cancel', { cancelable: true }))) panel.close()
    })
  }
}
let dialogKey = 0
function dialog(title: string, body: VNodeChild) {
  render(
    h(Fragment, { key: ++dialogKey }, [
      h('div', { class: 'bar line pad15' }, [h('h2', tr(title)), B(msg('关闭'), 'close', 'ghost')]),
      h('div', { class: 'stack pad15' }, [body]),
    ]),
    modal,
  )
  if (!modal.open) modal.showModal()
}
modal.addEventListener('close', () => {
  if (!modal.open) render(null, modal)
})
const dt = (s?: string | number | null) =>
  s
    ? new Date(s).toLocaleString('zh-CN', {
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      })
    : '—'
const duration = (s?: number | null) =>
  s == null
    ? '—'
    : language === 'en'
      ? (s >= 3600 ? Math.floor(s / 3600) + 'h ' : '') +
        (s >= 60 ? Math.floor((s % 3600) / 60) + 'm ' : '') +
        Math.floor(s % 60) +
        's'
      : s >= 3600
        ? Math.floor(s / 3600) + ' 小时 ' + Math.floor((s % 3600) / 60) + ' 分'
        : s >= 60
          ? Math.floor(s / 60) + ' 分 ' + Math.floor(s % 60) + ' 秒'
          : s + ' 秒'
const empty = (t: string) => h('div', { class: 'emptyrow' }, tr(t))
function toast(t: string) {
  clearTimeout(notice)
  const root = $('#status')
  render(h('div', { class: 'toast' }, tr(t)), root)
  notice = window.setTimeout(() => render(null, root), 2700)
}
const stroke = ['blue', 'green', 'orange']
export {
  chip,
  duration,
  B,
  dt,
  empty,
  dialog,
  $,
  find,
  stroke,
  I,
  face,
  names,
  themes,
  docIcon,
  facts,
  stats,
  progress,
  forms,
  scenarios,
  routes,
  modal,
  avatar,
  kind,
  toast,
  ask,
  teams,
  templates,
  icons,
  seed,
  groups,
  grants,
}
