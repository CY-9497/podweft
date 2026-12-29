import { overlap } from '../engine/resource-policy'
import { at, ensure, equal, joinPath, nonempty, Path, uuid4, type Connection } from './runtime'
import { key } from './fields'
import { ENGINEERS, OPS, QA } from './roles'
import { policy } from './schedule'
import * as projects from './projects'
import { verify } from './delivery-workspace'
import type { Project, ResourceInput, Task, Workspace } from './delivery-types'
import type { Placement } from './transition-types'

// One prefix per fresh dispatch. A queued grant or takeover retains the original.
export function isolate_test_data(t: Task, x: Placement, resources: string[]): null {
  ensure(
    x.dataMode === 'write' && x.environmentMode === 'exclusive',
    '新建测试数据需要保留写入与环境独占条件',
  )
  let data = x.testData
  if (!data || !nonempty(data)) {
    const prefix = 'QA' + at(t, 'item') + '-V' + at(t, 'version') + '-' + uuid4().hex.slice(0, 12)
    data = {
      prefix,
      resource: key('data:' + at(t, 'environment') + '/' + at(t, 'projectId') + '/qa/' + prefix),
      scope:
        '仅本轮新建对象。名称使用此前缀加唯一后缀，按本轮实际创建的 ID 操作。接管先核对原记录，不重复创建或修改既有数据。',
    }
    const template = !x.jointCheck && t.caseSource?.copyFrom
    if (template) {
      data.copyFrom = template
      data.scope =
        '仅通过业务页面只读核对指定模板并复制，确认副本独立且标识与原件不同后才操作副本。副本用本次前缀加唯一后缀。不能复制则按原授权独立新建或报告阻塞。严禁改动、运行或发布原件。'
    }
    x.testData = data
  }
  const allowed = new Set([key('data:' + at(t, 'dataScope')), at(data, 'resource')])
  ensure(
    resources.every((k) => !k.startsWith('data:') || allowed.has(k)),
    'create 不能同时指定已有数据。已有对象用 dataMode=write 和真实 data 资源',
  )
  resources.push(data.resource)
  return null
}

function serviceAlias(resource: string, aliases: readonly string[]) {
  const split = resource.indexOf(':')
  const kind = resource.slice(0, split)
  const part = resource.slice(split + 1)
  const slash = part.indexOf('/')
  if (['service', 'service-read'].includes(kind) && slash >= 0 && aliases.includes(part.slice(0, slash))) {
    return kind + ':localhost' + part.slice(slash)
  }
  return resource
}

function withEnvironment(resources: string[], p: Project, mode: string) {
  ensure(mode === 'exclusive' || mode === 'read', '环境模式无效')
  const prefix = mode === 'exclusive' ? 'service:' : 'service-read:'
  const services = ['env/' + at(p, 'environment'), ...p.runtime.services]
  const result = resources.concat(services.map((service) => key(prefix + service)))
  const gateway = p.runtime.nginx
  if (gateway && !result.includes(key('service:nginx/' + gateway))) {
    result.push(key('service-read:nginx/' + gateway))
  }
  return result
}

export function resource_keys(
  db: Connection | null,
  t: Task,
  x: ResourceInput,
  resources: string[],
): string[] {
  if (!t.projectId) return resources
  const p: Project = projects.bound(db, t)
  const path = verify(db, t)
  const w: Workspace = at(t, 'workspace')
  const { jointCheck: joint, dataMode, environmentMode: env, buildTool } = x
  const schema = resources.some((k) => k.startsWith('schema:') || k.startsWith('contract:'))
  const builder = resources.some((k) => k.startsWith('builder:'))
  const files = resources.filter((k) => k.startsWith('file:'))
  if (joint) {
    verify(db, t, true)
    ensure(!builder && !schema, '联调不写代码或构建')
  }
  if (nonempty(t.maintenance)) {
    ensure(w.mode === 'write' && w.kind === 'primary', '维护仅使用已绑定的本地主树')
    return [key('file:' + path)]
  }
  for (const file of files) {
    if (joint) {
      ensure(file === key('file:' + path), '联调仅锁定本单工作区')
      continue
    }
    ensure(Path(file.slice(5)).resolve().is_relative_to(path), '不属于本单工作区')
    ensure(
      !Object.keys(w.preserved ?? {}).some((name) => overlap(file, key('file:' + joinPath(path, name)))),
      '保留已有改动，请缩小写范围或在规划时隔离重叠修改',
    )
  }
  const runtime = w.mode === 'runtime'
  const implementation = t.stage === 'build' || t.stage === 'fix'
  const v = implementation ? t.verification : undefined
  if (v?.kind === 'design') {
    const doc: string = at(v, 'document')
    const expected = doc ? [key('file:' + joinPath(path, doc))] : []
    ensure(
      equal(files, expected) &&
        resources.every((k) => k.startsWith('slot:') || k.startsWith('file:')) &&
        !buildTool &&
        !dataMode &&
        !x.accountPool &&
        !env,
      '只读调研用默认名额，写文档仅登记该文档，不申请业务资源',
    )
    return resources
  }
  if (nonempty(v)) {
    ensure(!schema, '契约与结构变更需独立验收')
    ensure(at(v, 'validation') === 'source' || env === 'exclusive', '一次完成运行实测须预留独占环境')
    if (runtime) ensure(dataMode === 'write', '配置修改需声明 dataMode=write')
    else ensure(dataMode !== 'write', '有业务数据写入风险请先改为独立验收')
  }
  if (runtime) {
    ensure(
      !buildTool && !files.length && !builder,
      '纯运行任务不可写项目文件或构建，请核实授权后再申请代码工作区',
    )
  } else if (!joint && ENGINEERS.has(at(x, 'role')) && implementation) {
    ensure(w.mode === 'write' && files.length, '工程师写入需声明本单 file 资源')
  }
  if (dataMode === 'write' && (runtime || joint || (t.stage === 'test' && x.role === QA))) {
    ensure(env === 'exclusive', '网页写入需要 environmentMode=exclusive')
    const scope = key('data:' + at(t, 'dataScope'))
    ensure(
      resources.some((k) => k.startsWith('data:') && !overlap(k, scope)),
      '事项 dataScope 已自动登记，不能代替目标。独立验收仅新建用 dataMode=create，无需手填标识。修改已有对象用 write 并传 data:服务/真实对象ID',
    )
  }
  if (t.stage === 'test' && at(at(t, 'build'), 'validation') === 'runtime' && x.role === at(t, 'tester')) {
    ensure(env === 'exclusive', '运行验收请预留独占环境')
  }
  if (env) resources = withEnvironment(resources, p, env)
  if (dataMode === 'write') resources.push('data:' + at(t, 'dataScope'))
  if (buildTool === 'maven') resources.push('builder:local/maven')
  if (env === 'exclusive' && (joint || t.stage === 'test' || x.role === OPS) && !runtime) {
    resources.push(key('file:' + path))
  }
  const aliases: string[] = policy(db).localHosts ?? []
  resources.forEach((resource, i) => {
    resources[i] = serviceAlias(resource, aliases)
  })
  return [...new Set(resources)]
}
