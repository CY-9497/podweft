import { join } from 'node:path'
import { orcaProfile } from '../host/cli'
import { withDb } from '../engine/store'
import type { TransitionTask } from './transition-types'
import { safeText } from './collections'
import { waits } from './assignment'

export function contextLoad(chat: string) {
  try {
    return withDb(join(orcaProfile(), 'agent-session-domain.db'), (db) => {
      const row = db.one(
        "SELECT json_extract(payload_json,'$.body.contextUsage.used') AS usage FROM journal_items WHERE session_id=? AND kind='turn' AND json_valid(payload_json) ORDER BY ordinal DESC LIMIT 1",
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
  if (scope && (previous ? previous.key !== scope : !!t.currentPhase || !!t.sessionScope))
    return { chat: 'new', replacementReason: '项目、基线或独立阶段变化，保留原会话记录' }
  if (load !== undefined && load >= 0.85 && (previous ? previous.version !== t.version : !!t.currentPhase))
    return { chat: 'new', replacementReason: '上轮上下文已达 85%，在版本边界交接' }
  return {
    chat,
    ...(load !== undefined && load >= 0.7
      ? { contextAdvice: '上下文已超过 70%，下个独立阶段优先换会话' }
      : {}),
  }
}
export function scopeValue(value: unknown) {
  return safeText(value, 160)
}
