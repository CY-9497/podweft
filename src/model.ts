import { assignmentKey } from '../engine/binding-policy'
import type { LegacyTeam, Team as PanelTeam } from './ui/contracts'

export interface BoardItem {
  nativeNumber?: number
  teamId?: string
  team?: string
  version?: number
  authority?: import('../engine/authority').AuthorityView
  decisionLog?: import('../engine/authority').DecisionEntry[]
  decisionStats?: import('../engine/authority').DecisionStats
  item: number
  stage: string
  title: string
  project: string
  phase: string
  updated: string
  closed: boolean
  active: number
  attempts: number
  attention?: boolean
  approval?: string
  wait?: number
  next?: string
  created?: string
  execution?: string
  verdict?: string | null
  externalClosure?: boolean
}
interface Group {
  id: string
  parent: string
}
type Team = {
  starter?: boolean
  roles: {
    id: string
    name: string
    roleKey?: string
    group: string
    on: boolean
    bot: string
    skills: string[]
  }[]
  groups: Group[]
}
type Incoming = {
  editedName?: string
  id: string
  name: string
  bot: string
  state: string
}
export type FlowEvent = {
  kind: 'send' | 'reply' | 'alert' | 'unknown' | 'stopped' | 'verdict'
  ts: string
  send?: number | null
  role?: string
  task?: string
  chat?: string | null
  result?: string | null
  note?: string
}
interface Activity {
  ts: string
  sent: boolean
  index: number
  sendIndex?: number
  kind: FlowEvent['kind']
}
export const Model = {
  timeline(card: { flow: FlowEvent[]; coordinator?: string | null }) {
    const list = [],
      bySend = new Map<number, FlowEvent>(),
      sessions = new Map<string, number>(),
      rounds = new Map<string, number>()
    for (const [index, e] of card.flow.entries()) {
      const sent = e.kind === 'send'
      const source = sent ? e : e.send == null ? undefined : bySend.get(e.send)
      if (!source && e.kind !== 'verdict') continue
      if (sent) bySend.set(index, e)
      const key = e.kind === 'verdict' ? 'lead' : source?.chat || 'missing-' + (sent ? index : e.send)
      const id = sessions.get(key) ?? sessions.size + 1
      sessions.set(key, id)
      if (sent) rounds.set(key, (rounds.get(key) || 0) + 1)
      const issue =
        ['alert', 'unknown', 'stopped'].includes(e.kind) || ['FAIL', 'BLOCKED'].includes(e.result || '')
      const label = {
        send: '派工',
        reply: '回执',
        alert: '异常提醒',
        unknown: '待核实',
        stopped: '中断',
        verdict: '验收裁决',
      }[e.kind]
      if (!label) continue
      list.push({
        key,
        id,
        index,
        sendIndex: sent ? index : (e.send ?? undefined),
        role: e.kind === 'verdict' ? '研发总负责人' : source?.role || '',
        round: rounds.get(key) || 0,
        ts: e.ts,
        task: source?.task,
        work: source?.note || '',
        note: e.note,
        chat: e.kind === 'verdict' ? card.coordinator : source?.chat,
        kind: e.kind,
        sent,
        issue,
        label,
        result: e.result,
      })
    }
    return list
  },
  intervals<T extends Activity>(rows: T[]) {
    return Model.intervalGroups(rows, false)[0]?.runs ?? []
  },
  intervalGroups<T extends Activity>(rows: T[], compact = true, liveUntil?: number) {
    const ends = new Map<number | undefined, T>()
    let cursor = -Infinity
    for (const row of rows) {
      const time = Date.parse(row.ts)
      if (Number.isFinite(time)) cursor = Math.max(cursor, time)
      if (['reply', 'stopped', 'unknown'].includes(row.kind)) ends.set(row.sendIndex, row)
    }
    const now = liveUntil != null && Number.isFinite(liveUntil) ? Math.max(cursor, liveUntil) : cursor
    type Run = { row: T; end: T | undefined; from: number; to: number; start: number; width: number }
    const groups: { from: number; to: number; runs: Run[] }[] = []
    const runs: Run[] = []
    for (const row of rows) {
      if (!row.sent) continue
      const end = ends.get(row.index)
      const from = Date.parse(row.ts),
        until = end ? Date.parse(end.ts) : now
      if (!Number.isFinite(from)) continue
      const to = Number.isFinite(until) ? Math.max(from, until) : from
      runs.push({ row, end, from, to, start: 0, width: 0 })
    }
    // Never split concurrent work across two axes. At an idle boundary a new
    // scale keeps both short jobs and long, multi-day histories readable.
    for (const run of runs.sort((a, b) => a.from - b.from)) {
      let group = groups.at(-1)
      if (
        !group ||
        (compact && run.from >= group.to && (run.from - group.to >= 15 * 60_000 || group.runs.length >= 6))
      ) {
        group = { from: run.from, to: run.to, runs: [] }
        groups.push(group)
      }
      group.to = Math.max(group.to, run.to)
      group.runs.push(run)
    }
    for (const group of groups) {
      const span = group.to - group.from
      if (!span) continue
      for (const run of group.runs) {
        run.start = (100 * (run.from - group.from)) / span
        run.width = (100 * (run.to - run.from)) / span
      }
    }
    return groups
  },
  slice<T>(rows: T[], index: number, limit: number) {
    const pageCount = Math.max(1, Math.ceil(rows.length / limit))
    index = Math.max(0, Math.min(pageCount - 1, index))
    const start = index * limit
    return { rows: rows.slice(start, start + limit), start, pageCount, index }
  },
  find(data: BoardItem[], query: string, project: string) {
    const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
    const name = project.trim().toLowerCase()
    return data.filter((t) => {
      if (name && !(t.project || '').toLowerCase().includes(name)) return false
      const text = [t.title, t.project, t.next, t.phase].join(' ').toLowerCase()
      return terms.every((k) => text.includes(k))
    })
  },
  boardRows(cards: BoardItem[], mode: number) {
    return mode === 0 ? cards.filter((card) => card.stage !== 'canceled') : cards
  },
  bucket(c: BoardItem) {
    return c.closed
      ? 3
      : c.attention || c.approval || c.wait || ['blocked', 'decision', 'escalate', 'paused'].includes(c.stage)
        ? 2
        : c.stage === 'queued' || (c.stage === 'plan' && !c.active)
          ? 0
          : 1
  },
  palette: ['#7553ce', '#365dda', '#038676', '#bc691f', '#c24881', '#476278'],
  upgrade(saved: LegacyTeam | PanelTeam, names: string[], icons: string[], labels: string[]): PanelTeam {
    if (saved.schema === 2) return saved
    const { groups, owners, enabled, duties, skills, flows, defaultsByRole, ...rest } = structuredClone(saved)
    const nodes = labels.slice(1).map((name, i) => ({
      id: 'g' + (i + 1),
      name,
      parent: '',
      color: Model.palette[i % Model.palette.length],
    }))
    const roles = names.map((name, i) => ({
      id: 'r' + i,
      name,
      group: i ? 'g' + (groups[i] || 1) : '',
      bot: owners[i] || '',
      on: enabled[i] !== false,
      duty: duties[i] || '',
      delivery: defaultsByRole?.[i]?.delivery || '',
      peers: [...(defaultsByRole?.[i]?.peers || [])],
      skills: skills[i] || [],
      icon: icons[i],
    }))
    const defs = rest.defs.map((flow) => ({
      ...flow,
      steps: flow.steps.map((row) =>
        row.map((step) => ({
          ...step,
          owner: typeof step.owner === 'number' ? 'r' + step.owner : step.owner,
        })),
      ),
    }))
    return { ...rest, defs, schema: 2, groups: nodes, roles }
  },
  starter<T extends Team>(
    current: { teams: string[]; templates: T[] },
    rows: Incoming[],
    create: () => T,
    selected?: number,
  ) {
    const settings = structuredClone(current)
    let index = selected ?? settings.templates.findIndex((t) => t.starter === true)
    if (index < 0) {
      const team = create()
      team.starter = true
      team.roles = team.roles.filter((r) => rows.some((x) => x.id === r.id))
      team.groups = team.groups.filter((g) => team.roles.some((r) => r.group === g.id))
      index = settings.templates.push(team) - 1
      let name = 'Podweft'
      for (let i = 2; settings.teams.includes(name); i++) name = 'Podweft ' + i
      settings.teams.push(name)
    }
    const roles = settings.templates[index].roles
    let bound = 0
    for (const row of rows) {
      const role = roles.find((r) => r.id === row.id)
      if (!role || assignmentKey(role) !== row.name) continue
      if (row.editedName !== undefined) {
        if (role.roleKey !== 'custom') role.roleKey = row.name
        role.name = row.editedName
        if (role.on) role.bot = row.bot
      } else if (role.on && row.state === 'ready' && !role.bot) role.bot = row.bot
      if (!role.on || !role.bot) continue
      if (role.bot === row.bot && row.state === 'ready') bound++
    }
    return { settings, index, bound }
  },
  canMove(groups: Group[], id: string, parent: string) {
    const visited = new Set([id])
    while (parent) {
      if (visited.has(parent)) return false
      visited.add(parent)
      const node = groups.find((g) => g.id === parent)
      if (!node) return false
      parent = node.parent
    }
    return true
  },
  reset(config: { roles?: Team['roles']; skills?: string[][] }, baseline: string[][]) {
    if (config.roles) {
      for (const r of config.roles) {
        if (r.id === 'reviewer') {
          r.skills = ['context-manager', 'code-review']
          continue
        }
        const match = /^r(\d+)$/.exec(r.id)
        if (match && baseline[+match[1]]) r.skills = [...baseline[+match[1]]]
      }
      return
    }
    config.skills = baseline.map((ids) => [...ids])
  },
}
