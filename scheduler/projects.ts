import {
  ensure,
  parse,
  nonempty,
  int,
  Exit,
  at,
  fileDigest,
  Path,
  joinPath,
  entryFile,
  type Connection,
  type FilePath,
} from './runtime'
import { canonicalJson, digest as sha256 } from '../engine/store'
import { encodeLedger } from '../engine/codec'
import { config, match, home, select, registry } from './registry'
import type { LedgerTask } from './commands'
export { config, match, home, registry }
export const require = ensure

interface Identity {
  item?: number
  version?: number
  projectId?: string
  intakeId?: string
}
export function get<T = Identity>(db: Connection, key: string): T | null
export function get<T>(db: Connection, key: string, fallback: T): T
export function get<T>(db: Connection, key: string, fallback: T | null = null) {
  const row = db.one('SELECT data FROM config WHERE name=?', key)
  return row ? parse<T>(row.data) : fallback
}
export function put(db: Connection, key: string, value: unknown) {
  db.run('INSERT OR REPLACE INTO config VALUES(?,?)', key, encodeLedger(value, { escapeUnicode: false }))
  return null
}
export function tickets<T = LedgerTask>(db: Connection): Record<number, T> {
  return Object.fromEntries(db.all('SELECT id,data FROM tickets').map(({ id, data }) => [id, parse<T>(data)]))
}
export function bind(db: Connection, chat: string, key: unknown) {
  require(!Object.values(tickets(db)).some((t) => t.coordinatorChat === chat), '需求协调会话不能改为项目入口')
  const records = db.all("SELECT data FROM config WHERE name LIKE 'intake:%'")
  require(!records.some(
    (r) => parse<{ coordinatorChat?: string }>(r.data).coordinatorChat === chat,
  ), '此会话正在受理需求')
  const projectId = nonempty(key) ? match(db, key) : null
  put(db, 'entry:' + chat, projectId)
  put(db, 'focus:' + chat, null)
  return { projectId }
}
export function focus(db: Connection, chat: string, n: unknown, source: unknown) {
  require(source === 'user', '只有用户明确指向的消息才改变焦点')
  const t = tickets(db)[int(n)]
  require(t?.projectId, '未绑定项目的历史单须先核实')
  const fixed = get<string>(db, 'entry:' + chat)
  require(fixed === null || fixed === t.projectId, '不能改变项目专属入口的归属')
  put(db, 'focus:' + chat, { item: t.item, version: t.version, projectId: t.projectId })
  return { focus: n }
}

type Request = {
  item?: number | string
  intent?: string
  projectId?: string | null
  ref?: string
  version?: number
}
type Choice = { item: number; projectId: string; title: string }
type Clarify = { clarify: true; choices: Choice[] }
type Resolved =
  | Clarify
  | { ignore: true }
  | { projectId: string }
  | {
      item: number
      projectId: string | null
      coordinatorChat: string | null
      stage?: string
      version: number
    }
  | { pending: string; projectId?: string }
export function resolve(
  db: Connection,
  chat: string,
  x: Request & { intent: 'new' },
): { projectId: string } | Clarify
export function resolve(db: Connection, chat: string, x: Request): Resolved
export function resolve(db: Connection, chat: string, x: Request): Resolved {
  const byId = tickets(db),
    all = Object.values(byId),
    own = all.find((t) => t.coordinatorChat === chat)
  const fixed = get<string>(db, 'entry:' + chat),
    f = get<Identity>(db, 'focus:' + chat) ?? {}
  const choices = all.flatMap((t) =>
    t.projectId &&
    (!fixed || t.projectId === fixed) &&
    !['done', 'canceled'].includes(t.stage) &&
    ([t.entryChat, t.coordinatorChat, t.parentChat].includes(chat) || t.item === f.item)
      ? [{ item: t.item, projectId: t.projectId, title: t.title }]
      : [],
  )
  const options: Clarify = { clarify: true, choices }
  const intent = x.intent === undefined ? 'follow' : x.intent
  require(['follow', 'new', 'event', 'query'].includes(intent), '意图无效')
  let pid: string | null
  try {
    pid = x.projectId ? match(db, x.projectId) : null
  } catch (e) {
    if (e instanceof Exit) throw e
    return options
  }
  if (pid && fixed && pid !== fixed) return options
  if (intent === 'event') {
    // Object keys are strings. Compare canonical ledger numbers instead so a
    // valid numeric event can only select its own task, irrespective of focus.
    const hits = all.filter(
      (t) =>
        x.ref &&
        (t.requestRef === x.ref || t.run === x.ref || Object.values(t.jobs).some((j) => j.ref === x.ref)),
    )
    const t = hits[0]
    if (
      hits.length !== 1 ||
      (x.item && String(t.item) !== String(x.item)) ||
      (pid && pid !== t.projectId) ||
      (fixed && fixed !== t.projectId) ||
      (x.version && x.version !== t.version)
    )
      return { ignore: true }
    return {
      item: t.item,
      projectId: t.projectId ?? null,
      coordinatorChat: t.coordinatorChat ?? null,
      version: t.version,
    }
  }
  if (intent === 'new') {
    const projectId = pid || fixed || f.projectId || own?.projectId
    return projectId ? { projectId } : options
  }
  let item = x.item ? Number(x.item) : f.item || own?.item
  if (x.item && (!Number.isSafeInteger(item) || String(item) !== String(x.item))) return options
  if (pid && !x.item && (!item || byId[item]?.projectId !== pid))
    item = own?.projectId === pid ? own.item : undefined
  if (f.intakeId && !x.item && (!pid || f.projectId === pid))
    return { pending: f.intakeId, projectId: f.projectId }
  if (!item) {
    const matches = choices.filter((c) => {
      const t = byId[c.item]
      return (!pid || c.projectId === pid) && (t.parentChat === chat || t.entryChat === chat)
    })
    if (matches.length !== 1) return options
    item = matches[0].item
  }
  const t = byId[item]
  if (
    !t?.projectId ||
    (t.stage === 'canceled' && intent === 'follow') ||
    ((pid || fixed) && (pid || fixed) !== t.projectId)
  )
    return options
  if (!x.item && item === f.item && t.version !== f.version && own?.item !== item) return options
  return {
    item: t.item,
    projectId: t.projectId,
    stage: t.stage,
    version: t.version,
    coordinatorChat: at(t, 'coordinatorChat'),
  }
}
export const digest = fileDigest
export function guides(root: string | FilePath) {
  const skill = Path(entryFile).resolve().parent.parent
  const team = [
    'rd-orchestrator',
    'requirement-manager',
    'quality-gate',
    'code-review',
    'progress-report',
    'task-recovery',
    'context-manager',
    'resource-manager',
  ].map((k) => joinPath(skill.parent, k + '/SKILL.md'))
  for (const k of [
    'prototype-design',
    'architecture-design',
    'implementation-plan',
    'approval-manager',
    'opensource-integration',
    'environment-diagnosis',
    'fault-diagnosis',
    'project-onboarding',
  ])
    team.push(...joinPath(skill.parent, k).glob('**/*.md'))
  team.push(...joinPath(skill, 'references').glob('*.md'), ...joinPath(skill, 'scripts').glob('*.cjs'))
  const files = [joinPath(root, 'AGENTS.md'), joinPath(root, 'wiki/index.md')]
  for (const k of ['.agents/skills', '.zcode/skills']) files.push(...joinPath(root, k).glob('*/SKILL.md'))
  const present = (list: FilePath[]) => list.filter((f) => f.isFile()).sort()
  const sources = present(files)
  return { team: digest(present(team)), project: digest(sources), files: sources.map(String) }
}
export function assign(
  db: Connection,
  t: LedgerTask,
  x: { projectId?: string; project?: string; environment?: string },
  data: readonly LedgerTask[],
) {
  if (t.parentChat)
    t.entryChat = data.find((a) => a.coordinatorChat === t.parentChat)?.entryChat ?? t.parentChat
  else if (t.coordinatorChat) t.entryChat = t.coordinatorChat
  if (!x.projectId) return null
  const pid = match(db, x.projectId)
  require(match(db, x.project) === pid, '项目与项目编号冲突')
  const p = registry(db, pid),
    environment = x.environment || p.environment
  const runtime = select(db, pid, environment)
  Object.assign(t, {
    projectId: pid,
    environment,
    project: p.name,
    policyHash: fingerprint({ ...p, environment, runtime }),
    skillVersion: guides(p.root),
    dataScope: pid + '/item-' + t.item,
    attemptCount: 0,
  })
  return null
}
export function fingerprint(p: unknown) {
  return sha256(canonicalJson(p))
}
export function bound(db: Connection | null, t: { projectId?: string; environment?: string }) {
  const id: string = at(t, 'projectId')
  const p = registry(db, id)
  if (t.environment) Object.assign(p, { environment: t.environment, runtime: select(db, id, t.environment) })
  require(at(t, 'policyHash') === fingerprint(p), '项目配置变化，先核实原工作区和分支策略', 'project_changed')
  return p
}
