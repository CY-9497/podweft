import { tr, msg, type MessageKey } from './i18n'
import { h, Fragment, defineComponent, type PropType } from 'vue'
import { Model, type BoardItem } from '../model'
export interface BoardState {
  cards: BoardItem[]
  team?: string
  teams?: string[]
  scoped?: boolean
  mode: number
  query: string
  project: string
  filter: number
  week: number
  span: number
  language: string
  pageIndex: number
  date: (stamp: number | string) => string
  overviewIcon: import('vue').VNodeChild
}
const statuses: MessageKey[] = ['待开始', '进行中', '待处理', '已结束']
const hues = ['#8090ac', 'var(--accent)', 'var(--amber)', 'var(--teal)']
const button = (action: string, text: string, cls = '', disabled = false) =>
  h('button', { 'data-a': action, class: cls, disabled }, tr(text))
const tabs = (names: MessageKey[], index: number, prefix: string) =>
  h(
    'div',
    { class: 'tabs' },
    names.map((name, i) => button(prefix + ':' + i, msg(name), index === i ? 'sel' : '')),
  )
const empty = (s: string) => h('div', { class: 'emptyrow' }, tr(s))
export function pager(view: ReturnType<typeof Model.slice>, key: string, total: number) {
  const { pageCount, index, start, rows } = view
  if (pageCount <= 1) return null
  const go = (s: string, i: number, disabled: boolean) =>
    button('turn:' + i + ':' + key, s, 'tiny ghost', disabled)
  return h('nav', { class: 'pager' }, [
    h('small', start + 1 + '–' + (start + rows.length) + ' / ' + total),
    h('div', [
      go('首页', 0, !index),
      go('上一页', index - 1, !index),
      h('span', index + 1 + ' / ' + pageCount),
      go('下一页', index + 1, index + 1 === pageCount),
      go('末页', pageCount - 1, index + 1 === pageCount),
    ]),
  ])
}
function authorityButton(t: BoardItem) {
  if (!t.authority?.editable || t.closed) return null
  const title = msg('设置决策授权') + ' · ' + t.title
  return h(
    'button',
    { class: 'policyLevel', 'data-a': 'authority:' + t.item, title, 'aria-label': title },
    msg('授权 ') + 'L' + t.authority.level,
  )
}
// A manual closure keeps the native "done" stage but was never accepted: use
// the attention tone instead of the accepted green so it is not read as a pass.
function phaseText(t: BoardItem) {
  if (!t.closed || t.stage !== 'done' || t.externalClosure) return tr(t.phase)
  return msg(
    t.verdict === 'PASS'
      ? '已验收通过'
      : t.verdict === 'FAIL'
        ? '验收未通过'
        : t.verdict === 'BLOCKED'
          ? '验收受阻'
          : '无验收记录',
  )
}
const chipTone = (t: BoardItem): string => {
  const bucket = Model.bucket(t)
  if (bucket !== 3) return ['dim', '', 'warn'][bucket]
  if (t.externalClosure) return t.stage === 'canceled' ? 'dim' : 'warn'
  return t.stage !== 'done' || !t.verdict ? 'dim' : t.verdict === 'PASS' ? 'ok' : 'warn'
}
function closedHue(t: BoardItem) {
  const tone = chipTone(t)
  return tone === 'ok' ? hues[3] : tone === 'warn' ? hues[2] : hues[0]
}
function requestList(rows: BoardItem[], s: BoardState) {
  const view = Model.slice(rows, s.pageIndex, 15)
  const en = s.language === 'en'
  return h(Fragment, [
    h('div', { class: 'requests' }, [
      h('div', { class: 'reqline head' }, [
        h('span', msg('需求与进展') + ' · ' + rows.length),
        ...['项目', '当前阶段', '派工', '最近更新'].map((t) => h('span', tr(t))),
      ]),
      ...view.rows.map((t) =>
        h(
          'div',
          {
            key: t.item,
            class: 'reqline',
            onClick: (e: MouseEvent) => {
              if (e.target instanceof Element && !e.target.closest('button'))
                (e.currentTarget as HTMLElement).querySelector<HTMLButtonElement>('.reqOpen')?.click()
            },
          },
          [
            h('span', [
              h('button', { class: 'reqOpen', 'data-a': 'open:' + t.item }, t.title),
              h(
                'small',
                (t.team ? t.team + ' · ' : '') +
                  (t.nativeNumber ? '#' + t.nativeNumber + ' · ' : '') +
                  (t.next || t.execution || '—'),
              ),
            ]),
            h('span', t.project || '—'),
            h('span', [
              h('span', { class: 'chip ' + chipTone(t) }, [h('i', { class: 'light' }), phaseText(t)]),
              authorityButton(t),
            ]),
            h('span', t.attempts + (en ? '' : ' 次')),
            h('small', s.date(t.updated)),
          ],
        ),
      ),
      rows.length ? null : empty(msg('没有匹配的需求，请调整筛选条件。')),
    ]),
    pager(view, 'requests', rows.length),
  ])
}
export function dateRange(today: Date, week: number, span: number) {
  const start = new Date(today)
  start.setHours(0, 0, 0, 0)
  start.setDate(start.getDate() + week * 7 - ((start.getDay() + 6) % 7))
  const days = Array.from({ length: span + 1 }, (_, i) => {
    const d = new Date(start)
    d.setDate(start.getDate() + i)
    return d
  })
  return { from: +start, end: +days.pop()!, days }
}
function calendar(rows: BoardItem[], s: BoardState) {
  const now = Date.now(),
    today = new Date(now)
  today.setHours(0, 0, 0, 0)
  const { from, end, days } = dateRange(today, s.week, s.span)
  const en = s.language === 'en'
  const start = (t: BoardItem) => Date.parse(t.created || t.updated),
    finish = (t: BoardItem) => (t.closed ? Date.parse(t.updated) : now)
  const visible = rows.filter((t) => start(t) < end && finish(t) >= from),
    view = Model.slice(visible, s.pageIndex, 12)
  const cls = (d: Date) => (+d === +today ? 'today' : [0, 6].includes(d.getDay()) ? 'weekend' : '')
  const short = (n: number) => s.date(n).split(' ')[0]
  const pos = (n: number) => Math.max(0, Math.min(100, (100 * (n - from)) / (end - from)))
  return h(Fragment, [
    h('div', { class: 'bar period line' }, [
      h('div', { class: 'controls' }, [
        button('week:-1', '‹', 'ghost'),
        h('b', short(from) + ' — ' + short(end - 1)),
        button('week:1', '›', 'ghost'),
        button('week:0', msg('本周'), 'tiny'),
      ]),
      tabs(['一周', '两周'], s.span === 7 ? 0 : 1, 'span'),
    ]),
    h('div', { class: 'scroller' }, [
      h(
        'div',
        {
          class: 'planGrid calendar' + (s.span === 14 ? ' fortnight' : ''),
          style: { '--days': s.span, '--axis': s.span * 79 + 'px' },
        },
        [
          h(
            'div',
            { class: 'lefthead' },
            en ? visible.length + ' requests in view' : '本时段 · ' + visible.length + ' 项需求',
          ),
          h(
            'div',
            { class: 'days' },
            days.map((d) =>
              h('span', { class: cls(d) }, [
                en
                  ? ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()]
                  : '周' + '日一二三四五六'[d.getDay()],
                h('b', d.getDate()),
              ]),
            ),
          ),
          ...view.rows.map((t) => {
            const a = pos(start(t)),
              b = pos(finish(t)),
              brief = b - a < 32 / s.span
            const origin = [t.team, t.nativeNumber ? '#' + t.nativeNumber : ''].filter(Boolean).join(' · ')
            const title =
              (origin ? origin + ' · ' : '') +
              t.title +
              ' · ' +
              phaseText(t) +
              ' · ' +
              s.date(start(t)) +
              ' — ' +
              (t.closed ? s.date(finish(t)) : msg('当前'))
            const attrs = { 'data-a': 'open:' + t.item, title }
            return h(Fragment, { key: t.item }, [
              h('div', { class: 'taskname taskWithPolicy' }, [
                h('button', { ...attrs, class: 'timelineOpen' }, [
                  h('span', [
                    h('b', t.title),
                    h('small', [origin, t.project].filter(Boolean).join(' · ') || '—'),
                  ]),
                ]),
                authorityButton(t),
              ]),
              h(
                'div',
                {
                  class: 'slot',
                  style: {
                    '--hue': t.closed ? closedHue(t) : hues[Model.bucket(t)],
                    '--begin': a + '%',
                    '--finish': b + '%',
                  },
                },
                [
                  ...days.map((d) => h('i', { class: cls(d) })),
                  h(
                    'button',
                    { ...attrs, class: 'rangebar' + (brief ? ' point' : ''), 'aria-label': title },
                    [h('span')],
                  ),
                  h(
                    'button',
                    { ...attrs, class: 'rangeLabel ' + ((a + b) / 2 >= 50 ? 'before' : '') },
                    phaseText(t),
                  ),
                ],
              ),
            ])
          }),
        ],
      ),
    ]),
    !visible.length ? empty(msg('本时段没有匹配需求。可切换日期或查看需求列表。')) : null,
    pager(view, 'dates', visible.length),
    h(
      'div',
      { class: 'boardhint' },
      msg('圆点表示短时任务，横线表示需求跨度。悬停查看起止时间，点击查看协作记录。'),
    ),
  ])
}
export const Board = defineComponent({
  name: 'TaskBoard',
  props: { state: { type: Object as PropType<BoardState>, required: true } },
  setup(props) {
    return () => {
      const s = props.state,
        scoped = s.cards.filter((t) => !s.team || (t.team ? 'team:' + t.team : 'legacy') === s.team),
        list = Model.find(Model.boardRows(scoped, s.mode), s.query, s.project)
      const counts = [0, 0, 0, 0]
      const rows = list.filter((t) => {
        const idx = Model.bucket(t)
        counts[idx]++
        return s.filter < 0 || s.filter === idx
      })
      const projects = [...new Set(scoped.map((t) => t.project).filter(Boolean))]
        .filter((p) => p.toLowerCase().includes(s.project.toLowerCase()))
        .slice(0, 30)
      const names = new Set([
        ...(s.teams ?? []),
        ...s.cards.map((c) => c.team).filter((name): name is string => !!name),
      ])
      return h(Fragment, [
        !s.scoped && (names.size > 1 || s.cards.some((c) => c.team))
          ? h('div', { class: 'bar line', style: { marginBottom: '8px' } }, [
              h('small', msg('本机共享台账 · 筛选历史')),
              h(
                'select',
                {
                  id: 'filterTeam',
                  'aria-label': msg('筛选团队'),
                  value: s.team,
                  style: { maxWidth: '53%' },
                },
                [
                  h('option', { value: '' }, msg('全部团队')),
                  ...[...names].map((name) => h('option', { value: 'team:' + name }, tr(name))),
                  h('option', { value: 'legacy' }, msg('未归属')),
                ],
              ),
            ])
          : null,
        h(
          'div',
          { class: 'tally' },
          [-1, 1, 2, 0, 3].map((i) =>
            h(
              'button',
              {
                'data-a': 'status:' + i,
                class: i === s.filter ? 'activecard' : '',
                style: { '--hue': hues[i < 0 ? 1 : i] },
              },
              [
                i < 0 ? s.overviewIcon : h('span', { class: 'light' }),
                h('span', { class: 'status-label' }, msg(i < 0 ? '全部需求' : statuses[i])),
                h('strong', i < 0 ? list.length : counts[i]),
              ],
            ),
          ),
        ),
        h('section', { class: 'box schedule' }, [
          h('div', { class: 'bar line filterbar' }, [
            tabs(['时间线', '需求列表'], s.mode, 'mode'),
            h('div', { class: 'controls searchrow' }, [
              h('input', {
                type: 'search',
                id: 'filterProject',
                value: s.project,
                list: 'projectNames',
                placeholder: msg('全部项目'),
                'aria-label': msg('筛选项目'),
              }),
              h(
                'datalist',
                { id: 'projectNames' },
                projects.map((p) => h('option', { value: p })),
              ),
              h('input', {
                id: 'findTask',
                value: s.query,
                type: 'search',
                placeholder: msg('搜索需求或进展'),
                'aria-label': msg('搜索需求'),
              }),
              button('clear', msg('重置'), 'ghost'),
            ]),
          ]),
          s.mode === 0 ? calendar(rows, s) : requestList(rows, s),
        ]),
      ])
    }
  },
})
