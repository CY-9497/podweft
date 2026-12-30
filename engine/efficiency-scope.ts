import type { Card } from './trace'
import type { Row } from './store'
import type { TurnWindow } from './usage'
import type { phaseActivity } from './phase-activity'
import { LEAD, secs } from './labels'

type Details = ReturnType<typeof phaseActivity>
type Span = (
  chats: Iterable<string>,
  stats: Map<string, Row>,
  from: string | null,
  to: string,
  live: boolean,
) => { seconds: number | null; partial: boolean }
type Assignment = {
  chat: string | null
  start: number
  end?: number
  direct?: boolean
  reply?: boolean
  role?: string
}

export function efficiencyScope(
  card: Card,
  stats: Map<string, Row>,
  detail: Details,
  now: string,
  span: Span,
) {
  const phases = detail?.phases ?? []
  const timeline = detail?.timeline ?? []
  const groups: { label: string; start: number; indexes: number[] }[] = []
  if (phases.length)
    timeline.forEach((point, i) => {
      if (groups.at(-1)?.label !== point.group)
        groups.push({ label: point.group, start: point.time, indexes: [] })
      groups.at(-1)!.indexes.push(i)
    })
  const sent = new Map<number, Assignment>()
  const failures: number[] = []
  card.flow.forEach((e, i) => {
    if (e.kind === 'send') sent.set(i, { chat: e.chat, role: e.role, start: Date.parse(e.ts) })
    if (e.kind === 'verdict' && e.result === 'FAIL') failures.push(Date.parse(e.ts))
    const a = sent.get(e.send)
    if (a && ['reply', 'stopped'].includes(e.kind)) {
      a.end = Date.parse(e.ts)
      a.reply = e.kind === 'reply'
    }
  })
  const all = [
    ...sent.values(),
    ...(detail?.assignments ?? []).map((a) => ({ ...a, start: a.start ?? NaN, direct: true })),
  ]
  const end = card.closed ? card.updated : now
  const live = !card.closed && !['paused', 'decision', 'blocked'].includes(card.stage)
  const windows = (chat: string): TurnWindow[] => stats.get(chat)?.execution?.windows ?? []
  function summarize(group?: (typeof groups)[number], index = 0) {
    const start = group && index ? group.start : -Infinity
    const ceiling = group ? (groups[index + 1]?.start ?? Infinity) : Infinity
    const includes = (time: number) => !group || (time >= start && time < ceiling)
    const since = Number.isFinite(start) ? new Date(start).toISOString() : card.created
    const until = Number.isFinite(ceiling) ? new Date(ceiling).toISOString() : end
    const active = live && ceiling === Infinity
    const assignments: Assignment[] = all.filter((a) => includes(a.start))
    const calls = new Map<string, number>()
    if (group && detail)
      for (const i of group.indexes)
        for (const [id, n] of detail.buckets[i]) calls.set(id, (calls.get(id) ?? 0) + n)
    const people: Row[] = []
    const byChat = new Map<string, Assignment[]>()
    const key = (chat: string | null, role?: string) => chat ?? 'role:' + role
    for (const a of assignments) {
      const k = key(a.chat, a.role)
      const list = byChat.get(k) ?? []
      list.push(a)
      byChat.set(k, list)
    }
    for (const r of card.roles) {
      const id = r.chat
      const own = byChat.get(key(id, r.role)) ?? []
      const turns = windows(id)
      const count = turns.filter(([a]) => includes(a)).length
      const coordinator = r.role === LEAD
      if (group && !own.length && !calls.has(id) && !count && !(coordinator && id === card.coordinator))
        continue
      const dedicated =
        !group ||
        (!!id &&
          (count > 0 || own.length > 0) &&
          count === turns.length &&
          !all.some((a) => a.chat === id && !includes(a.start)) &&
          (calls.get(id) ?? 0) === (r.activity?.tools ?? 0))
      const measured = own.filter((a) => a.end != null && Number.isFinite(a.start) && a.end >= a.start)
      const pending = own.findLast((a) => a.end == null && !a.direct && r.current)
      const direct = own.some((a) => a.direct)
      const coordination = coordinator && id ? span([id], stats, since, until, active) : undefined
      const runningSeconds =
        pending && active && Number.isFinite(pending.start)
          ? secs(new Date(pending.start).toISOString(), now)
          : null
      people.push({
        ...r,
        coordinator,
        ...(coordination ? { coordination } : {}),
        direct,
        attempts: own.length,
        current: !!pending,
        runningSeconds,
        measured: measured.length,
        seconds: measured.reduce((n, a) => n + Math.round((a.end! - a.start) / 1000), 0),
        ...(!dedicated
          ? {
              sharedUsage: true,
              usage: null,
              activity: calls.has(id) || count ? { tools: calls.get(id) ?? 0, turns: count || null } : null,
            }
          : {}),
      })
    }
    const chats = people.flatMap((r) => (r.chat ? [r.chat] : []))
    const used = people.filter((r) => r.usage)
    const elapsed = Date.parse(until) - (since ? Date.parse(since) : NaN)
    const wallSeconds = Number.isFinite(elapsed) && elapsed >= 0 ? Math.round(elapsed / 1000) : null
    const timing = span(chats, stats, since, until, active)
    return {
      roles: people,
      attempts: assignments.length,
      replies: assignments.filter((a) => a.reply).length,
      nativeReplies: assignments.filter((a) => a.direct && a.end != null).length,
      directCount: assignments.filter((a) => a.direct).length,
      known: chats.length,
      unlinked: assignments.filter((a) => !a.chat).length,
      tokens: used.length ? used.reduce((n, r) => n + r.usage.total, 0) : null,
      partial: used.length < chats.length || used.some((r) => r.usage.partial),
      timing,
      wallSeconds,
      // The gap also contains unobserved work and time between phases.
      otherSeconds:
        wallSeconds != null && timing.seconds != null ? Math.max(0, wallSeconds - timing.seconds) : null,
      fails: failures.filter(includes).length,
    }
  }
  return {
    ...summarize(),
    phaseGroups: groups.map((g, i) => ({ label: g.label, indexes: g.indexes, ...summarize(g, i) })),
  }
}
