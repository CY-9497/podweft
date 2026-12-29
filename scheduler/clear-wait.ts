import { clear_wait as clearAccount } from './account_pool'
import { nonempty } from './collections'
import type { TransitionTask } from './transition-types'
export function clear_wait(t: TransitionTask, job: string) {
  clearAccount(t, job)
  if (t.slotWait) delete t.slotWait[job]
  if (!nonempty(t.slotWait)) delete t.slotWait
  return null
}
