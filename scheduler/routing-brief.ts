import { ensure, nonempty, ValueError } from './collections'
import * as devcheck from './devcheck'
import { services, type Runtime } from './handoff'
import { OPS } from './roles'
import { DOCUMENTS, type Planning } from './routing-strategy'
import { joint, type Scope } from './routing-evidence'

export const VIEWS: Record<string, string[]> = {
  需求分析师: ['requirements', 'prototype', 'baseline'],
  前端工程师: ['requirements', 'prototype', 'contract', 'plan', 'baseline'],
  后端工程师: ['requirements', 'sql', 'contract', 'plan', 'baseline'],
  代码审查工程师: ['requirements', 'contract', 'sql', 'architecture', 'plan', 'baseline'],
  测试工程师: ['requirements', 'prototype', 'sql', 'contract', 'baseline'],
  文档工程师: ['requirements', 'prototype', 'contract', 'baseline'],
}
export const OUTPUT: Record<string, string> = {
  前端工程师: '交互与布局、实际请求和可见结果',
  后端工程师: '契约、数据和必要边界的实测结果',
  需求分析师: '范围、可观察验收项和剩余问题',
  架构师: '依据、取舍、落点、验证与回退',
  文档工程师: '与已验版本一致的交付位置',
  代码审查工程师: '只读核实本轮代码差异、风险和修复证据，按稳定问题编号登记',
  测试工程师: '同版逐项预期与实际，合并所有已知阻塞点',
}

interface ScopeInput {
  scope?: string[]
  include?: string[]
}
interface Dispatch extends ScopeInput {
  role: string
  restartFor?: string
  accountPool?: string
  engine?: object
  instruction?: string
  checkpoint?: { next: string }
}
interface Assignment extends Scope {
  stage: string
  verification?: { role: string }
  tester?: string
}
interface BriefTask extends Assignment {
  strategy?: Planning
  maintenance?: { index?: string; operation?: string }
  workspace?: { mode?: string; head?: string }
  services?: Runtime['services']
  cases?: Record<string, { ac: string }>
  usage?: Record<string, { ac: string[]; text: string }>
  caseSource?: { usage?: unknown; copyFrom?: string; fromItem?: number }
  review?: { steps?: string[]; accepted?: object; hasUI?: boolean }
  repair?: { failed: string[] }
}
export function scope(t: Assignment, x: ScopeInput, role: string) {
  const { scope: ids = t.criteria } = x
  ensure(
    Array.isArray(ids) &&
      ids.length &&
      ids.every((k) => t.criteria.includes(k)) &&
      ids.length === new Set(ids).size,
    '派工范围超出本批验收项',
  )
  if ((t.stage === 'test' && role === t.tester) || role === t.verification?.role)
    ensure(
      t.criteria.every((k) => ids.includes(k)),
      '实测和自测须覆盖当前完整验收范围',
    )
  return x.scope ? [...ids] : null
}

export function limit_worker(x: ScopeInput, parent?: Dispatch) {
  if (!parent) throw new ValueError('辅助 Worker 需关联本单在途岗位聊天，不能代替主责岗位')
  const ids = parent.scope
  if (ids?.length) {
    if (!Object.hasOwn(x, 'scope')) x.scope = ids
    ensure(
      x.scope?.every((k) => ids.includes(k)),
      '辅助步骤超出主岗验收范围',
    )
  }
  const selected = parent.include ?? VIEWS[parent.role] ?? DOCUMENTS
  ensure(
    (x.include ?? []).every((k) => selected.includes(k)),
    '辅助步骤超出主岗材料范围',
  )
  return null
}

interface Brief {
  criteria: string[]
  materials: Record<string, string>
  goal: string
  engine: object
  stage: string
  operations: string
  maintenance?: object
  commit?: string
  local?: string
  services?: object
  cases?: BriefTask['cases']
  loginRule?: string
  usage?: unknown
  browser?: string
  prototype?: { runner: string; steps: string; guide: string }
  checks?: Scope['checks']
  focus?: string[]
  joint?: Record<string, string[]>
}

export function brief(t: BriefTask, j: Dispatch): Brief {
  const ids = j.scope?.length ? j.scope : t.criteria
  const strategy = t.strategy ?? {}
  const { role } = j
  const selected = j.include ?? (role === 'Worker' ? [] : (VIEWS[role] ?? DOCUMENTS))
  const docs = Object.fromEntries(
    Object.entries(strategy.materials ?? {}).filter(([k]) => selected.includes(k)),
  )
  const result: Brief = {
    criteria: ids,
    materials: docs,
    goal: OUTPUT[role] ?? '本次子步骤的事实与证据',
    engine: j.engine ?? {},
    stage: t.stage,
    operations: 'Jenkins/K8s 只读。需更新先交本单负责人逐次询问用户。',
  }
  if (strategy.workType === 'maintenance') {
    if (!t.maintenance) throw new ValueError('缺少字段 maintenance')
    result.goal =
      '原生 Git 仅按授权维护，保留索引与本地修改，不改业务、不推送、不切分支。回传实际 HEAD、提交清单及一致性证据。'
    result.maintenance = Object.fromEntries(Object.entries(t.maintenance).filter(([k]) => k !== 'index'))
    return result
  }
  if (
    ['前端工程师', '后端工程师'].includes(role) &&
    ['build', 'fix'].includes(t.stage) &&
    t.workspace?.mode === 'write'
  ) {
    result.commit =
      '有提交授权时由本岗在 release 前用 rd.cjs commit <ref> 按功能分批本地提交，限定本岗文件。单岗自测先完成前后观测。'
    result.local =
      '本机项目更新无需另问。按派工独占环境后按需启停，回传版本、主路径实测和未验项。联调复用本单原岗。'
  }
  if (role === OPS) {
    result.goal = j.restartFor
      ? '仅执行本机重启验证，按 localRestart 核实后重启同一产物，保留原始参数并反馈 services。'
      : '本机组件先核版本、进程、健康和现有回执，只更新有差异的组件。按 context-manager 回传 services。远程只读。'
    result.materials = {}
  }
  if (nonempty(t.services)) result.services = services(t)
  if (nonempty(t.cases) && role !== OPS)
    result.cases = Object.fromEntries(Object.entries(t.cases ?? {}).filter(([, v]) => ids.includes(v.ac)))
  if (j.accountPool)
    result.loginRule =
      '仅在内存使用本次已分配身份，禁止输出账号池、登录参数和表单值。无法安全填充则报告阻塞。'
  if (role === '测试工程师' && t.stage === 'test') {
    const usage = Object.fromEntries(
      Object.entries(t.usage ?? {})
        .filter(([, v]) => v.ac.some((k) => ids.includes(k)))
        .map(([k, v]) => [k, v.text]),
    )
    if (nonempty(usage)) result.usage = usage
    else if (nonempty(t.caseSource?.usage)) result.usage = t.caseSource?.usage
    result.goal =
      '按用例先走真实主路径，回传操作、预期、实际和证据。默认黑盒，阻塞先反馈，源码定位交开发岗。页面必验动作缺证不得报通过。'
  }
  if (['前端工程师', '测试工程师'].includes(role))
    result.browser =
      '涉及网页才用。遵守项目指定工具和账号池。普通页面优先 Orca 内置浏览器，固定 --page，按需独立 Profile，用完回收。不重建浏览器框架。'
  const review = t.review ?? {}
  const awaiting = review.steps?.find((step) => !Object.hasOwn(review.accepted ?? {}, step))
  const implicit =
    !review.steps?.length &&
    ['delivery', 'amend'].includes(strategy.workType ?? 'delivery') &&
    (Object.hasOwn(docs, 'prototype') || review.hasUI)
  if (
    t.stage === 'plan' &&
    role === '前端工程师' &&
    (awaiting === 'prototype' || awaiting === 'experience' || implicit)
  ) {
    result.prototype = {
      runner: '原型自检优先 Orca 原生命令，项目指定工具优先。',
      steps:
        '如需制作原型，实际点击主路径，核对关键结果、明显错位和控制台后直接交用户确认。按明确要求补查，不写测试套件、不派测试。',
      guide: '~/.agents/skills/prototype-design/SKILL.md',
    }
    if (
      !Object.hasOwn(j, 'include') &&
      strategy.materials &&
      Object.hasOwn(strategy.materials, 'architecture')
    )
      result.materials.architecture = strategy.materials.architecture
  }
  if (nonempty(t.checks)) result.checks = Object.fromEntries(ids.map((k) => [k, t.checks?.[k] ?? ['result']]))
  const groups = joint(t)
  if (['test', 'fix', 'diagnose'].includes(t.stage) && t.repair) {
    const failed = new Set(t.repair.failed)
    const related = Object.values(groups).filter((group) => group.some((k) => failed.has(k)))
    result.focus = ids.filter((k) => failed.has(k) || related.some((g) => g.includes(k)))
  }
  if (['test', 'fix'].includes(t.stage) || nonempty(t.verification)) {
    const selected = Object.entries(groups).filter(([, v]) => v.some((k) => ids.includes(k)))
    if (selected.length) result.joint = Object.fromEntries(selected)
  }
  devcheck.brief(t, j, result)
  return result
}

interface Context {
  workspace?: object
  skillVersion?: object
  instruction?: string
}
export function compact(t: BriefTask, j: Dispatch, out: Context) {
  const result = Object.assign(out, brief(t, j))
  if (out.workspace)
    out.workspace = Object.fromEntries(
      Object.entries(out.workspace).filter(([k]) =>
        ['kind', 'path', 'mode', 'branch', 'head', 'base'].includes(k),
      ),
    )
  if (out.skillVersion)
    out.skillVersion = Object.fromEntries(Object.entries(out.skillVersion).filter(([k]) => k !== 'files'))
  out.instruction = j.instruction || j.checkpoint?.next || ''
  return result
}
