import { customBinding } from './role-binding'
import { type Row, type Ticket, type EventRow, any, entries, values } from './store'
import { LEAD, STAGES, ROLES, OPS, valid, text, title, label, deliveryText, secs, ownership } from './labels'
interface Slot {
  role: string
  at: string
  ref?: string
  note?: string
  sent?: string
  chat?: string | null
  idx?: number
}
function proofFor(t: Ticket): Row | undefined {
  const p = t.assessment
  return !['plan', 'canceled'].includes(t.stage) &&
    t.candidate &&
    p?.candidate === t.candidate &&
    p.version === t.version &&
    (!t.testRef || p.testRef === t.testRef) &&
    !t.externalClosure
    ? p
    : undefined
}
export function trace(t: Ticket, records: EventRow[], now: string, brief = false) {
  const describe = brief ? () => '' : label
  const body = brief ? () => '' : deliveryText
  const timeline: Row[] = [],
    flow: Row[] = [],
    runs: Row[] = []
  const slots = new Map<string, Slot>(),
    byRef = new Map<string, Slot>(),
    chats = ownership(t)
  let verdict: string | null = null,
    unfinished = 0,
    changes = 0,
    fails = 0,
    tester = '测试工程师',
    latest: number | null = null,
    stage = 'plan'
  let repair: { index: number; owner?: string } | null = null
  function add(kind: string, ts: string, body: Row) {
    return flow.push({ kind, ts, ...body }) - 1
  }
  function attach(ts: string, a: Slot, ref: string, id: string, partial = false) {
    const role = a.role,
      chat = valid(id) ? id : null
    if (chat) chats.set(chat, role)
    const task =
      stage === 'test' && role === tester
        ? repair
          ? '复验'
          : '测试'
        : stage === 'fix' && repair?.owner === role
          ? '修复'
          : stage === 'diagnose'
            ? '定位'
            : stage === 'build'
              ? '实施'
              : '协作任务'
    const idx = add('send', ts, {
      role: brief ? role : text(role, 26),
      chat,
      task,
      note: body(a.note),
      partial,
    })
    if (repair && ['修复', '复验'].includes(task)) flow[idx].cause = repair.index
    Object.assign(a, { ref, chat, sent: ts, idx })
    byRef.set(ref, a)
  }
  for (const [ts, x] of records) {
    const { op, job, ref } = x
    let name = OPS[op],
      role = '',
      note = '',
      info = ''
    const a = slots.get(job)
    if (op === 'unqueue' && !a?.ref) slots.delete(job)
    if (op === 'reserve') {
      role = x.role || ''
      if (a) {
        if (!a.ref && x.note) a.note = x.note
        continue
      }
      slots.set(job, { role, at: ts, note: x.note })
      name = '申请派工'
    }
    if (op === 'attach') {
      if (!a || a.ref || !ref || byRef.has(ref)) continue
      role = a.role
      attach(ts, a, ref, x.chat)
      info = flow.at(-1)!.task
    }
    if (op === 'release') {
      if (!a || (a.ref || null) !== (ref || null) || x.confirmed === false || (x.chat && a.chat !== x.chat))
        continue
      slots.delete(job)
      role = a.role
      info = '未派出'
      if (ref) {
        const complete = x.completed === true && x.confirmed === true,
          explicit = x.completed === false
        const kind = complete ? 'reply' : explicit ? 'stopped' : 'unknown'
        name = { reply: '收到回执', stopped: '未交付', unknown: '结束执行' }[kind]
        info = complete || explicit ? '' : '未记录交付结论'
        add(kind, ts, { send: a.idx, note: body(x.note || x.evidence) })
        runs.push({
          role,
          chat: a.chat,
          start: a.sent,
          end: ts,
          seconds: secs(a.sent, ts),
          delay: secs(a.at, a.sent),
          complete,
        })
        if (!complete) unfinished++
        if (!explicit && stage === 'test' && role === tester) latest = a.idx!
      }
    }
    if (op === 'escalation' || op === 'checkpoint') {
      if (!a || (ref && a.ref !== ref)) continue
      role = a.role
      if (op === 'escalation' && a.ref) add('alert', ts, { send: a.idx, note: body(x.stopReason) })
      if (op === 'checkpoint') {
        if (timeline.at(-1)?.op === op && timeline.at(-1)?.role === role) timeline.pop()
        note = describe(x.done, 100)
      }
    }
    if (['reopen', 'revise', 'candidate', 'integrate', 'reconcile-branch'].includes(op)) {
      verdict = null
      latest = null
      if (op !== 'candidate') repair = null
    }
    if (op === 'candidate') {
      stage = 'test'
      tester = x.tester || '测试工程师'
    } else if (['build', 'plan', 'reopen', 'revise'].includes(op)) stage = op === 'build' ? 'build' : 'plan'
    if (op === 'route' && repair && x.owner) {
      repair.owner = x.owner
      stage = 'fix'
    }
    if (op === 'verdict') {
      verdict = x.result ?? null
      info = ({ PASS: '通过', FAIL: '不通过', BLOCKED: '受阻' } as Row)[x.result] || '待核实'
      const index = add('verdict', ts, {
        send: latest,
        result: verdict,
        note: body(x.evidence || x.note),
      })
      if (verdict === 'FAIL') {
        fails++
        repair = { index, owner: x.owner }
        stage = repair.owner ? 'fix' : 'diagnose'
      } else if (verdict === 'PASS') repair = null
      latest = null
    }
    if (['change', 'append', 'revise'].includes(op)) changes++
    if (
      [
        'candidate',
        'build',
        'review',
        'checked',
        'escalation',
        'ruling',
        'blocked',
        'decision',
        'answer',
        'release',
        'verdict',
      ].includes(op)
    )
      note = describe(x.stopReason || x.evidence || x.note, 115)
    if (name) timeline.push({ ts, op, role: text(role, 26), name, info, note })
  }
  for (const j of values(t.jobs)) {
    if (!j.ref) continue
    const ts = j.since || t.updated || now
    if (!byRef.has(j.ref)) attach(ts, { role: j.role, at: ts }, j.ref, j.chat, true)
    const send = byRef.get(j.ref)!.idx
    if (j.attention && !flow.some((e) => e.kind === 'alert' && e.send === send))
      add('alert', j.attention.at || t.updated || now, { send, note: body(j.attention.stopReason) })
  }
  const proof = proofFor(t)
  if (t.stage === 'plan' || (t.currentPhase && t.stage === 'build') || (any(t.assessment) && !proof))
    verdict = null
  if (any(t.reportedFailures)) verdict = 'FAIL'
  if (['done', 'canceled'].includes(t.stage))
    for (const a of slots.values())
      if (a.ref) add('unknown', t.updated || now, { send: a.idx, note: '事项已结束，缺少对应回执。' })
  const batch =
    t.stage === 'done' && Array.isArray(t.phaseIssues) && t.phaseIssues.length
      ? t.phaseIssues.some((i: { result: string }) => i.result === 'FAIL')
        ? 'FAIL'
        : 'BLOCKED'
      : null
  const outcome = t.externalClosure || t.stage === 'canceled' ? null : (batch ?? proof?.result ?? verdict)
  return { roles: chats, timeline, runs, outcome, unfinished, changes, fails, flow }
}

export function project(
  t: Ticket,
  h: ReturnType<typeof trace>,
  metrics: Map<string, Row>,
  now: string,
  native: Row = {},
  brief = false,
) {
  const { roles: links, runs, flow, timeline } = h,
    jobs = values(t.jobs),
    owners = ownership(t),
    people: Row[] = []
  const roles = new Set([LEAD, ...links.values(), ...jobs.map((j) => j.role), ...runs.map((r) => r.role)])
  let covered = 0,
    tokens = 0,
    cached: number | null = 0,
    partial = false
  if (!brief)
    for (const role of roles) {
      const chats = [...links].filter(([, r]) => r === role).map(([c]) => c)
      if (role === LEAD && !chats.length && !t.coordinatorChat) continue
      for (const chat of chats.length ? chats : [null]) {
        const m: Row = (chat && metrics.get(chat)) || {},
          u = m.usage
        if (u) {
          covered++
          tokens += u.total
          cached = cached != null && u.cached != null ? cached + u.cached : null
          partial ||= u.partial
        }
        const running = jobs.filter((j) => j.role === role && (j.chat ?? null) === chat && j.ref)
        const completed = runs.filter((r) => r.role === role && r.chat === chat)
        people.push({
          role: text(role, 26),
          chat,
          openable:
            !!chat &&
            (ROLES.has(role) || customBinding(t, role)) &&
            owners.get(chat) === role &&
            !t.coordinatorHistory?.includes(chat),
          state: running.some((j) => any(j.attention))
            ? '待核实'
            : running.length
              ? '在途'
              : m.state || '历史派工',
          retired: !customBinding(t, role) && !ROLES.has(role) && role !== 'Worker',
          usage: u ?? null,
          activity: m.activity ?? null,
          gap: u ? '' : m.gap || (chat ? '无法读取 Orca 会话记录' : '未关联会话'),
          attempts: completed.length + running.length,
          seconds: completed.reduce((s, r) => s + (r.seconds || 0), 0),
          current: !!running.length,
          at: running.find((j) => j.since)?.since ?? null,
        })
      }
    }
  const closed = ['done', 'canceled'].includes(t.stage),
    waits = [...values(t.slotWait), ...values(t.accountWait)]
  const proof = proofFor(t),
    issues = jobs
      .filter((j) => any(j.attention))
      .map((j) => text(j.role) + ' · ' + text(j.attention.stopReason || '执行异常'))
  for (const e of values(t.checkStop)) issues.push(text(e.role) + ' · 待核实中断现场')
  if (t.recoveryLimit) issues.push('已达接管上限，待负责人核实')
  if (any(t.handoffs)) issues.push('中断已核实，待接管')
  const cases = (brief ? [] : t.criteria || []).map((k: string) => ({
    title: label(k, 80),
    needs: t.checks?.[k] || [],
    observed: Object.fromEntries(entries(proof?.observations?.[k]).map(([key, v]) => [key, label(v, 100)])),
    status: proof?.failed?.includes(k) ? 'FAIL' : proof?.passed?.includes(k) ? 'PASS' : '',
  }))
  const resources: Record<string, number> = {}
  for (const j of jobs)
    for (const r of j.resources || []) {
      const key = r.split(':')[0]
      if (['file', 'service', 'service-read', 'account', 'data', 'build'].includes(key))
        resources[key] = (resources[key] || 0) + 1
    }
  const joint = new Map<string, Set<string>>()
  function area(k: string, v: string[]) {
    joint.set(k, new Set([...(joint.get(k) || []), ...v]))
  }
  if (t.smallBatch) {
    for (const [ac, areas] of entries(t.touches)) for (const k of areas) area(k, [ac])
    for (const [path, items] of entries(t.sourceImpact))
      if (items.length > 1) area('共同文件 · ' + path.split('/').at(-1), items)
  }
  const reasons = [...[...joint].filter(([, v]) => v.size > 1).map(([k]) => k), ...(t.jointReasons || [])]
  const active = jobs.filter((j) => j.ref).length
  return {
    item: t.item,
    title: title(t.title),
    project: label(t.project),
    stage: t.stage,
    externalClosure: !!t.externalClosure,
    created: t.created ?? null,
    flow,
    coordinator: t.coordinatorChat ?? null,
    phase: t.externalClosure ? '已结束·未验收' : STAGES[t.stage] || '原生事项',
    priority: t.priority || '',
    version: t.version ?? null,
    updated: [t.updated || '', timeline.at(-1)?.ts || ''].sort()[1],
    elapsed: secs(t.created, closed ? t.updated : now),
    closed,
    mode: t.verification?.label || (t.mode === 'report' ? '仅报告' : ''),
    route: t.strategy?.label ?? null,
    size: t.review?.size ?? null,
    resources,
    candidate: any(t.candidate),
    wait: waits.length + Number(any(t.workspaceWait)),
    attention: !!issues.length,
    issues,
    approval: label(t.approval?.summary),
    next: label(t.next, 140),
    verdict: h.outcome,
    execution: issues.length
      ? '待核实'
      : active
        ? '在途'
        : jobs.length
          ? '待派工'
          : closed
            ? '已结束'
            : '无在途岗位',
    tickets: t.nextBatch?.length || 0,
    rounds: t.rounds || 0,
    batch: t.batches?.length || 0,
    attempts: flow.filter((e) => e.kind === 'send').length,
    fails: h.fails,
    waitingRoles: waits.map((w) => text(w.role)),
    unfinished: h.unfinished,
    events: timeline.length,
    changes: h.changes,
    roles: people,
    history: timeline.slice(-75).reverse(),
    cases: cases.slice(0, 50),
    caseCount: cases.length,
    joint: Object.fromEntries([
      ...reasons.map((k) => [label(k), '']),
      ...entries(proof?.jointEvidence).map(([k, v]) => [label(k), label(v)]),
    ]),
    evidence: proof || (!any(t.assessment) && h.outcome) ? label(t.evidence, 170) : '',
    tokens: covered ? tokens : null,
    cached: covered ? cached : null,
    covered,
    partial,
    known: links.size,
    unlinked: runs.filter((r) => !r.chat).length,
    dispatchSeconds: runs.reduce((s, r) => s + (r.delay || 0), 0),
    active,
    native: native.status ?? null,
    synced: t.rev === t.synced,
  }
}
export type Card = ReturnType<typeof project>
