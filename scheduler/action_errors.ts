import * as R from './runtime'
import * as projects from './projects'
import * as routing_policy from './routing_policy'

export const OPS: any = [
  'plan',
  'workspace',
  'reserve',
  'build',
  'candidate',
  'reopen',
  'revise',
  'review',
  'verdict',
  'change',
  'release',
]
export function key(t: any, ev: any, actor: any): any {
  if (
    !R.nonempty(t) ||
    !R.nonempty(actor) ||
    !R.equal(R.get(t, 'coordinatorChat'), actor) ||
    !R.equal(R.at(t, 'rev'), R.get(ev, 'rev'))
  ) {
    return null
  }
  if (!R.has(OPS, R.get(ev, 'op'))) {
    return null
  }
  return R.plus('action-errors:' + R.str(R.at(t, 'item')) + ':', R.at(ev, 'op'))
}

export function check(db: any, t: any, ev: any, actor: any): any {
  let name: any, seen: any
  name = key(t, ev, actor)
  if (!R.nonempty(name)) {
    return null
  }
  seen = projects.get(db, name, {})
  if (R.equal(R.get(seen, 'rev'), R.at(t, 'rev')) && R.get(seen, 'count', 0) >= 2) {
    projects.require(
      R.nonempty(R.get(ev, 'correction')),
      '连续两次失败，已停止该动作。向当前会话报告原因，不改全局配置、不代审批。仅在条件确已改变后传 correction 说明变化。',
    )
    routing_policy.safe(R.at(ev, 'correction'), 240)
  }
  return name
}

export function record(db: any, name: any, t: any, error: any): any {
  let count: any, old: any, reason: any
  if (!R.nonempty(name)) {
    return null
  }
  old = projects.get(db, name, {})
  reason = R.hashlib.sha256(R.encode(R.str(error))).hexdigest()
  count = 1
  if (R.equal(R.get(old, 'rev'), R.at(t, 'rev')) && R.equal(R.get(old, 'reason'), reason)) {
    count = R.at(old, 'count') + 1
  }
  projects.put(db, name, { reason: reason, rev: R.at(t, 'rev'), count: count })
  if (count >= 2) {
    return '连续两次同类失败，停止重试并反馈负责人。不要读内部脚本、改项目配置或代审批。'
  }
  return null
}

export function stopped(db: any, t: any): any {
  let op: any, result: any, row: any
  result = []
  for (op of R.items(OPS)) {
    row = projects.get(db, R.plus('action-errors:' + R.str(R.at(t, 'item')) + ':', op), {})
    if (R.equal(R.get(row, 'rev'), R.at(t, 'rev')) && R.get(row, 'count', 0) >= 2) {
      result.push(op)
    }
  }
  return result
}
