import * as R from './runtime'
import { workflowNext, recordStep } from '../engine/workflow'
import * as case_changes from './case_changes'
import * as ops_guard from './ops_guard'
import * as projects from './projects'
import * as rd from './rd'
import * as routing_policy from './routing_policy'

export const LABELS: any = {
  requirements: '需求范围',
  prototype: '交互原型',
  experience: '需求与原型',
  architecture: '架构取舍',
  solution: '技术设计与代码实施计划',
  change: '增量变更',
  repair: '新修复方案',
  operations: '环境更新',
  workflow: '流程节点确认',
}
export const FIELDS: any = ['size', 'hasUI', 'reviewMode', 'reviewSteps', 'requiredSteps', 'reviewReason']
export function options(x: any): any {
  return R.record(
    (function* (): Generator<any> {
      for (const k of R.items(FIELDS)) {
        if (!R.has(x, k)) continue
        yield [k, R.at(x, k)]
      }
    })(),
  )
}

export function policy(x: any): any {
  let chosen: any, _default: any, forced: any, mode: any, normal: any, size: any, steps: any, ui: any
  if (R.get(x, 'workType') === 'maintenance') {
    projects.require(
      !R.nonempty(R.get(x, 'requiredSteps')) &&
        !R.nonempty(R.get(x, 'reviewSteps')) &&
        R.get(x, 'reviewMode', 'smart') === 'smart' &&
        R.get(x, 'size', 'S') === 'S' &&
        !R.nonempty(R.get(x, 'hasUI')),
      '维护不承接产品审批或功能改动，单独关联原事项',
    )
    x = { ...x, size: 'S', hasUI: false }
  }
  size = R.get(x, 'size', R.nonempty(R.get(x, 'smallBatch')) ? 'S' : 'M')
  ui = R.get(x, 'hasUI', true)
  mode = R.get(x, 'reviewMode', 'smart')
  projects.require(R.has(['S', 'M', 'L', 'XL'], size) && R.isKind(ui, 'bool'), '规模或界面标识无效')
  projects.require(
    !R.nonempty(R.get(x, 'smallBatch')) || R.has(['S', 'M'], size),
    '大需求不能借小项合办跳过评审',
  )
  projects.require(R.has(['smart', 'staged', 'specified', 'auto'], mode), '审批模式无效')
  normal = R.plus(R.plus(['requirements'], R.nonempty(ui) ? ['prototype'] : []), ['solution'])
  _default = R.at(
    { S: [], M: [], L: [R.nonempty(ui) ? 'experience' : 'requirements', 'solution'], XL: normal },
    size,
  )
  chosen = R.get(x, 'reviewSteps', [])
  forced = R.get(x, 'requiredSteps', [])
  for (steps of [chosen, forced]) {
    projects.require(
      R.isKind(steps, 'list') &&
        R.all(
          (function* (): Generator<any> {
            for (const a of R.items(steps)) {
              yield R.chain(
                () => R.has(LABELS, a),
                () => !R.has(['change', 'repair', 'operations', 'workflow'], a),
              )
            }
          })(),
        ),
      '审批节点无效',
    )
  }
  projects.require(mode !== 'specified' || R.nonempty(chosen), '按需审批需指定节点')
  if (R.has(['auto', 'specified'], mode)) {
    projects.require(
      R.nonempty(
        R.strip(
          R.str(
            R.first(
              () => R.get(x, 'reviewReason'),
              () => '',
            ),
          ),
        ),
      ),
      '核实用户明确选择的审批方式',
    )
  }
  steps = R.plus(
    R.plus(R.at({ smart: _default, staged: normal, specified: [], auto: [] }, mode), chosen),
    forced,
  )
  if (R.has(steps, 'experience') && (R.has(steps, 'requirements') || R.has(steps, 'prototype'))) {
    steps = R.plus(
      Array.from(
        (function* (): Generator<any> {
          for (const s of R.items(steps)) {
            if (!(s !== 'experience')) continue
            yield s
          }
        })(),
      ),
      normal.slice(0, -1),
    )
  }
  return {
    size: size,
    classified: R.has(x, 'size'),
    hasUI: ui,
    mode: mode,
    steps: Array.from(
      (function* (): Generator<any> {
        for (const k of R.items(LABELS)) {
          if (!R.has(steps, k)) continue
          yield k
        }
      })(),
    ),
    required: forced,
    reason: R.get(x, 'reviewReason', ''),
    accepted: {},
  }
}

export function pending(t: any): any {
  let p: any
  p = R.get(t, 'review', {})
  return R.next(
    (function* (): Generator<any> {
      for (const s of R.items(R.get(p, 'steps', []))) {
        if (!!R.has(R.get(p, 'accepted', {}), s)) continue
        yield s
      }
    })(),
    null,
  )
}

export function intent(t: any): any {
  let a: any
  if (R.nonempty(R.get(t, 'approval'))) {
    a = R.at(t, 'approval')
    return {
      awaiting: 'user',
      reviewStep: R.at(a, 'step'),
      request: R.at(a, 'id'),
      artifact: R.at(a, 'artifact'),
    }
  }
  if (
    R.nonempty(R.get(t, 'handoffs')) ||
    R.nonempty(R.get(t, 'recoveryLimit')) ||
    R.nonempty(R.get(t, 'slotWait')) ||
    R.nonempty(R.get(t, 'accountWait'))
  ) {
    return {}
  }
  if (
    R.nonempty(R.get(t, 'changeDraft')) &&
    !R.nonempty(R.at(t, 'jobs')) &&
    !R.has(['paused', 'blocked', 'decision', 'canceled', 'done'], R.at(t, 'stage'))
  ) {
    return { awaiting: 'change-review' }
  }
  if (
    R.at(t, 'stage') === 'plan' &&
    R.nonempty(pending(t)) &&
    !R.nonempty(R.at(t, 'jobs')) &&
    !R.nonempty(R.get(t, 'workspaceWait'))
  ) {
    return { nextAction: 'prepare-review', reviewStep: pending(t) }
  }
  if (
    ['plan', 'build', 'test', 'fix'].includes(t.stage) &&
    !pending(t) &&
    !R.nonempty(t.jobs) &&
    !t.workspaceWait &&
    !ops_guard.busy(t) &&
    workflowNext(t.workflow)?.reviewStep
  )
    return { nextAction: 'prepare-review', reviewStep: 'workflow' }
  return {}
}

export function guard(t: any, x: any): any {
  let op: any
  op = R.at(x, 'op')
  if (
    workflowNext(t.workflow)?.reviewStep &&
    (['build', 'candidate', 'commit', 'integrate', 'adopt'].includes(op) ||
      (op === 'verdict' && x.result === 'PASS'))
  )
    throw new R.ValueError('当前流程确认尚未完成，先提交本步材料并核实用户答复')
  if (R.nonempty(R.get(t, 'approval'))) {
    projects.require(
      R.has(['answer', 'sync', 'note', 'cancel', 'guides'], op),
      '等待本次明确答复，不能代批或直接恢复',
    )
  }
  if (
    R.nonempty(R.get(t, 'changeDraft')) &&
    R.has(
      [
        'build',
        'commit',
        'candidate',
        'integrate',
        'verdict',
        'reserve',
        'append',
        'revise',
        'review',
        'ruling',
      ],
      op,
    ) &&
    !(op === 'reserve' && R.has(R.get(t, 'handoffs', {}), R.get(x, 'role')))
  ) {
    throw new R.ValueError('先核对待处理的增量，保留原实现')
  }
  if (R.nonempty(R.get(t, 'approval')) && op === 'cancel') {
    projects.require(R.get(x, 'wholeTask') === true, '需明确取消整单，审批选项使用 answer')
  }
  if (
    R.nonempty(pending(t)) &&
    R.has(['build', 'commit', 'candidate', 'integrate', 'adopt', 'reconcile-branch'], op)
  ) {
    throw new R.ValueError('先完成本单审批 · ' + R.at(LABELS, pending(t)))
  }
  if (R.nonempty(R.get(t, 'changeDraft')) && op === 'cancel') {
    projects.require(
      R.get(x, 'wholeTask') === true,
      '如需取消整单请核实用户选择；仅放弃增量用 change 重新提交后答复',
    )
  }
  if (op === 'build' && R.has(['L', 'XL'], R.get(R.get(t, 'review', {}), 'size'))) {
    projects.require(
      R.has(['independent', 'design'], R.get(x, 'verification', 'independent')),
      '较大研发交付保留独立验收',
    )
  }
  if (op === 'reserve' && R.at(t, 'stage') === 'plan' && R.has(['prototype', 'experience'], pending(t))) {
    projects.require(R.get(x, 'role') !== '测试工程师', '原型由前端自检后直接提交用户确认，不派测试工程师')
  }
  if (R.nonempty(pending(t)) && op === 'reserve') {
    projects.require(
      R.at(t, 'stage') === 'plan' &&
        !(R.get(x, 'dataMode') === 'write') &&
        !R.nonempty(R.get(x, 'buildTool')) &&
        !R.any(
          (function* (): Generator<any> {
            for (const k of R.items(R.get(x, 'resources', []))) {
              yield R.startswith(R.lower(R.strip(k)), 'file:')
            }
          })(),
        ),
      '待审时只做分析、设计和独立原型，不写业务源码',
    )
  }
  if (op === 'revise' && R.nonempty(R.get(t, 'projectId'))) {
    projects.require(
      R.has(['plan', 'queued'], R.at(t, 'stage')) && !R.nonempty(R.get(R.get(t, 'review', {}), 'accepted')),
      '已有审批或正在实施，请使用 change 增量变更',
    )
  }
  if (op === 'append' && R.nonempty(R.get(R.get(t, 'review', {}), 'steps'))) {
    throw new R.ValueError('审批范围内的变更走 change，保留原有结论')
  }
  return null
}

export function start(t: any, x: any, step: any, extra: any = null): any {
  let a: any

  projects.require(
    !R.nonempty(R.get(t, 'approval')) &&
      !R.nonempty(R.at(t, 'jobs')) &&
      !R.nonempty(rd.waits(t)) &&
      !R.nonempty(R.get(t, 'checkStop')) &&
      !R.nonempty(R.get(t, 'handoffs')) &&
      !R.nonempty(R.get(t, 'workspaceWait')),
    '请先核实实际执行与未决派工',
  )
  a = {
    id: R.uuid.uuid4().hex,
    step: step,
    version: R.at(t, 'version'),
    prior: R.at(t, 'stage'),
    artifact: rd.val(x, 'artifact', 600),
    summary: rd.val(x, 'note', 800),
  }
  if (R.nonempty(extra)) {
    R.update(a, extra)
  }
  R.update(t, { approval: a, stage: 'decision', next: '待确认 · ' + R.at(LABELS, step) })
  return null
}

export function review(t: any, x: any): any {
  let step: any

  step = rd.val(x, 'step')
  if (step === 'workflow') {
    const stage = workflowNext(t.workflow)
    projects.require(
      stage?.reviewStep === 'workflow' &&
        !pending(t) &&
        t.run &&
        ['plan', 'build', 'test', 'fix'].includes(t.stage),
      '核对当前流程的待确认步骤和原有审批',
    )
    return start(t, x, step, { workflowIndex: stage?.index, workflowRevision: stage?.revision })
  }
  projects.require(
    R.equal(step, pending(t)) && R.at(t, 'stage') === 'plan' && R.nonempty(R.get(t, 'run')),
    '审批阶段不符或已确认',
  )
  start(t, x, step)
  return null
}

export function delta(t: any, x: any): any {
  let criteria: any, draft: any, impact: any, k: any, needs_review: any, prior: any, proposal: any

  projects.require(
    R.nonempty(R.get(t, 'projectId')) &&
      R.has(['build', 'test', 'fix', 'plan', 'diagnose', 'escalate'], R.at(t, 'stage')) &&
      !R.nonempty(R.get(t, 'recoveryLimit')) &&
      !R.nonempty(R.get(t, 'integrationOwner')) &&
      !R.nonempty(R.get(t, 'workspaceWait')),
    '当前不能应用新范围，先记录影响并核实执行现场',
  )
  criteria = rd.names(x, 'criteria')
  projects.require(
    !R.nonempty(R.intersect(R.set(criteria), R.set(R.get(t, 'nextBatch', [])))),
    '下一批项目不能重复计入',
  )
  impact = rd.val(x, 'impact', 500)
  proposal = {
    criteria: criteria,
    impact: impact,
    note: rd.val(x, 'note', 600),
    affected: rd.names(x, 'affected'),
    origin: rd.val(x, 'origin', 240),
  }
  projects.require(
    R.within(R.set(R.at(proposal, 'affected')), R.union(R.set(R.at(t, 'criteria')), R.set(criteria))),
    '标明受影响的验收项',
  )
  projects.require(
    R.within(R.difference(R.set(R.at(t, 'criteria')), R.set(criteria)), R.set(R.at(proposal, 'affected'))),
    '新增、移除项必须纳入影响范围',
  )
  for (k of ['touches', 'checks']) {
    if (R.has(x, k)) {
      proposal[k] = R.at(x, k)
    }
  }
  if (R.has(x, 'cases')) {
    proposal['cases'] = R.at(x, 'cases')
  } else if (
    R.nonempty(R.get(t, 'changeDraft')) &&
    R.all(
      (function* (): Generator<any> {
        for (const k of ['criteria', 'affected', 'origin', 'impact']) {
          yield R.equal(R.get(R.at(R.at(t, 'changeDraft'), 'proposal'), k), R.get(proposal, k))
        }
      })(),
    )
  ) {
    prior = R.at(R.at(t, 'changeDraft'), 'proposal')
    if (R.has(prior, 'cases')) {
      proposal['cases'] = R.at(prior, 'cases')
    }
  }
  routing_policy.configure({ criteria: criteria }, proposal)
  case_changes.validate(t, proposal)
  needs_review = !(
    R.get(x, 'risk') === 'low' &&
    R.get(x, 'reviewed') === true &&
    !R.nonempty(R.get(x, 'required')) &&
    !R.nonempty(R.get(R.get(t, 'review', {}), 'accepted')) &&
    R.within(R.set(R.at(t, 'criteria')), R.set(criteria))
  )
  if (
    R.nonempty(R.at(t, 'jobs')) ||
    R.nonempty(R.get(t, 'checkStop')) ||
    R.nonempty(rd.waits(t)) ||
    R.nonempty(R.get(t, 'handoffs'))
  ) {
    projects.require(!R.nonempty(R.get(t, 'changeDraft')), '已有待决变更，核对后合并')
    R.update(t, {
      changeDraft: { proposal: proposal, required: needs_review },
      next: '先完成不受影响的工作，核实受影响派工后处理增量',
    })
    return null
  }
  draft = R.pop(t, 'changeDraft', {})
  if (!R.nonempty(needs_review) && !R.nonempty(R.get(draft, 'required'))) {
    apply_delta(t, proposal)
  } else {
    start(t, x, 'change', { proposal: proposal })
  }
  return null
}

export function apply_delta(t: any, p: any): any {
  let d: any, k: any

  R.setdefault(t, 'changes', []).push({
    version: R.at(t, 'version'),
    prior: R.at(t, 'criteria'),
    candidate: R.at(t, 'candidate'),
    evidence: R.get(t, 'evidence', ''),
    testRef: R.get(t, 'testRef'),
    stage: R.at(t, 'stage'),
    ...p,
  })
  R.update(t, {
    version: R.at(t, 'version') + 1,
    criteria: R.at(p, 'criteria'),
    candidate: '',
    evidence: '',
    next: '沿用已有实现，仅补变更与相关回归',
  })
  routing_policy.reset(t, p)
  case_changes.install(t, p)
  R.pop(t, 'build', null)
  R.pop(t, 'lastStep', null)
  rd.reset_check(t)
  if (R.has(['plan', 'build', 'test'], R.at(t, 'stage'))) {
    R.update(t, { stage: R.at(t, 'stage') === 'plan' ? 'plan' : 'build', owner: '研发总负责人' })
  } else if (R.nonempty(R.get(t, 'repair'))) {
    for (k of ['fixRef', 'diagnoseRef']) {
      R.pop(R.at(t, 'repair'), k, null)
    }
    if (R.at(t, 'stage') === 'escalate') {
      R.update(t, { stage: 'diagnose', owner: '架构师', next: '保留缺陷次数，复核本次变更与未解决根因' })
    }
  }
  if (
    R.nonempty(R.get(t, 'repair')) &&
    (!R.within(R.set(R.at(R.at(t, 'repair'), 'failed')), R.set(R.at(t, 'criteria'))) ||
      R.get(R.get(t, 'repair', {}), 'owner') === '测试工程师')
  ) {
    R.update(t, { stage: 'build', owner: '研发总负责人' })
    R.pop(t, 'repair', null)
  }
  for (d of R.items(R.values(R.get(t, 'defects', {})))) {
    if (!R.has(R.at(t, 'criteria'), R.at(d, 'criterion')) && R.at(d, 'state') === 'open') {
      d['state'] = 'scope-changed'
    }
  }
  return null
}

export function answer(t: any, x: any): any {
  let a: any, note: any, ref: any, response: any, step: any

  a = R.get(t, 'approval')
  projects.require(
    R.nonempty(a) &&
      R.equal(R.get(x, 'request'), R.at(a, 'id')) &&
      R.equal(R.at(a, 'version'), R.at(t, 'version')) &&
      R.at(t, 'stage') === 'decision',
    '找不到对应的待审版本，迟到答复不执行',
  )
  response = rd.val(x, 'choice')
  projects.require(R.has(['approve', 'revise', 'hold', 'cancel'], response), '答复无效')
  ref = rd.val(x, 'replyRef', 240)
  projects.require(
    R.all(
      (function* (): Generator<any> {
        for (const o of R.items(R.get(t, 'decisions', []))) {
          yield !R.equal(R.at(o, 'replyRef'), ref)
        }
      })(),
    ),
    '答复已经处理',
  )
  note = rd.val(x, 'note', 600)
  R.setdefault(t, 'decisions', []).push({
    ...a,
    replyRef: ref,
    choice: response,
    feedback: note,
    at: rd.now(),
  })
  if (response === 'hold') {
    t['next'] = '暂缓，保留当前审批与已完成工作'
    return null
  }
  R.pop(t, 'approval')
  step = R.at(a, 'step')
  R.update(t, { stage: R.at(a, 'prior'), next: note })
  if (step === 'operations') {
    return ops_guard.decided(t, a, response)
  }
  if (response === 'cancel') {
    if (step === 'change') {
      R.pop(t, 'changeDraft', null)
      R.update(t, { next: '本次增量已取消，原计划继续' })
    } else {
      R.update(t, { stage: 'canceled', next: note })
    }
    return null
  }
  if (response === 'revise') {
    t['next'] = '原岗位只修订本次材料 · ' + note
    if (step === 'change') {
      t['changeDraft'] = {
        proposal: R.at(a, 'proposal'),
        required: true,
        feedback: note,
        artifact: R.at(a, 'artifact'),
      }
    }
    return null
  }
  if (step === 'workflow') {
    const flow = t.workflow
    projects.require(
      flow &&
        a.workflowIndex === flow.current &&
        a.workflowRevision === flow.revision &&
        workflowNext(flow)?.reviewStep === 'workflow',
      '流程确认已过期',
    )
    recordStep(flow, x)
    return null
  }
  if (step === 'change') {
    R.pop(t, 'changeDraft', null)
    apply_delta(t, R.at(a, 'proposal'))
  } else if (step === 'repair') {
    R.setdefault(t, 'repairExtensions', []).push({
      request: R.at(a, 'id'),
      rounds: R.at(t, 'rounds'),
      reason: note,
    })
    R.update(t, {
      stage: 'escalate',
      extraRepair: true,
      owner: '研发总负责人',
      next: '已明确授权一次新方案，负责人核实后裁决',
    })
    R.pop(t, 'previous', null)
  } else {
    R.at(R.at(t, 'review'), 'accepted')[step] = {
      artifact: R.at(a, 'artifact'),
      request: R.at(a, 'id'),
      version: R.at(a, 'version'),
    }
    if (R.nonempty(pending(t))) {
      t['next'] = '准备 · ' + R.at(LABELS, pending(t))
    } else {
      t['next'] = '已核实审批，按计划推进'
    }
  }
  return null
}

// Keep IDs stable across wording changes to the cause and across scope amendments.
export function track(t: any, x: any, failed: any): any {
  let ac: any, bugs: any, d: any, key: any, keys: any

  bugs = R.setdefault(t, 'defects', {})
  keys = []
  for (ac of R.items(failed)) {
    key = R.next(
      (function* (): Generator<any> {
        for (const [k, d] of R.items(R.entries(bugs))) {
          if (!(R.equal(R.at(d, 'criterion'), ac) && R.get(d, 'state') !== 'passed')) continue
          yield k
        }
      })(),
      null,
    )
    if (!R.nonempty(key)) {
      key = 'BUG-' + R.str(R.len(bugs) + 1).padStart(2, '0')
      bugs[key] = { criterion: ac, attempts: 0, failures: 0 }
    }
    d = R.at(bugs, key)
    R.update(d, {
      state: 'open',
      candidate: R.at(t, 'candidate'),
      version: R.at(t, 'version'),
      failures: R.at(d, 'failures') + 1,
    })
    keys.push(key)
  }
  return keys
}

export function retry(t: any): any {
  let key: any
  for (key of R.items(R.get(R.get(t, 'repair', {}), 'defects', []))) {
    R.at(R.at(t, 'defects'), key)['attempts'] = R.at(R.at(R.at(t, 'defects'), key), 'attempts') + 1
  }
  return null
}

export function ask(cli: any, exe: any, n: any, a: any, version: any): any {
  let cancel: any, label: any, msg: any, title: any
  label = R.at(LABELS, R.at(a, 'step'))
  title = '#' + R.str(n) + ' · v' + R.str(R.at(a, 'version')) + ' · ' + R.str(label)
  cancel = R.get({ change: '放弃本次变更', operations: '本次不更新' }, R.at(a, 'step'), '取消需求')
  msg =
    R.str(title) +
    '\n' +
    R.str(R.at(a, 'summary')) +
    '\n材料 · ' +
    R.str(R.at(a, 'artifact')) +
    '\n审批编号 · ' +
    R.str(R.at(a, 'id'))
  cli(
    exe,
    'bot',
    'item',
    'set',
    n,
    '--expected-version',
    version,
    '--status',
    'needs-you',
    '--comment',
    msg,
    '--ask',
    '是否同意本次' + R.str(label) + '?',
    '--option',
    '同意',
    '--option',
    '打回修改',
    '--option',
    '暂缓',
    '--option',
    cancel,
  )
  return null
}

export function update(cli: any, exe: any, card: any, out: any): any {
  let board: any, delta: any, goal: any, msg: any, opts: any
  board = R.at(out, 'board')
  msg = R.at(board, 'next')
  opts = []
  if (R.at(board, 'status') === 'canceled') {
    opts = ['--reason', msg]
  }
  if (R.nonempty(R.get(out, 'scopeUpdate'))) {
    delta = R.at(out, 'scopeUpdate')
    projects.require(R.has(card, 'doneMeans'), '请核实原卡验收条件')
    msg = R.plus(msg, '。本次影响 · ' + R.at(delta, 'impact'))
    goal = R.plus(
      R.plus(
        R.rstrip(
          R.first(
            () => R.at(card, 'doneMeans'),
            () => '',
          ),
        ) + '\n当前生效 v',
        R.str(R.at(out, 'version')),
      ) + ' · ',
      R.join('、', R.at(delta, 'criteria')),
    )
    opts = ['--done-means', goal]
  }
  cli(
    exe,
    'bot',
    'item',
    'set',
    R.at(out, 'item'),
    '--expected-version',
    R.at(card, 'version'),
    ...R.items(opts),
    '--status',
    R.at(board, 'status'),
    '--comment',
    msg,
  )
  return null
}
