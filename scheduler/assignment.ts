import type { TransitionTask } from './transition-types'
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
export const waits = (t: Pick<TransitionTask, 'slotWait' | 'accountWait'>) => ({
  ...t.slotWait,
  ...t.accountWait,
})
