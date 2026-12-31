import { modeText, scopeText } from './workflow-labels'
import { tr, msg, type MessageKey } from './i18n'
import { reviewPanel } from './review-panel'
import { RunPaths } from './run-paths'
import { defineComponent, h, Fragment, ref, type PropType, type VNodeChild } from 'vue'
import { Model } from '../model'
import { pager } from './board'
import { recoveryCenter } from './recovery'
import { decisions, recordPageKey, type RecordState } from './decision-log'
import type { RunStatus, HandoffCode } from './contracts'
type Round = ReturnType<typeof Model.timeline>[number]
export interface ReplayState extends RunStatus, RecordState {
  feed: Round[]
  step: number
  seek?: (index: number) => void
  view: number
  zoom: number
  speed: number
  playing: boolean
  live: boolean
  fullAxis: boolean
  full: boolean
  more: boolean
  phase: string
  stage: string
  closed: boolean
  verdict: string | null
  externalClosure?: boolean
  updated: string
  title: string
  language: string
  logType: number
  history: Record<string, string>[]
  date: (s: string) => string
  duration: (seconds: number) => string
  symbol: (k: string) => VNodeChild
  face: (n: number) => VNodeChild
  artifact: (s: number) => VNodeChild
  names: string[]
  themes: string[]
  stroke: string[]
}
const div = (cls: string, children: string | VNodeChild[]) => h('div', { class: cls }, children)
const button = (a: string, label: string, cls = 'ghost') =>
  h('button', { 'data-a': a, class: cls }, tr(label))
const brief = (s: string, n: number) => (s?.length > n ? s.slice(0, n) + '…' : s || msg('暂无说明'))
const Graph = defineComponent({
  name: 'RunGraph',
  props: {
    state: { type: Object as PropType<ReplayState>, required: true },
    items: { type: Array as PropType<Round[]>, required: true },
  },
  setup(props) {
    const active = ref<number>()
    const highlight = (id?: number) => {
      active.value = window.innerWidth > 570 ? id : undefined
    }
    return () => {
      const { state: s, items } = props
      const latest = new Map<number, Round>()
      for (const e of items) if (e.kind !== 'verdict') latest.set(e.id, e)
      const nodes = [...latest.values()]
      const cap = (symbol: string, column: number, text: string, count?: number) =>
        h('div', { class: 'cap', style: { gridColumn: column } }, [
          s.symbol(symbol),
          text,
          count != null ? h('em', count) : null,
        ])
      const stat = (n: number, name: string) => h('span', [h('b', n), ' ' + tr(name)])
      return h(Fragment, [
        div('fabric', [
          h(
            'div',
            {
              class: ['loom', { filtered: nodes.some((row) => row.id === active.value) }],
              style: {
                zoom: s.zoom,
                gridTemplateRows: '25px repeat(' + (nodes.length || 1) + ',minmax(96px,1fr))',
              },
            },
            [
              h(RunPaths, { state: s, active: active.value }),
              cap('lead', 1, msg('需求协调')),
              cap('bot', 3, msg('执行会话'), nodes.length),
              cap('doc', 5, msg('处理进展与结果')),
              h('button', { class: 'leadbox', 'data-a': 'owner', style: { gridRow: '2/-1' } }, [
                div('row bar', [s.face(0), h('span', { class: 'smallstate' }, tr(s.phase))]),
                h('h2', msg('研发总负责人')),
                h('p', s.title),
                div('leadnumbers', [
                  stat(items.filter((e) => e.sent).length, '派工'),
                  stat(items.filter((e) => e.kind === 'reply').length, '回执'),
                ]),
              ]),
              ...nodes.map((e, i) => {
                const status = e.sent ? 0 : e.issue ? 2 : 1,
                  role = Math.max(1, s.names.indexOf(e.role))
                const lit = active.value === e.id
                const attr = {
                  onMouseenter: () => highlight(e.id),
                  onMouseleave: () => highlight(),
                  onFocus: () => highlight(e.id),
                  onBlur: () => highlight(),
                  'data-rid': e.id,
                  'data-a': 'event:' + e.index,
                  style: {
                    gridRow: i + 2,
                    '--state': 'var(--' + s.stroke[status] + ')',
                    '--c': s.themes[role],
                  },
                }
                return h(Fragment, { key: e.id }, [
                  h(
                    'button',
                    { ...attr, 'data-state': status, class: ['member', { working: e.sent, lit }] },
                    [
                      s.face(role),
                      div('grow', [
                        div('bar', [
                          h('h3', tr(e.role)),
                          h('span', { class: 'turn' }, [e.round + msg(' 轮'), s.symbol('chev')]),
                        ]),
                        h('p', brief(e.work, 58)),
                        div('roleline', [h('span', { class: 'tint' }, tr(e.label)), ' · ' + s.date(e.ts)]),
                      ]),
                    ],
                  ),
                  h('button', { ...attr, class: ['artifact', { lit }] }, [
                    s.artifact(status),
                    div('grow', [
                      h('h3', (e.task || '') + ' · ' + tr(e.sent ? '已派发' : e.label)),
                      h('p', brief(e.sent ? msg('等待该岗位的进度或终态回执') : e.note || '', 80)),
                    ]),
                    s.symbol('right'),
                  ]),
                ])
              }),
              nodes.length ? null : div('empty', msg('尚无已绑定的岗位派工')),
            ],
          ),
        ]),
        div('ledger', [
          msg('蓝色派工　绿色回执　橙色待核实'),
          h('span', { class: 'grow' }),
          msg('点击岗位查看轮次和原会话'),
        ]),
      ])
    }
  },
})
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
      const status = verdict ? e.result || msg('待核实') : tr(e.label)
      const warning = e.issue || (verdict && e.result !== 'PASS')
      const round = e.round && !verdict ? (en ? 'Round ' + e.round : '第 ' + e.round + ' 轮') : ''
      return h('div', { class: 'deliveryEntry' }, [
        h('button', { class: 'receiptrow', 'data-a': 'event:' + e.index, title: msg('会话与交付') }, [
          h('time', { datetime: e.ts, title: e.ts }, s.date(e.ts)),
          h('span', { class: 'deliveryRole' }, [h('b', tr(e.role) || '—'), round ? h('small', round) : null]),
          h('span', { class: ['delivertext', { shortened: long && !expanded.value }] }, [
            h('b', title),
            note ? h('span', { class: 'deliveryNote' }, note) : null,
          ]),
          h('span', { class: 'chip ' + (warning ? 'warn' : 'ok') }, [h('i', { class: 'light' }), status]),
          s.symbol('right'),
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
              expanded.value ? msg('收起') : msg('展开全文'),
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
      h('h2', [msg('全部交付记录'), h('small', ' · ' + rows.length)]),
      h('small', msg('最新在前 · 点击记录查看会话与交付')),
    ]),
    deliveryState(s),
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
      : div('emptyrow', msg('暂无交付记录')),
  ])
}
// Closed items must read differently when they were accepted and when the
// user only closed the native card. Never show a manual closure as a pass.
function deliveryState(s: ReplayState) {
  if (!s.closed) return null
  const accepted = !s.externalClosure && s.stage === 'done' && s.verdict === 'PASS'
  if (!accepted && !s.externalClosure) {
    if (s.stage === 'canceled') return null
    return h(
      'div',
      { class: 'deliveryState', role: 'status' },
      msg(s.verdict === 'FAIL' ? '验收未通过' : s.verdict === 'BLOCKED' ? '验收受阻' : '无验收记录'),
    )
  }
  const canceled = s.stage === 'canceled'
  return h(
    'div',
    {
      class: 'deliveryState ' + (accepted ? 'ok' : 'warn'),
      role: 'status',
      'data-delivery': accepted ? 'accepted' : canceled ? 'canceled' : 'manual',
    },
    [
      h('span', { class: 'chip ' + (accepted ? 'ok' : 'warn') }, [
        h('i', { class: 'light' }),
        accepted ? msg('已验收通过') : msg('未验收'),
      ]),
      h(
        'small',
        accepted
          ? msg('验收结论为通过，可对照下方验收裁决与回执。')
          : (canceled ? msg('手动取消') : msg('手动结束')) +
              ' · ' +
              msg('原生事项由用户结束，保留代码与历史，未判验收通过'),
      ),
    ],
  )
}
function lanes(s: ReplayState, items: Round[]) {
  const following = s.live && !s.playing && s.step === s.feed.length - 1
  const groups = Model.intervalGroups(items, !s.fullAxis, following ? Date.now() : undefined)
  if (!groups.length) return div('emptyrow', msg('暂无派工'))
  const stamp = (ms: number) => s.date(new Date(ms).toISOString())
  return h('section', { class: 'runIntervals' + (s.fullAxis ? ' wholeAxis' : '') }, [
    div('bar wfHeader', [
      h('h3', msg('各轮执行区间')),
      div('tabs', [
        button('axis:0', msg('分段'), !s.fullAxis ? 'sel' : ''),
        button('axis:1', msg('全程'), s.fullAxis ? 'sel' : ''),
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
          h('span', msg('岗位 · 轮次')),
          h('div', [h('span', stamp(group.from)), h('span', stamp(group.to))]),
          h('span', msg('执行时长')),
        ]),
        ...group.runs.map(({ row, end, start, width, from, to }) => {
          const elapsed = s.duration(Math.floor((to - from) / 1000))
          const timing = end ? elapsed : msg('在途') + (to > from ? ' · ' + elapsed : '')
          const label = end?.issue ? tr(end.label) + ' · ' + timing : timing
          const tip = [
            tr(row.role),
            s.language === 'en' ? 'Round ' + row.round : '第 ' + row.round + ' 轮',
            s.date(row.ts) + ' — ' + (end ? s.date(end.ts) : msg('在途')),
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
// Scrubbing previews just the timestamp and rail. Commit the graph step on
// change so dragging does not rebuild every card on every pointer move.
const Playback = defineComponent({
  props: { state: { type: Object as PropType<ReplayState>, required: true } },
  setup(props) {
    const preview = ref<number>()
    return () =>
      playback(props.state, preview.value, (position) => {
        preview.value = position
      })
  },
})
function playback(s: ReplayState, preview: number | undefined, seek: (position?: number) => void) {
  const max = s.feed.length - 1
  if (max <= 0) return null
  const position = Math.min(max, preview ?? s.step)
  const pct = (n: number) => (100 * n) / max + '%'
  const control = (name: string, icon: string, cls: string, tip: string) =>
    h('button', { 'data-a': name, title: tr(tip), 'aria-label': tr(tip), class: cls }, [s.symbol(icon)])
  return div('row play', [
    control('play', s.playing ? 'pause' : 'play', 'primary', s.playing ? '暂停' : '播放'),
    control('restart', 'reset', 'ghost', '从头开始'),
    div('seekrail', [
      h(
        'div',
        { class: 'filament', style: { '--pos': pct(position) } },
        s.feed.map((e, i) =>
          h('i', { key: i, class: 'notch' + (e.issue ? ' issue' : ''), style: { left: pct(i) } }),
        ),
      ),
      h('input', {
        type: 'range',
        id: 'range',
        min: 0,
        max,
        value: position,
        onInput: (e: Event) => seek((e.target as HTMLInputElement).valueAsNumber),
        onChange: (e: Event) => {
          s.seek?.((e.target as HTMLInputElement).valueAsNumber)
          seek()
        },
        'aria-label': msg('回放进度'),
      }),
      h('div', { class: 'timehint', hidden: true }),
    ]),
    h('small', { class: 'mono' }, s.date(s.feed[position]?.ts)),
    h(
      'select',
      { id: 'speed', 'aria-label': msg('回放速度'), value: s.speed },
      [0.5, 1, 2, 4].map((v) => h('option', { value: v }, v + '×')),
    ),
    button('end', msg('最新')),
  ])
}
function log(s: ReplayState) {
  const events = s.history
    .filter((e) => !s.logType || ['attach', 'release', 'verdict'][s.logType - 1] === e.op)
    .slice(0, s.more ? 75 : 5)
  return h('section', { class: 'events box' }, [
    div('bar tools', [
      h('h2', [msg('运行动态') + '　', h('small', msg('最近日志'))]),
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
    events.length ? null : div('emptyrow', msg('暂无记录')),
  ])
}
const handoffLabels: Record<HandoffCode, MessageKey> = {
  registered: '实测结果已登记，待负责人复核',
  pending: '等待投递通知',
  unknown: '投递结果待核实，请勿重派',
  notified: '通知已发出，待接手',
  delivered: '已送达原会话，待处理',
  dispatching: '正在派工',
  sendFailed: '派工发送失败',
  unbound: '派工消息待关联',
  attention: '岗位需要协助',
  restart: '等待本机重启交接',
  blocked: '验证条件未满足',
  reviewed: '负责人已处理回执',
}
function runStatus(s: ReplayState) {
  const { workflow, recovery } = s
  const health = recovery?.length
    ? s.health?.filter((row) => ['registered', 'reviewed', 'dispatching'].includes(row.code))
    : s.health
  const pendingNotice = recovery?.length ? null : s.pendingNotice
  if (!s.audit && !workflow && !health?.length && !pendingNotice && !recovery?.length) return null
  return h('section', { class: 'handoffStatus line', 'aria-label': msg('当前交接状态') }, [
    workflow
      ? h('span', [
          h('b', msg('流程 · ')),
          [
            workflow.team,
            workflow.scope ? scopeText(workflow.scope) : '',
            tr(workflow.name),
            workflow.mode ? modeText(workflow.mode) : '',
            workflow.revision,
            workflow.step ? tr(workflow.step) : msg('节点已完成'),
          ]
            .filter(Boolean)
            .join(' / '),
        ])
      : null,
    ...(workflow?.skipped ?? []).map((n) =>
      h('span', { class: 'warn' }, msg('已跳过 · ') + n.label + ' · ' + n.reason),
    ),
    workflow?.failure
      ? h('span', { class: 'warn' }, [
          workflow.failure.label,
          ' · ',
          tr(workflow.failure.role),
          ' · ',
          tr({ return: '交原岗调整', decide: '负责人裁决', hold: '暂缓并保留进度' }[workflow.failure.action]),
        ])
      : null,
    pendingNotice ? h('span', { class: 'warn' }, msg('通知未发出 · 仅从原会话续发')) : null,
    health?.length ? h('b', msg('最新交接')) : null,
    ...(health ?? []).map(({ code, role }) => {
      const label = msg(handoffLabels[code] ?? handoffLabels.unknown)
      const warning = ['unknown', 'unbound', 'sendFailed', 'attention', 'restart', 'blocked'].includes(code)
      return h('span', { class: ['chip', { warn: warning }], 'data-health': code }, [
        h('i', { class: 'light' }),
        (role ? tr(role) + ' · ' : '') + label,
      ])
    }),
    reviewPanel(s.audit),
    recoveryCenter(recovery),
  ])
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
        ['协作图', '并行时序', '交付记录', msg('决策记录')].map((v, i) =>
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
                  s.symbol('zoom'),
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
                  : h(Graph, { key: s.item, state: s, items: rows }),
            records ? null : h(Playback, { key: s.item, state: s }),
          ]),
        ]),
        records ? null : log(s),
      ])
    }
  },
})
