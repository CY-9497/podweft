import { describe, expect, it } from 'vitest'
import { h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { Model, type FlowEvent } from '../src/model'
import { Replay, type ReplayState } from '../src/ui/replay'
import { decisionAnalysis, decisionMetrics } from '../src/ui/decision-log'
import { setLanguage } from '../src/ui/i18n'

const ts = '2026-12-29T08:00:00Z'
function panel(view: number, flow: FlowEvent[], extra: Partial<ReplayState> = {}) {
  const state: ReplayState = {
    item: 7,
    recordPage: 0,
    feed: Model.timeline({ flow }),
    step: 0,
    view,
    zoom: 1,
    speed: 1,
    playing: false,
    live: true,
    fullAxis: false,
    full: false,
    more: false,
    phase: '实施',
    title: 'Example',
    language: 'zh',
    logType: 0,
    history: [],
    health: [{ code: 'reviewed', role: '测试工程师' }],
    date: () => '12/29 16:00',
    duration: String,
    symbol: () => '',
    face: () => '',
    artifact: () => '',
    names: [],
    themes: [],
    stroke: [],
    ...extra,
  }
  setLanguage(state.language)
  return renderToString(h(Replay, { state }))
}

describe('run workbench records', () => {
  const sent: FlowEvent = {
    kind: 'send',
    ts,
    role: '测试工程师',
    note: '检查订单日期',
    task: '测试',
    chat: 'qa',
  }
  const flow: FlowEvent[] = [
    sent,
    { kind: 'reply', ts, send: 0, note: '覆盖全部范围'.repeat(40) + '<script>' },
    { kind: 'alert', ts, send: 0, note: '流程告警' },
    { kind: 'verdict', ts, result: 'FAIL', note: '日期错误' },
  ]

  it('renders Vue icons directly and treats text from icon callbacks and assignments as text', async () => {
    const html = await panel(0, [{ ...sent, note: '<i>assignment</i>' }, flow[1]], {
      symbol: (name) => h('svg', { 'data-icon': name }),
      face: (role) => h('span', { 'data-role': role }),
      artifact: () => '<i>artifact</i>',
    })
    expect(html).toContain('<svg data-icon="play">')
    expect(html).toContain('<span data-role="1">')
    expect(html).toContain('&lt;i&gt;assignment&lt;/i&gt;')
    expect(html).toContain('&lt;i&gt;artifact&lt;/i&gt;')
    expect(html).not.toMatch(/\[object Object\]|<i>(artifact|assignment)<\/i>/)
  })

  it('keeps the full delivery history independent from the playback position and links to each event', async () => {
    const html = await panel(2, flow)
    expect(html.match(/class="receiptrow"/g)).toHaveLength(2)
    expect(html.indexOf('data-a="event:3"')).toBeLessThan(html.indexOf('data-a="event:1"'))
    expect(html).toContain('检查订单日期')
    expect(html).toContain('FAIL')
    expect(html).toContain('展开全文')
    expect(html).toContain('aria-expanded="false"')
    expect(html).not.toMatch(/<script>|流程告警|handoffStatus|class="row play"|class="events box"/)
    expect(await panel(0, flow)).toContain('handoffStatus')
  })

  it('paginates deliveries for this request after omitting sends and alerts', async () => {
    const replies = Array.from(
      { length: 16 },
      (_, i): FlowEvent => ({ kind: 'reply', ts, send: 0, note: 'reply-' + i }),
    )
    const html = await panel(2, [sent, ...replies], { recordPage: 1 })
    expect(html.match(/class="receiptrow"/g)).toHaveLength(1)
    expect(html).toContain('reply-0')
    expect(html).toContain('16–16 / 16')
    expect(html).toContain('turn:0:deliveries7')
    expect(await panel(2, [])).toContain('暂无交付记录')
  })

  const authority = {
    level: 1,
    source: 'team',
    team: 'R&D',
    revision: 2,
    scopes: [],
    editable: true,
  } as const
  const decisionStats = {
    autonomous: 5,
    human: 3,
    waitingSeconds: 0,
    rework: 1,
    verified: 4,
    passed: 3,
    avoidable: null,
  }

  it('renders recorded decisions newest first, with provenance and details', async () => {
    const html = await panel(3, [], {
      authority: { ...authority, scopes: [] },
      decisionStats,
      decisionLog: [
        { kind: 'request', title: '请确认', at: ts, role: '前端工程师' },
        {
          kind: 'auto',
          title: '复验日期',
          at: ts,
          role: '测试工程师',
          reason: '日期不匹配',
          impact: '趋势图',
          plan: '使用显式转换',
          evidence: '<script>',
          outcome: 'pass',
        },
      ],
    })
    expect(html).toContain('data-a="authority:7"')
    expect(html).toContain('R&amp;D')
    expect(html).toContain('自主')
    expect(html).toContain('人工')
    expect(html).toContain('<details')
    expect(html.indexOf('复验日期')).toBeLessThan(html.indexOf('请确认'))
    for (const value of ['测试工程师', '日期不匹配', '趋势图', '使用显式转换', '&lt;script&gt;'])
      expect(html).toContain(value)
    expect(html).not.toContain('<script>')
  })

  it('distinguishes unanswered requests and old entries without verification, including on a read-only request', async () => {
    const html = await panel(3, [], {
      authority: { ...authority, scopes: [], editable: false },
      decisionLog: [
        { kind: 'request', title: '确认变更', at: ts, role: '前端工程师', outcome: 'pending' },
        { kind: 'lead', title: '决定方向', at: ts, role: '研发总负责人' },
      ],
    })
    expect(html).toContain('待答复')
    expect(html).toContain('未核实')
    expect(html).not.toContain('data-a="authority:7"')
  })

  it('uses verified outcomes for rates and distinguishes zero from missing data', () => {
    setLanguage('zh')
    const metrics = (stats?: ReplayState['decisionStats']) =>
      decisionMetrics(stats, (n) => n + 's').map((row) => row.value)
    expect(metrics(decisionStats)).toEqual(expect.arrayContaining(['5', '3', '0s', '75.0%', '1', '未采集']))
    expect(metrics({ ...decisionStats, verified: 0, passed: 0, waitingSeconds: null })).not.toContain('0.0%')
    expect(metrics().every((value) => value === '未采集')).toBe(true)
  })

  it('shows the verified denominator in decision analysis and renders formatted durations as text', async () => {
    setLanguage('en')
    const html = await renderToString(decisionAnalysis(decisionStats, (n) => '<time>' + n + '</time>'))
    expect(html.match(/class="insight"/g)).toHaveLength(6)
    expect(html).toContain('&lt;time&gt;0&lt;/time&gt;')
    expect(html).toContain('75.0%')
    expect(html).toContain('Passed / verified · 3 / 4')
    const empty = await renderToString(decisionAnalysis(undefined, String))
    expect(empty.match(/Unavailable/g)).toHaveLength(6)
    expect(empty).not.toContain('Passed / verified')
  })

  it('localizes generated decision headings but preserves the original evidence', async () => {
    const html = await panel(3, [], {
      language: 'en',
      decisionLog: [
        { kind: 'human', at: ts, role: '用户', title: '暂缓 · 需求范围', evidence: '原始凭证' },
        { kind: 'auto', at: ts, role: '测试工程师', title: '测试与补验策略' },
      ],
    })
    expect(html).toContain('Deferred · Requirements')
    expect(html).toContain('Test strategy')
    expect(html).toContain('User')
    expect(html).toContain('原始凭证')
  })

  it('offers a decision view even with no delivery feed and does not infer decisions from verdicts', async () => {
    const html = await panel(3, flow, { language: 'en' })
    expect(html).toContain('data-a="view:3"')
    expect(html).toContain('Decisions')
    expect(html).toContain('Unavailable')
    expect(html).not.toContain('data-a="authority:7"')
    expect(html).not.toMatch(/handoffStatus|class="row play"|class="events box"|日期错误|class="loom"/)
  })
})
