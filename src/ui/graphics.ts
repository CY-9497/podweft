import { h } from 'vue'
const path = (d: string, attrs: Record<string, string | number> = {}) => h('path', { d, ...attrs })
export function logo() {
  return h('div', { class: 'row brand' }, [
    h('svg', { viewBox: '0 0 48 44', fill: 'none', 'aria-hidden': 'true' }, [
      path('M3 9c13-1 17 7 22 16C29 12 33 5 46 4c-1 14-8 20-19 23L22 40l-8-2 6-11C8 25 4 19 3 9Z', {
        fill: '#68e1cd',
      }),
      path('M1 21c7 0 17 12 29 0C40 11 43 14 47 13c-7 3-10 12-17 16C17 36 10 24 1 26Z', { fill: '#8aaaff' }),
      path('M5 30c11 0 16 12 33-1-8 13-22 10-33 1Z', { fill: '#fff' }),
    ]),
    h('b', 'Podweft'),
  ])
}
export const themes = ['#7492ff', '#9670ec', '#4c84ee', '#11b59c', '#ed9b44', '#bc79ea', '#51bcdf', '#dc84bd']
export function face(r: number) {
  const c = themes[r] ?? themes[0],
    k = ['L', 'A', 'F', 'B', 'T', 'S', 'D', 'P'][r] ?? 'L',
    eye = r === 4 ? 'M17 26q2-4 4 0m6 0q2-4 4 0' : r === 1 ? 'M17 23l4 2-4 2m10-2h4' : 'M19 23v4m10-4v4'
  const rect = (x: number, y: number, width: number, height: number, rx: number, fill: string, opacity = 1) =>
    h('rect', { x, y, width, height, rx, fill, opacity })
  return h('span', { class: 'roleface' }, [
    h('svg', { viewBox: '0 0 50 50', 'aria-hidden': 'true' }, [
      h('defs', [
        h('linearGradient', { id: 'robot' + k, x1: '.1', x2: '.85', y1: '0', y2: '.95' }, [
          h('stop', { 'stop-color': c }),
          h('stop', { offset: '1', 'stop-color': 'color-mix(in srgb,' + c + ' 80%,#122065)' }),
        ]),
      ]),
      rect(1, 1, 48, 48, 15, c, 0.14),
      h('ellipse', { cx: 25, cy: 41, rx: 14, ry: 2.4, fill: '#142356', opacity: 0.09 }),
      path('M25 14V9', { stroke: c, 'stroke-width': 2.7 }),
      r
        ? h('circle', { cx: 25, cy: 8, r: 3, fill: c })
        : path('M16 5l5 3 4-5 4 5 5-3-2 7H18Z', { fill: '#fdd279' }),
      rect(5, 21, 40, 12, 5, c),
      rect(9, 13, 32, 26, 11, c),
      rect(9, 11, 32, 26, 11, 'url(#robot' + k + ')'),
      path('M12 20q1-7 10-7h8q6 0 8 6', {
        fill: 'none',
        stroke: '#fff',
        opacity: 0.48,
        'stroke-width': 2,
        'stroke-linecap': 'round',
      }),
      rect(12, 18, 26, 15, 7.5, '#182746'),
      path(eye, {
        transform: 'translate(1 0)',
        fill: 'none',
        stroke: '#ecffff',
        'stroke-width': 2.4,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
      }),
      path('M22 36h6', {
        stroke: '#fff',
        'stroke-opacity': 0.8,
        'stroke-width': 1.8,
        'stroke-linecap': 'round',
      }),
    ]),
  ])
}
export function docIcon(s: number) {
  return h('span', { class: 'file' }, [
    h(
      'svg',
      {
        viewBox: '0 0 28 34',
        fill: 'none',
        stroke: 'currentColor',
        'stroke-width': 1.7,
        'stroke-linejoin': 'round',
        'stroke-linecap': 'round',
      },
      [
        path('M4 2h13l8 8v19q0 3-3 3H5q-3 0-3-3V5q0-3 3-3Z', { fill: 'currentColor', 'fill-opacity': 0.07 }),
        path('M17 2v6q0 2 2 2h6'),
        path(['M8 21h.1M13.5 21h.1M19 21h.1', 'M8 20l4 4 7-8', 'M14 15v6m0 4v.3'][s], {
          'stroke-width': 2.6,
        }),
      ],
    ),
  ])
}
