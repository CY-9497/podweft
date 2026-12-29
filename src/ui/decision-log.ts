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
import { language, tr } from './i18n'

export interface RecordState {
  item: number
  recordPage: number
  authority?: AuthorityView
  decisionLog?: DecisionEntry[]
  decisionStats?: DecisionStats
}

const ui = (zh: string, en: string) => (language === 'en' ? en : zh)
export const recordPageKey = (item: number, view: number) => (view === 3 ? 'decisions' : 'deliveries') + item
const count = (n?: number | null) => (n != null && Number.isFinite(n) ? String(n) : tr('未采集'))

export function decisionMetrics(stats: DecisionStats | undefined, duration: (n: number) => string) {
  const verified = stats?.verified
  const passed = stats?.passed
  const measured = verified != null && verified > 0 && passed != null && Number.isFinite(passed)
  return [
    { label: ui('自主决策', 'Autonomous decisions'), value: count(stats?.autonomous) },
    { label: ui('人工决策', 'Human decisions'), value: count(stats?.human) },
    {
      label: ui('等待人工答复', 'Time awaiting replies'),
      value:
        stats?.waitingSeconds != null && Number.isFinite(stats.waitingSeconds)
          ? duration(stats.waitingSeconds)
          : tr('未采集'),
    },
    {
      label: ui('自主决策成功率', 'Autonomous success rate'),
      value: measured ? ((100 * passed) / verified).toFixed(1) + '%' : tr('未采集'),
      note:
        verified == null
          ? ''
          : ui('通过 / 已验证', 'Passed / verified') + ' · ' + count(passed) + ' / ' + verified,
    },
    { label: ui('自主决策返工', 'Autonomous rework'), value: count(stats?.rework) },
    { label: ui('可避免的人工介入', 'Avoidable interventions'), value: count(stats?.avoidable) },
  ]
}

function authoritySource(authority: AuthorityView) {
  const sources = {
    default: ui('系统默认', 'System default'),
    team: ui('团队设置', 'Team settings') + (authority.team ? ' · ' + authority.team : ''),
    ticket: ui('需求设置', 'Request settings'),
    user: ui('用户明确授权', 'User authorization'),
  }
  return sources[authority.source]
}

function overview(s: RecordState) {
  const a = s.authority
  const summary = (label: string, value: string) => h('div', [h('small', label), h('b', value)])
  return h('div', { class: 'decisionOverview' }, [
    summary(ui('当前自主等级', 'Autonomy level'), a ? levelLabel(a.level, language === 'en') : tr('未采集')),
    summary(ui('授权来源', 'Source'), a ? authoritySource(a) : tr('未采集')),
    summary(ui('人工决策', 'Human decisions'), count(s.decisionStats?.human)),
    summary(ui('自主决策', 'Autonomous decisions'), count(s.decisionStats?.autonomous)),
    a?.editable
      ? h(
          'button',
          { class: 'tiny', 'data-a': 'authority:' + s.item },
          ui('设置需求授权', 'Set authorization'),
        )
      : null,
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
    auto: ui('自主决策', 'Autonomous decision'),
    lead: ui('负责人裁决', 'Lead decision'),
    human: ui('人工答复', 'Human reply'),
    request: ui('请求确认', 'Review requested'),
    grant: ui('授权变更', 'Authorization changed'),
  }[entry.kind]
  const outcome = entry.outcome
    ? {
        pass: ui('验证通过', 'Passed'),
        fail: ui('验证失败', 'Failed'),
        pending:
          entry.kind === 'request' ? ui('待答复', 'Awaiting reply') : ui('待验证', 'Pending verification'),
        rework: ui('返工', 'Rework'),
      }[entry.outcome]
    : ui('未核实', 'Unverified')
  const field = (label: string, value?: string) => [h('dt', label), h('dd', value || tr('未采集'))]
  return h('details', { class: 'decisionRow', key }, [
    h('summary', [
      h('time', { datetime: entry.at, title: entry.at }, date(entry.at)),
      h('span', { class: 'chip' }, kind),
      h('b', heading(entry.title || kind)),
      h('span', { class: 'decisionActor' }, heading(entry.role) || tr('未采集')),
    ]),
    h('dl', [
      ...field(
        entry.kind === 'request' ? ui('发起人', 'Requested by') : ui('决策人', 'Decision maker'),
        heading(entry.role),
      ),
      ...field(
        ui('决策时间', 'Time'),
        entry.at ? new Date(entry.at).toLocaleString(language === 'en' ? 'en-US' : 'zh-CN') : undefined,
      ),
      ...field(ui('决策类型', 'Type'), kind),
      ...(entry.reason
        ? field(ui('原因', 'Reason'), entry.kind === 'grant' ? heading(entry.reason) : entry.reason)
        : []),
      ...(entry.scopes
        ? field(
            ui('授权类别', 'Delegated decisions'),
            entry.scopes.map((s) => scopeLabel(s, language === 'en')).join(' · ') || ui('无', 'None'),
          )
        : []),
      ...(entry.impact ? field(ui('影响', 'Impact'), entry.impact) : []),
      ...(entry.plan ? field(ui('方案', 'Plan'), entry.plan) : []),
      ...(entry.kind === 'auto' || entry.kind === 'lead' || entry.outcome
        ? field(ui('验证结果', 'Verification'), outcome)
        : []),
      ...(entry.evidence ? field(ui('验证依据', 'Evidence'), entry.evidence) : []),
    ]),
  ])
}

export function decisions(s: RecordState & { date: (value: string) => string }) {
  const rows = [...(s.decisionLog ?? [])].reverse()
  const view = Model.slice(rows, s.recordPage, 15)
  return h('section', { class: 'decisionLog' }, [
    overview(s),
    h('div', { class: 'bar pad15' }, [
      h('h2', [ui('决策记录', 'Decisions'), h('small', ' · ' + rows.length)]),
      h(
        'small',
        ui('人工次数按最终答复统计，暂缓仅保留记录', 'Only final replies count. Deferrals stay in the log.'),
      ),
    ]),
    ...view.rows.map((row, i) =>
      decision(row, s.item + '-' + (rows.length - view.start - i) + '-' + row.at, s.date),
    ),
    rows.length
      ? pager(view, recordPageKey(s.item, 3), rows.length)
      : h('div', { class: 'emptyrow' }, ui('暂无决策记录', 'No decisions recorded')),
  ])
}
