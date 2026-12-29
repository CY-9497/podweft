import { language, tr, msg } from './i18n'
import { h } from 'vue'
import {
  levelLabel,
  scopes,
  scopeLabel,
  LABELS,
  type AuthorityView,
  type DecisionEntry,
  type DecisionStats,
} from '../../engine/authority'
import { Model } from '../model'
import { pager } from './board'

export interface RecordState {
  item: number
  recordPage: number
  authority?: AuthorityView
  decisionLog?: DecisionEntry[]
  decisionStats?: DecisionStats
}

export const recordPageKey = (item: number, view: number) => (view === 3 ? 'decisions' : 'deliveries') + item
const count = (n?: number | null) => (n != null && Number.isFinite(n) ? String(n) : msg('未采集'))

export function decisionMetrics(stats: DecisionStats | undefined, duration: (n: number) => string) {
  const verified = stats?.verified
  const passed = stats?.passed
  const measured = verified != null && verified > 0 && passed != null && Number.isFinite(passed)
  return [
    { label: msg('自主决策'), value: count(stats?.autonomous) },
    { label: msg('人工决策'), value: count(stats?.human) },
    {
      label: msg('等待人工答复'),
      value:
        stats?.waitingSeconds != null && Number.isFinite(stats.waitingSeconds)
          ? duration(stats.waitingSeconds)
          : msg('未采集'),
    },
    {
      label: msg('自主决策成功率'),
      value: measured ? ((100 * passed) / verified).toFixed(1) + '%' : msg('未采集'),
      note: verified == null ? '' : msg('通过 / 已验证') + ' · ' + count(passed) + ' / ' + verified,
    },
    { label: msg('自主决策返工'), value: count(stats?.rework) },
    { label: msg('可避免的人工介入'), value: count(stats?.avoidable) },
  ]
}

export function decisionAnalysis(stats: DecisionStats | undefined, duration: (n: number) => string) {
  return h('section', { class: 'box pad stack' }, [
    h('h2', msg('决策分析')),
    h(
      'div',
      { class: 'decisionMetrics' },
      decisionMetrics(stats, duration).map(({ label, value, note }) =>
        h('div', { class: 'insight', key: label }, [
          h('small', label),
          h('b', value),
          note ? h('small', note) : null,
        ]),
      ),
    ),
    h(
      'p',
      msg(
        '人工决策按最终答复统计。等待时间仅统计可归属的时段，收到首次答复即停止计时。自主决策成功率按已验证结果计算。',
      ),
    ),
  ])
}

function authoritySource(authority: AuthorityView) {
  const sources = {
    default: msg('系统默认'),
    team: msg('团队设置') + (authority.team ? ' · ' + authority.team : ''),
    ticket: msg('需求设置'),
    user: msg('用户明确授权'),
  }
  return sources[authority.source]
}

function overview(s: RecordState) {
  const a = s.authority
  const summary = (label: string, value: string) => h('div', [h('small', label), h('b', value)])
  return h('div', { class: 'decisionOverview' }, [
    summary(msg('当前自主等级'), a ? levelLabel(a.level, language === 'en') : msg('未采集')),
    summary(msg('授权来源'), a ? authoritySource(a) : msg('未采集')),
    summary(msg('人工决策'), count(s.decisionStats?.human)),
    summary(msg('自主决策'), count(s.decisionStats?.autonomous)),
    a?.editable ? h('button', { class: 'tiny', 'data-a': 'authority:' + s.item }, msg('设置需求授权')) : null,
  ])
}

const english = new Map<string, string>([
  [LABELS.requirements, 'Requirements'],
  [LABELS.choice, 'Proposed approach'],
  [LABELS.prototype, 'Prototype'],
  [LABELS.experience, 'Requirements and prototype'],
  [LABELS.architecture, 'Architecture'],
  [LABELS.solution, 'Design and implementation plan'],
  [LABELS.change, 'Scope change'],
  [LABELS.repair, 'Revised fix'],
  [LABELS.operations, 'Environment update'],
  [LABELS.workflow, 'Workflow review'],
  ['暂缓', 'Deferred'],
  ['打回修改', 'Changes requested'],
  ['确认恢复', 'Resume approved'],
  ['恢复团队授权', 'Team authorization restored'],
  ['恢复默认授权', 'Restored default authority'],
  ['已恢复受理时的授权', 'Restored authority at intake'],
  ['本次需求单独设置，后续决策生效', 'This request only, effective for future decisions'],
  ['用户明确授权', 'User authorization'],
  ['设置需求授权', 'Set authorization'],
  ['修复方案裁定', 'Fix review'],
  ['请求用户决定', 'User decision requested'],
  ['自主决策', 'Autonomous decision'],
  ['人工决策', 'Human decisions'],
  ['有限自主决策', 'Limited autonomy'],
  ['完全自主决策', 'Full autonomy'],
  ['用户', 'User'],
])
for (const scope of scopes) english.set(scopeLabel(scope), scopeLabel(scope, true))
const heading = (s: string) =>
  language === 'en'
    ? s
        .split(' · ')
        .map((t) => english.get(t) ?? tr(t))
        .join(' · ')
    : s

function decision(entry: DecisionEntry, key: string, date: (value: string) => string) {
  const kind = {
    auto: msg('自主决定'),
    lead: msg('负责人裁决'),
    human: msg('人工答复'),
    request: msg('请求确认'),
    grant: msg('授权变更'),
  }[entry.kind]
  const outcome = entry.outcome
    ? {
        pass: msg('验证通过'),
        fail: msg('验证失败'),
        pending: entry.kind === 'request' ? msg('待答复') : msg('待验证'),
        rework: msg('返工'),
      }[entry.outcome]
    : msg('未核实')
  const field = (label: string, value?: string) => [h('dt', label), h('dd', value || msg('未采集'))]
  return h('details', { class: 'decisionRow', key }, [
    h('summary', [
      h('time', { datetime: entry.at, title: entry.at }, date(entry.at)),
      h('span', { class: 'chip' }, kind),
      h('b', heading(entry.title || kind)),
      h('span', { class: 'decisionActor' }, heading(entry.role) || msg('未采集')),
    ]),
    h('dl', [
      ...field(entry.kind === 'request' ? msg('发起人') : msg('决策人'), heading(entry.role)),
      ...field(
        msg('决策时间'),
        entry.at ? new Date(entry.at).toLocaleString(language === 'en' ? 'en-US' : 'zh-CN') : undefined,
      ),
      ...field(msg('决策类型'), kind),
      ...(entry.reason
        ? field(msg('原因'), entry.kind === 'grant' ? heading(entry.reason) : entry.reason)
        : []),
      ...(entry.scopes
        ? field(
            msg('授权类别'),
            entry.scopes.map((s) => scopeLabel(s, language === 'en')).join(' · ') || msg('无'),
          )
        : []),
      ...(entry.impact ? field(msg('影响'), entry.impact) : []),
      ...(entry.plan ? field(msg('决策方案'), entry.plan) : []),
      ...(entry.kind === 'auto' || entry.kind === 'lead' || entry.outcome
        ? field(msg('验证结果'), outcome)
        : []),
      ...(entry.evidence ? field(msg('验证依据'), entry.evidence) : []),
    ]),
  ])
}

export function decisions(s: RecordState & { date: (value: string) => string }) {
  const rows = [...(s.decisionLog ?? [])].reverse()
  const view = Model.slice(rows, s.recordPage, 15)
  return h('section', { class: 'decisionLog' }, [
    overview(s),
    h('div', { class: 'bar pad15' }, [
      h('h2', [msg('决策记录'), h('small', ' · ' + rows.length)]),
      h('small', msg('人工次数按最终答复统计，暂缓仅保留记录')),
    ]),
    ...view.rows.map((row, i) =>
      decision(row, s.item + '-' + (rows.length - view.start - i) + '-' + row.at, s.date),
    ),
    rows.length
      ? pager(view, recordPageKey(s.item, 3), rows.length)
      : h('div', { class: 'emptyrow' }, msg('暂无决策记录')),
  ])
}
