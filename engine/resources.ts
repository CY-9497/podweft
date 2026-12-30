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
  check(typeof v === 'string' && v.length <= 500 && !/[\x00-\x1f]/.test(v), 'field_format')
  check(v.trim() || !required, 'field_required')
  return v.trim()
}
function number(d: Row, k: string) {
  const v = String(d[k])
  check(/^\d+$/.test(v) && +v > 0 && +v <= 999, 'field_range')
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
  check(cleanUrl(v), 'site_url')
  return v
}
function keyOf(d: Row, rows: Row, create: boolean) {
  const key = prop(d, 'key', true)
  check(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,89}$/.test(key), 'key_format')
  check(Object.hasOwn(rows, key) !== create, 'key_conflict')
  return key
}
function editProject(cfg: Config, { meta }: State, d: Row, create: boolean) {
  const rows = (cfg.projects.projects ??= {}),
    key = keyOf(d, rows, create),
    env = prop(d, 'env', true)
  const target = cfg.environments.environments?.[env]
  check(target && (!target.projects?.length || target.projects.includes(key)), 'project_environment')
  const [branch, mine, remote] = ['branch', 'mine', 'remote'].map((k) => prop(d, k, true))
  check(branch !== mine, 'branch_conflict')
  for (const b of [branch, mine, remote])
    check(!/(^[-./]|[ /]$|[~^:?*\[\\\s]|\/\/|\.\.|@{|\.lock$)/.test(b), 'branch_format')
  const repo = prop(d, 'repo', true),
    name = prop(d, 'name', true),
    aliases = csv(prop(d, 'aliases')),
    pool = prop(d, 'pool')
  check(isAbsolute(repo), 'repository_path')
  const norm = (s: string) => fold(s.replaceAll('\\', '/').replace(/\/+$/, '').replace(/\s+/g, ''))
  const used = new Set([key, name, repo, ...aliases].map(norm))
  for (const [id, v] of entries(rows))
    if (id !== key)
      check(![id, v.name, v.root, ...(v.aliases || [])].some((s) => used.has(norm(s))), 'project_duplicate')
  check(!pool || Object.hasOwn(cfg['account-pools'].pools || {}, pool), 'pool_missing')
  const review = prop(d, 'codeReview') || rows[key]?.codeReview || 'risk'
  check(['off', 'risk', 'all'].includes(review), 'review_policy')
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
    'jenkins_job',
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
    'service_format',
  )
  check(
    projects.every((s) => /^[a-zA-Z0-9_.-]+$/.test(s)),
    'project_id',
  )
  check(
    !projects.length ||
      entries(cfg.projects.projects).every(([k, v]) => v.environment !== key || projects.includes(k)),
    'environment_default',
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
      check(!any(spec), 'endpoint_in_use')
      check(!keys.some(get), 'endpoint_required')
      continue
    }
    url(value)
    if (value !== old[kind] || (kind === 'k8s' && ['cluster', 'workspace'].some((k) => get(k) !== old[k]))) {
      let ref = 'podweft-' + key + '-' + kind
      check(!Object.hasOwn(systems, ref) || spec.site === ref, 'system_conflict')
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
  check(key.includes('://'), 'site_required')
  check(part.test(domain), 'domain_format')
  if (doc.authDomain && doc.authDomain !== domain) {
    check(d.confirmDomain === true, 'domain_confirm')
    check(!any(held) && !busy(tickets).size && !tickets.some((t) => any(t.accountWait)), 'domain_busy')
  }
  check(!Object.keys(pools).some((s) => !s.includes('://') && s.split('/')[0] === domain), 'domain_legacy')
  doc.authDomain = domain
  if (create) {
    check(!Object.keys(pools).some((k) => canonical(k) === key), 'pool_duplicate')
    pools[key] = []
  } else {
    check(Object.hasOwn(pools, id), 'site_changed')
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
    check(['keep', 'available', 'disabled'].includes(d.review), 'account_review')
    if (d.review === 'keep') return
    check(!busy(tickets).has(key), 'account_busy')
    enable = d.review === 'available'
  } else {
    check(!d.review, 'account_changed')
    check(typeof enable === 'boolean', 'account_enable')
    if (enable === !record) return
  }
  check(shared <= 1 || d.confirmDomain === true, 'account_shared')
  if (record) {
    check(record.event, 'logout_missing')
    check(
      db.run(
        "DELETE FROM config WHERE name=? AND json_extract(data,'$.event')=?",
        'hold:' + key,
        record.event,
      ).changes === 1,
      'review_changed',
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
  check(Object.hasOwn(pools, target), 'pool_select')
  const original = create ? '' : prop(d, 'key', true)
  if (!target.includes('://')) {
    check(
      !create && pools[target].includes(user) && original === slot(target, user) && !d.password,
      'legacy_pool',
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
  check(domain, 'pool_required')
  check(!/[\/\s]/.test(user), 'username_format')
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
    check(source, 'account_missing')
    if (source !== target || pools[source][pos].split('/')[0] !== user) {
      check(!used.has(oldKey), 'identity_busy')
      check(!held[oldKey] || held[oldKey].reason === disabled, 'identity_review')
      check(d.password, 'password_required')
    }
  }
  check(
    alias === oldKey || (!used.has(alias) && (!held[alias] || held[alias].reason === disabled)),
    'target_busy',
  )
  check(
    !pools[target].some(
      (x: string, i: number) => fold(x.split('/')[0]) === fold(user) && (source !== target || pos !== i),
    ),
    'username_duplicate',
  )
  const pass = d.password || oldPass
  check(
    typeof pass === 'string' && pass && pass.length <= 2048 && !/[\x00-\x1f]/.test(pass),
    'password_invalid',
  )
  check(typeof d.on === 'boolean', 'account_enable')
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
  check(request.confirmed === true, 'save_confirm')
  check(existsSync(p.db), 'ledger_required')
  const rollback: Array<() => void> = []
  try {
    return withDb(
      p.db,
      (db) => {
        const state = resources(db),
          raw = bytes(p),
          cfg = config(raw),
          original = structuredClone(cfg)
        check(request.rev === revision(raw, state), 'config_stale')
        const { fields: d, create, kind } = request
        check(
          d && typeof d === 'object' && !Array.isArray(d) && typeof create === 'boolean',
          'operation_input',
        )
        const before =
          kind === 'account' && state.tickets.some((t) => any(t.accountWait))
            ? available(db, cfg, state)
            : null
        if (kind === 'project') editProject(cfg, state, d, create)
        else if (kind === 'env') editEnvironment(cfg, d, create)
        else if (kind === 'pool') editPool(cfg, state, d, create)
        else if (kind === 'account') editAccount(db, cfg, state, d, create)
        else throw new Invalid('operation_unsupported')
        const changed = names.filter((k) => !isDeepStrictEqual(cfg[k], original[k]))
        for (const t of state.tickets) {
          if (['done', 'canceled'].includes(t.stage)) continue
          const id = t.projectId
          check(
            !changed.includes('projects') ||
              isDeepStrictEqual(original.projects.projects?.[id], cfg.projects.projects?.[id]),
            'project_busy',
            t.item,
          )
          check(
            !changed.includes('environments') ||
              !(t.environment === d.key || t.opsRunning || t.opsGrant || t.opsApproval),
            'environment_busy',
            t.item,
          )
        }
        if (['account', 'pool'].includes(kind)) inventory(cfg['account-pools'])
        state.meta.generation = uid()
        db.put('podweft:resources', state.meta)
        check(isDeepStrictEqual(bytes(p), raw), 'file_changed')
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
