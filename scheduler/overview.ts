import { nativeOwner, legacyOwner } from '../engine/native-address'
import { CLOSED } from '../engine/queue-policy'
import { text } from '../engine/labels'
import { Connection, joinPath, type FilePath } from './runtime'
import { readTasks } from './read-tasks'
import { waits } from './assignment'
import { contextAdvice, contextLoad, thresholds } from './session-policy'
import type { Chat } from './coord-host'
import { nonempty } from './collections'
import { config } from './registry'

// A recovery index, never a recovery trigger. Do not copy prompts, raw
// receipts, account names, resource keys or full handoff documents into Home.
export function overview(home: FilePath, me?: Chat) {
  const path = joinPath(home, 'state.sqlite')
  if (!path.isFile()) return { open: [], recent: [], missing: true }
  const db = new Connection(path, { readOnly: true })
  try {
    db.run('BEGIN')

    const legacy = db.has('config') ? legacyOwner(db) : undefined
    const tasks = readTasks(db).filter((t) => !me?.entry || (nativeOwner(t) ?? legacy) === me.entry.id)
    const data = tasks.filter(
      (t) => !me || me.home || t.coordinatorChat === me.id || t.entryChat === me.id || t.parentChat === me.id,
    )
    const native = new Map<number, { status: string; chat?: string }>()
    if (db.has('native'))
      for (const row of db.all('SELECT id,data FROM native')) native.set(row.id, JSON.parse(row.data))
    const policy = thresholds(db)
    const context = me
      ? contextAdvice(me.home ? 'home' : 'coordinator', contextLoad(me.id), policy)
      : undefined
    const views = data.map((t) => {
      const mirror = native.get(t.item)
      const jobs = Object.values(t.jobs ?? {})
      const states = jobs.map((j) => j.notice?.state)
      const alerts: string[] = []
      if (t.approval || t.stage === 'decision') alerts.push('等待决定')
      if (states.some((s) => s === 'unknown' || s === 'notified')) alerts.push('投递待核实')
      if (states.includes('pending')) alerts.push('待原会话续发')
      if (jobs.some((j) => !j.ref)) alerts.push('派工绑定待核实')
      if (jobs.some((j) => j.receipt)) alerts.push('回执待核对')
      if (nonempty(t.checkStop) || nonempty(t.handoffs) || nonempty(t.recoveryLimit))
        alerts.push('交接待核实')
      if (t.stage === 'paused' || t.stage === 'blocked') alerts.push('保留暂停或阻塞，核实恢复条件')
      if (t.workspaceWait || nonempty(waits(t))) alerts.push('资源等待')
      if (
        mirror &&
        ((!CLOSED.has(t.stage) && mirror.chat && t.coordinatorChat && mirror.chat !== t.coordinatorChat) ||
          CLOSED.has(mirror.status) !== CLOSED.has(t.stage))
      )
        alerts.push('核对原生事项')
      if (t.phaseQueue?.length && t.stage === 'done' && !t.externalClosure) alerts.push('仍有未完成阶段')
      const open = !CLOSED.has(t.stage) || jobs.length > 0 || alerts.length > 0
      const pendingCleanupVersions = Object.entries(t.qaCleanup ?? {})
        .filter(([, s]) => s === 'pending')
        .map(([v]) => Number(v))
      return {
        item: t.item,
        ...(t.nativeNumber ? { nativeNumber: t.nativeNumber } : {}),
        ...(t.teamScope ? { team: t.teamScope.team } : {}),
        title: text(t.title, 64),
        project: text(t.projectId || t.project, 40),
        stage: t.stage,
        version: t.version,
        updated: t.updated,
        open,
        alerts,
        ...(pendingCleanupVersions.length ? { pendingCleanupVersions } : {}),
        ...(t.coordinatorChat ? { coordinatorChat: t.coordinatorChat } : {}),
        ...(open
          ? {
              run: t.run,
              rev: t.rev,
              roles: jobs.map((j) => j.role),
              remaining: t.phaseQueue?.length ?? 0,
              ...(t.currentPhase ? { phase: text(t.currentPhase, 48) } : {}),
              ...(t.approval?.step ? { approval: t.approval.step } : {}),
              next: alerts[0] ?? (jobs.length ? '等待原岗位回执' : '由原协调会话核对 next ' + t.item),
            }
          : {
              outcome: t.externalClosure
                ? '未验收'
                : t.reportedFailures?.length || t.phaseIssues?.length || nonempty(t.reportGaps)
                  ? '含失败或阻塞'
                  : (t.assessment?.result ?? t.stage),
            }),
      }
    })
    const limit = config(db).policy?.summaryLimit
    const recent = views
      .filter((v) => !v.open)
      .sort((a, b) => (b.updated ?? '').localeCompare(a.updated ?? ''))
    const open = views.filter((v) => v.open)
    const max = limit && Number.isSafeInteger(limit) && limit > 0 ? limit : 24
    const known = new Set(tasks.map((t) => t.intakeId))
    const pendingCleanup = views.flatMap((v) =>
      v.pendingCleanupVersions?.length ? [{ item: v.item, versions: v.pendingCleanupVersions }] : [],
    )
    const starting = db.has('config')
      ? db
          .all(
            "SELECT json_extract(data,'$.title') title,json_extract(data,'$.nativeOwner') owner, json_extract(data,'$.parentChat') parent,json_extract(data,'$.intakeId') id, json_extract(data,'$.delivery') delivery FROM config WHERE name LIKE 'intake:%' AND json_valid(data)",
          )
          .filter(
            (x) =>
              !known.has(x.id) &&
              (!me?.entry || (x.owner ?? legacy) === me.entry.id) &&
              (!me || me.home || x.parent === me.id),
          )
          .map((x) => ({
            title: text(x.title, 64),
            status: x.delivery === 'sent' ? '已投递待建卡' : '先核对投递，勿重发',
          }))
      : []
    return {
      open: open.slice(0, max),
      openCount: open.length,
      more: Math.max(0, open.length - max),
      recent: recent.slice(0, 3),
      starting: starting.slice(0, max),
      startingCount: starting.length,
      ...(pendingCleanup.length
        ? { pendingCleanup: pendingCleanup.slice(0, max), pendingCleanupCount: pendingCleanup.length }
        : {}),
      ...(context ? { context } : {}),
      instruction:
        '固定当前 Home。按原事项和协调会话续办，投递状态不明先核对，勿重发。审批、手动暂停与阶段授权保持原样。超出摘要范围时按原卡核对 routes。',
    }
  } finally {
    db.finish(false)
  }
}
