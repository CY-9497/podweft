import { val } from './fields'
import { ensure, nonempty, at } from './collections'
import { ENGINEERS, QA } from './roles'
import { delegatedStep } from './delegation'
import { retry } from './approval'
import type { TransitionTask } from './transition-types'
export function engineer(x: object, t: Pick<TransitionTask, 'verification'>) {
  const role = val(x, 'owner')
  if (t.verification?.kind === 'design') ensure(role === '架构师', '文档修订由原架构师处理')
  else if (t.verification?.kind === 'runtime-edit')
    ensure(role === QA, '网页配置仅由原测试岗位在授权范围内调整')
  else ensure(ENGINEERS.has(role), '主修人使用前端或后端岗位，全栈由其中一人兼任')
  return role
}

export function route_failure(t: TransitionTask, x: object) {
  const repair = t.repair
  if (!repair) at(t, 'repair')
  const cause = val(x, 'cause'),
    owner = engineer(x, t)
  if (nonempty(t.verification) && t.verification?.role !== owner) delete t.verification
  Object.assign(repair!, { owner, cause })
  t.causes[cause] = (t.causes[cause] ?? 0) + 1
  if (t.rounds >= 3) {
    Object.assign(t, {
      stage: 'decision',
      previous: 'escalate',
      owner: '研发总负责人',
      next: '返工次数耗尽，等待用户决策',
    })
    if (delegatedStep(t, 'repair')) t.next = '负责人核实一次替代修复方案'
  } else if (
    t.causes[cause] >= 2 ||
    repair!.defects?.some((key) => at(at(t.defects, key), 'failures') >= 2)
  ) {
    Object.assign(t, { stage: 'escalate', owner: '研发总负责人', next: '本单负责人核对失败证据并裁决' })
  } else {
    retry(t)
    Object.assign(t, { stage: 'fix', rounds: t.rounds + 1, owner, next: val(x, 'note') })
  }
  return null
}
