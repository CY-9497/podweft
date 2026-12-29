import type { TransitionTask } from './transition-types'
import { CLOSED, HOLD } from '../engine/queue-policy'
import { decision } from '../engine/health'
import { nonempty, at } from './collections'
import { intent } from './approval'
import { pending_tree } from './delivery'
import { suggest, unfinished } from './devcheck'

type Task = TransitionTask & { opsRunning?: { request: string }; opsGrant?: { request: string } }
type Step =
  | { awaiting: string; request?: string; inspect?: string[]; reviewStep?: string; artifact?: string }
  | { nextAction: string; reviewStep?: string }
  | { dispatch: { step: string; role: string; chat?: string; failed?: string[] } }
  | { devCheck: { action: string } }
  | { decision: NonNullable<ReturnType<typeof decision>> }
  | Record<string, never>

export function assignment(t: TransitionTask): string | null {
  switch (t.stage) {
    case 'test':
      return t.tester ?? t.repair?.tester ?? '测试工程师'
    case 'fix':
      return t.repair?.owner ?? null
    case 'diagnose':
      return '架构师'
    case 'build':
      return t.verification?.role ?? null
    default:
      return null
  }
}
export const waits = (t: Pick<Task, 'slotWait' | 'accountWait'>) => ({ ...t.slotWait, ...t.accountWait })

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
  if (receipt) return { decision: receipt }
  if (nonempty(t.jobs) || nonempty(queue)) return {}
  const check = suggest(t)
  if (nonempty(check)) return { devCheck: check }
  const role = assignment(t)
  if (!role) return {}
  const chat = t.chats?.[role] ?? 'new'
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
