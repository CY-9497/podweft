import { reviewPanel } from './review-panel'
import { defineComponent, h, Fragment, ref, type PropType, type VNodeChild } from 'vue'
import { Model } from '../model'
import { tr } from './i18n'
import { pager } from './board'
import { recoveryCenter } from './recovery'
import { decisions, recordPageKey, type RecordState } from './decision-log'
import type { RunStatus, HandoffCode } from './contracts'
type Round = ReturnType<typeof Model.timeline>[number]
export interface ReplayState extends RunStatus, RecordState {
  feed: Round[]
  step: number
  view: number
  zoom: number
  speed: number
  playing: boolean
  live: boolean
  fullAxis: boolean
  full: boolean
  more: boolean
  phase: string
  title: string
  language: string
  logType: number
  history: Record<string, string>[]
  date: (s: string) => string
  duration: (seconds: number) => string
  symbol: (k: string) => string
  face: (n: number) => string
  artifact: (s: number) => string
  names: string[]
  themes: string[]
  stroke: string[]
}
const div = (cls: string, children: string | VNodeChild[]) => h('div', { class: cls }, children)
const raw = (svg: string) => h('span', { style: 'display:contents', innerHTML: svg })
const button = (a: string, label: string, cls = 'ghost') =>
  h('button', { 'data-a': a, class: cls }, tr(label))
const brief = (s: string, n: number) => (s?.length > n ? s.slice(0, n) + '…' : s || tr('暂无说明'))
function graph(s: ReplayState, items: Round[]) {
  const latest = new Map<number, Round>()
  for (const e of items) if (e.kind !== 'verdict') latest.set(e.id, e)
  const nodes = [...latest.values()],
    en = s.language === 'en'
  const cap = (symbol: string, column: number, text: string, count?: number) =>
    h('div', { class: 'cap', style: { gridColumn: column } }, [
      raw(s.symbol(symbol)),
      text,
      count != null ? h('em', count) : null,
    ])
  const stat = (n: number, name: string) => h('span', [h('b', n), ' ' + tr(name)])
  return h(Fragment, [
    div('fabric', [
      h(
        'div',
        {
          class: 'loom',
          style: {
            zoom: s.zoom,
            gridTemplateRows: '25px repeat(' + (nodes.length || 1) + ',minmax(96px,1fr))',
          },
        },
        [
          h('svg', { class: 'paths' }, [
            h(
              'defs',
              s.stroke.map((k) =>
                h(
                  'marker',
                  {
                    id: k,
                    markerWidth: 7,
                    markerHeight: 7,
                    orient: 'auto-start-reverse',
                    refX: 6.5,
                    refY: 3.5,
                  },
                  [h('path', { d: 'M0 0L7 3.5 0 7 2 3.5Z', fill: 'var(--' + k + ')' })],
                ),
              ),
            ),
          ]),
          cap('lead', 1, en ? 'Lead' : '需求协调'),
          cap('bot', 3, en ? 'Sessions' : '执行会话', nodes.length),
          cap('doc', 5, en ? 'Progress and outcomes' : '处理进展与结果'),
          h('button', { class: 'leadbox', 'data-a': 'owner', style: { gridRow: '2/-1' } }, [
            div('row bar', [raw(s.face(0)), h('span', { class: 'smallstate' }, tr(s.phase))]),
            h('h2', tr('研发总负责人')),
            h('p', s.title),
            div('leadnumbers', [
              stat(items.filter((e) => e.sent).length, '派工'),
              stat(items.filter((e) => e.kind === 'reply').length, '回执'),
            ]),
          ]),
          ...nodes.map((e, i) => {
            const status = e.sent ? 0 : e.issue ? 2 : 1,
              role = Math.max(1, s.names.indexOf(e.role))
            const attr = {
              'data-rid': e.id,
              'data-a': 'event:' + e.index,
              style: { gridRow: i + 2, '--state': 'var(--' + s.stroke[status] + ')', '--c': s.themes[role] },
            }
            return h(Fragment, { key: e.id }, [
              h('button', { ...attr, 'data-state': status, class: 'member' + (e.sent ? ' working' : '') }, [
                raw(s.face(role)),
                div('grow', [
                  div('bar', [
                    h('h3', tr(e.role)),
                    h('span', { class: 'turn' }, [e.round + (en ? ' rounds' : ' 轮'), raw(s.symbol('chev'))]),
                  ]),
                  h('p', brief(e.work, 58)),
                  div('roleline', [h('span', { class: 'tint' }, tr(e.label)), ' · ' + s.date(e.ts)]),
                ]),
              ]),
              h('button', { ...attr, class: 'artifact' }, [
                raw(s.artifact(status)),
                div('grow', [
                  h('h3', (e.task || '') + ' · ' + tr(e.sent ? '已派发' : e.label)),
                  h('p', brief(e.sent ? tr('等待该岗位的进度或终态回执') : e.note || '', 80)),
                ]),
                raw(s.symbol('right')),
              ]),
            ])
          }),
          nodes.length ? null : div('empty', tr('尚无已绑定的岗位派工')),
        ],
      ),
    ]),
    div('ledger', [
      en ? 'Blue · assigned　Green · reply　Orange · check' : '蓝色派工　绿色回执　橙色待核实',
      h('span', { class: 'grow' }),
      tr('点击岗位查看轮次和原会话'),
    ]),
  ])
}
const Receipt = defineComponent({
  name: 'DeliveryRecord',
  props: {
    row: { type: Object as PropType<Round>, required: true },
    state: { type: Object as PropType<ReplayState>, required: true },
  },
  setup(props) {
    const expanded = ref(false)
    return () => {
      const e = props.row,
        s = props.state,
        en = s.language === 'en'
      const verdict = e.kind === 'verdict'
      const title = verdict ? tr(e.label) : e.work || tr(e.task || e.label)
      const note = e.note || ''
      const long = title.length > 50 || note.length > 90 || /\n/.test(title + note)
      const status = verdict ? e.result || tr('待核实') : tr(e.label)
      const warning = e.issue || (verdict && e.result !== 'PASS')
      const round = e.round && !verdict ? (en ? 'Round ' + e.round : '第 ' + e.round + ' 轮') : ''
      return h('div', { class: 'deliveryEntry' }, [
        h('button', { class: 'receiptrow', 'data-a': 'event:' + e.index, title: tr('会话与交付') }, [
          h('time', { datetime: e.ts, title: e.ts }, s.date(e.ts)),
          h('span', { class: 'deliveryRole' }, [h('b', tr(e.role) || '—'), round ? h('small', round) : null]),
          h('span', { class: ['delivertext', { shortened: long && !expanded.value }] }, [
            h('b', title),
            note ? h('span', { class: 'deliveryNote' }, note) : null,
          ]),
          h('span', { class: 'chip ' + (warning ? 'warn' : 'ok') }, [h('i', { class: 'light' }), status]),
          raw(s.symbol('right')),
        ]),
        long
          ? h(
              'button',
              {
                type: 'button',
                class: 'tiny ghost deliveryToggle',
                'aria-expanded': expanded.value,
                onClick: () => {
                  expanded.value = !expanded.value
                },
              },
              expanded.value ? tr('收起') : en ? 'Show full text' : '展开全文',
            )
          : null,
      ])
    }
  },
})
function receipts(s: ReplayState) {
  const rows = s.feed.filter((e) => !e.sent && e.kind !== 'alert').reverse()
  const view = Model.slice(rows, s.recordPage, 15)
  const en = s.language === 'en'
  return h('section', { class: 'deliveryLog' }, [
    div('pad15 bar', [
      h('h2', [tr('全部交付记录'), h('small', ' · ' + rows.length)]),
      h(
        'small',
        en ? 'Newest first · Select a delivery to view its chat' : '最新在前 · 点击记录查看会话与交付',
      ),
    ]),
    rows.length
      ? div(
          'deliveryHead',
          (en ? ['Time', 'Role', 'Task and notes', 'Status'] : ['时间', '岗位', '任务与备注', '状态']).map(
            (label) => h('span', label),
          ),
        )
      : null,
    ...view.rows.map((row) => h(Receipt, { key: s.item + '-' + row.index, row, state: s })),
    rows.length
      ? pager(view, recordPageKey(s.item, s.view), rows.length)
      : div('emptyrow', tr('暂无交付记录')),
  ])
}
function lanes(s: ReplayState, items: Round[]) {
  const following = s.live && !s.playing && s.step === s.feed.length - 1
  const groups = Model.intervalGroups(items, !s.fullAxis, following ? Date.now() : undefined)
  if (!groups.length) return div('emptyrow', tr('暂无派工'))
  const stamp = (ms: number) => s.date(new Date(ms).toISOString())
  return h('section', { class: 'runIntervals' + (s.fullAxis ? ' wholeAxis' : '') }, [
    div('bar wfHeader', [
      h('h3', tr('各轮执行区间')),
      div('tabs', [
        button('axis:0', '分段', !s.fullAxis ? 'sel' : ''),
        button('axis:1', '全程', s.fullAxis ? 'sel' : ''),
      ]),
    ]),
    h(
      'p',
      { class: 'wfNote' },
      tr(s.fullAxis ? '全程共用时间轴，包含空档。' : '空档处分段，段内共用时间轴。点击各轮查看派工与回执。'),
    ),
    ...groups.map((group) =>
      h('div', { class: 'wfGroup', key: group.runs[0].row.index }, [
        div('wf axis', [
          h('span', tr('岗位 · 轮次')),
          h('div', [h('span', stamp(group.from)), h('span', stamp(group.to))]),
          h('span', tr('执行时长')),
        ]),
        ...group.runs.map(({ row, end, start, width, from, to }) => {
          const elapsed = s.duration(Math.floor((to - from) / 1000))
          const timing = end ? elapsed : tr('在途') + (to > from ? ' · ' + elapsed : '')
          const label = end?.issue ? tr(end.label) + ' · ' + timing : timing
          const tip = [
            tr(row.role),
            s.language === 'en' ? 'Round ' + row.round : '第 ' + row.round + ' 轮',
            s.date(row.ts) + ' — ' + (end ? s.date(end.ts) : tr('在途')),
            label,
          ].join(' · ')
          return h(
            'button',
            {
              key: row.index,
              class: 'wf ' + (end?.issue ? 'issue' : end ? 'done' : 'pending'),
              'data-a': 'event:' + row.index,
              title: tip + '\n' + brief(row.work, 80),
            },
            [
              h('span', { class: 'wfRole' }, tr(row.role) + ' · ' + row.round),
              h('span', { class: 'wfTrack' }, [
                h('i', { style: { '--start': start + '%', '--width': width + '%' } }),
              ]),
              h('span', { class: 'wfTime' }, label),
            ],
          )
        }),
      ]),
    ),
  ])
}
function playback(s: ReplayState) {
  const max = s.feed.length - 1
  if (max <= 0) return null
  const pct = (n: number) => (100 * n) / max + '%'
  const control = (name: string, icon: string, cls: string, tip: string) =>
    h('button', { 'data-a': name, title: tr(tip), 'aria-label': tr(tip), class: cls }, [raw(s.symbol(icon))])
  return div('row play', [
    control('play', s.playing ? 'pause' : 'play', 'primary', s.playing ? '暂停' : '播放'),
    control('restart', 'reset', 'ghost', '从头开始'),
    div('seekrail', [
      h(
        'div',
        { class: 'filament', style: { '--pos': pct(s.step) } },
        s.feed.map((e, i) =>
          h('i', { key: i, class: 'notch' + (e.issue ? ' issue' : ''), style: { left: pct(i) } }),
        ),
      ),
      h('input', { type: 'range', id: 'range', min: 0, max, value: s.step, 'aria-label': tr('回放进度') }),
      h('div', { class: 'timehint', hidden: true }),
    ]),
    h('small', { class: 'mono' }, s.date(s.feed[s.step]?.ts)),
    h(
      'select',
      { id: 'speed', 'aria-label': tr('回放速度'), value: s.speed },
      [0.5, 1, 2, 4].map((v) => h('option', { value: v }, v + '×')),
    ),
    button('end', '最新'),
  ])
}
function log(s: ReplayState) {
  const events = s.history
    .filter((e) => !s.logType || ['attach', 'release', 'verdict'][s.logType - 1] === e.op)
    .slice(0, s.more ? 75 : 5)
  return h('section', { class: 'events box' }, [
    div('bar tools', [
      h('h2', [tr('运行动态') + '　', h('small', tr('最近日志'))]),
      div('controls', [
        h(
          'select',
          { id: 'logType', value: s.logType },
          ['全部', '派工', '回执', '裁决'].map((k, i) => h('option', { value: i }, tr(k))),
        ),
        button('more', s.more ? '收起' : '展开'),
      ]),
    ]),
    ...events.map((e) =>
      div('record', [
        h('small', s.date(e.ts)),
        h('b', e.name),
        h('small', tr(e.role)),
        h('span', e.note || e.info),
      ]),
    ),
    events.length ? null : div('emptyrow', tr('暂无记录')),
  ])
}
const handoffLabels: Record<HandoffCode, [string, string]> = {
  registered: ['实测结果已登记，待负责人复核', 'Results recorded, awaiting lead review'],
  pending: ['等待投递通知', 'Notification queued'],
  unknown: ['投递结果待核实，请勿重派', 'Delivery unconfirmed. Do not reassign.'],
  notified: ['通知已发出，待接手', 'Notification sent, awaiting takeover'],
  delivered: ['已送达原会话，待处理', 'Delivered to the original chat, awaiting action'],
  unbound: ['派工消息待关联', 'Assignment message not linked'],
  attention: ['岗位需要协助', 'Assistance needed'],
  restart: ['等待本机重启交接', 'Awaiting local restart handoff'],
  blocked: ['验证条件未满足', 'Verification conditions unmet'],
  reviewed: ['负责人已处理回执', 'Reply reviewed by lead'],
}
function runStatus(s: ReplayState) {
  const { workflow, recovery } = s
  const health = recovery?.length
    ? s.health?.filter((row) => ['registered', 'reviewed'].includes(row.code))
    : s.health
  const pendingNotice = recovery?.length ? null : s.pendingNotice
  if (!s.audit && !workflow && !health?.length && !pendingNotice && !recovery?.length) return null
  const en = s.language === 'en'
  return h(
    'section',
    { class: 'handoffStatus line', 'aria-label': en ? 'Current handoffs' : '当前交接状态' },
    [
      workflow
        ? h('span', [
            h('b', en ? 'Workflow · ' : '流程 · '),
            [workflow.team, tr(workflow.name), workflow.revision, workflow.step ? tr(workflow.step) : '']
              .filter(Boolean)
              .join(' / '),
          ])
        : null,
      workflow?.failure
        ? h('span', { class: 'warn' }, [
            workflow.failure.label,
            ' · ',
            tr(workflow.failure.role),
            ' · ',
            tr(
              { return: '交原岗调整', decide: '负责人裁决', hold: '暂缓并保留进度' }[workflow.failure.action],
            ),
          ])
        : null,
      pendingNotice
        ? h(
            'span',
            { class: 'warn' },
            en ? 'Pending notice · resume from the original chat only' : '通知未发出 · 仅从原会话续发',
          )
        : null,
      health?.length ? h('b', en ? 'Latest handoffs' : '最新交接') : null,
      ...(health ?? []).map(({ code, role }) => {
        const label = (handoffLabels[code] ?? handoffLabels.unknown)[en ? 1 : 0]
        const warning = ['unknown', 'unbound', 'attention', 'restart', 'blocked'].includes(code)
        return h('span', { class: ['chip', { warn: warning }], 'data-health': code }, [
          h('i', { class: 'light' }),
          (role ? tr(role) + ' · ' : '') + label,
        ])
      }),
      reviewPanel(s.audit),
      recoveryCenter(recovery),
    ],
  )
}

export const Replay = defineComponent({
  name: 'RunReplay',
  props: { state: { type: Object as PropType<ReplayState>, required: true } },
  setup(props) {
    return () => {
      const s = props.state,
        rows = s.feed.slice(0, s.step + 1)
      const records = s.view === 2 || s.view === 3
      const tabs = div(
        'tabs runTabs',
        ['协作图', '并行时序', '交付记录', s.language === 'en' ? 'Decisions' : '决策记录'].map((v, i) =>
          button('view:' + i, v, s.view === i ? 'sel' : ''),
        ),
      )
      const zoom =
        s.view === 0
          ? [button('minus', '−'), h('small', Math.round(s.zoom * 100) + '%'), button('plus', '＋')]
          : []
      return h(Fragment, [
        div('board', [
          h('section', { class: 'box' }, [
            div('bar tools line', [
              tabs,
              div('controls', [
                ...zoom,
                h('button', { 'data-a': 'ghostFull', class: 'ghost' }, [
                  raw(s.symbol('zoom')),
                  tr(s.full ? '还原' : '全景'),
                ]),
              ]),
            ]),
            records ? null : runStatus(s),
            s.view === 3
              ? decisions(s)
              : s.view === 2
                ? receipts(s)
                : s.view === 1
                  ? lanes(s, rows)
                  : graph(s, rows),
            records ? null : playback(s),
          ]),
        ]),
        records ? null : log(s),
      ])
    }
  },
})
