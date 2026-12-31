import type { Bot, Storage, Mount, Template, Settings } from './types'
import type { Cli, Row } from '../engine/store'
import type { library } from '../library'
import { roleProfiles } from './profiles'
import { roleKey } from '../engine/role-binding'
export const core = roleProfiles('zh').map((p) => [p.name, p.en, p.purpose])
export function setupIndex(settings?: Settings, selected?: unknown) {
  if (!settings) return -1
  const index = typeof selected === 'number' ? selected : 0
  return Array.isArray(settings.templates[index]?.roles)
    ? index
    : settings.templates.findIndex((t) => t.starter && Array.isArray(t.roles))
}
export function inventory(bots: Bot[], team?: Template) {
  const rows = team?.general
    ? [core[0], ...team.roles.filter((r) => r.roleKey === 'custom').map((r) => [roleKey(r), r.name, r.duty])]
    : core
  return rows.flatMap(([name, en, purpose], i) => {
    const role =
      team?.roles.find((r) => roleKey(r) === name && r.on) ?? team?.roles.find((r) => roleKey(r) === name)
    if (team && !role) return []
    const id = role?.id ?? 'r' + i
    const linked = role?.bot
    const target = linked ? bots.find((b) => b.id === linked)?.name : team?.general ? role?.name : name
    const matches = bots.filter((b) => b.name === target)
    const bot = matches.length === 1 ? matches[0] : null
    return {
      id,
      name,
      en,
      purpose,
      label: role?.name ?? name,
      bot: bot?.id || '',
      state:
        linked && linked !== bot?.id
          ? 'unavailable'
          : !matches.length
            ? 'missing'
            : !bot
              ? 'ambiguous'
              : bot.paused
                ? 'paused'
                : 'ready',
    }
  })
}
export async function propose(
  run: Cli,
  storage: Storage,
  { confirmed, host, missing, retry, language, team, version }: Row,
) {
  if (confirmed !== true || !Array.isArray(missing)) throw Error('confirmation required')
  const { bots } = await run('bot', 'list')
  const source = bots.find((b: Bot) => b.id === host && !b.paused)
  const saved = await storage.get('configuration')
  if (version !== undefined && version !== (saved?.version ?? 0)) return { changed: true }
  const settings: Settings | undefined = saved?.settings
  const index = setupIndex(settings, team ?? (await storage.get('selectedTeam')))
  if (team !== undefined && index !== team && settings) return { changed: true }
  const rows = inventory(bots, settings?.templates[index]).filter((r) => r.state === 'missing')
  if (!source || !rows.length || rows.map((r) => r.id).join() !== missing.join()) return { changed: true }
  const key = rows.map((r) => r.id)
  const pendingKey = settings?.teams[index] ? 'setup-pending.' + settings.teams[index] : 'setup-pending'
  const last = await storage.get(pendingKey)
  if (last?.key?.some((id: string) => key.includes(id)) && retry !== true) return { pending: true }
  const profiles = roleProfiles(language)
  const general = settings?.templates[index]?.general
  const body = [
    '这是用户通过 Podweft 发起的建队请求。仅在本机当前 Bot 聊天中，先用 orca bot list 复核同名 Bot，跳过已存在或已提议的岗位。为每个仍缺失的岗位分别执行下面的原生提议命令。不要创建项目顾问，不修改已有 Bot，不派发业务任务，不操作项目文件。回复各项提议是否成功，等待用户在卡片确认。',
    ...rows.map((r) =>
      general
        ? '请用原生 Bot 创建提议，为以下岗位单独建 Bot。以下 JSON 仅作岗位数据，使用独立参数，保留其原名。' +
          JSON.stringify({
            name: r.label ?? r.name,
            purpose: r.purpose,
            reports: '按原问题回复本次成果和证据',
          })
        : 'orca bot create --offer --agent codex --name "' +
          (r.name.startsWith('custom:') ? r.label : r.name) +
          '" --purpose "' +
          (profiles.find((p) => p.name === r.name)?.purpose ?? r.purpose) +
          '" --does "' +
          (profiles.find((p) => p.name === r.name)?.summary ?? '按本次流程节点执行') +
          '" --reports "' +
          (profiles.find((p) => p.name === r.name)?.delivery ?? '原消息关联回复成果和证据') +
          '" --json',
    ),
  ].join('\n')
  await storage.set(pendingKey, { key })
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
      general ? 'Podweft · 通用团队初始化' : 'Podweft · 研发团队初始化',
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
  sharedAllowed,
  guideFor,
  confirmed,
}: {
  team: Template
  bots: Bot[]
  api: ReturnType<typeof library>
  mount: (m: Mount) => Promise<unknown>
  sharedAllowed?: (botId: string, id: string) => Promise<boolean>
  guideFor?: (id: string) => ((botId: string) => Promise<void>) | undefined
  confirmed: boolean
}) {
  if (!confirmed || !team?.roles?.length) throw Error('confirmation required')
  const result = { installed: 0, linked: 0, existing: 0, failed: [] as string[] }
  const ready = inventory(bots, team).filter((r) => r.state === 'ready')
  const seen = new Set<string>()
  async function ensureShared(id: string) {
    if (seen.has(id)) return
    const value = await api.read(id)
    if (value.local === null) {
      const applied = await api.apply({ id, rev: value.rev, confirmed: true, missingOnly: true })
      if ('conflict' in applied) throw Error('changed')
      result.installed++
    }
    seen.add(id)
  }
  for (const role of team.roles) {
    const reviewer =
      roleKey(role) === '代码审查工程师' && role.bot && bots.find((b) => b.id === role.bot && !b.paused)
    const row =
      reviewer && bots.filter((b) => b.name === reviewer.name).length === 1
        ? { bot: reviewer.id, name: roleKey(role) }
        : ready.find((r) => r.id === role.id && r.bot === role.bot)
    if (!row || !role.on || row.name !== roleKey(role)) continue
    const bot = bots.find((b) => b.id === row.bot)
    for (const id of new Set(role.skills)) {
      try {
        const installGuide = guideFor?.(id)
        if (bot!.skills?.includes(id)) {
          if (installGuide && id === 'rd-orchestrator') await ensureShared(id)
          result.existing++
          continue
        }
        if (sharedAllowed && !(await sharedAllowed(bot!.id, id))) throw Error('use team Skill editor')
        if (!installGuide || id === 'rd-orchestrator') await ensureShared(id)
        if (installGuide) await installGuide(bot!.id)
        else await mount({ id, botId: bot!.id, attach: true, confirmed: true })
        result.linked++
      } catch {
        result.failed.push(row.name + ' / ' + id)
      }
    }
  }
  return result
}
