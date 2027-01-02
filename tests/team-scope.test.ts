import { fresh } from '../scheduler/task-card'
import { guard } from '../scheduler/approval'
import { requestReviewer } from '../host/reviewer'
import { vi } from 'vitest'
import { applyFailurePolicy } from '../scheduler/workflow-failure'
import { it, expect } from 'vitest'
import { sandbox } from './fixture'
import { publishTeam, teamSettings } from '../engine/team-scope'
import { workflowSettings, recordStep, workflowNext, revisionTasks } from '../engine/workflow'
import { teamAuthority } from '../engine/authority-store'
import { preset } from '../engine/authority'
import { mutate } from '../scheduler/mutation'
import { Connection } from '../scheduler/runtime'
import { withDb } from '../engine/store'
import { readCards } from '../engine/ledger'
import { botName } from '../engine/role-binding'
const lead = '研发总负责人',
  qa = '测试工程师'
const bots = [
  { id: 'm', name: lead },
  { id: 'a', name: '验收甲' },
  { id: 'b', name: '验收乙' },
]
const config = {
  version: 1,
  settings: {
    teams: ['甲', '乙'],
    templates: ['a', 'b'].map((id, i) => ({
      roles: [
        { id: 'r0', name: lead, bot: 'm', on: true, authority: preset(i === 0 ? 1 : 0) },
        { id: 'q', bot: id, on: true, name: '验收员', roleKey: qa },
      ],
      defs: [
        {
          name: '流程' + i,
          steps: [[{ label: '验收', kind: 2 as const, owner: 'q', work: 'test', fail: 2 as const }]],
        },
      ],
    })),
  },
}
const activation = (team: number) => ({ team, version: 1, revision: 0, confirmed: true as const })
it('freezes explicit teams, mapped identities and independent workflow/authority snapshots; default is stable', () => {
  const p = sandbox()
  for (const team of [0, 1]) {
    const input = activation(team)
    expect(publishTeam(p.db, config, input, bots).revision).toBe(1)
    expect(teamAuthority(p.db, config, input).error).toBeUndefined()
    expect(
      workflowSettings(p.db, config, { ...input, enabled: true, flow: 0, revision: '0' }).error,
    ).toBeUndefined()
  }
  const create = (item: number, team?: string) => {
    const db = new Connection(p.db)
    try {
      mutate(db, {
        op: 'new',
        event: 'new' + item,
        title: 'demo',
        project: 'sample',
        criteria: ['test'],
        item,
        ...(team ? { team } : {}),
      })
    } finally {
      db.finish(false)
    }
    return withDb(p.db, (db) => db.tickets().find((t) => t.item === item)!)
  }
  const a = create(1),
    b = create(2, '乙')
  expect(botName(a, qa)).toBe('验收甲')
  expect(botName(b, qa)).toBe('验收乙')
  expect(a.workflow.name).toBe('流程0')
  expect(b.workflow.name).toBe('流程1')
  expect(a.authority.roles[lead].level).toBe(1)
  expect(b.authority.roles[lead].level).toBe(0)
  expect(() => create(3, 'missing')).toThrow()
  expect((readCards(p, 'list') as { cards: { team?: string }[] }).cards.map((c) => c.team).sort()).toEqual([
    '乙',
    '甲',
  ])
  expect(publishTeam(p.db, config, activation(0), bots).error).toBeTruthy()
  expect(teamSettings(p.db, '乙').scope?.bots[qa].id).toBe('b')
  recordStep(a.workflow, { op: 'release', completed: true, results: { a: { status: 'FAIL' } } }, qa)
  expect(workflowNext(a.workflow)?.failure?.action).toBe('hold')
  recordStep(a.workflow, { op: 'release', completed: true, results: { a: { status: 'PASS' } } }, qa)
  expect(workflowNext(a.workflow)?.failure).toBeUndefined()
  expect(workflowNext(a.workflow)?.tasks).toEqual([])
})
it('rejects duplicate names, paused bots and rebinding the lead as reviewer', () => {
  const p = sandbox()
  for (const list of [
    [...bots, { name: '验收甲', id: 'other' }],
    bots.map((b) => ({ ...b, paused: b.id === 'a' })),
  ]) {
    expect(publishTeam(p.db, config, activation(0), list).error).toBeTruthy()
  }
  const clone = structuredClone(config)
  clone.settings.templates[0].roles[1].bot = 'm'
  clone.settings.templates[0].roles[1].roleKey = '代码审查工程师'
  expect(publishTeam(p.db, clone, activation(0), bots).error).toBeTruthy()
})
it('keeps unpublished policies from different teams out of the default intake', () => {
  const p = sandbox()
  teamAuthority(p.db, config, activation(0))
  workflowSettings(p.db, config, { ...activation(1), enabled: true, flow: 0, revision: '0' })
  const db = new Connection(p.db)
  try {
    mutate(db, { op: 'new', event: 'x', title: 'demo', project: 'sample', criteria: ['test'], item: 6 })
  } finally {
    db.finish(false)
  }
  const t = withDb(p.db, (db) => db.tickets()[0])
  expect([t.authority?.team, t.workflow?.team].filter(Boolean).length).toBeLessThan(2)
})

it.each(['return', 'decide', 'hold'] as const)(
  'applies %s only after a confirmed outcome and retains prior work',
  (action) => {
    const t = {
      stage: 'fix' as const,
      owner: '前端工程师',
      next: '原路径',
      jobs: {},
      workflow: { failure: { action, role: qa, label: '验收', index: 1 }, completed: [0] },
    }
    applyFailurePolicy(t, { op: 'release' })
    expect(t.stage).toBe('fix')
    applyFailurePolicy(t, { op: 'verdict', result: 'FAIL' })
    expect(t.stage).toBe(action === 'hold' ? 'paused' : 'fix')
    expect(t.workflow.completed).toEqual([0])
    expect(t.owner).toBe('前端工程师')
    if (action === 'hold') expect(t).toMatchObject({ previous: 'fix' })
  },
)
it('requests an optional reviewer at most once and never displaces existing bot bindings', async () => {
  const p = sandbox()
  publishTeam(p.db, config, activation(0), bots)
  const storage = new Map<string, unknown>()
  const run = vi.fn(async (...args: string[]) => (args[0] === 'bot' ? { bots } : { messageId: 'msg_demo' }))
  const input = { name: '甲', confirmed: true, version: 1, team: 0 }
  const roles = config.settings.templates[0].roles
  const team = {
    ...config,
    settings: {
      teams: ['甲'],
      templates: [{ roles: [...roles, { name: '代码审查工程师', id: 'reviewer', on: true, bot: '' }] }],
    },
  }
  expect(await requestReviewer(run, storage, team, input)).toBe('sent')
  expect(await requestReviewer(run, storage, team, input)).toBe('pending')
  expect(run.mock.calls.filter((args) => args[0] === 'orchestration')).toHaveLength(1)
  expect(run.mock.calls[1].at(-1)).toContain('orca bot create --offer')
})
it('human confirmation prevents code-writing assignments while a proposal is waiting', () => {
  const t = fresh({ item: 1, project: 'Demo', title: '变更', criteria: ['a'] }, '2026-12-01T00:00:00Z')
  t.stage = 'build'
  t.workflow = {
    team: 'A',
    revision: 'v',
    name: 'flow',
    current: 0,
    completed: [],
    stages: [[{ kind: 1, role: '用户', label: '确认', roleId: 'user', work: '', fail: 0 }]],
  }
  expect(() => guard(t, { op: 'reserve', role: '后端工程师', resources: [' FILE:dir'] })).toThrow(/流程确认/)
  t.slotWait = { old: { role: '后端工程师', resources: ['file:dir'] } }
  expect(() => guard(t, { op: 'reserve', job: 'old', role: '后端工程师' })).toThrow(/流程确认/)
  expect(() => guard(t, { op: 'reconcile-branch' })).toThrow(/流程确认/)
})

it('supports independent entry bots, renamed leads and shared specialists but never assigns an entry to an execution role', () => {
  const p = sandbox()
  const a = { name: 'Engineering lead', id: 'a1' },
    b = { name: '移动负责人', id: 'b1' },
    dev = { id: 'shared', name: 'Full stack' }
  const published = [a, b, dev]
  const settings = {
    version: 1,
    settings: {
      teams: ['Backend', 'Mobile'],
      templates: [a, b].map((owner) => ({
        roles: [
          { id: 'r0', name: '交付经理', roleKey: lead, bot: owner.id, on: true },
          { id: 'build', name: 'Dev', roleKey: '后端工程师', bot: dev.id, on: true },
        ],
      })),
    },
  }
  const first = publishTeam(p.db, settings, activation(0), published)
  expect(first.error).toBeUndefined()
  expect(botName({ teamScope: first.scope }, lead)).toBe(a.name)
  expect(publishTeam(p.db, settings, activation(1), published).error).toBeUndefined()
  settings.settings.templates[1].roles[1].bot = a.id
  expect(publishTeam(p.db, settings, { ...activation(1), revision: 1 }, published).error).toBeTruthy()
  settings.settings.templates[1].roles[1].bot = dev.id
  settings.settings.templates[1].roles[0].bot = a.id
  expect(publishTeam(p.db, settings, { ...activation(1), revision: 1 }, published).error).toBeUndefined()
})
it('requires explicit sharing for ordinary jobs and refuses self-acceptance and shared review', () => {
  const p = sandbox(),
    team = {
      ...config,
      settings: {
        teams: ['A'],
        templates: [
          {
            roles: [
              { id: 'r0', name: lead, on: true, bot: 'm' },
              { id: 'r2', name: '前端工程师', on: true, bot: 'a' },
              { id: 'r3', name: '后端工程师', on: true, bot: 'a', allowShared: false },
            ],
          },
        ],
      },
    }
  const save = () => publishTeam(p.db, team, activation(0), bots)
  expect(save().error).toBeTruthy()
  const r = team.settings.templates[0].roles[2]
  r.allowShared = true
  for (const name of ['代码审查工程师', qa, lead]) {
    r.name = name
    expect(save().error).toBeTruthy()
  }
  r.name = '后端工程师'
  expect(save().error).toBeUndefined()
})

it('blocks execution bindings for reserved but unpublished entry bots, including disabled assignments', () => {
  const p = sandbox(),
    input = structuredClone(config)
  input.settings.templates[1].roles[0].bot = 'a'
  input.settings.templates[0].roles[1].on = false
  expect(publishTeam(p.db, input, activation(0), bots).error).toBe('entry')
  expect(teamSettings(p.db, '甲').revision).toBe(0)
})

it('alternates entry and execution Bots on publish and preserves the previous revision on every refused swap', () => {
  const p = sandbox()
  const leadRole = { id: 'r0', name: '交付经理', on: true, bot: 'm' }
  const developer = {
    id: 'r2',
    name: '应用开发',
    roleKey: '前端工程师',
    on: true,
    bot: 'a',
    allowShared: true,
  }
  const cfg = { version: 1, settings: { teams: ['轮换'], templates: [{ roles: [leadRole, developer] }] } }
  let revision = 0
  const publish = () => publishTeam(p.db, cfg, { ...activation(0), revision }, bots)
  for (let turn = 0; turn < 12; turn++) {
    const current = publish()
    expect(current.error).toBeUndefined()
    expect(current.revision).toBe(++revision)
    expect(current.scope?.bots[lead].id).toBe(leadRole.bot)
    expect(current.scope?.bots['前端工程师'].id).toBe(developer.bot)
    const previous = leadRole.bot
    leadRole.bot = developer.bot
    expect(publish().error).toBe('entry')
    expect(teamSettings(p.db, '轮换')).toEqual(current)
    developer.bot = previous
  }
  withDb(
    p.db,
    (db) => {
      db.run(
        'INSERT INTO tickets VALUES(?,?)',
        1,
        JSON.stringify({ item: 1, stage: 'build', teamScope: teamSettings(p.db, '轮换').scope }),
      )
    },
    'write',
  )
  expect(publish().error).toBe('entry')
  expect(teamSettings(p.db, '轮换').revision).toBe(revision)
})
it('uses a default only for teams reachable from the calling entry', async () => {
  const { resolveEntry } = await import('../engine/team-scope')
  const p = sandbox()
  const owners = [
    { id: 'm', name: '甲组入口' },
    { id: 'a', name: '共用入口' },
  ]
  const cfg = {
    version: 1,
    settings: {
      teams: ['甲', '乙', '丙'],
      templates: ['m', 'a', 'a'].map((bot) => ({ roles: [{ id: 'r0', bot, name: '组长', on: true }] })),
    },
  }
  for (const i of [0, 1, 2]) expect(publishTeam(p.db, cfg, activation(i), owners).error).toBeUndefined()
  withDb(p.db, (db) => {
    expect(resolveEntry(db, 'm')?.team).toBe('甲')
    expect(() => resolveEntry(db, 'a')).toThrow(/明确团队/)
    expect(resolveEntry(db, 'a', '乙')?.team).toBe('乙')
    expect(() => resolveEntry(db, 'm', '丙')).toThrow(/入口/)
  })
  expect(
    publishTeam(p.db, cfg, { ...activation(2), revision: 1, makeDefault: true }, owners).defaultTeam,
  ).toBe('丙')
  withDb(p.db, (db) => {
    expect(resolveEntry(db, 'm')?.team).toBe('甲')
    expect(resolveEntry(db, 'a')?.team).toBe('丙')
  })
})

it('keeps two identical tag and role names scoped and freezes the workflow and Bot at intake', () => {
  const p = sandbox()
  const names = ['运营', '编辑部']
  const cfg = {
    version: 1,
    settings: {
      teams: names,
      templates: names.map((team, i) => ({
        teamId: (i + 1).toString().repeat(32),
        general: true,
        tags: ['文章'],
        roles: [
          { id: 'r0', name: '入口', bot: 'm', on: true },
          {
            id: 'writer',
            name: '编辑',
            roleKey: 'custom',
            bot: i ? 'b' : 'a',
            skills: ['weekly-editor'],
            on: true,
          },
        ],
        defs: [
          {
            name: team + '周报',
            tags: ['周报'],
            steps: [
              [
                {
                  label: '写作',
                  owner: 'writer',
                  skill: 'weekly-editor',
                  work: team,
                  kind: 0 as const,
                  fail: 0 as const,
                },
              ],
            ],
          },
        ],
      })),
    },
  }
  const publish = (team: number, revision: string) =>
    workflowSettings(p.db, cfg, { ...activation(team), enabled: true, tag: '周报', flow: 0, revision })
  for (const i of [0, 1]) {
    expect(publishTeam(p.db, cfg, activation(i), bots).revision).toBe(1)
    expect(publish(i, '0').error).toBeUndefined()
  }
  const create = (team: string, item: number) => {
    const db = new Connection(p.db)
    try {
      mutate(db, {
        op: 'new',
        team,
        workflowTag: '周报',
        event: 'issue' + item,
        title: '周报',
        project: '内容',
        criteria: ['稿件'],
        item,
      })
    } finally {
      db.finish(false)
    }
  }
  create('运营', 1)
  create('编辑部', 2)
  cfg.settings.templates[0].defs[0].name = '运营新版'
  expect(publish(0, '1').error).toBeUndefined()
  create('运营', 3)
  expect(
    withDb(p.db, (db) =>
      db
        .tickets()
        .sort((a, b) => a.item - b.item)
        .map((t) => [t.workflow.name, botName(t, 'custom:编辑')]),
    ),
  ).toEqual([
    ['运营周报', '验收甲'],
    ['编辑部周报', '验收乙'],
    ['运营新版', '验收甲'],
  ])
})

it.each([
  ['内容运营', '撰稿人', '编辑', '草稿', '审稿', 'context-manager'],
  ['数据分析', '数据专员', '分析员', '核对数据来源', '分析结论', 'resource-manager'],
  ['行政办公', '行政专员', '行政主管', '收集材料', '汇总周报', 'progress-report'],
])(
  'routes %s through its published general roles and pauses for approval alongside engineering',
  (team, first, second, collect, deliver, skill) => {
    const p = sandbox()
    const workers = [
      { id: 'lead', name: '业务入口' },
      { id: 'first', name: first },
      { id: 'second', name: second },
    ]
    const task = (label: string, owner: string, skill: string) => ({
      label,
      owner,
      skill,
      kind: 0 as const,
      work: label,
      fail: 0 as const,
    })
    const cfg = {
      version: 1,
      settings: {
        teams: ['研发', team],
        templates: [
          config.settings.templates[0],
          {
            general: true,
            teamId: 'f'.repeat(32),
            roles: workers.map((b, i) => ({
              id: i ? b.id : 'r0',
              name: b.name,
              on: true,
              bot: b.id,
              ...(i ? { roleKey: 'custom' } : {}),
              skills: [i === 0 ? 'rd-orchestrator' : i === 1 ? skill : 'context-manager'],
            })),
            defs: [
              {
                name: team,
                tags: [team],
                steps: [
                  [task(collect, 'first', skill)],
                  [task(deliver, 'second', 'context-manager')],
                  [
                    {
                      label: '确认成果',
                      owner: 'user',
                      kind: 1 as const,
                      work: '核对材料',
                      fail: 0 as const,
                    },
                  ],
                ],
              },
            ],
          },
        ],
      },
    }
    for (const i of [0, 1]) {
      expect(publishTeam(p.db, cfg, activation(i), [...bots, ...workers]).revision).toBe(1)
      expect(
        workflowSettings(p.db, cfg, {
          ...activation(i),
          enabled: true,
          flow: 0,
          revision: '0',
          ...(i ? { tag: team } : {}),
        }).error,
      ).toBeUndefined()
    }
    const db = new Connection(p.db)
    try {
      for (const [i, name] of cfg.settings.teams.entries())
        mutate(db, {
          op: 'new',
          event: 'new-' + i,
          team: name,
          item: i + 1,
          title: name,
          project: name,
          criteria: ['交付'],
          ...(i ? { workflowTag: team } : {}),
        })
    } finally {
      db.finish(false)
    }
    const [engineering, business] = withDb(p.db, (db) => db.tickets().sort((a, b) => a.item - b.item))
    const flow = business.workflow
    expect(flow.business).toBe(true)
    for (const [name, work, id] of [
      [first, collect, skill],
      [second, deliver, 'context-manager'],
    ]) {
      const role = 'custom:' + name
      expect(workflowNext(flow)?.tasks).toMatchObject([{ role, work, skill: id }])
      expect(botName(business, role)).toEqual(name)
      recordStep(flow, { op: 'release', completed: true }, role)
    }
    expect(workflowNext(flow)?.reviewStep).toBe('workflow')
    recordStep(flow, { op: 'answer', choice: 'revise' }, '用户')
    expect(revisionTasks(flow).map((n) => n.role)).toEqual(['custom:' + second, 'custom:' + first])
    recordStep(flow, { op: 'answer', choice: 'approve' }, '用户')
    expect(workflowNext(flow)?.tasks).toEqual([])
    expect(workflowNext(engineering.workflow)?.tasks).toMatchObject([{ role: qa, kind: 2 }])
    expect(botName(engineering, qa)).toBe('验收甲')
  },
)
