import {
  at,
  ensure,
  equal,
  hashlib,
  int,
  isKind,
  joinPath,
  json,
  nonempty,
  Path,
  processStamp,
  type Connection,
  type FilePath,
  ValueError,
} from './runtime'
import { freezeReview } from './code-review'
import { ENGINEERS, QA } from './roles'
import { val } from './fields'
import * as casebook from './casebook-model'
import * as projects from './projects'
import * as restart from './restart'
import * as retry from './followup'
import { capture_code, file_states, taskChanges, verify } from './delivery-workspace'
import type { Job, Observation, ObservationInput, Project, Task } from './delivery-types'
import type { Placement, TransitionEvent } from './transition-types'

type PlanInput = Omit<Partial<TransitionEvent<'build'>>, 'verification'> & {
  verification?: string
  dataMode?: Placement['dataMode']
}

// Only a coordinator can opt into one assignment for a bounded, reversible change.
export function plan_check(t: Task, x: PlanInput): null {
  const {
    verification: kind = 'independent',
    validation = 'runtime',
    role = kind === 'runtime-edit' ? QA : undefined,
  } = x
  if (kind === 'independent') return null
  const w = t.workspace
  if (kind === 'design') {
    ensure(
      t.projectId &&
        t.coordinatorChat &&
        w?.kind === 'primary' &&
        ['read', 'write'].includes(at(w, 'mode')) &&
        t.strategy?.workType === 'research' &&
        x.documentOnly === true &&
        !t.independentRequired &&
        !x.independentRequired &&
        !t.integrationOwner &&
        !nonempty(t.smallBatch) &&
        !x.dataMode &&
        (x.validation === undefined || x.validation === 'source'),
      '仅限纯调研或设计文档，实施、数据操作和指定独立验收不可简化',
    )
    const { document = '' } = x
    if (w?.mode === 'write') {
      ensure(
        typeof document === 'string' &&
          document.startsWith('docs/') &&
          document.endsWith('.md') &&
          !['..', ':', '\\'].some((part) => document.includes(part)) &&
          Path(document).as_posix() === document,
        '只写项目 docs 内明确的一份 Markdown 设计文档',
      )
      ensure(!Object.hasOwn(w.preserved ?? {}, document), '已有未提交修改，请先核实')
      document_state(t, document, false)
    } else {
      ensure(!document && t.mode === 'report', '只读调研采用 report 和只读工作区')
    }
    t.verification = { kind, role: '架构师', label: '设计复核', validation: 'source', document }
    t.owner = '架构师'
    return null
  }
  ensure(
    t.projectId && t.coordinatorChat && x.risk === 'low' && !x.independentRequired && !t.integrationOwner,
    '只可在本单确认低风险、无需独立验收的范围内简化',
  )
  if (kind === 'runtime-edit') {
    if (role !== QA || w?.mode !== 'runtime' || validation !== 'runtime') {
      throw new ValueError('网页修改实测须由测试工程师使用 runtime 工作区')
    }
  } else if (
    kind !== 'self' ||
    !role ||
    !ENGINEERS.has(role) ||
    w?.mode !== 'write' ||
    !['source', 'runtime'].includes(validation)
  ) {
    throw new ValueError('代码自测须为单一实现岗位和已绑定代码工作区')
  }
  const label = kind === 'runtime-edit' ? '测试工程师修改并实测' : '工程师自测'
  t.verification = { kind, label, role, validation, reason: val(x, 'note') }
  t.owner = role
  return null
}

export function document_state(t: Task, doc: string, require_output = true) {
  const path = Path(at(at(t, 'workspace'), 'path')).resolve()
  const file = joinPath(path, doc)
  ensure(file.resolve().is_relative_to(path) && !file.is_symlink(), '文档路径无效')
  if (require_output) ensure(file.is_file() && file.stat().st_size > 0, '缺少设计文档')
  return { file: doc, digest: file_states(path, [doc])[doc] }
}

export function check_design(t: Task, path: FilePath): null {
  if (t.verification?.kind !== 'design') return null
  const doc: string = at(t.verification, 'document')
  const w = at(t, 'workspace')
  const diff = taskChanges(path, at(w, 'head'), w)
  diff.delete(doc)
  ensure(!diff.size, '方案复核发现其他改动，请核实范围')
  if (doc) ensure(equal(document_state(t, doc), t.build?.document), '验收文档已变更，请重新复核')
  return null
}

export function inline_release(t: Task, j: Job, x: { evidence?: string }): null {
  const v: NonNullable<Task['verification']> = at(t, 'verification')
  const original = j.chat && at(j, 'role') === at(v, 'role') && !j.parentRef
  let observed: Observation
  if (at(v, 'kind') === 'design') {
    ensure(original, '需要原架构师交付')
    const doc: string = at(v, 'document')
    observed = doc ? { document: document_state(t, doc) } : {}
  } else {
    ensure(original && nonempty(j.after) && equal(j.after, j.before), '需原岗在本次实测前后记录同版证据')
    observed = at(j, 'after')
  }
  t.inlineProof = {
    ref: at(j, 'ref'),
    version: at(t, 'version'),
    rounds: at(t, 'rounds'),
    role: j.role,
    observed,
    evidence: val(x, 'evidence', 500),
  }
  return null
}

export function use_proof(t: Task, path: FilePath): null {
  const v: NonNullable<Task['verification']> = at(t, 'verification')
  const record = t.inlineProof
  const build = t.build
  if (
    !record ||
    !nonempty(record) ||
    at(record, 'version') !== at(t, 'version') ||
    at(record, 'rounds') !== at(t, 'rounds') ||
    at(record, 'role') !== at(v, 'role') ||
    !build ||
    at(build, 'validation') !== at(v, 'validation')
  ) {
    throw new ValueError('本次未完成同版本原岗实测，禁止沿用旧证据')
  }
  const observed: Observation = at(record, 'observed')
  if (at(v, 'kind') === 'design') {
    if (Object.hasOwn(observed, 'document')) build.document = observed.document
    check_design(t, path)
  } else if (v.kind === 'self') {
    const code: NonNullable<Observation['code']> = at(observed, 'code')
    const files = taskChanges(path, at(code, 'base'), at(t, 'workspace'))
    ensure(
      equal(files, new Set(Object.keys(code.files))) && equal(file_states(path, code.files), code.files),
      '实测后代码变化，请按本次提交复验',
    )
  } else {
    ensure(observed.runtimeDigest === at(build, 'runtimeDigest'), '实测对象与候选摘要不符')
  }
  t.testRef = at(record, 'ref')
  build.evidence = at(record, 'evidence')
  if (v.validation === 'runtime') {
    t.runtimeProof = { ref: record.ref, observed, candidate: at(t, 'candidate') }
  }
  delete t.inlineProof
  return null
}

type CandidateInput = Pick<TransitionEvent<'candidate'>, 'candidate' | 'validation' | 'runtimeDigest'>
export function candidate(db: Connection, t: Task, x: CandidateInput): null {
  const p: Project = projects.bound(db, t)
  const w = at(t, 'workspace')
  const { validation = 'runtime' } = x
  ensure(['source', 'runtime'].includes(validation), '验收类型无效')
  const path = verify(db, t, true)
  if (w.mode === 'runtime') {
    ensure(
      validation === 'runtime' && /^[0-9a-f]{64}$/.test(String(x.runtimeDigest)),
      '纯运行环境验收需要实际被测内容的 SHA-256，不能证明源码已通过',
    )
  }
  // caseDesign belongs to the independent test plan, which is set later by the ledger.
  const build: NonNullable<Task['build']> = {
    head: at(w, 'head'),
    version: at(t, 'version'),
    path: String(path),
    validation,
    environment: at(p, 'environment'),
    candidate: at(x, 'candidate'),
    skills: at(at(t, 'skillVersion'), 'team'),
    ...(nonempty(w.preserved) && {
      localBaseline: hashlib.sha256(Buffer.from(json.dumps(w.preserved, { sort_keys: true }))).hexdigest(),
    }),
    ...(w.mode === 'runtime' && { runtimeDigest: x.runtimeDigest }),
  }
  t.build = build
  delete t.runtimeProof
  if (nonempty(t.verification)) use_proof(t, path)
  freezeReview(t, p.codeReview)
  return null
}

interface Component {
  deployment?: string
  pid?: number | string
  artifact?: string
  image?: string
  components?: unknown
  runtimeDigest?: string
}
function isComponent(input: unknown): input is Component {
  return isKind(input, 'dict')
}
function componentProof(obj: Component): Observation {
  if (typeof obj.deployment !== 'string' || !obj.deployment.trim()) throw new ValueError('缺运行版本核实依据')
  const record: Observation = { deployment: obj.deployment.slice(0, 240) }
  if (Object.hasOwn(obj, 'pid')) {
    const pid = int(obj.pid)
    ensure(0 < pid && pid <= 4294967295, '无效 PID')
    const stamp = processStamp(pid)
    if (!stamp) throw new ValueError('运行进程不可用')
    record.pid = pid
    record.stamp = stamp
  }
  if (Object.hasOwn(obj, 'artifact')) {
    const file = Path(obj.artifact)
    ensure(file.is_absolute() && file.is_file(), '构建产物不存在')
    const resolved = file.resolve()
    record.artifact = String(resolved)
    record.digest = projects.digest([resolved])
    if (record.stamp) {
      ensure(
        file.stat().st_mtime <= Number(record.stamp) / 10000000 - 11644473600 + 2,
        '产物晚于进程，版本待核实',
      )
    }
  }
  if (Object.hasOwn(obj, 'image')) {
    if (typeof obj.image !== 'string') throw new ValueError('需要文本')
    ensure(/^sha256:[0-9a-f]{64}$/.test(obj.image), '使用实际运行镜像摘要')
    record.image = obj.image
  }
  ensure(record.image || record.pid, '缺少实际进程或运行镜像')
  return record
}

export function proof(x: { runtime?: unknown }): Observation {
  const obj: unknown = at(x, 'runtime')
  if (!isComponent(obj)) throw new ValueError('缺运行版本核实依据')
  if (Object.hasOwn(obj, 'components')) {
    const parts = obj.components
    if (
      !Array.isArray(parts) ||
      !parts.length ||
      !parts.every((part) => isComponent(part) && !Object.hasOwn(part, 'components'))
    ) {
      throw new ValueError('多组件验收需分别核实实际进程或镜像')
    }
    return { components: parts.map(componentProof) }
  }
  return componentProof(obj)
}

function recordBefore(t: Task, j: Job, current: Observation) {
  ensure(!Object.hasOwn(j, 'before'), '已记录首次观测')
  if (j.restartCase) {
    ensure(
      current.artifact && current.digest && current.stamp && current.pid && !current.components,
      '重启验收须在操作前记录实际本机 PID 和产物 artifact 的绝对路径',
    )
    const smoke = t.smoke?.observed
    const parts = smoke?.components ?? [smoke]
    const prior = parts.find((c) => c?.pid === current.pid && c?.stamp === current.stamp)
    if (prior?.artifact) {
      ensure(
        current.artifact === prior.artifact && current.digest === prior.digest,
        '与已核实交付产物不同，停止重启验证',
      )
    }
  }
  if (!j.fullRetest && retry.followup(t)?.passed) {
    ensure(
      retry.inherits(t, { ...j, before: current, after: current }),
      '前次运行基线不匹配，先核对实际进程及版本说明。已变更时由负责人明确安排重新全验。',
    )
  }
  j.before = current
}

export function observe(db: Connection, t: Task, x: ObservationInput): null {
  if (at(t, 'stage') === 'test' && casebook.required(t)) {
    ensure(casebook.valid(t), '先由测试工程师执行 rd.cjs test-plan <本次消息ID>，登记全量用例再进行实测')
  }
  const id = x.job ?? ''
  const j: Job | undefined = Object.hasOwn(t.jobs, id) ? t.jobs[id] : undefined
  restart.assertFree(t, id)
  ensure(!j?.restartFor, '执行人使用 services 回执，前后实测由原测试岗登记')
  const v = t.stage === 'build' || t.stage === 'fix' ? t.verification : undefined
  if (
    !j ||
    !nonempty(j) ||
    !(nonempty(v) || t.stage === 'test' || j.jointCheck) ||
    !at(j, 'ref') ||
    j.ref !== x.ref
  ) {
    throw new ValueError('请关联已派发的实测任务')
  }
  const path = verify(db, t, !nonempty(v))
  if (nonempty(v)) ensure(at(v, 'role') === at(j, 'role') && !j.parentRef, '原岗实测不能使用辅助回执')
  const source = nonempty(v) && at(v, 'validation') === 'source'
  ensure(source || j.environmentMode === 'exclusive', '运行实测需要独占环境')
  const current: Observation = source ? {} : proof(x)
  if (v?.kind === 'self') current.code = capture_code(t, j, path)
  if (t.workspace?.mode === 'runtime') {
    const digest = isComponent(x.runtime) ? x.runtime.runtimeDigest : undefined
    ensure(
      /^[0-9a-f]{64}$/.test(String(digest)) && (nonempty(v) || digest === t.build?.runtimeDigest),
      '实际运行内容与候选摘要不符',
    )
    current.runtimeDigest = digest
  }
  if (at(x, 'point') === 'before') {
    recordBefore(t, j, current)
  } else {
    ensure(x.point === 'after' && j.before && !j.after, '需要先登记 before，每轮只接受一次 after')
    if (j.restartResult) ensure(current.pid === j.restartResult.pid, '复测进程与执行人回执不一致')
    retry.verifyAfter(j, current)
    j.after = current
  }
  return null
}
