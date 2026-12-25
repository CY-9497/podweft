const Model = {
  timeline(card) {
    const list = [],
      bySend = new Map(),
      sessions = new Map(),
      rounds = new Map()
    for (const [index, e] of card.flow.entries()) {
      const sent = e.kind === 'send'
      const source = sent ? e : bySend.get(e.send)
      if (!source && e.kind !== 'verdict') continue
      if (sent) bySend.set(index, e)
      const key = e.kind === 'verdict' ? 'lead' : source.chat || 'missing-' + (sent ? index : e.send)
      if (!sessions.has(key)) sessions.set(key, sessions.size + 1)
      if (sent) rounds.set(key, (rounds.get(key) || 0) + 1)
      const issue = ['alert', 'unknown', 'stopped'].includes(e.kind) || ['FAIL', 'BLOCKED'].includes(e.result)
      const label = {
        send: '派工',
        reply: '回执',
        alert: '异常提醒',
        unknown: '待核实',
        stopped: '中断',
        verdict: '验收裁决',
      }[e.kind]
      if (!label) continue
      list.push({
        key,
        id: sessions.get(key),
        index,
        sendIndex: sent ? index : e.send,
        role: e.kind === 'verdict' ? '研发总负责人' : source.role,
        round: rounds.get(key) || 0,
        ts: e.ts,
        task: source?.task,
        work: source?.note,
        note: e.note,
        chat: e.kind === 'verdict' ? card.coordinator : source.chat,
        kind: e.kind,
        sent,
        issue,
        label,
        result: e.result,
      })
    }
    return list
  },
  intervals(rows) {
    const ends = new Map()
    let from = Infinity,
      until = -Infinity
    for (const row of rows) {
      const time = Date.parse(row.ts)
      if (Number.isFinite(time)) {
        from = Math.min(from, time)
        until = Math.max(until, time)
      }
      if (['reply', 'stopped', 'unknown'].includes(row.kind)) ends.set(row.sendIndex, row)
    }
    const position = (time) =>
      until > from && Number.isFinite(time) ? (100 * (time - from)) / (until - from) : 0
    return rows
      .filter((row) => row.sent)
      .map((row) => {
        const end = ends.get(row.index)
        const start = position(Date.parse(row.ts))
        const stop = position(end ? Date.parse(end.ts) : until)
        return { row, end, start, width: Math.max(0, stop - start) }
      })
  },
  slice(rows, index, limit) {
    const pageCount = Math.max(1, Math.ceil(rows.length / limit))
    index = Math.max(0, Math.min(pageCount - 1, index))
    const start = index * limit
    return { rows: rows.slice(start, start + limit), start, pageCount, index }
  },
  find(data, query, project) {
    const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
    const name = project.trim().toLowerCase()
    return data.filter((t) => {
      if (name && !(t.project || '').toLowerCase().includes(name)) return false
      const text = [t.title, t.project, t.next, t.phase].join(' ').toLowerCase()
      return terms.every((k) => text.includes(k))
    })
  },
  bucket(c) {
    return c.closed
      ? 3
      : c.attention || c.approval || c.wait || ['blocked', 'decision', 'escalate', 'paused'].includes(c.stage)
        ? 2
        : c.stage === 'queued' || (c.stage === 'plan' && !c.active)
          ? 0
          : 1
  },
  palette: ['#7553ce', '#365dda', '#038676', '#bc691f', '#c24881', '#476278'],
  upgrade(saved, names, icons, labels) {
    if (saved.schema === 2) return saved
    const { groups, owners, enabled, duties, skills, flows, ...rest } = structuredClone(saved)
    const nodes = labels.slice(1).map((name, i) => ({
      id: 'g' + (i + 1),
      name,
      parent: '',
      color: Model.palette[i % Model.palette.length],
    }))
    const roles = names.map((name, i) => ({
      id: 'r' + i,
      name,
      group: i ? 'g' + (groups[i] || 1) : '',
      bot: owners[i] || '',
      on: enabled[i] !== false,
      duty: duties[i] || '',
      skills: skills[i] || [],
      icon: icons[i],
    }))
    for (const flow of rest.defs)
      for (const step of flow.steps.flat()) {
        if (typeof step.owner === 'number') step.owner = 'r' + step.owner
      }
    return { ...rest, schema: 2, groups: nodes, roles }
  },
  starter(current, rows, create) {
    const settings = structuredClone(current)
    let index = settings.templates.findIndex((t) => t.starter === true)
    if (index < 0) {
      const team = create()
      team.starter = true
      team.roles = team.roles.filter((r) => rows.some((x) => x.id === r.id))
      team.groups = team.groups.filter((g) => team.roles.some((r) => r.group === g.id))
      index = settings.templates.push(team) - 1
      let name = 'Podweft'
      for (let i = 2; settings.teams.includes(name); i++) name = 'Podweft ' + i
      settings.teams.push(name)
    }
    const roles = settings.templates[index].roles
    let bound = 0
    for (const row of rows) {
      const role = roles.find((r) => r.id === row.id)
      if (!role || row.state !== 'ready' || role.name !== row.name || !role.on) continue
      if (!role.bot) role.bot = row.bot
      if (role.bot === row.bot) bound++
    }
    return { settings, index, bound }
  },
  canMove(groups, id, parent) {
    const visited = new Set([id])
    while (parent) {
      if (visited.has(parent)) return false
      visited.add(parent)
      const node = groups.find((g) => g.id === parent)
      if (!node) return false
      parent = node.parent
    }
    return true
  },
  reset(config, baseline) {
    if (config.roles) {
      for (const r of config.roles) {
        const match = /^r(\d+)$/.exec(r.id)
        if (match && baseline[+match[1]]) r.skills = [...baseline[+match[1]]]
      }
      return
    }
    config.skills = baseline.map((ids) => [...ids])
  },
}
if (typeof module !== 'undefined') module.exports = Model
