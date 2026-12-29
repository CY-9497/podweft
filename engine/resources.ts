import { existsSync, readFileSync, unlinkSync } from 'node:fs'
import { join, isAbsolute } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { type Row, type Paths, type Store, withDb, values, entries, uid, any, writeFileAtomic } from './store'
import {
  type State,
  type Config,
  config,
  resources,
  revision,
  bytes,
  names,
  requireValid as check,
  Invalid,
  disabled,
  fold,
  slot,
  identity,
  busy,
  part,
  canonical,
  cleanUrl,
  inventory,
  envView,
} from './config'
import { available, notifications } from './queue'
import { text, title, label } from './labels'

export function resourceView(p: Paths) {
  const load = (db?: Store) => ({ raw: bytes(p), state: resources(db) })
  const { raw, state } = existsSync(p.db) ? withDb(p.db, load) : load()
  const { tickets, held, meta } = state,
    cfg = config(raw),
    projects = cfg.projects,
    e = cfg.environments,
    a = cfg['account-pools']
  const domain = a.authDomain || '',
    sites = a.pools || {},
    systems = e.systems || {},
    lookup = new Map<string, string>(),
    used = busy(tickets)
  const accounts: Row[] = [],
    pools: Row[] = [],
    jobs: Row[] = [],
    shared = new Map<string, number>()
  const ids = inventory(a)
  for (const list of ids.values()) for (const id of list) shared.set(id, (shared.get(id) || 0) + 1)
  for (const [site, items] of entries(sites)) {
    const web = site.includes('://'),
      prefix = web ? domain : site.split('/')[0],
      opt = meta.pools?.[site] || {}
    pools.push({
      key: site,
      name: opt.name ?? site,
      domain: prefix,
      web,
      browsers: opt.browsers ?? 2,
      idle: opt.idle ?? 20,
    })
    for (const pair of items) {
      const login = pair.split('/')[0],
        id = web ? identity(domain, login) : 'account:' + prefix + '/' + login
      const task = used.get(id),
        record = held[id],
        key = slot(site, login),
        pending = !!record && record.reason !== disabled
      lookup.set(id + '\0' + site, login)
      if (!lookup.has(id)) lookup.set(id, login)
      accounts.push({
        login,
        key,
        pool: site,
        domain: prefix,
        web,
        state: task ? '占用中' : pending ? '待核实' : record ? '停用' : '可用',
        enabled: !record,
        pending,
        reason:
          record?.reason === 'unknown'
            ? '上次任务未报告退出结果'
            : record?.reason === 'online'
              ? '上次登录提示账号在线'
              : '',
        shared: shared.get(id),
        alias: meta.notes?.[key] || '',
        role: task?.j.role || '',
        title: task ? title(task.t.title) : '',
        since: task?.j.since ?? null,
      })
    }
  }
  for (const t of tickets)
    for (const j of values(t.jobs)) {
      const key = j.account || j.resources?.find((r: string) => r.startsWith('account:'))
      jobs.push({
        role: text(j.role),
        title: title(t.title),
        project: label(t.project),
        account: lookup.get(key + '\0' + j.accountPool) ?? lookup.get(key) ?? (key ? '待核对' : ''),
        pool: j.accountPool || '',
        since: j.since ?? null,
      })
    }
  return {
    rev: revision(raw, state),
    envs: entries(e.environments).map(([k, v]) => envView(k, v, systems)),
    projects: entries(projects.projects).map(([key, r]) => {
      const env = r.environment,
        site = (e.environments?.[env]?.entry || '').replace(/\/+$/, '')
      return {
        key,
        name: r.name,
        repo: r.root,
        branch: r.integrationBranch,
        mine: r.personalBranch,
        codeReview: r.codeReview ?? 'risk',
        remote: r.remote || 'origin',
        aliases: (r.aliases || []).join(', '),
        env,
        pool: meta.bindings?.[key] ?? (Object.hasOwn(sites, site) ? site : ''),
      }
    }),
    pools,
    accounts,
    jobs,
    domain,
    limit: projects.policy?.maxExecutors ?? 3,
    systems: entries(systems).map(([name, v]) => ({ name, entry: cleanUrl(v.url) })),
  }
}
function prop(d: Row, k: string, required = false): string {
  const v = d[k] ?? ''
  check(typeof v === 'string' && v.length <= 500 && !/[\x00-\x1f]/.test(v), '字段格式不正确')
  check(v.trim() || !required, '请补充必填字段')
  return v.trim()
}
function number(d: Row, k: string) {
  const v = String(d[k])
  check(/^\d+$/.test(v) && +v > 0 && +v <= 999, '数量和分钟应为 1 到 999 的整数')
  return +v
}
const csv = (s: string) => [
  ...new Set(
    s
      .split(/[,，]/)
      .map((v) => v.trim())
      .filter(Boolean),
  ),
]
function url(v: string) {
  check(cleanUrl(v), '请使用 HTTP(S) 地址，不要包含凭据、查询参数或片段')
  return v
}
function keyOf(d: Row, rows: Row, create: boolean) {
  const key = prop(d, 'key', true)
  check(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,89}$/.test(key), '标识仅允许字母、数字、点、下划线及短横线')
  check(Object.hasOwn(rows, key) !== create, '标识重复或原记录已变更')
  return key
}
function editProject(cfg: Config, { meta }: State, d: Row, create: boolean) {
  const rows = (cfg.projects.projects ??= {}),
    key = keyOf(d, rows, create),
    env = prop(d, 'env', true)
  const target = cfg.environments.environments?.[env]
  check(
    target && (!target.projects?.length || target.projects.includes(key)),
    '目标环境未允许此项目，请先检查环境关联',
  )
  const [branch, mine, remote] = ['branch', 'mine', 'remote'].map((k) => prop(d, k, true))
  check(branch !== mine, '个人分支和远程主分支应分开')
  for (const b of [branch, mine, remote])
    check(!/(^[-./]|[ /]$|[~^:?*\[\\\s]|\/\/|\.\.|@{|\.lock$)/.test(b), '请检查 Git 远程名及分支名')
  const repo = prop(d, 'repo', true),
    name = prop(d, 'name', true),
    aliases = csv(prop(d, 'aliases')),
    pool = prop(d, 'pool')
  check(isAbsolute(repo), '请输入仓库的本机绝对路径')
  const norm = (s: string) => fold(s.replaceAll('\\', '/').replace(/\/+$/, '').replace(/\s+/g, ''))
  const used = new Set([key, name, repo, ...aliases].map(norm))
  for (const [id, v] of entries(rows))
    if (id !== key)
      check(
        ![id, v.name, v.root, ...(v.aliases || [])].some((s) => used.has(norm(s))),
        '仓库、项目名或别名已在其他项目使用',
      )
  check(!pool || Object.hasOwn(cfg['account-pools'].pools || {}, pool), '资源池不存在')
  const review = prop(d, 'codeReview') || rows[key]?.codeReview || 'risk'
  check(['off', 'risk', 'all'].includes(review), '无效的代码审查策略')
  rows[key] = {
    ...(create
      ? {
          temporaryBranchPrefix: 'podweft',
          protected: [],
          autoCommit: false,
          autoCleanup: false,
          autoPush: false,
          autoMergeToIntegration: false,
          publication: 'explicit-authorization',
        }
      : rows[key]),
    name,
    root: repo,
    ...(review !== 'risk' || rows[key]?.codeReview ? { codeReview: review } : {}),
    personalBranch: mine,
    integrationBranch: branch,
    environment: env,
    remote,
    aliases,
  }
  ;(meta.bindings ??= {})[key] = pool
}
function jobPath(s: string) {
  const path = s.startsWith('/job/')
    ? s.replace(/\/+$/, '') + '/'
    : s
        .replace(/^\/+|\/+$/g, '')
        .split('/')
        .map((v) => '/job/' + v)
        .join('') + '/'
  check(
    /^(?:\/job\/[A-Za-z0-9_.-]+)+\/$/.test(path) && !path.split('/').some((v) => v === '.' || v === '..'),
    'Jenkins 任务请填写目录/任务名或 /job/目录/job/任务名/',
  )
  return path
}
const systemKeys = {
  jenkins: ['front', 'back', 'branchParameter'],
  k8s: ['ns', 'deployFront', 'deployBack', 'workspace', 'cluster', 'kproject'],
  nacos: ['group', 'space', 'dataIds'],
}
function editEnvironment(cfg: Config, d: Row, create: boolean) {
  const doc = cfg.environments,
    rows = (doc.environments ??= {}),
    systems = (doc.systems ??= {}),
    key = keyOf(d, rows, create)
  if (create) rows[key] = { mode: 'single' }
  const row = rows[key],
    old = envView(key, row, systems)
  const get = (k: string) => prop(d, k)
  const entry = url(prop(d, 'entry', true)),
    services = csv(get('services')),
    projects = csv(get('projects'))
  if (!services.length) {
    const u = new URL(entry)
    services.push(u.hostname + '/' + (u.port || (u.protocol === 'https:' ? 443 : 80)))
  }
  check(
    services.every((s) => /^[^/\s]+\/[1-9]\d{0,4}$/.test(s) && Number(s.split('/')[1]) <= 65535),
    '服务请按 主机/端口 填写，多个服务用逗号分隔',
  )
  check(
    projects.every((s) => /^[a-zA-Z0-9_.-]+$/.test(s)),
    '关联项目请使用项目标识',
  )
  check(
    !projects.length ||
      entries(cfg.projects.projects).every(([k, v]) => v.environment !== key || projects.includes(k)),
    '请保留将当前环境作为默认值的项目',
  )
  Object.assign(row, { entry, services })
  if (projects.length || row.projects) row.projects = projects
  for (const k of ['nginx', 'fallback', 'note']) {
    const value = get(k)
    if (k === 'fallback') {
      if (value) url(value)
      else if (!old[k]) continue
    }
    if (value || k in row) row[k] = value
  }
  for (const [kind, keys] of Object.entries(systemKeys)) {
    const value = get(kind),
      spec = row.systems?.[kind] || {}
    if (!value) {
      check(!any(spec), '已有系统必须保留入口地址')
      check(!keys.some(get), '请填写对应系统的入口地址')
      continue
    }
    url(value)
    if (value !== old[kind] || (kind === 'k8s' && ['cluster', 'workspace'].some((k) => get(k) !== old[k]))) {
      let ref = 'podweft-' + key + '-' + kind
      check(!Object.hasOwn(systems, ref) || spec.site === ref, '目标系统名称冲突')
      if (entries(rows).some(([k, v]) => k !== key && v.systems?.[kind]?.site === ref))
        ref += '-' + uid().slice(0, 10)
      const site = { ...systems[spec.site], url: value },
        host = canonical(new URL(value).origin)
      if (value !== old[kind]) {
        delete site.poolRef
        if (Object.hasOwn(cfg['account-pools'].pools || {}, host)) site.poolRef = host
      }
      if (kind !== 'nacos') Object.assign(site, { access: 'read-only', mutation: 'ask-each-time' })
      if (kind === 'k8s') Object.assign(site, { cluster: get('cluster'), workspace: get('workspace') })
      systems[ref] = site
      spec.site = ref
    }
    const fields =
      kind === 'jenkins' ? ['front', 'back'] : kind === 'k8s' ? ['deployFront', 'deployBack'] : []
    fields.forEach((f, i) => {
      if (get(f) === old[f]) return
      const group = kind === 'jenkins' ? 'jobs' : 'workloads',
        key = i ? 'backend' : 'frontend'
      if (get(f)) (spec[group] ??= {})[key] = kind === 'jenkins' ? jobPath(get(f)) : get(f)
      else if (spec[group]) delete spec[group][key]
    })
    for (const k of keys) {
      if (fields.includes(k) || ['workspace', 'cluster'].includes(k) || get(k) === old[k]) continue
      const name = ({ space: 'namespace', ns: 'namespace', kproject: 'project' } as Row)[k] || k
      spec[name] = k === 'dataIds' ? csv(get(k)) : get(k)
    }
    ;(row.systems ??= {})[kind] = spec
  }
}
function editPool(cfg: Config, { tickets, held, meta }: State, d: Row, create: boolean) {
  const doc = cfg['account-pools'],
    pools = (doc.pools ??= {}),
    id = prop(d, 'key', true),
    domain = prop(d, 'domain', true)
  let key = canonical(id)
  check(key.includes('://'), '请使用完整站点根地址')
  check(part.test(domain), '统一认证域使用小写字母、数字、点、短横线或下划线')
  if (doc.authDomain && doc.authDomain !== domain) {
    check(d.confirmDomain === true, '认证域为所有站点共享，请确认变更范围')
    check(
      !any(held) && !busy(tickets).size && !tickets.some((t) => any(t.accountWait)),
      '存在占用、待核实或排队账号，暂不可改认证域',
    )
  }
  check(
    !Object.keys(pools).some((s) => !s.includes('://') && s.split('/')[0] === domain),
    '认证域已用于旧版代号池',
  )
  doc.authDomain = domain
  if (create) {
    check(!Object.keys(pools).some((k) => canonical(k) === key), '此站点已配置资源池')
    pools[key] = []
  } else {
    check(Object.hasOwn(pools, id), '原站点已变更')
    key = id
  }
  ;(meta.pools ??= {})[key] = {
    name: prop(d, 'name', true),
    browsers: number(d, 'browsers'),
    idle: number(d, 'idle'),
  }
  ;(cfg.projects.policy ??= {}).maxExecutors = number(d, 'workers')
}

function accountState(db: Store, key: string, d: Row, { tickets, held }: State, shared: number) {
  const record = held[key]
  let enable = d.on
  if (record && record.reason !== disabled) {
    check(['keep', 'available', 'disabled'].includes(d.review), '待核实账号请选择保留、确认可用或停用')
    if (d.review === 'keep') return
    check(!busy(tickets).has(key), '账号正在占用，任务释放后才能确认可用')
    enable = d.review === 'available'
  } else {
    check(!d.review, '账号状态已变化，请刷新核对')
    check(typeof enable === 'boolean', '请选择是否启用')
    if (enable === !record) return
  }
  check(shared <= 1 || d.confirmDomain === true, '该账号同时用于其他站点。请确认统一认证域范围的启用或停用。')
  if (record) {
    check(record.event, '该条记录缺少退出事件，请核对调度台账')
    check(
      db.run(
        "DELETE FROM config WHERE name=? AND json_extract(data,'$.event')=?",
        'hold:' + key,
        record.event,
      ).changes === 1,
      '待核实记录已变更，请刷新',
    )
  }
  if (!enable) db.put('hold:' + key, { reason: disabled, event: uid(), item: null })
}
function editAccount(db: Store, cfg: Config, state: State, d: Row, create: boolean) {
  const { meta, tickets, held } = state,
    doc = cfg['account-pools'],
    domain = doc.authDomain,
    pools = doc.pools || {}
  const target = prop(d, 'pool', true),
    user = prop(d, 'login', true),
    notes = (meta.notes ??= {})
  check(Object.hasOwn(pools, target), '请选择已有账号池')
  const original = create ? '' : prop(d, 'key', true)
  if (!target.includes('://')) {
    check(
      !create && pools[target].includes(user) && original === slot(target, user) && !d.password,
      '代号池仅支持维护备注和状态',
    )
    const prefix = target.split('/')[0]
    notes[original] = prop(d, 'alias')
    return accountState(
      db,
      'account:' + prefix + '/' + user,
      d,
      state,
      entries(pools).filter(([k, v]) => k.split('/')[0] === prefix && v.includes(user)).length,
    )
  }
  check(domain, '请先建立登录站点资源池')
  check(!/[\/\s]/.test(user), '账号名称不能包含空白或斜杠')
  const used = busy(tickets),
    alias = identity(domain, user)
  let source = '',
    pos = -1,
    oldKey = '',
    oldPass = ''
  if (!create) {
    for (const [site, items] of entries(pools)) {
      if (!site.includes('://')) continue
      const i = items.findIndex((pair: string) => slot(site, pair.split('/')[0]) === original)
      if (i === -1) continue
      source = site
      pos = i
      const pair = items[i]
      oldKey = identity(domain, pair.split('/')[0])
      oldPass = pair.slice(pair.indexOf('/') + 1)
    }
    check(source, '原账号未找到，请刷新')
    if (source !== target || pools[source][pos].split('/')[0] !== user) {
      check(!used.has(oldKey), '账号正在使用，释放后可更换登录名或站点')
      check(!held[oldKey] || held[oldKey].reason === disabled, '请先确认待核实账号的状态，再更换身份')
      check(d.password, '更换登录站点或账号时需要重新输入密码')
    }
  }
  check(
    alias === oldKey || (!used.has(alias) && (!held[alias] || held[alias].reason === disabled)),
    '目标账号被占用或待核实',
  )
  check(
    !pools[target].some(
      (x: string, i: number) => fold(x.split('/')[0]) === fold(user) && (source !== target || pos !== i),
    ),
    '该站点已有同名账号',
  )
  const pass = d.password || oldPass
  check(
    typeof pass === 'string' && pass && pass.length <= 2048 && !/[\x00-\x1f]/.test(pass),
    '请填写有效登录密码',
  )
  check(typeof d.on === 'boolean', '请选择是否启用')
  if (source) {
    pools[source].splice(pos, 1)
    delete notes[original]
  }
  pools[target].splice(source === target ? pos : pools[target].length, 0, user + '/' + pass)
  notes[slot(target, user)] = prop(d, 'alias')
  const ids = [...inventory(doc).values()]
  if (oldKey && oldKey !== alias && held[oldKey] && !ids.some((v) => v.includes(oldKey)))
    db.run('DELETE FROM config WHERE name=?', 'hold:' + oldKey)
  accountState(db, alias, d, state, ids.filter((v) => v.includes(alias)).length)
}
export function saveResources(p: Paths, request: Row, write = writeFileAtomic) {
  check(request.confirmed === true, '请核对本次保存内容')
  check(existsSync(p.db), '找不到本机调度台账，请先初始化研发团队')
  const rollback: Array<() => void> = []
  try {
    return withDb(
      p.db,
      (db) => {
        const state = resources(db),
          raw = bytes(p),
          cfg = config(raw),
          original = structuredClone(cfg)
        check(request.rev === revision(raw, state), '配置已被其他窗口修改，关闭表单并刷新后再试')
        const { fields: d, create, kind } = request
        check(
          d && typeof d === 'object' && !Array.isArray(d) && typeof create === 'boolean',
          '操作参数不完整',
        )
        const before =
          kind === 'account' && state.tickets.some((t) => any(t.accountWait))
            ? available(db, cfg, state)
            : null
        if (kind === 'project') editProject(cfg, state, d, create)
        else if (kind === 'env') editEnvironment(cfg, d, create)
        else if (kind === 'pool') editPool(cfg, state, d, create)
        else if (kind === 'account') editAccount(db, cfg, state, d, create)
        else throw new Invalid('不支持此操作')
        const changed = names.filter((k) => !isDeepStrictEqual(cfg[k], original[k]))
        for (const t of state.tickets) {
          if (['done', 'canceled'].includes(t.stage)) continue
          const id = t.projectId
          check(
            !changed.includes('projects') ||
              isDeepStrictEqual(original.projects.projects?.[id], cfg.projects.projects?.[id]),
            '项目仍有关联的未结事项 #' + t.item + '，修改会使其工作区基线失效，请在结单后保存',
          )
          check(
            !changed.includes('environments') ||
              !(t.environment === d.key || t.opsRunning || t.opsGrant || t.opsApproval),
            '事项 #' + t.item + ' 正在使用此环境或等待运维确认，请完成后再改',
          )
        }
        if (['account', 'pool'].includes(kind)) inventory(cfg['account-pools'])
        state.meta.generation = uid()
        db.put('podweft:resources', state.meta)
        check(isDeepStrictEqual(bytes(p), raw), '文件已变化，请核对后重试')
        for (const k of changed) {
          const content = Buffer.from(JSON.stringify(cfg[k], null, 2) + '\n'),
            file = join(p.base, k + '.json'),
            prior = raw[k]
          write(file, content)
          rollback.push(() => {
            if (readFileSync(file).equals(content)) {
              if (prior === null) unlinkSync(file)
              else writeFileAtomic(file, prior)
            }
          })
        }
        if (before) notifications(db, before, available(db, cfg, resources(db)))
        return { saved: true }
      },
      'write',
    )
  } catch (e) {
    for (const restore of rollback.reverse()) restore()
    throw e
  }
}
