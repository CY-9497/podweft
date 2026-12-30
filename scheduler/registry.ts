import { casefold, joinPath, Path, type Connection, parse } from './runtime'
import { ensure, ValueError } from './collections'
import type { Project } from './delivery-types'
import type { engine } from './routing-strategy'
interface Source {
  site: string
  jobs?: Record<string, string>
  workloads?: Record<string, string>
  branchParameter?: string
  release?: Record<string, unknown>
  namespace?: string
}
interface Runtime {
  localAI?: unknown
  mode: string
  services: string[]
  projects?: string[]
  entry: string
  nginx?: string
  systems?: Record<string, Source>
}
interface Site {
  url: string
  access?: string
  mutation?: string
  cluster?: string
  workspace?: string
  poolRef?: string
}
interface Environments {
  environments?: Record<string, Runtime>
  systems?: Record<string, Site>
  upstreams?: Record<string, unknown>
}
type Projects = {
  projects?: Record<string, Omit<Project, 'id' | 'runtime'> & { name: string; aliases?: string[] }>
  policy?: {
    maxExecutors?: number
    agingMinutes?: number
    localHosts?: string[]
    summaryLimit?: number
    contextThresholds?: number[]
    offerSeconds?: number
  }
}
export function requireConnection(db: Connection | null) {
  if (!db) throw new ValueError('需要已关联的调度台账')
  return db
}
export function home(db: Connection | null) {
  db = requireConnection(db)
  return Path(db.filename).resolve().parent
}
export function config(db: Connection | null, file?: 'projects'): Projects
export function config(db: Connection | null, file: 'environments'): Environments
export function config(db: Connection | null, file: 'models'): Parameters<typeof engine>[2]
export function config(
  db: Connection | null,
  file = 'projects',
): Projects | Environments | Parameters<typeof engine>[2] {
  const path = joinPath(home(db), file + '.json')
  return path.isFile() ? parse(path.readText()) : {}
}
export function match(db: Connection | null, name: unknown) {
  if (typeof name !== 'string') throw new ValueError('请明确项目或使用登记的完整目录', 'project_required')
  const norm = (s: string) => casefold(s.replaceAll('\\', '/').replace(/\/+$/, '').replace(/\s+/g, ''))
  const candidates = config(db).projects ?? {}
  if (Object.hasOwn(candidates, name)) return name
  const ids = Object.keys(candidates).filter((id) => {
    const p = candidates[id]
    return [p.name, p.root, ...(p.aliases ?? [])].some((v) => norm(v) === norm(name))
  })
  ensure(ids.length === 1, '请明确项目或使用登记的完整目录', 'project_required')
  return ids[0]
}
export function project(db: Connection | null, pid: string) {
  const p = config(db).projects
  if (!p || !Object.hasOwn(p, pid)) throw new ValueError('未登记该项目', 'project_required')
  return p[pid]
}
export function registry(db: Connection | null, pid: string) {
  const p = project(db, pid)
  const runtime = config(db, 'environments').environments?.[p.environment]
  if (!runtime || runtime.mode !== 'single') throw new ValueError('未登记单实例环境', 'environment_missing')
  ensure(p.personalBranch !== p.integrationBranch, '个人分支和公共分支必须分开')
  ensure(/^[a-zA-Z0-9_.-]+$/.test(pid) && pid !== '.' && pid !== '..', '项目 ID 无效')
  return { ...p, id: pid, runtime }
}
export function select(db: Connection | null, pid: string, name?: string | null) {
  const main = project(db, pid).environment,
    key = name || main
  const runtime = config(db, 'environments').environments?.[key]
  if (!runtime || ((runtime.projects?.length || key !== main) && !runtime.projects?.includes(pid)))
    throw new ValueError('环境未登记或与项目不符', 'environment_missing')
  ensure(runtime.mode === 'single' && runtime.services?.length, '环境必须有可协调的服务')
  return runtime
}
