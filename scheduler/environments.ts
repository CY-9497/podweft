import { DomainError } from '../engine/domain-error'
import { type Connection } from './runtime'
import { config, match, project, select } from './registry'
import { at, ensure, ValueError } from './collections'
export { select }
export const POLICY = 'read-only / explicit-confirmation'
export function origin(value: string) {
  // Pool IDs include explicit ports, even the default HTTPS port.
  const authority = /^(https?):\/\/([^/?#]+)/i.exec(value)
  if (!authority || authority[2].includes('@') || !URL.canParse(value) || !new URL(value).hostname)
    throw new ValueError('请输入明确的 HTTP(S) 站点')
  return authority[1].toLowerCase() + '://' + authority[2].toLowerCase()
}
interface Input {
  projectId: string
  environment?: string
  entry?: string
  system?: string
}
type System = { entry: string; access?: string; mutation?: string; accountPool?: string; policy?: string }
type Runtime = {
  projectId: string
  environment: string
  entry: string
  services: string[]
  upstream?: unknown
  systems?: Record<string, System>
}
type Choices = { projectId: string; default: string; choices: { environment: string; entry: string }[] }
function copyFields(target: object, source: object, keys: string[]) {
  for (const k of keys) if (Object.hasOwn(source, k)) Reflect.set(target, k, Reflect.get(source, k))
}
export function lookup(
  db: Connection,
  x: Input & { environment: string; system: string },
): Runtime & { systems: Record<string, System> }
export function lookup(db: Connection, x: Input): Runtime | Choices
export function lookup(db: Connection, x: Input): Runtime | Choices {
  const projectId = match(db, at(x, 'projectId')),
    cfg = config(db, 'environments'),
    main = project(db, projectId).environment
  const ids = Object.entries(cfg.environments ?? {})
    .filter(([k, v]) => k === main || v.projects?.includes(projectId))
    .map(([k]) => k)
  let name = x.environment
  const entry = (k: string) => origin(select(db, projectId, k).entry)
  if (Object.hasOwn(x, 'entry')) {
    const matched = ids.filter((k) => entry(k) === origin(x.entry!))
    ensure(
      matched.length === 1 && (!name || name === matched[0]),
      '入口不唯一或与环境不符，先核对项目及实际运行站点',
    )
    name = matched[0]
  }
  if (!name)
    return {
      projectId,
      default: main,
      choices: ids.map((environment) => ({ environment, entry: entry(environment) })),
    }
  const runtime = select(db, projectId, name)
  const result: Runtime = {
    projectId,
    environment: name,
    entry: origin(runtime.entry),
    services: runtime.services,
  }
  if (cfg.upstreams && Object.hasOwn(cfg.upstreams, name)) result.upstream = cfg.upstreams[name]
  copyFields(result, runtime, ['localAI', 'nginx', 'fallback', 'note'])
  for (const [key, source] of Object.entries(runtime.systems ?? {})) {
    if (x.system && key !== x.system) continue
    const sys = cfg.systems?.[source.site]
    if (!sys) throw new DomainError('此环境未登记该系统，核实后再查')
    const item: System = { entry: origin(sys.url) }
    if (key === 'jenkins' || key === 'k8s') {
      item.policy = POLICY
      item.access = sys.access === undefined ? 'read-only' : sys.access
      item.mutation = sys.mutation === undefined ? 'ask-each-time' : sys.mutation
      copyFields(item, sys, ['cluster', 'workspace'])
      if (key === 'jenkins') copyFields(item, source, ['branchParameter', 'release'])
    }
    if (sys.poolRef) item.accountPool = origin(sys.poolRef)
    copyFields(item, source, [
      'namespace',
      'group',
      'dataIds',
      'jobs',
      'workloads',
      'logHint',
      'note',
      'webRoot',
      'routes',
      'project',
    ])
    ;(result.systems ??= {})[key] = item
  }
  if (x.system) ensure(result.systems, '此环境未登记该系统，核实后再查')
  return result
}
