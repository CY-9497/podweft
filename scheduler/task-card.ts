import type { LedgerTask } from './commands'
import { delegatedStep } from './delegation'
import { PHASES } from './roles'
import { waits } from './assignment'
import { HOLD } from '../engine/queue-policy'
import { val, names } from './fields'
import { active } from './git_maintenance'
import { ensure, nonempty, at } from './collections'

const cardStates: Record<string, string> = {
  queued: 'planned',
  paused: 'planned',
  blocked: 'waiting',
  decision: 'needs-you',
  done: 'done',
  canceled: 'canceled',
}
export function card(t: LedgerTask) {
  const autoRepair = delegatedStep(t, 'repair')
  let status = autoRepair ? 'in-progress' : (cardStates[t.stage] ?? 'in-progress')
  const people =
    Object.values(t.jobs)
      .map((j) => j.role)
      .join('、') || t.owner
  let phase = t.stage === 'done' && nonempty(t.reportedFailures) ? '报告完成，产品未通过' : PHASES[t.stage]
  if (t.stage === 'done' && t.phaseIssues?.length) phase = '分阶段报告含失败或阻塞'
  if (nonempty(active(t)) && t.stage === 'plan') phase = '本地 Git 维护'
  if (t.externalClosure) phase = '原生结束 · 未判通过'
  if (t.smallBatch)
    phase += ' · 本批 ' + t.criteria.length + ' 项 · 后续 ' + (t.nextBatch?.length ?? 0) + ' 项'
  if (t.firstHandoff?.receipt) phase += ' · 首次协作已核实'
  else if (['build', 'fix', 'test', 'done'].includes(t.stage) && !t.externalClosure)
    phase += ' · ' + (t.verification?.label ?? '独立测试')
  if ((nonempty(waits(t)) || nonempty(t.workspaceWait)) && !nonempty(t.jobs) && !HOLD.has(t.stage))
    status = 'waiting'
  const summary = [t.priority, phase, people, '需求 v' + t.version, '返工 ' + t.rounds].join(' · ')
  return {
    status,
    summary,
    title: t.title,
    next: autoRepair ? '负责人核实一次替代修复方案' : t.next,
    item: t.item,
  }
}
export function fresh(
  x: {
    item: number
    title?: string
    project?: string
    criteria?: string[]
    priority?: string
    mode?: string
    scopeReason?: string
    phaseQueue?: { criteria: string[]; label?: string }[]
  },
  ts: string,
): LedgerTask {
  const criteria = names(x, 'criteria')
  const mode = x.mode === undefined ? 'delivery' : x.mode
  ensure(mode === 'delivery' || mode === 'report', 'mode 为 delivery 或 report')
  const scopeReason = mode === 'report' ? val(x, 'scopeReason') : ''
  return {
    item: at(x, 'item'),
    title: val(x, 'title', 120),
    project: val(x, 'project'),
    priority: x.priority === undefined ? 'P2' : x.priority,
    mode: mode === 'report' ? 'report' : 'delivery',
    scopeReason,
    criteria,
    stage: 'queued',
    version: 1,
    rev: 0,
    owner: '研发总负责人',
    jobs: {},
    rounds: 0,
    causes: {},
    candidate: '',
    run: '',
    evidence: '',
    next: '需求分析',
    created: ts,
    updated: ts,
    synced: 0,
    ...(x.phaseQueue?.length
      ? { phaseQueue: x.phaseQueue.map((phase) => ({ ...phase, criteria: [...phase.criteria] })) }
      : {}),
  }
}
