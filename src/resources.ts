import { state } from './ui/state'
import { I, esc, B, avatar, facts, dt, toast, dialog, $, find, ask, modal } from './shared'
import { positions } from './runs'
import { ui } from './setup'
import { field } from './team'
import { refresh, render } from './app'
import { language, tr } from './ui/i18n'
import { accountStates, resourceLabels as labels, type ResourcesState } from './ui/resources'
import type { Account, Pool, Environment, Project, Resources } from './ui/contracts'

const types = ['project', 'pool', 'account', 'env'] as const
const resourceRows = (r: Resources, tab: number) => [r.projects, r.pools, r.accounts, r.envs][tab]
const openedPools = new Set<string>(),
  shutPools = new Set<string>()
function resetAccounts() {
  openedPools.clear()
  shutPools.clear()
  for (const key of positions.keys()) if (key.startsWith('pool')) positions.delete(key)
}

function resourceView(): ResourcesState {
  const data = state.resourceData
  if (data && !('error' in data) && !data.pools.some((p) => p.key === state.poolFilter)) state.poolFilter = ''
  return {
    data,
    language,
    tab: state.resourceTab,
    pool: state.poolFilter,
    status: state.accountFilter,
    query: state.accountSearch,
    positions,
    opened: openedPools,
    closed: shutPools,
    icon: I,
    avatar,
    date: dt,
    search(query) {
      if (state.accountSearch === query) return
      resetAccounts()
      state.accountSearch = query
      render()
    },
    select(pool) {
      resetAccounts()
      state.poolFilter = pool
      render()
    },
  }
}
function infoAccount(i: number) {
  const data = state.resourceData
  if (!data || 'error' in data) return
  const a = data.accounts[i]
  if (!a) return toast('未匹配到站点账号，请刷新后查看')
  dialog(
    '账号详情',
    facts([
      ['账号', esc(a.login)],
      ['认证域', esc(a.domain)],
      ['资源池', esc(data.pools.find((pool) => pool.key === a.pool)?.name || a.pool || tr('未绑定'))],
      ['状态', esc(tr(a.state))],
      ['占用岗位', esc(a.role || '—')],
      ['任务', esc(a.title || '—')],
      ['开始时间', dt(a.since)],
    ]),
  )
}
function resourceForm(tab: number, i = -1, clone = false, build = false, toggle = false) {
  const r = state.resourceData
  if (!r || 'error' in r || !types[tab]) return
  const orig = resourceRows(r, tab)[i],
    fresh = !orig || clone
  const title = tr(fresh ? '新增' : '编辑') + ui('', ' ') + tr(labels[tab])
  const init = [
    { remote: 'origin', codeReview: 'risk' },
    { domain: r.domain, browsers: 2, idle: 20 },
    { pool: state.poolFilter || r.pools.find((p) => p.web)?.key || '' },
    {},
  ]
  type Fields = Partial<Project & Pool & Account & Environment> & { workers: number; password?: never }
  const d: Fields = { ...init[tab], ...orig, workers: r.limit }
  if (clone) {
    d.key = ''
    d.entry = ''
    d.services = ''
  }
  const input = (
    k: keyof Fields,
    l: string,
    placeholder = '',
    required = false,
    type = 'text',
    locked = false,
  ) =>
    field(
      tr(l) + (required ? ' *' : ''),
      `<input name="${k}" id="rc-${k}" type="${type}" ${type === 'number' ? 'min="1" max="999" step="1"' : ''} value="${type === 'password' ? '' : esc(d[k])}" placeholder="${esc(tr(placeholder))}" ${locked ? 'readonly' : ''} ${required ? 'required' : ''} autocomplete="${type === 'password' ? 'new-password' : 'off'}" maxlength="${type === 'password' ? 2048 : 500}">`,
    )
  const select = (k: keyof Fields, l: string, rows: { key: string; name?: string }[], required = false) =>
    field(
      tr(l) + (required ? ' *' : ''),
      `<select name="${k}" id="rc-${k}" ${required ? 'required' : ''}><option value="">${tr(required ? '请选择' : '不指定')}</option>${rows.map((o) => `<option value="${esc(o.key)}" ${o.key === d[k] ? 'selected' : ''}>${esc(o.name || o.key)}</option>`).join('')}</select>`,
    )
  const check = (name: string, l: string, on = false) =>
    `<label class="inline compact"><input type="checkbox" name="${name}" ${on ? 'checked' : ''}>${tr(l)}</label>`
  const grid = (...parts: string[]) => `<div class="formgrid">${parts.join('')}</div>`
  let fields = ''
  if (tab === 0) {
    fields = grid(
      input('key', '项目标识', 'my-app', true, 'text', !fresh),
      input('name', '项目名称', '项目显示名称', true),
      input('repo', '工作区', '本机绝对路径', true),
      input('aliases', '别名', '多个别名用逗号分隔'),
      input('remote', 'Git 远程名称', 'origin', true),
      select('env', '默认环境', r.envs, true),
      input('branch', '远程主分支', 'main', true),
      input('mine', '个人开发分支', 'dev', true),
      select('pool', '关联资源池', r.pools),
      select(
        'codeReview',
        ui('代码审查', 'Code review'),
        [
          { key: 'risk', name: ui('按风险审查（默认）', 'By risk (default)') },
          { key: 'off', name: ui('关闭', 'Off') },
          { key: 'all', name: ui('全部审查（须绑定审查岗）', 'Always (requires reviewer)') },
        ],
        true,
      ),
    )
    fields += `<div class="binding" id="rc-preview"></div><p>${ui('构建任务和命名空间按部署环境维护。关联池用于项目配置预览，实际派工仍按登录站点分配账号。', 'Build jobs and namespaces follow the environment. Allocations use the login site.')}</p>`
  } else if (tab === 1) {
    fields = grid(
      input('name', '资源池名称', '研发共享池', true),
      input('key', '登录站点', 'https://site.example.org', true, 'url', !fresh),
      input('domain', '统一认证域', 'team-sso', true),
      input('workers', '全机并行执行者上限', '3', true, 'number'),
      input('browsers', '浏览器规划容量', '2', true, 'number'),
      input('idle', '空闲提示阈值（分钟）', '20', true, 'number'),
    )
    fields += `<p>${ui('站点地址是调度器分组键，新增后固定。账号数量由账号管理汇总。认证域与执行者上限为全局设置；浏览器容量和提示阈值用于规划，不会自动终止会话。', 'The site is a permanent pool key. Domain and concurrency are global. Capacity hints do not terminate sessions.')}</p>${check('confirmDomain', '若更换认证域，同时更新所有登录站点')}`
  } else if (tab === 2) {
    if (fresh && !r.pools.some((p) => p.web))
      return dialog('先新增资源池', B('新增资源池', 'firstPool', 'primary'))
    const checked = fresh || d.enabled
    const busy = d.state === '占用中',
      legacy = !fresh && !d.web,
      fixed = busy || !!d.pending || legacy
    const review = d.pending
      ? field(
          '调度状态',
          `<select name="review" ${busy ? 'disabled' : ''}><option value="keep">${tr('保留待核实')}</option><option value="available" ${toggle ? 'selected' : ''}>${tr('已确认退出且可用')}</option><option value="disabled">${tr('停用')}</option></select>`,
        )
      : check('on', '启用，允许后续分配', toggle ? !checked : checked)
    fields =
      `<input type="hidden" name="key" value="${esc(d.key || '')}">` +
      grid(
        fixed
          ? input('pool', '所属资源池', '', true, 'text', true)
          : select(
              'pool',
              '所属资源池',
              r.pools.filter((p) => p.web),
              true,
            ),
        input('login', '登录账号', '填写账号名称', true, 'text', fixed),
        legacy
          ? ''
          : input('password', '登录密码', fresh ? '设置该站点的密码' : '留空保留原密码', fresh, 'password'),
        input('alias', '用途 / 备注', '例如 联调账号'),
      )
    fields += `<div id="rc-preview" class="binding"></div>
    ${busy ? '<p>当前占用岗位为 ' + esc(d.role) + '。可编辑备注、登录密码和后续分配状态。更换站点或登录名需要等当前任务释放。</p>' : ''}
    ${d.pending ? '<p>' + esc(d.reason || '未确认退出') + '。只改资料时保留待核实，确认退出后可恢复分配。</p>' : ''}
    ${review}
    ${(d.shared ?? 0) > 1 || !fixed ? check('confirmDomain', '确认状态更改同时影响同一认证域的同名账号' + ((d.shared ?? 0) > 1 ? '（共 ' + d.shared + ' 个站点）' : '')) : ''}
    <p>${tr('保存不会结束现有会话。已有密码不回填。')}</p>`
  } else {
    const detail = (label: string, open: boolean, ...parts: string[]) =>
      `<details ${open ? 'open' : ''}><summary>${tr(label)}</summary>${grid(...parts)}</details>`
    fields = grid(
      input('key', '环境标识', 'app-test', true, 'text', !fresh),
      input('entry', '应用入口', 'https://app.example.org', true, 'url'),
      input('projects', '关联项目标识', '多个用逗号分隔'),
      input('services', '服务占用标识', '主机/端口，留空从入口生成'),
    )
    fields += detail(
      'Jenkins 构建',
      build || fresh,
      input('jenkins', 'Jenkins 入口', 'https://ci.example.org', false, 'url'),
      input('branchParameter', '分支参数', 'branch'),
      input('front', '前端任务', '目录/前端任务名'),
      input('back', '后端任务', '目录/后端任务名'),
    )
    fields += detail(
      'Kubernetes',
      build || fresh,
      input('k8s', 'K8s 管理地址', 'https://cluster.example.org', false, 'url'),
      input('workspace', '工作空间'),
      input('cluster', '集群'),
      input('kproject', '项目名称'),
      input('ns', '命名空间'),
      input('deployFront', '前端 Deployment'),
      input('deployBack', '后端 Deployment'),
    )
    fields += detail(
      'Nacos 配置',
      build || fresh,
      input('nacos', 'Nacos 入口', 'https://config.example.org', false, 'url'),
      input('space', '命名空间'),
      input('group', 'Group'),
      input('dataIds', 'Data ID', '多个用逗号分隔'),
    )
    fields += detail(
      '入口与备注',
      false,
      input('nginx', '网关标识'),
      input('fallback', '默认上游', '', false, 'url'),
      input('note', '备注'),
    )
    fields +=
      '<p>' +
      ui(
        '只更新本机配置。现有共享平台地址按环境分开保存，Jenkins 和 K8s 远程操作仍需逐次授权。',
        'Saves local configuration only. Each remote action requires separate approval.',
      ) +
      '</p>'
  }
  dialog(
    toggle ? (d.pending ? '确认账号可用' : d.state === '停用' ? '启用账号' : '停用账号') : title,
    `<form id="resForm" class="stack" autocomplete="off">${fields}<div class="errorline" role="alert" hidden></div><div class="endrow"><button type="button" data-a="close">${tr('取消')}</button><button type="submit" class="primary">${tr('保存')}${ui('', ' ')}${tr(labels[tab])}</button></div></form>`,
  )
  const f = $<HTMLFormElement>('#resForm')
  if (tab === 3 && build) f.querySelector('details')?.scrollIntoView({ block: 'start' })
  f.addEventListener(
    'invalid',
    (e) => {
      const details = e.target instanceof Element && e.target.closest('details')
      if (details) details.open = true
    },
    true,
  )
  const update = () => {
    const preview = find('#rc-preview')
    if (!preview) return
    const value = (name: string) => {
      const field = f.elements.namedItem(name)
      return field instanceof HTMLInputElement || field instanceof HTMLSelectElement ? field.value : ''
    }
    const pool = r.pools.find((p) => p.key === value('pool'))
    if (tab === 0) {
      const env = r.envs.find((e) => e.key === value('env'))
      preview.innerHTML = `<b>${tr('配置预览')}</b><p>${esc(value('mine') || tr('个人分支'))} → ${esc(value('branch') || tr('远程主分支'))}　·　${esc(pool?.name || tr('未指定资源池'))}</p><code>Jenkins　${esc(env?.jenkins || tr('未配置'))}<br>${tr('构建任务')}　${esc(env?.front || '—')} / ${esc(env?.back || '—')}<br>K8s　${esc(env?.k8s || tr('未配置'))}　${esc(env?.ns || '')}<br>Nacos　${esc(env?.nacos || tr('未配置'))}　${esc(env?.space || '')}</code>`
    } else {
      const moved =
        !!orig && 'login' in orig && (value('pool') !== orig.pool || value('login').trim() !== orig.login)
      const password = f.elements.namedItem('password')
      if (password instanceof HTMLInputElement) {
        password.required = fresh || moved
        password.placeholder = moved
          ? ui('更换站点或账号请重新输入密码', 'Re-enter the password for a different site or login')
          : tr(fresh ? '设置该站点的密码' : '留空保留原密码')
      }
      preview.textContent = tr('统一认证域') + '　' + (pool?.domain || '—') + '　·　' + (pool?.key || '—')
    }
  }
  f.addEventListener('input', update)
  update()
  f.addEventListener('submit', async (e) => {
    e.preventDefault()
    if (state.formBusy) return
    state.formBusy = true
    const error = $<HTMLElement>('#resForm .errorline'),
      button = $<HTMLButtonElement>('#resForm [type=submit]')
    const fields: Record<string, string | boolean> = Object.fromEntries(
      Array.from(new FormData(f), ([k, v]) => [k, String(v)]),
    )
    if (tab === 2 && d.pending && !fields.review) fields.review = 'keep'
    for (const key of ['on', 'confirmDomain']) fields[key] = fields[key] === 'on'
    button.disabled = true
    error.hidden = true
    try {
      const result = await ask('resource-save', {
        kind: types[tab],
        create: fresh,
        fields,
        rev: r.rev,
        confirmed: true,
      })
      if ('error' in result) {
        error.textContent = result.error || '保存未完成，请核对配置。'
        error.hidden = false
        error.scrollIntoView({ block: 'center' })
        return
      }
      f.reset()
      modal.close()
      state.resourceTab = tab
      if (tab === 2) {
        state.accountSearch = state.accountFilter = ''
        state.poolFilter = String(fields.pool)
        resetAccounts()
      }
      toast(tr('已保存') + ui('', ' ') + tr(labels[tab]))
      await refresh()
      if (!state.resourceData || 'error' in state.resourceData) return
      if (tab === 2) {
        const site = state.resourceData.pools.findIndex((p) => p.key === fields.pool)
        const row = state.resourceData.accounts
          .filter((a) => a.pool === fields.pool)
          .findIndex((a) => a.login === String(fields.login).trim())
        if (site >= 0 && row >= 0) positions.set('pool' + site, Math.floor(row / 8))
      } else if (fresh) {
        const rows = resourceRows(state.resourceData, tab)
        positions.set('res' + tab, Math.floor(Math.max(0, rows.length - 1) / 12))
      }
      render()
    } catch {
      error.textContent = '无法确认保存结果，请刷新核对，不要重复提交。'
      error.hidden = false
    } finally {
      button.disabled = false
      state.formBusy = false
    }
  })
}
function resourceAction(a: string, n: number) {
  const r = state.resourceData
  if (!r || 'error' in r) return false
  switch (a) {
    case 'firstPool':
      modal.close()
      return resourceForm(1)
    case 'addResource':
      return resourceForm(state.resourceTab)
    case 'editResource':
      return resourceForm(state.resourceTab, n)
    case 'editBuild':
      return resourceForm(3, n, false, true)
    case 'cloneEnv':
      return resourceForm(3, n, true)
    case 'toggleAccount':
      return resourceForm(2, n, false, false, true)
    case 'accountInfo':
      return infoAccount(n)
    case 'usageInfo':
      return infoAccount(
        r.accounts.findIndex(
          (a) => a.login === r.jobs[n].account && (!r.jobs[n].pool || a.pool === r.jobs[n].pool),
        ),
      )
    case 'expandPool': {
      const key = r.pools[n].key
      if (
        document.querySelector('[data-a="expandPool:' + n + '"]')?.getAttribute('aria-expanded') === 'true'
      ) {
        openedPools.delete(key)
        shutPools.add(key)
      } else {
        openedPools.add(key)
        shutPools.delete(key)
      }
      break
    }
    case 'accountFilter':
      resetAccounts()
      state.accountFilter = accountStates[n]
      break
    case 'clearAccount':
      resetAccounts()
      state.accountFilter = state.accountSearch = state.poolFilter = ''
      break
    case 'configPool':
      return resourceForm(1, n)
    case 'poolAdd': {
      const previous = state.poolFilter
      state.poolFilter = r.pools[n].key
      try {
        return resourceForm(2)
      } finally {
        state.poolFilter = previous
      }
    }
    case 'poolAccounts':
      resetAccounts()
      state.poolFilter = r.pools[n].key
      state.resourceTab = 2
      state.accountFilter = state.accountSearch = ''
      break
    case 'projectAcct':
      resetAccounts()
      state.poolFilter = r.projects[n].pool
      state.resourceTab = 2
      state.accountFilter = state.accountSearch = ''
      break
    case 'projectEnv':
      return resourceForm(
        3,
        r.envs.findIndex((e) => e.key === r.projects[n].env),
        false,
        true,
      )
    default:
      return false
  }
  render()
}
modal.addEventListener('cancel', (e) => {
  if (state.formBusy) e.preventDefault()
})
modal.addEventListener('close', () => {
  const p = modal.querySelector<HTMLInputElement>('input[type=password]')
  if (p) p.value = ''
})
export { resourceView, resourceAction, resetAccounts }
