import type { Bot, Storage, Mount, Template } from './types'
import type { Cli, Row } from '../engine/store'
import type { library } from '../library'
import { roleProfiles } from './profiles'
export const core = roleProfiles('zh').map((p) => [p.name, p.en, p.purpose])
export function inventory(bots: Bot[]) {
  return core.map(([name, en, purpose], i) => {
    const matches = bots.filter((b) => b.name === name)
    const bot = matches.length === 1 ? matches[0] : null
    return {
      id: 'r' + i,
      name,
      en,
      purpose,
      bot: bot?.id || '',
      state: !matches.length ? 'missing' : !bot ? 'ambiguous' : bot.paused ? 'paused' : 'ready',
    }
  })
}
export async function propose(
  run: Cli,
  storage: Storage,
  { confirmed, host, missing, retry, language }: Row,
) {
  if (confirmed !== true || !Array.isArray(missing)) throw Error('confirmation required')
  const { bots } = await run('bot', 'list')
  const source = bots.find((b: Bot) => b.id === host && !b.paused)
  const rows = inventory(bots).filter((r) => r.state === 'missing')
  if (!source || !rows.length || rows.map((r) => r.id).join() !== missing.join()) return { changed: true }
  const key = rows.map((r) => r.id)
  const last = await storage.get('setup-pending')
  if (last?.key?.some((id: string) => key.includes(id)) && retry !== true) return { pending: true }
  const profiles = roleProfiles(language)
  const body = [
    '这是用户通过 Podweft 发起的建队请求。仅在本机当前 Bot 聊天中，先用 orca bot list 复核同名 Bot，跳过已存在或已提议的岗位。为每个仍缺失的岗位分别执行下面的原生提议命令。不要创建项目顾问，不修改已有 Bot，不派发业务任务，不操作项目文件。回复各项提议是否成功，等待用户在卡片确认。',
    ...rows.map(
      (r) =>
        'orca bot create --offer --agent codex --name "' +
        r.name +
        '" --purpose "' +
        profiles.find((p) => p.id === r.id)!.purpose +
        '" --does "' +
        profiles.find((p) => p.id === r.id)!.summary +
        '" --reports "' +
        profiles.find((p) => p.id === r.id)!.delivery +
        '" --json',
    ),
  ].join('\n')
  await storage.set('setup-pending', { key })
  try {
    await run(
      'orchestration',
      'send',
      '--to',
      'bot:' + source.id,
      '--chat',
      'new',
      '--type',
      'handoff',
      '--subject',
      'Podweft · 研发团队初始化',
      '--body',
      body,
    )
    return { sent: rows.length }
  } catch {
    return { uncertain: true, body }
  }
}

export async function installSkills({
  team,
  bots,
  api,
  mount,
  confirmed,
}: {
  team: Template
  bots: Bot[]
  api: ReturnType<typeof library>
  mount: (m: Mount) => Promise<unknown>
  confirmed: boolean
}) {
  if (!confirmed || !team?.starter) throw Error('confirmation required')
  const result = { installed: 0, linked: 0, existing: 0, failed: [] as string[] }
  const ready = inventory(bots).filter((r) => r.state === 'ready')
  const seen = new Set()
  for (const role of team.roles) {
    const row = ready.find((r) => r.id === role.id && r.bot === role.bot)
    if (!row || !role.on || row.name !== role.name) continue
    const bot = bots.find((b) => b.id === row.bot)
    for (const id of new Set(role.skills)) {
      try {
        if (bot!.skills?.includes(id)) {
          result.existing++
          continue
        }
        if (!seen.has(id)) {
          const value = await api.read(id)
          if (value.local === null) {
            const applied = await api.apply({ id, rev: value.rev, confirmed: true, missingOnly: true })
            if ('conflict' in applied) throw Error('changed')
            result.installed++
          }
          seen.add(id)
        }
        await mount({ id, botId: bot!.id, attach: true, confirmed: true })
        result.linked++
      } catch {
        result.failed.push(row.name + ' / ' + id)
      }
    }
  }
  return result
}
