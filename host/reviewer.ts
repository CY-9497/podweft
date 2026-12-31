import { hasReference } from './cli-contract'
import { LEAD } from '../engine/labels'
import { roleKey, matchesBinding } from '../engine/role-binding'
import type { Bot } from './types'
import type { Cli } from '../engine/store'
import { reviewerTemplate } from '../src/ui/reviewer-template'
type Config = {
  version: number
  settings: {
    teams: string[]
    templates: { roles: { id: string; name: string; roleKey?: string; bot?: string; on: boolean }[] }[]
  }
}
const key = 'podweft:reviewer-offer'
export async function requestReviewer(
  run: Cli,
  storage: { get: (k: string) => unknown; set: (k: string, value: unknown) => unknown },
  config: Config | undefined,
  input: { name: string; team: number; version: number; confirmed: boolean; language?: 'en' | 'zh' },
) {
  if (
    !config ||
    input?.confirmed !== true ||
    input.version !== config.version ||
    config.settings.teams[input.team] !== input.name
  )
    return 'changed'
  const roles = config.settings.templates[input.team]?.roles ?? []
  const reviewer = reviewerTemplate(input.language === 'en' ? 'en' : 'zh')
  const candidate = roles.find((r) => roleKey(r) === reviewer.name && r.on)
  const lead = roles.find((r) => roleKey(r) === LEAD && r.on)
  if (!candidate || candidate.bot || !lead?.bot) return 'changed'
  const bots: Bot[] = (await run('bot', 'list')).bots
  if (bots.some((b) => b.name === reviewer.name)) return 'exists'
  if (!matchesBinding(bots, bots.find((b) => b.id === lead.bot)?.name ?? '', lead.bot)) return 'changed'
  if (await storage.get(key)) return 'pending'
  const body = [
    '用户通过 Podweft 请求增加独立代码审查岗。只提交这个原生提议，已有同名 Bot 或提议时跳过，不更改项目、其他 Bot 或团队。',
    'orca bot create --offer --agent codex --name "代码审查工程师" --purpose "Review the assigned code change" --does "' +
      reviewer.duty +
      '" --reports "' +
      reviewer.delivery +
      '" --json',
  ].join('\n')
  await storage.set(key, true)
  try {
    const result = await run(
      'orchestration',
      'send',
      '--to',
      'bot:' + lead.bot,
      '--chat',
      'new',
      '--type',
      'handoff',
      '--subject',
      'Podweft · 代码审查岗位申请',
      '--body',
      body,
    )
    return hasReference(result?.messageId) ? 'sent' : 'pending'
  } catch {
    return 'pending'
  }
}
