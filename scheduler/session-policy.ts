import { join } from 'node:path'
import { orcaProfile } from '../host/cli'
import { withDb } from '../engine/store'
import type { TransitionTask } from './transition-types'
import { safeText } from './collections'
import { waits } from './assignment'
import { QA } from './roles'
import { config } from './registry'
import type { Connection } from './runtime'

const defaults = [70, 85, 92] as const
export function thresholds(db?: Connection) {
  try {
    const values = db && config(db).policy?.contextThresholds
    if (
      Array.isArray(values) &&
      values.length === 3 &&
      values.every((n, i) => Number.isInteger(n) && n > 0 && n <= 100 && (!i || n > values[i - 1]))
    )
      return values
  } catch {
    /* Advice is optional when no registry exists. */
  }
  return defaults
}
export function contextAdvice(
  kind: 'home' | 'coordinator',
  ratio?: number,
  limits: readonly number[] = defaults,
) {
  if (ratio === undefined || !Number.isFinite(ratio) || ratio < 0) return
  const percent = Math.floor(ratio * 100 + 1e-8)
  if (percent < limits[0]) return
  const level = percent >= limits[2] ? 'critical' : percent >= limits[1] ? 'high' : 'watch'
  const advice =
    kind === 'home'
      ? '固定当前 Home。只收结论、待决定项与事项入口。压缩后按需读 coord.cjs overview，勿新建或关闭 Home。'
      : '保留原事项、Run 和回执路由。阶段边界用 next 核对版本、在途和待验项，先留简短交接再继续，不自动分叉。'
  return { percent, level, rotate: false, advice }
}

// Require a unique repository AND an exact baseline. A title, directory
// name or a short SHA alone cannot establish continuity across stages.
export function inferScope(x: { repository?: unknown; baseline?: unknown; note?: unknown }) {
  const note = typeof x.note === 'string' ? x.note : ''
  const hashes = new Set(
    typeof x.baseline === 'string' ? [x.baseline] : (note.match(/\b(?:[a-f0-9]{64}|[a-f0-9]{40})\b/gi) ?? []),
  )
  if (hashes.size !== 1) return
  const sha = [...hashes][0]
  if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i.test(sha)) return
  const hints =
    typeof x.repository === 'string'
      ? [x.repository]
      : [
          ...(note.match(/https?:\/\/[\w.-]+(?::\d+)?\/[\w.-]+(?:\/[\w.-]+)+/gi) ?? []),
          ...Array.from(
            note.matchAll(/(?:^|[\s"'(])([\w.-]+\/[\w.-]+)@(?:[a-f0-9]{64}|[a-f0-9]{40})\b/gi),
            (m) => m[1],
          ),
        ]
  const repos = new Set(
    hints.map((h) => {
      const github = /^https?:\/\/github\.com\/([\w.-]+\/[\w.-]+)(?:\/|$)/i.exec(h)
      return (github?.[1] ?? h.replace(/^https?:\/\//i, '')).replace(/\/$/, '').replace(/\.git$/i, '')
    }),
  )
  if (repos.size !== 1) return
  const repo = [...repos][0]
  if (!/^[\w.-]+(?::\d+)?(?:\/[\w.-]+)+$/.test(repo) || repo.length > 95) return
  return repo + '@' + sha.toLowerCase()
}

export function contextLoad(chat: string) {
  try {
    return withDb(join(orcaProfile(), 'agent-session-domain.db'), (db) => {
      const row = db.one(
        "SELECT json_extract(payload_json,'$.body.contextUsage.used') AS usage FROM journal_items WHERE session_id=? AND kind='turn' AND json_valid(payload_json) AND json_type(payload_json,'$.body.contextUsage.used')='object' ORDER BY ordinal DESC LIMIT 1",
        chat,
      )
      const usage = JSON.parse(row?.usage ?? 'null')
      if (usage?.windowTokens > 0 && Number.isFinite(usage.usedTokens))
        return usage.usedTokens / usage.windowTokens
      if (Number.isFinite(usage?.percentage)) return usage.percentage / 100
    })
  } catch {
    /* Older hosts may have no context telemetry. */
  }
}

export function scopeKey(t: TransitionTask) {
  return (
    t.sessionScope || (t.currentPhase ? 'phase:' + t.version : t.projectId ? 'project:' + t.projectId : '')
  )
}
export function chatChoice(
  t: TransitionTask,
  role: string,
  load?: number,
  limits: readonly number[] = defaults,
): { chat: string; contextAdvice?: string; replacementReason?: string } {
  const chat = t.chats?.[role]
  const previous = t.chatScopes?.[role]
  const scope = scopeKey(t)
  if (!chat) return { chat: 'new' }
  if (
    t.handoffs?.[role] ||
    Object.values(waits(t)).some((w) => w.role === role) ||
    ['fix', 'diagnose'].includes(t.stage)
  )
    return { chat }
  if (role === QA && t.blind && previous?.version !== t.version)
    return { chat: 'new', replacementReason: '独立盲测，隔离上轮测试信息' }
  if (
    (scope && (previous ? previous.key !== scope : !!t.currentPhase || !!t.sessionScope)) ||
    (!scope && previous?.key && previous.version !== t.version)
  )
    return { chat: 'new', replacementReason: '项目、基线或独立阶段变化，保留原会话记录' }
  if (
    load !== undefined &&
    load >= limits[1] / 100 &&
    (previous ? previous.version !== t.version : !!t.currentPhase)
  )
    return { chat: 'new', replacementReason: '上轮上下文已达 ' + limits[1] + '%，在版本边界交接' }
  return {
    chat,
    ...(load !== undefined && load >= limits[0] / 100
      ? { contextAdvice: '上下文已达 ' + limits[0] + '%，下个独立阶段优先换会话' }
      : {}),
  }
}
export function scopeValue(value: unknown) {
  return safeText(value, 160)
}
