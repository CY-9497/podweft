import { state } from './ui/state'
import {
  I,
  esc,
  B,
  chip,
  empty,
  tabs,
  progress,
  avatar,
  facts,
  dt,
  toast,
  dialog,
  $,
  ask,
  modal,
} from './shared'
import { positions, part } from './runs'
import { ui } from './setup'
import { field } from './team'
import { refresh, render } from './app'
import { tr } from './ui/i18n'
const sections = ['项目与分支', '共享资源池', '账号管理', '环境与构建', '资源占用']
const types = ['project', 'pool', 'account', 'env'],
  labels = ['项目', '资源池', '账号', '环境']

function resourceRows(r, tab) {
  return [r.projects, r.pools, r.accounts, r.envs, r.jobs][tab]
}
function poolName(key) {
  return state.resourceData.pools.find((p) => p.key === key)?.name || key || '未绑定'
}
const openedPools = new Set(),
  shutPools = new Set()
function resetAccounts() {
  openedPools.clear()
  shutPools.clear()
  for (const key of positions.keys()) if (key.startsWith('pool')) positions.delete(key)
}
function poolTree(r, selected) {
  const grouped = new Map()
  for (const a of selected) {
    if (state.accountFilter && state.accountFilter !== a.state) continue
    if (!grouped.has(a.pool)) grouped.set(a.pool, [])
    grouped.get(a.pool).push(a)
  }
  const searching = !!(state.accountFilter || state.accountSearch.trim())
  const shown = part(
    r.pools.filter(
      (p) => (!state.poolFilter || p.key === state.poolFilter) && (!searching || grouped.has(p.key)),
    ),
    'poolTree',
    10,
  )
  return (
    shown.rows
      .map((p) => {
        const i = r.pools.indexOf(p),
          rows = grouped.get(p.key) || [],
          group = part(rows, 'pool' + i, 8)
        const open = openedPools.has(p.key) || ((searching || state.poolFilter) && !shutPools.has(p.key))
        return `<section class="pooltree"><div class="poolHead"><button class="opener ghost" aria-expanded="${!!open}" data-a="expandPool:${i}">${I('right')}<span><b>${esc(p.name)}</b><small>${esc(p.domain)}${p.name === p.key ? '' : ' · ' + esc(p.key)}</small></span></button><small>${rows.length} 个账号　·　${rows.filter((a) => a.state === '占用中').length} 占用中</small>${p.web ? B('＋ 新增账号', 'poolAdd:' + i, 'tiny') : ''}</div>
 ${
   open
     ? ` <div class="accountlist tablebox"><table><thead><tr><th>${tr('登录账号 / 用途')}</th><th>状态</th><th>${tr('占用岗位 / 任务')}</th><th>${tr('操作')}</th></tr></thead><tbody>
 ${
   group.rows
     .map((a) => {
       const i = r.accounts.indexOf(a)
       const action =
         a.state === '占用中'
           ? B('详情', 'accountInfo:' + i, 'tiny ghost')
           : B(
               a.pending ? '确认可用' : a.state === '停用' ? '启用' : '停用',
               'toggleAccount:' + i,
               'tiny ghost',
             )
       return `<tr><td><b class="acctname">${esc(a.login)}</b><small>${esc(a.alias)}</small></td><td>${chip(esc(tr(a.state)), a.state === '可用' ? 'ok' : a.state === '占用中' ? '' : a.state === '停用' ? 'dim' : 'warn')}</td>
 <td>${esc(a.role || '—')}<small>${esc(a.title || a.reason || '')}</small></td><td><div class="controls">${B('编辑', 'editResource:' + i, 'tiny') + action}</div></td></tr>`
     })
     .join('') || '<tr><td colspan="4">' + tr('没有匹配的账号') + '</td></tr>'
 }</tbody></table></div>${group.pager}`
     : ''
 }</section>`
      })
      .join('') + shown.pager || empty('未找到匹配的资源池或账号')
  )
}
function resourceView() {
  const r = state.resourceData
  if (!r || r.error) return empty(r?.error || '暂时无法读取本机配置，请检查调度台账和配置文件')
  if (!r.pools.some((p) => p.key === state.poolFilter)) state.poolFilter = ''
  const add =
    state.resourceTab === 4
      ? B('管理账号', 'rtab:2', 'tiny', 'bot')
      : B('＋ 新增' + labels[state.resourceTab], 'addResource', 'primary')
  const head = `<div class="bar tools line">${tabs(sections, state.resourceTab, 'rtab')}${add}</div>`
  const selected = r.accounts.filter(
    (a) =>
      (!state.poolFilter || a.pool === state.poolFilter) &&
      [a.login, a.alias, a.title, a.role]
        .join(' ')
        .toLowerCase()
        .includes(state.accountSearch.trim().toLowerCase()),
  )
  const states = ['', '占用中', '可用', '停用', '待核实']
  const meter = (name, n, max) =>
    `<div><div class="bar"><small>${name}</small><b>${n} / ${max}</b></div>${progress(max ? Math.min(100, (n * 100) / max) : 0)}</div>`
  const listing = part(resourceRows(r, state.resourceTab), 'res' + state.resourceTab, 12)
  const body = [
    () =>
      listing.rows
        .map(
          (
            p,
            i,
          ) => `<section class="assetTile"><div class="bar"><div class="row">${avatar(3)}<div><h2>${esc(p.name)}</h2><small>${esc(p.key)}</small></div></div>${B('编辑项目', 'editResource:' + (listing.start + i), 'tiny')}</div>
 <div class="dir">${esc(p.repo)}</div><div class="bindpair"><div><small>${tr('个人开发分支')}</small><strong>${esc(p.mine)}</strong></div>${I('right')}<div><small>${tr('远程主分支')}</small><strong>${esc(p.remote + '/' + p.branch)}</strong></div></div>
 <div class="assetNotes">${facts([
   ['默认环境', esc(p.env)],
   ['关联资源池', esc(poolName(p.pool))],
 ])}</div>
 <div class="controls">${B('配置环境与构建任务', 'projectEnv:' + (listing.start + i), 'tiny ghost')}${p.pool ? B('查看账号', 'projectAcct:' + (listing.start + i), 'tiny ghost') : ''}</div></section>`,
        )
        .join(''),
    () =>
      listing.rows
        .map((p, i) => {
          const list = r.accounts.filter((a) => a.pool === p.key)
          return `<div class="assetTile"><div class="bar"><h2>${esc(p.name)}</h2>${p.web ? B('编辑资源池', 'editResource:' + (listing.start + i), 'tiny') : chip('代号池', 'dim')}</div><p>${esc(p.key)} · ${esc(p.domain)}</p>
 <div class="poolcounts">${['可用', '占用中', '待核实', '停用'].map((s) => `<div><small>${tr(s)}</small><b>${list.filter((a) => a.state === s).length}</b></div>`).join('')}</div>
 ${facts([
   ['浏览器规划容量', p.browsers],
   ['空闲提示', p.idle + ' 分钟'],
   [
     '项目',
     r.projects
       .filter((t) => t.pool === p.key)
       .map((t) => esc(t.name))
       .join('、') || '未绑定',
   ],
 ])}
 <div class="controls">${B('管理账号', 'poolAccounts:' + (listing.start + i), 'tiny', 'bot')}${p.web ? B('＋ 新增账号', 'poolAdd:' + (listing.start + i), 'tiny ghost') : ''}</div></div>`
        })
        .join(''),
    () => `<div class="acctStrip">${states.map((s, i) => `<button class="${state.accountFilter === s ? 'pick' : ''}" data-a="accountFilter:${i}">${tr(s || '全部账号')}<b>${selected.filter((a) => !s || a.state === s).length}</b></button>`).join('')}</div>
 <div class="bar"><div class="controls"><select aria-label="${tr('筛选站点')}" id="accountSite"><option value="">${tr('全部资源池')}</option>${r.pools.map((p) => `<option value="${esc(p.key)}" ${p.key === state.poolFilter ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select><input type="search" placeholder="${tr('账号、用途、岗位')}" aria-label="${tr('搜索账号')}" id="accountSearch" value="${esc(state.accountSearch)}">${B('清除', 'clearAccount', 'ghost')}</div>${B('资源占用', 'rtab:4', 'tiny')}</div>
 ${poolTree(r, selected)}<p>${tr('同一认证域中同名账号共享占用与停用状态。密码仅在新增或更换时输入。')}</p>`,
    () =>
      listing.rows
        .map(
          (
            e,
            i,
          ) => `<section class="assetTile"><div class="bar"><div class="row">${avatar(5)}<h2>${esc(e.key)}</h2></div>${B('编辑环境', 'editResource:' + (listing.start + i), 'tiny')}</div><p class="dir">${esc(e.entry)}</p>
 ${facts([
   [
     '关联项目',
     esc(
       r.projects
         .filter((p) => p.env === e.key || e.projects.split(', ').includes(p.key))
         .map((p) => p.name)
         .join('、') || '—',
     ),
   ],
   ['Jenkins', esc(e.jenkins || tr('未配置'))],
   ['Kubernetes', esc(e.k8s || tr('未配置'))],
   ['命名空间', esc(e.ns || '—')],
   ['Nacos', esc(e.nacos || tr('未配置'))],
 ])}
 <div class="controls">${B('构建任务', 'editBuild:' + (listing.start + i), 'tiny ghost')}${B('复制为新环境', 'cloneEnv:' + (listing.start + i), 'tiny ghost')}</div></section>`,
        )
        .join(''),
    () => `<div class="bar"><h2>${tr('本机资源占用')}</h2>${chip(tr('在途') + ' ' + r.jobs.length + ' / ' + r.limit)}</div>
 ${meter('执行者', r.jobs.length, r.limit)}
 ${r.jobs.map((j, i) => `<div class="binding bar"><div><b>${esc(j.role)} · ${esc(j.title)}</b><p>${esc(j.project)}　${dt(j.since)} 起</p></div><div><small>${tr('登录账号')}</small><br>${j.account ? B(esc(j.account), 'usageInfo:' + i, 'tiny pick') : esc('未使用账号')}</div></div>`).join('') || empty('当前没有在途派工')}
 <div class="bar"><h2>${tr('资源池概览')}</h2>${B('查看任务看板', 'go:8', 'tiny')}</div><div class="assetGrid">${r.pools
   .map((p, i) => {
     const rows = r.accounts.filter((a) => a.pool === p.key)
     const scope = r.projects
       .filter((t) => t.pool === p.key)
       .map((t) => t.name)
       .join('、')
     const inUse = rows.filter((a) => a.state === '占用中')
     return `<div class="assetTile"><div class="bar"><b>${esc(p.name)}</b><div class="controls">${B('管理账号', 'poolAccounts:' + i, 'tiny')}${p.web ? B('配置资源池', 'configPool:' + i, 'tiny ghost') : ''}</div></div>
 <small>${esc(p.domain)} · ${esc(scope || tr('未绑定项目'))}</small>
 ${meter('同域占用 / 启用账号', inUse.length, rows.filter((a) => a.state !== '停用').length)}
 <div>可用 ${rows.filter((a) => a.state === '可用').length}　·　待核实 ${rows.filter((a) => a.state === '待核实').length}　·　浏览器规划 ${p.browsers}</div>
 ${inUse.map((a) => `<div class="bar">${B(esc(a.login), 'accountInfo:' + r.accounts.indexOf(a), 'tiny pick')}<span>${esc(a.role)} · ${esc(a.title)}</span></div>`).join('')}</div>`
   })
   .join('')}</div>`,
  ]
  return `<section class="box resbox">${head}<div class="stack pad15"><div class="bar"><small>${tr(['按项目维护工作区、分支和默认环境', '每个登录站点对应一个资源池，跨站点共用统一认证域', '所有账号均可编辑。修改资料不会释放正在使用的账号。', '保存本机连接参数，不会触发构建、部署或远程更新', '显示当前分配，未登录的执行者不会占用账号'][state.resourceTab])}</small>${state.resourceTab === 1 ? chip(ui('全机并行上限 ', 'Worker limit ') + r.limit, 'dim') : ''}</div>
 <div class="${state.resourceTab === 2 || state.resourceTab === 4 ? 'stack' : 'assetGrid'}">${body[state.resourceTab]() || empty('暂无配置，请点击上方新增。')}</div>${[0, 1, 3].includes(state.resourceTab) ? listing.pager : ''}</div></section>`
}
function infoAccount(i) {
  const a = state.resourceData.accounts[i]
  if (!a) return toast('未匹配到站点账号，请刷新后查看')
  dialog(
    '账号详情',
    facts([
      ['账号', esc(a.login)],
      ['认证域', esc(a.domain)],
      ['资源池', esc(poolName(a.pool))],
      ['状态', esc(tr(a.state))],
      ['占用岗位', esc(a.role || '—')],
      ['任务', esc(a.title || '—')],
      ['开始时间', dt(a.since)],
    ]),
  )
}
function resourceForm(tab, i = -1, clone = false, build = false, toggle = false) {
  const r = state.resourceData,
    orig = resourceRows(r, tab)[i],
    fresh = !orig || clone
  const title = tr(fresh ? '新增' : '编辑') + ui('', ' ') + tr(labels[tab])
  const init = [
    { remote: 'origin' },
    { domain: r.domain, browsers: 2, idle: 20 },
    { pool: state.poolFilter || r.pools.find((p) => p.web)?.key || '' },
    {},
  ]
  const d = { ...init[tab], ...orig, workers: r.limit }
  if (clone) {
    d.key = ''
    d.entry = ''
    d.services = ''
  }
  const input = (k, l, placeholder = '', required = false, type = 'text', locked = false) =>
    field(
      tr(l) + (required ? ' *' : ''),
      `<input name="${k}" id="rc-${k}" type="${type}" ${type === 'number' ? 'min="1" max="999" step="1"' : ''} value="${esc(d[k] ?? '')}" placeholder="${esc(tr(placeholder))}" ${locked ? 'readonly' : ''} ${required ? 'required' : ''} autocomplete="${type === 'password' ? 'new-password' : 'off'}" maxlength="${type === 'password' ? 2048 : 500}">`,
    )
  const select = (k, l, rows, required = false) =>
    field(
      tr(l) + (required ? ' *' : ''),
      `<select name="${k}" id="rc-${k}" ${required ? 'required' : ''}><option value="">${tr(required ? '请选择' : '不指定')}</option>${rows.map((o) => `<option value="${esc(o.key)}" ${o.key === d[k] ? 'selected' : ''}>${esc(o.name || o.key)}</option>`).join('')}</select>`,
    )
  const check = (name, l, on = false) =>
    `<label class="inline compact"><input type="checkbox" name="${name}" ${on ? 'checked' : ''}>${tr(l)}</label>`
  const grid = (...parts) => `<div class="formgrid">${parts.join('')}</div>`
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
      fixed = busy || d.pending || legacy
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
    ${d.shared > 1 || !fixed ? check('confirmDomain', '确认状态更改同时影响同一认证域的同名账号' + (d.shared > 1 ? '（共 ' + d.shared + ' 个站点）' : '')) : ''}
    <p>${tr('保存不会结束现有会话。已有密码不回填。')}</p>`
  } else {
    const detail = (label, open, ...parts) =>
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
  const f = $('#resForm')
  if (tab === 3 && build) f.querySelector('details').scrollIntoView({ block: 'start' })
  f.addEventListener(
    'invalid',
    (e) => {
      let details = e.target.closest('details')
      if (details) details.open = true
    },
    true,
  )
  const update = () => {
    let preview = $('#rc-preview')
    if (!preview) return
    const pool = r.pools.find((p) => p.key === f.elements.pool.value)
    if (tab === 0) {
      const env = r.envs.find((e) => e.key === f.elements.env.value)
      preview.innerHTML = `<b>${tr('配置预览')}</b><p>${esc(f.elements.mine.value || tr('个人分支'))} → ${esc(f.elements.branch.value || tr('远程主分支'))}　·　${esc(pool?.name || tr('未指定资源池'))}</p><code>Jenkins　${esc(env?.jenkins || tr('未配置'))}<br>${tr('构建任务')}　${esc(env?.front || '—')} / ${esc(env?.back || '—')}<br>K8s　${esc(env?.k8s || tr('未配置'))}　${esc(env?.ns || '')}<br>Nacos　${esc(env?.nacos || tr('未配置'))}　${esc(env?.space || '')}</code>`
    } else {
      const moved =
        !!orig && (f.elements.pool.value !== orig.pool || f.elements.login.value.trim() !== orig.login)
      if (f.elements.password) {
        f.elements.password.required = fresh || moved
        f.elements.password.placeholder = moved
          ? '更换站点或账号请重新输入密码'
          : fresh
            ? '设置该站点的密码'
            : '留空保留原密码'
      }
      preview.textContent = '统一认证域　' + (pool?.domain || '—') + '　·　' + (pool?.key || '—')
    }
  }
  f.addEventListener('input', update)
  update()
  f.addEventListener('submit', async (e) => {
    e.preventDefault()
    if (state.formBusy) return
    state.formBusy = true
    const error = f.querySelector('.errorline'),
      button = f.querySelector('[type=submit]')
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
      if (!result.saved) {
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
      if (!state.resourceData || state.resourceData.error) return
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
function resourceAction(a, n) {
  const r = state.resourceData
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
        document.querySelector('[data-a="expandPool:' + n + '"]').getAttribute('aria-expanded') === 'true'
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
      state.accountFilter = ['', '占用中', '可用', '停用', '待核实'][n]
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
  const p = modal.querySelector('input[type=password]')
  if (p) p.value = ''
})
document.addEventListener('input', (e) => {
  if (
    e.target instanceof HTMLInputElement &&
    e.target.id === 'accountSearch' &&
    !(e as InputEvent).isComposing
  ) {
    resetAccounts()
    state.accountSearch = e.target.value
    let pos = e.target.selectionStart
    render()
    $('#accountSearch').focus()
    $('#accountSearch').setSelectionRange(pos, pos)
  }
})
document.addEventListener('change', (e) => {
  if (e.target instanceof HTMLSelectElement && e.target.id === 'accountSite') {
    resetAccounts()
    state.poolFilter = e.target.value
    render()
  }
})
export { resourceView, resourceAction, resetAccounts }
