import type { Row } from '../engine/store'
import { CliError } from '../scheduler/collections'

export class CliShapeError extends CliError {
  constructor(readonly issue: string) {
    super({
      code: 'incompatible_output',
      message: '返回结构不兼容，请核对当前 Orca 与 CLI 版本。字段 ' + issue + '。',
    })
  }
}

const text = (value: unknown) => typeof value === 'string' && !!value.trim()
const flag = (value: unknown) => value === undefined || typeof value === 'boolean'

// Check read contracts only. Mutations have their own receipt and uncertainty
// rules. Never include host-provided text, arguments or field values in errors.
export function cliIssue(args: string[], result: Row): string | undefined {
  const [command, sub, action] = args
  if (command === 'status') {
    if (typeof result?.app?.running !== 'boolean') return 'app.running'
    if (result.target && result.target.kind !== 'local') return 'target.kind'
    if (!flag(result.runtime?.reachable)) return 'runtime.reachable'
  }
  if (command === 'bot' && sub === 'list') {
    if (!Array.isArray(result?.bots)) return 'bots'
    for (const bot of result.bots) {
      if (!text(bot?.id)) return 'bots[].id'
      if (!text(bot.name)) return 'bots[].name'
      if (!flag(bot.paused)) return 'bots[].paused'
    }
  }
  if (command === 'plugin' && sub === 'list') {
    if (!Array.isArray(result?.plugins)) return 'plugins'
    for (const plugin of result.plugins) {
      if (!text(plugin?.pluginKey)) return 'plugins[].pluginKey'
      for (const key of ['commands', 'panels']) {
        const entries = plugin[key]
        if (entries != null && (!Array.isArray(entries) || entries.some((e: Row) => !text(e?.id))))
          return 'plugins[].' + key
      }
    }
  }
  if (command === 'bot' && sub === 'chats' && action !== 'open') {
    if (result?.bot != null && !text(result.bot)) return 'bot'
    if (!flag(result?.truncated)) return 'truncated'
    if (!Array.isArray(result?.chats)) return 'chats'
    for (const chat of result.chats) {
      if (!text(chat?.id)) return 'chats[].id'
      if (!flag(chat.home) || !flag(chat.closed) || !flag(chat.self)) return 'chats[].flags'
    }
  }
  if (command === 'bot' && sub === 'item' && (action === 'show' || action === 'list')) {
    const cards = action === 'list' ? result?.items : [result?.item]
    if (!Array.isArray(cards)) return 'items'
    for (const card of cards) {
      if (!Number.isSafeInteger(card?.number)) return 'item.number'
      if (!Number.isSafeInteger(card.version)) return 'item.version'
      if (!text(card.status)) return 'item.status'
      if (card.chat != null && !text(card.chat.id)) return 'item.chat.id'
      if (card.owner != null && !text(card.owner.botId)) return 'item.owner.botId'
    }
    if (action === 'list' && result.nextCursor != null && typeof result.nextCursor !== 'string')
      return 'nextCursor'
  }
  if (command === 'orchestration' && sub === 'inbox') {
    if (!Array.isArray(result?.messages)) return 'messages'
    for (const entry of result.messages) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return 'messages[]'
      for (const field of ['id', 'run_id', 'from_handle', 'to_handle'])
        if (entry[field] != null && !text(entry[field])) return 'messages[].' + field
    }
  }
}

export function runtimeVersion(status: Row) {
  const value = status?.runtime?.appVersion
  return typeof value === 'string' ? /^\d{1,6}\.\d{1,6}\.\d{1,6}(?=$|[-+])/.exec(value)?.[0] : undefined
}
