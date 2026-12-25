// Native identities remain stable across UI languages and coordinator versions.
export const core = [
  [
    '研发总负责人',
    'Engineering lead',
    '受理需求、确定验收边界、派工及评审，按 rd-orchestrator 协调各需求会话。',
  ],
  ['架构师', 'Architect', '核对现有实现，设计简洁的技术方案、接口与代码实施计划。'],
  ['前端工程师', 'Frontend engineer', '实现交互与页面，牵头界面联调，完成自测和分批提交。'],
  ['后端工程师', 'Backend engineer', '实现接口和数据处理，核实项目约定，完成接口联调、自测和分批提交。'],
  ['测试工程师', 'QA engineer', '按用户操作路径设计用例并执行黑盒验收，提供可复现证据。'],
  [
    '实施运维工程师',
    'Operations engineer',
    '核对运行版本与环境，负责本机服务更新。远程构建或部署前须取得用户明确同意。',
  ],
  ['文档工程师', 'Technical writer', '核实交付范围，维护使用说明和发布记录。'],
  ['需求分析师', 'Requirements analyst', '梳理业务目标、边界、验收条件和待决问题。'],
]
export function inventory(bots) {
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
export async function propose(run, storage, { confirmed, host, missing, retry }) {
  if (confirmed !== true || !Array.isArray(missing)) throw Error('confirmation required')
  const { bots } = await run('bot', 'list')
  const source = bots.find((b) => b.id === host && !b.paused)
  const rows = inventory(bots).filter((r) => r.state === 'missing')
  if (!source || !rows.length || rows.map((r) => r.id).join() !== missing.join()) return { changed: true }
  const key = rows.map((r) => r.id)
  const last = await storage.get('setup-pending')
  if (last?.key?.some((id) => key.includes(id)) && retry !== true) return { pending: true }
  const body = [
    '这是用户通过 Podweft 发起的建队请求。仅在本机当前 Bot 聊天中，先用 orca bot list 复核同名 Bot，跳过已存在或已提议的岗位。为每个仍缺失的岗位分别执行下面的原生提议命令。不要创建项目顾问，不修改已有 Bot，不派发业务任务，不操作项目文件。回复各项提议是否成功，等待用户在卡片确认。',
    ...rows.map(
      (r) =>
        'orca bot create --offer --agent codex --name "' +
        r.name +
        '" --purpose "' +
        r.purpose +
        '" --reports "直接向派工的负责人需求会话反馈进展、交付结果和阻塞。" --json',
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

export async function installSkills({ team, bots, api, mount, confirmed }) {
  if (!confirmed || !team?.starter) throw Error('confirmation required')
  const result = { installed: 0, linked: 0, existing: 0, failed: [] }
  const ready = inventory(bots).filter((r) => r.state === 'ready')
  const seen = new Set()
  for (const role of team.roles) {
    const row = ready.find((r) => r.id === role.id && r.bot === role.bot)
    if (!row || !role.on || row.name !== role.name) continue
    const bot = bots.find((b) => b.id === row.bot)
    for (const id of new Set(role.skills)) {
      try {
        if (bot.skills.includes(id)) {
          result.existing++
          continue
        }
        if (!seen.has(id)) {
          const value = await api.read(id)
          if (value.local === null) {
            const applied = await api.apply({ id, rev: value.rev, confirmed: true, missingOnly: true })
            if (applied.conflict) throw Error('changed')
            result.installed++
          }
          seen.add(id)
        }
        await mount({ id, botId: bot.id, attach: true, confirmed: true })
        result.linked++
      } catch {
        result.failed.push(row.name + ' / ' + id)
      }
    }
  }
  return result
}
