import { configErrorText } from '../engine/config-errors'
import { language, tr, ui, msg } from './ui/i18n'
import { h, reactive, nextTick, type VNodeChild } from 'vue'
import { state } from './ui/state'
import { I, B, avatar, facts, dt, toast, dialog, ask, modal } from './shared'
import { positions } from './runs'
import { refresh, render } from './app'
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
  if (!a) return toast(msg('未匹配到站点账号，请刷新后查看'))
  dialog(
    msg('账号详情'),
    facts([
      ['账号', a.login],
      ['认证域', a.domain],
      ['资源池', data.pools.find((pool) => pool.key === a.pool)?.name || a.pool || msg('未绑定')],
      ['状态', tr(a.state)],
      ['占用岗位', a.role || '—'],
      ['任务', a.title || '—'],
      ['开始时间', dt(a.since)],
    ]),
  )
}
const field = (label: string, control: VNodeChild) => h('label', { class: 'field' }, [label, control])
const grid = (...parts: VNodeChild[]) => h('div', { class: 'formgrid' }, parts)
const check = (name: string, label: string, on = false) =>
  h('label', { class: 'inline compact' }, [h('input', { type: 'checkbox', name, checked: on }), tr(label)])
const detail = (label: string, open: boolean, ...parts: VNodeChild[]) =>
  h('details', { open }, [h('summary', tr(label)), grid(...parts)])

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
  // Only the values used by the previews are reactive. Passwords stay in the native form.
  const preview = reactive({
    mine: d.mine ?? '',
    branch: d.branch ?? '',
    pool: d.pool ?? '',
    login: d.login ?? '',
    env: d.env ?? '',
  })
  const onInput = ({ target }: Event) => {
    if (
      (target instanceof HTMLInputElement || target instanceof HTMLSelectElement) &&
      Object.hasOwn(preview, target.name)
    ) {
      preview[target.name as keyof typeof preview] = target.value
    }
  }
  const pool = () => r.pools.find((p) => p.key === preview.pool)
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
      h('input', {
        name: k,
        id: 'rc-' + k,
        type,
        ...(type === 'number' ? { min: 1, max: 999, step: 1 } : {}),
        ...(type === 'password' ? {} : { value: d[k] ?? '' }),
        placeholder: tr(placeholder),
        readonly: locked,
        required,
        autocomplete: type === 'password' ? 'new-password' : 'off',
        maxlength: type === 'password' ? 2048 : 500,
      }),
    )
  const select = (k: keyof Fields, l: string, rows: { key: string; name?: string }[], required = false) =>
    field(
      tr(l) + (required ? ' *' : ''),
      h('select', { name: k, id: 'rc-' + k, required }, [
        h('option', { value: '' }, tr(required ? '请选择' : '不指定')),
        ...rows.map((o) =>
          h('option', { key: o.key, value: o.key, selected: o.key === d[k] }, o.name || o.key),
        ),
      ]),
    )
  const fields: VNodeChild[] = []
  if (tab === 0) {
    const ProjectPreview = () => {
      const env = r.envs.find((e) => e.key === preview.env)
      return h('div', { class: 'binding', id: 'rc-preview' }, [
        h('b', msg('配置预览')),
        h('p', [
          preview.mine || msg('个人分支'),
          ' → ',
          preview.branch || msg('远程主分支'),
          '　·　',
          pool()?.name || msg('未指定资源池'),
        ]),
        h('code', [
          'Jenkins　',
          env?.jenkins || msg('未配置'),
          h('br'),
          msg('构建任务'),
          '　',
          env?.front || '—',
          ' / ',
          env?.back || '—',
          h('br'),
          'K8s　',
          env?.k8s || msg('未配置'),
          '　',
          env?.ns || '',
          h('br'),
          'Nacos　',
          env?.nacos || msg('未配置'),
          '　',
          env?.space || '',
        ]),
      ])
    }
    fields.push(
      grid(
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
          msg('代码审查'),
          [
            { key: 'risk', name: msg('按风险审查（默认）') },
            { key: 'off', name: msg('不审查') },
            { key: 'all', name: msg('全部审查（须绑定审查岗）') },
          ],
          true,
        ),
      ),
      h(ProjectPreview),
      h('p', msg('构建任务和命名空间按部署环境维护。关联池用于项目配置预览，实际派工仍按登录站点分配账号。')),
    )
  } else if (tab === 1) {
    fields.push(
      grid(
        input('name', '资源池名称', '研发共享池', true),
        input('key', '登录站点', 'https://site.example.org', true, 'url', !fresh),
        input('domain', '统一认证域', 'team-sso', true),
        input('workers', '全机并行执行者上限', '3', true, 'number'),
        input('browsers', '浏览器规划容量', '2', true, 'number'),
        input('idle', '空闲提示阈值（分钟）', '20', true, 'number'),
      ),
      h(
        'p',
        msg(
          '站点地址是调度器分组键，新增后固定。账号数量由账号管理汇总。认证域与执行者上限为全局设置；浏览器容量和提示阈值用于规划，不会自动终止会话。',
        ),
      ),
      check('confirmDomain', '若更换认证域，同时更新所有登录站点'),
    )
  } else if (tab === 2) {
    if (fresh && !r.pools.some((p) => p.web))
      return dialog(msg('先新增资源池'), B(msg('新增资源池'), 'firstPool', 'primary'))
    const checked = fresh || d.enabled
    const busy = d.state === '占用中',
      legacy = !fresh && !d.web,
      fixed = busy || !!d.pending || legacy
    const review = d.pending
      ? field(
          msg('调度状态'),
          h('select', { name: 'review', disabled: busy, value: toggle ? 'available' : 'keep' }, [
            h('option', { value: 'keep' }, msg('保留待核实')),
            h('option', { value: 'available' }, msg('已确认退出且可用')),
            h('option', { value: 'disabled' }, msg('停用')),
          ]),
        )
      : check('on', '启用，允许后续分配', toggle ? !checked : checked)
    const PasswordField = () => {
      const moved = !fresh && (preview.pool !== d.pool || preview.login.trim() !== d.login)
      const placeholder = moved
        ? msg('更换站点或账号请重新输入密码')
        : fresh
          ? '设置该站点的密码'
          : '留空保留原密码'
      return input('password', '登录密码', placeholder, fresh || moved, 'password')
    }
    const AccountPreview = () => {
      const selected = pool()
      return h('div', { id: 'rc-preview', class: 'binding' }, [
        msg('统一认证域'),
        '　',
        selected?.domain || '—',
        '　·　',
        selected?.key || '—',
      ])
    }
    const shared = (d.shared ?? 0) > 1
    fields.push(
      h('input', { type: 'hidden', name: 'key', value: d.key || '' }),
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
        legacy ? null : h(PasswordField),
        input('alias', '用途 / 备注', '例如 联调账号'),
      ),
      h(AccountPreview),
      busy
        ? h('p', [
            msg('当前占用岗位为 '),
            d.role,
            msg('。可编辑备注、登录密码和后续分配状态。更换站点或登录名需要等当前任务释放。'),
          ])
        : null,
      d.pending
        ? h('p', [d.reason || msg('未确认退出'), msg('。只改资料时保留待核实，确认退出后可恢复分配。')])
        : null,
      review,
      shared || !fixed
        ? check(
            'confirmDomain',
            msg('确认状态更改同时影响同一认证域的同名账号') +
              (shared ? ui('（共 ' + d.shared + ' 个站点）', ' (' + d.shared + ' sites)') : ''),
          )
        : null,
      h('p', msg('保存不会结束现有会话。已有密码不回填。')),
    )
  } else {
    fields.push(
      grid(
        input('key', '环境标识', 'app-test', true, 'text', !fresh),
        input('entry', '应用入口', 'https://app.example.org', true, 'url'),
        input('projects', '关联项目标识', '多个用逗号分隔'),
        input('services', '服务占用标识', '主机/端口，留空从入口生成'),
      ),
      detail(
        'Jenkins 构建',
        build || fresh,
        input('jenkins', 'Jenkins 入口', 'https://ci.example.org', false, 'url'),
        input('branchParameter', '分支参数', 'branch'),
        input('front', '前端任务', '目录/前端任务名'),
        input('back', '后端任务', '目录/后端任务名'),
      ),
      detail(
        'Kubernetes',
        build || fresh,
        input('k8s', 'K8s 管理地址', 'https://cluster.example.org', false, 'url'),
        input('workspace', '工作空间'),
        input('cluster', '集群'),
        input('kproject', '项目名称'),
        input('ns', '命名空间'),
        input('deployFront', '前端 Deployment'),
        input('deployBack', '后端 Deployment'),
      ),
      detail(
        'Nacos 配置',
        build || fresh,
        input('nacos', 'Nacos 入口', 'https://config.example.org', false, 'url'),
        input('space', '命名空间'),
        input('group', 'Group'),
        input('dataIds', 'Data ID', '多个用逗号分隔'),
      ),
      detail(
        '入口与备注',
        false,
        input('nginx', '网关标识'),
        input('fallback', '默认上游', '', false, 'url'),
        input('note', '备注'),
      ),
      h('p', msg('只更新本机配置。现有共享平台地址按环境分开保存，Jenkins 和 K8s 远程操作仍需逐次授权。')),
    )
  }
  const submission = reactive({ busy: false, error: '' })
  const submit = async (e: Event) => {
    e.preventDefault()
    const f = e.currentTarget
    if (!(f instanceof HTMLFormElement) || state.formBusy) return
    state.formBusy = submission.busy = true
    submission.error = ''
    const fields: Record<string, string | boolean> = Object.fromEntries(
      Array.from(new FormData(f), ([k, v]) => [k, String(v)]),
    )
    if (tab === 2 && d.pending && !fields.review) fields.review = 'keep'
    for (const key of ['on', 'confirmDomain']) fields[key] = fields[key] === 'on'
    try {
      const result = await ask('resource-save', {
        kind: types[tab],
        create: fresh,
        fields,
        rev: r.rev,
        confirmed: true,
      })
      if ('error' in result) {
        submission.error = configErrorText(result, language)
        await nextTick()
        f.querySelector('.errorline')?.scrollIntoView({ block: 'center' })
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
      toast(msg('已保存') + ui('', ' ') + tr(labels[tab]))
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
      submission.error = msg('无法确认保存结果，请刷新核对，不要重复提交。')
    } finally {
      state.formBusy = submission.busy = false
    }
  }
  const Footer = () => [
    h('div', { class: 'errorline', role: 'alert', hidden: !submission.error }, submission.error),
    h('div', { class: 'endrow' }, [
      h('button', { type: 'button', 'data-a': 'close' }, msg('取消')),
      h(
        'button',
        { type: 'submit', class: 'primary', disabled: submission.busy },
        msg('保存') + ui('', ' ') + tr(labels[tab]),
      ),
    ]),
  ]
  dialog(
    toggle ? (d.pending ? '确认账号可用' : d.state === '停用' ? '启用账号' : '停用账号') : title,
    h(
      'form',
      {
        id: 'resForm',
        class: 'stack',
        autocomplete: 'off',
        onInput,
        onSubmit: submit,
        onInvalidCapture: (e: Event) => {
          const details = e.target instanceof Element && e.target.closest('details')
          if (details) details.open = true
        },
      },
      [...fields, h(Footer)],
    ),
  )
  if (tab === 3 && build) modal.querySelector('#resForm details')?.scrollIntoView({ block: 'start' })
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
