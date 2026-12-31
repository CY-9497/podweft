import type { TransitionTask } from './transition-types'
import { CLOSED, HOLD } from '../engine/queue-policy'
import { firstCheck } from './code-review'
import { REVIEWER } from './roles'
import { decision } from '../engine/health'
import { nonempty, at } from './collections'
import { delegatedStep } from './delegation'
import { intent } from './approval'
import { pending_tree } from './delivery'
import { suggest, unfinished } from './devcheck'
import { assignment, waits } from './assignment'
import { chatChoice } from './session-policy'
import { recordedPhaseBlock } from './phases'
import { isolatedReport } from './handoff'

type Task = TransitionTask & { opsRunning?: { request: string }; opsGrant?: { request: string } }
type Step =
  | { awaiting: string; request?: string; inspect?: string[]; reviewStep?: string; artifact?: string }
  | { nextAction: string; reviewStep?: string }
  | { dispatch: { step: string; role: string; chat?: string; failed?: string[] } }
  | { devCheck: { action: string } }
  | { decision: NonNullable<ReturnType<typeof decision>> }
  | Record<string, never>

export { assignment, waits }
// Precedence is intentional. A manual hold, an unconfirmed stop or an existing
// assignment takes priority over suggestions. No CLI, files or wall clock here.
export function next_step(t: Task): Step {
  const step = t.stage
  const closed = CLOSED.has(step),
    held = HOLD.has(step)
  if (nonempty(t.checkStop) && !held && !closed) return { awaiting: 'check-stop' }
  if (nonempty(pending_tree(t))) return { nextAction: 'cleanup' }
  if (closed) return {}
  const review: Step = intent(t)
  if (nonempty(review)) return review
  if (held && delegatedStep(t, 'repair')) return { nextAction: 'prepare-review', reviewStep: 'repair' }
  if (recordedPhaseBlock(t)) return { nextAction: 'phase-blocked' }
  if (held) return {}
  if (nonempty(t.workspaceWait)) return { awaiting: 'workspace' }
  const attention = Object.keys(t.jobs).filter((k) => nonempty(t.jobs[k].attention))
  if (attention.length) return { awaiting: 'inspect-worker', inspect: attention }
  if (nonempty(t.recoveryLimit)) return { awaiting: 'decision' }
  const ops = nonempty(t.opsRunning) ? t.opsRunning : t.opsGrant
  if (nonempty(ops))
    return { awaiting: nonempty(t.opsRunning) ? 'ops-result' : 'ops-take', request: at(ops, 'request') }
  if (step === 'escalate') return { awaiting: 'ruling' }
  const queue = waits(t)
  for (const [role, job] of Object.entries(t.handoffs ?? {})) {
    if (!Object.hasOwn(queue, at(job, 'job')) && !Object.values(t.jobs).some((j) => j.role === role))
      return { dispatch: { ...job, step: 'recover' } }
  }
  const receipt = decision(t)
  if (receipt && isolatedReport(t))
    return {
      decision: {
        ...receipt,
        action: 'review',
        reason: '原测试结果已登记，确认停止后 review → decide，勿转录、降级或重复执行。',
      },
    }
  if (receipt) return { decision: receipt }
  const reviewState = t.codeReview
  if (step === 'test' && reviewState?.required && reviewState.candidate === t.candidate) {
    const held = [...Object.values(t.jobs), ...Object.values(queue)]
    const first = firstCheck(t)
    const needsReview = reviewState.status === 'pending' && (!first || first === REVIEWER)
    if (needsReview && !held.some((j) => j.role === REVIEWER))
      return { dispatch: { role: REVIEWER, chat: t.chats?.[REVIEWER] ?? 'new', step: 'code-review' } }
    if (!held.length && ['blocked', 'decision'].includes(reviewState.status))
      return { awaiting: 'review-decision' }
    if (
      !first &&
      !t.testRef &&
      t.tester &&
      !held.some((j) => j.role === t.tester) &&
      held.some((j) => j.role === REVIEWER)
    )
      return { dispatch: { role: t.tester, chat: chatChoice(t, t.tester).chat, step } }
  }
  if (nonempty(t.jobs) || nonempty(queue)) return {}
  const check = suggest(t)
  if (check) return { devCheck: check }
  const role = assignment(t)
  if (!role) return {}
  const chat = chatChoice(t, role).chat
  if (step === 'build' || step === 'fix') {
    const failed: string[] = unfinished(t)
    if (failed.length) return { dispatch: { role, chat, failed, step } }
  }
  const proof =
    step === 'test'
      ? t.testRef
      : step === 'build'
        ? t.inlineProof
        : step === 'fix'
          ? t.repair?.fixRef
          : t.repair?.diagnoseRef
  if (nonempty(proof))
    return { awaiting: step === 'test' ? 'verdict' : step === 'diagnose' ? 'route' : 'candidate' }
  return { dispatch: { role, chat, failed: t.repair?.failed ?? [], step } }
}
