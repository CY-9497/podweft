import { state } from './ui/state'
import { tr, language } from './ui/i18n'
import type { LegacyTeam, Team, PanelRequests } from './ui/contracts'

const find = <T extends Element = HTMLElement>(s: string) => document.querySelector<T>(s)
function $<T extends Element = HTMLElement>(s: string): T {
  const element = find<T>(s)
  if (!element) throw new Error('Missing panel control ' + s)
  return element
}
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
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
    `<svg class="ico" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="${icons[k]}"/></svg>`,
  B = (s: string, a: string, c = '', i = '') =>
    `<button class="${c}" data-a="${a}">${i ? I(i) : ''}${tr(s)}</button>`,
  chip = (s: string, c = '') => `<span class="chip ${c}"><i class="light"></i>${tr(s)}</span>`,
  opt = (arr: string[], k: number) =>
    arr.map((s, i) => `<option value="${i}" ${k === i ? 'selected' : ''}>${esc(tr(s))}</option>`).join(''),
  tabs = (arr: string[], k: number, a: string) =>
    `<div class="tabs">${arr.map((s, i) => B(s, a + ':' + i, k === i ? 'sel' : '')).join('')}</div>`,
  facts = (rows: [string, string | number][]) =>
    `<div class="facts">${rows.map(([a, b]) => `<span>${tr(a)}</span><b>${b}</b>`).join('')}</div>`,
  progress = (n: number) => `<div class="progress"><i style="width:${n}%"></i></div>`,
  stats = (rows: [string, string | number, string][]) =>
    `<div class="stats">${rows.map(([a, b, c]) => `<div class="box stat"><p>${tr(a)}</p><strong>${b}</strong><small>${tr(c)}</small></div>`).join('')}</div>`
const brand = `<div class="row brand"><svg viewBox="0 0 48 44" fill="none"><path d="M3 9c13-1 17 7 22 16C29 12 33 5 46 4c-1 14-8 20-19 23L22 40l-8-2 6-11C8 25 4 19 3 9Z" fill="#68e1cd"/><path d="M1 21c7 0 17 12 29 0C40 11 43 14 47 13c-7 3-10 12-17 16C17 36 10 24 1 26Z" fill="#8aaaff"/><path d="M5 30c11 0 16 12 33-1-8 13-22 10-33 1Z" fill="#fff"/></svg><b>Podweft</b></div>`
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
  avatar = (r: number) => `<span class="avatar" style="--c:${colors[r]}">${I(kind[r])}</span>`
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
    flows: routes.map(() => [7, 2, 1, 0, 2, 3, 2, 4, 0, 3]),
    enabled: names.map(() => true),
  }
}
const templates: Team[] = [],
  teams: string[] = []

async function ask<K extends keyof PanelRequests>(key: K, ...args: Parameters<PanelRequests[K]>) {
  return orca.plugin.request<K>(`pw.${key}`, args[0] ?? {})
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
function dialog(title: string, body: string) {
  modal.innerHTML =
    '<div class="bar line pad15"><h2>' +
    esc(tr(title)) +
    '</h2>' +
    B('关闭', 'close', 'ghost') +
    '</div><div class="stack pad15">' +
    body +
    '</div>'
  if (!modal.open) modal.showModal()
}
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
const empty = (t: string) => '<div class="emptyrow">' + esc(tr(t)) + '</div>'
function toast(t: string) {
  clearTimeout(notice)
  $('#status').innerHTML = `<div class="toast">${esc(tr(t))}</div>`
  notice = window.setTimeout(() => ($('#status').innerHTML = ''), 2700)
}
const themes = ['#7492ff', '#9670ec', '#4c84ee', '#11b59c', '#ed9b44', '#bc79ea', '#51bcdf', '#dc84bd'],
  stroke = ['blue', 'green', 'orange']
function face(r: number) {
  const c = themes[r],
    k = ['L', 'A', 'F', 'B', 'T', 'S', 'D', 'P'][r],
    eye = r === 4 ? 'M17 26q2-4 4 0m6 0q2-4 4 0' : r === 1 ? 'M17 23l4 2-4 2m10-2h4' : 'M19 23v4m10-4v4'
  return `<span class="roleface"><svg viewBox="0 0 50 50" aria-hidden="true"><defs><linearGradient id="robot${k}" x1=".1" x2=".85" y1="0" y2=".95"><stop stop-color="${c}"/><stop offset="1" stop-color="color-mix(in srgb,${c} 80%,#122065)"/></linearGradient></defs>
 <rect x="1" y="1" width="48" height="48" rx="15" fill="${c}" opacity=".14"/>
 <ellipse cx="25" cy="41" rx="14" ry="2.4" fill="#142356" opacity=".09"/>
 <path d="M25 14V9" stroke="${c}" stroke-width="2.7"/>${r ? `<circle cx="25" cy="8" r="3" fill="${c}"/>` : `<path d="M16 5l5 3 4-5 4 5 5-3-2 7H18Z" fill="#fdd279"/>`}
 <rect x="5" y="21" width="40" height="12" rx="5" fill="${c}"/>
 <rect x="9" y="13" width="32" height="26" rx="11" fill="${c}"/>
 <rect x="9" y="11" width="32" height="26" rx="11" fill="url(#robot${k})"/><path d="M12 20q1-7 10-7h8q6 0 8 6" fill="none" stroke="#fff" opacity=".48" stroke-width="2" stroke-linecap="round"/>
 <rect x="12" y="18" width="26" height="15" rx="7.5" fill="#182746"/><path d="${eye}" transform="translate(1 0)" fill="none" stroke="#ecffff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
 <path d="M22 36h6" stroke="#fff" stroke-opacity=".8" stroke-width="1.8" stroke-linecap="round"/></svg></span>`
}
function docIcon(s: number) {
  return `<span class="file"><svg viewBox="0 0 28 34" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="M4 2h13l8 8v19q0 3-3 3H5q-3 0-3-3V5q0-3 2-3Z" fill="currentColor" fill-opacity=".07"/><path d="M17 2v6q0 2 2 2h6"/><path d="${['M8 21h.1M13.5 21h.1M19 21h.1', 'M8 20l4 4 7-8', 'M14 15v6m0 4v.3'][s]}" stroke-width="2.6"/></svg></span>`
}
export {
  chip,
  esc,
  duration,
  B,
  tabs,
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
  opt,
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
  brand,
  groups,
  grants,
}
