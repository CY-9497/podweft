import { requireWorkflow, skipWorkflow } from './workflow-guard'
import { append_small } from './batches'
import { enqueue } from './phases'
import { clear_wait } from './clear-wait'
import { CLOSED } from '../engine/queue-policy'
import { names, val } from './fields'
import { at, ensure, nonempty, type Connection } from './runtime'
import { apply as applyOperation } from './ops_guard'
import * as approval from './approval'
import * as graph from './task_graph'
import * as schedule from './schedule'
import { reserve } from './transition-reserve'
import { attach, checked, escalation, release } from './transition-receipt'
import { advance, reopen } from './transition-stage'
import type { TransitionTask, TransitionEvent } from './transition-types'

// These commands have their own lifecycle checks. In particular, sync still
// applies to a closed ticket and an approval can resolve a pending decision.
export function apply(
  task: TransitionTask,
  event: TransitionEvent,
  rows: readonly TransitionTask[],
  db: Connection | null,
): null {
  // Preserve the missing-field diagnostic for legacy ledger input.
  at(event, 'op')
  at(task, 'stage')
  at(task, 'jobs')
  if (event.op === 'candidate' || event.op === 'reserve') requireWorkflow(task, event)
  switch (event.op) {
    case 'workflow-skip':
      return skipWorkflow(task, event)
    case 'sync':
      task.synced = at(task, 'rev')
      return null
    case 'new':
      return null
    case 'answer':
      ensure(event.verified === true, '核实用户本人明确回复和材料版本')
      return approval.answer(task, event)
    case 'graph':
      return graph.reset(task, event.nodes ?? null)
    case 'ops-review':
    case 'ops-take':
    case 'ops-result':
    case 'ops-drop':
      return applyOperation(db, task, event, rows)
    case 'review':
      return approval.review(task, event)
    case 'change':
      return approval.delta(task, event)
    case 'repair-review':
      ensure(
        task.stage === 'decision' &&
          nonempty(task.repair) &&
          task.rounds >= 3 &&
          task.previous === 'escalate',
        '只有返工超限才提交新方案',
      )
      return approval.start(task, event, 'repair')
    case 'reopen':
      return reopen(task, event)
  }

  ensure(!CLOSED.has(task.stage), '已关闭')
  switch (event.op) {
    case 'phases':
      ensure(['queued', 'plan', 'build', 'test', 'fix'].includes(task.stage), '请在活动需求中追加阶段')
      return enqueue(task, event.phaseQueue)
    case 'append':
      return append_small(task, event)
    case 'priority':
      task.priority = val(event, 'priority')
      return null
    case 'bind': {
      const run: string = val(event, 'run')
      ensure(!task.run || task.run === run, '已有 Run')
      ensure(!rows.some((row) => row.item !== task.item && row.run === run), 'Run 已绑定其他事项')
      task.run = run
      return null
    }
    case 'unqueue': {
      const job: string = val(event, 'job')
      ensure(
        Object.hasOwn(task.slotWait ?? {}, job) || Object.hasOwn(task.accountWait ?? {}, job),
        '没有对应排队项',
      )
      clear_wait(task, job)
      task.next = val(event, 'note')
      return null
    }
    case 'checked':
      return checked(task, event)
    case 'depend':
      ensure(['queued', 'plan', 'build', 'blocked'].includes(task.stage), '候选验收后先分析变更再调整依赖')
      schedule.depend(task, event, rows)
      return null
    case 'reserve':
      return reserve(task, event, rows, db)
    case 'escalation':
      return escalation(task, event)
    case 'attach':
      return attach(task, event, rows)
    case 'release':
      return release(task, event, db)
    case 'note':
      task.next = val(event, 'note')
      if (Object.hasOwn(event, 'owner')) task.owner = val(event, 'owner')
      return null
    case 'revise':
      if (task.phaseQueue?.length) {
        const pending = new Set(task.phaseQueue.flatMap((p) => p.criteria))
        ensure(!names(event, 'criteria').some((id) => pending.has(id)), '不得把后续阶段重复计入当前阶段')
      }
      if (task.nextBatch?.length) {
        const pending = new Set(task.nextBatch)
        const criteria: string[] = names(event, 'criteria')
        ensure(!criteria.some((id) => pending.has(id)), '不得把已排入下一批的项重复计入本批')
      }
  }

  ensure(!nonempty(task.jobs), '仍有在途执行，请核实停止并释放后再切换阶段')
  return advance(task, event, db)
}
