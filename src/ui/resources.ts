import { configErrorText } from '../../engine/config-errors'
import type { ConfigError } from '../../engine/config-errors'
import { tr, msg } from './i18n'
import { defineComponent, h, type PropType, type VNodeChild } from 'vue'
import { Model } from '../model'
import { pager } from './board'
import type { Account, Resources, Language } from './contracts'

export const resourceTabs = ['项目与分支', '共享资源池', '账号管理', '环境与构建', '资源占用']
export const resourceLabels = ['项目', '资源池', '账号', '环境']
export const accountStates = ['', '占用中', '可用', '停用', '待核实']
const descriptions = [
  '按项目维护工作区、分支和默认环境',
  '每个登录站点对应一个资源池，跨站点共用统一认证域',
  '所有账号均可编辑。修改资料不会释放正在使用的账号。',
  '保存本机连接参数，不会触发构建、部署或远程更新',
  '显示当前分配，未登录的执行者不会占用账号',
]
export interface ResourcesState {
  data: Resources | ConfigError | null
  tab: number
  language: Language
  pool: string
  status: string
  query: string
  positions: ReadonlyMap<string, number>
  opened: ReadonlySet<string>
  closed: ReadonlySet<string>
  icon: (name: string) => VNodeChild
  avatar: (role: number) => VNodeChild
  date: (v: string | null) => string
  search: (query: string) => void
  select: (pool: string) => void
}

const div = (cls: string, children: VNodeChild[]) => h('div', { class: cls }, children)
const button = (label: string, action: string, cls = 'tiny', icon?: VNodeChild) =>
  h('button', { 'data-a': action, class: cls }, [icon, tr(label)])
const chip = (label: string, cls = '') =>
  h('span', { class: 'chip ' + cls }, [h('i', { class: 'light' }), tr(label)])
const empty = (text: string) => h('div', { class: 'emptyrow' }, tr(text))
const facts = (rows: [string, string | number][]) =>
  div(
    'facts',
    rows.flatMap(([label, value]) => [h('span', tr(label)), h('b', String(value))]),
  )
const meter = (label: string, n: number, max: number) =>
  h('div', [
    div('bar', [h('small', label), h('b', n + ' / ' + max)]),
    div('progress', [h('i', { style: { width: (max ? Math.min(100, (n * 100) / max) : 0) + '%' } })]),
  ])
function listing<T>(s: ResourcesState, rows: T[], key: string, size = 12) {
  const view = Model.slice(rows, s.positions.get(key) ?? 0, size)
  return { ...view, pager: pager(view, key, rows.length) }
}

function projectCards(s: ResourcesState, data: Resources) {
  const view = listing(s, data.projects, 'res0')
  const branch = (label: string, name: string) => h('div', [h('small', tr(label)), h('strong', name)])
  return {
    body: view.rows.map((project, index) => {
      const id = view.start + index
      return h('section', { class: 'assetTile', key: project.key }, [
        div('bar', [
          div('row', [s.avatar(3), h('div', [h('h2', project.name), h('small', project.key)])]),
          button(msg('编辑项目'), 'editResource:' + id),
        ]),
        div('dir', [project.repo]),
        div('bindpair', [
          branch('个人开发分支', project.mine),
          s.icon('right'),
          branch('远程主分支', project.remote + '/' + project.branch),
        ]),
        div('assetNotes', [
          facts([
            ['默认环境', project.env],
            [
              '关联资源池',
              data.pools.find((p) => p.key === project.pool)?.name || project.pool || msg('未绑定'),
            ],
          ]),
        ]),
        div('controls', [
          button(msg('配置环境与构建任务'), 'projectEnv:' + id, 'tiny ghost'),
          project.pool ? button(msg('查看账号'), 'projectAcct:' + id, 'tiny ghost') : null,
        ]),
      ])
    }),
    pager: view.pager,
  }
}

function poolCards(s: ResourcesState, data: Resources) {
  const view = listing(s, data.pools, 'res1')
  return {
    body: view.rows.map((pool, index) => {
      const id = view.start + index
      const accounts = data.accounts.filter((account) => account.pool === pool.key)
      return h('div', { class: 'assetTile', key: pool.key }, [
        div('bar', [
          h('h2', pool.name),
          pool.web ? button(msg('编辑资源池'), 'editResource:' + id) : chip(msg('代号池'), 'dim'),
        ]),
        h('p', pool.key + ' · ' + pool.domain),
        div(
          'poolcounts',
          ['可用', '占用中', '待核实', '停用'].map((state) =>
            h('div', [h('small', tr(state)), h('b', accounts.filter((a) => a.state === state).length)]),
          ),
        ),
        facts([
          ['浏览器规划容量', pool.browsers],
          ['空闲提示', pool.idle + msg(' 分钟')],
          [
            '项目',
            data.projects
              .filter((p) => p.pool === pool.key)
              .map((p) => p.name)
              .join('、') || msg('未绑定'),
          ],
        ]),
        div('controls', [
          button(msg('管理账号'), 'poolAccounts:' + id, 'tiny', s.icon('bot')),
          pool.web ? button(msg('＋ 新增账号'), 'poolAdd:' + id, 'tiny ghost') : null,
        ]),
      ])
    }),
    pager: view.pager,
  }
}

function environmentCards(s: ResourcesState, data: Resources) {
  const view = listing(s, data.envs, 'res3')
  return {
    body: view.rows.map((env, index) => {
      const id = view.start + index
      return h('section', { class: 'assetTile', key: env.key }, [
        div('bar', [
          div('row', [s.avatar(5), h('h2', env.key)]),
          button(msg('编辑环境'), 'editResource:' + id),
        ]),
        h('p', { class: 'dir' }, env.entry),
        facts([
          [
            '关联项目',
            data.projects
              .filter((p) => p.env === env.key || env.projects.split(', ').includes(p.key))
              .map((p) => p.name)
              .join('、') || '—',
          ],
          ['Jenkins', env.jenkins || msg('未配置')],
          ['Kubernetes', env.k8s || msg('未配置')],
          ['命名空间', env.ns || '—'],
          ['Nacos', env.nacos || msg('未配置')],
        ]),
        div('controls', [
          button(msg('构建任务'), 'editBuild:' + id, 'tiny ghost'),
          button(msg('复制为新环境'), 'cloneEnv:' + id, 'tiny ghost'),
        ]),
      ])
    }),
    pager: view.pager,
  }
}

function accountRow(a: Account, index: number) {
  const action =
    a.state === '占用中'
      ? button(msg('详情'), 'accountInfo:' + index, 'tiny ghost')
      : button(
          a.pending ? '确认可用' : a.state === '停用' ? '启用' : '停用',
          'toggleAccount:' + index,
          'tiny ghost',
        )
  return h('tr', { key: a.key }, [
    h('td', [h('b', { class: 'acctname' }, a.login), h('small', a.alias)]),
    h('td', [
      chip(
        a.state,
        a.state === '可用' ? 'ok' : a.state === '占用中' ? '' : a.state === '停用' ? 'dim' : 'warn',
      ),
    ]),
    h('td', [a.role || '—', h('small', a.title || a.reason || '')]),
    h('td', [div('controls', [button(msg('编辑'), 'editResource:' + index), action])]),
  ])
}

function accountList(s: ResourcesState, data: Resources) {
  const query = s.query.trim().toLowerCase()
  const selected = data.accounts.filter(
    (a) =>
      (!s.pool || s.pool === a.pool) &&
      [a.login, a.alias, a.title, a.role].join(' ').toLowerCase().includes(query),
  )
  const grouped = new Map<string, Account[]>()
  for (const account of selected) {
    if (s.status && s.status !== account.state) continue
    const rows = grouped.get(account.pool) ?? []
    rows.push(account)
    grouped.set(account.pool, rows)
  }
  const searching = !!(s.status || query)
  const pools = listing(
    s,
    data.pools.filter((p) => (!s.pool || s.pool === p.key) && (!searching || grouped.has(p.key))),
    'poolTree',
    10,
  )
  const onQuery = (event: Event) => {
    if (event.target instanceof HTMLInputElement && !(event instanceof InputEvent && event.isComposing))
      s.search(event.target.value)
  }
  return [
    div(
      'acctStrip',
      accountStates.map((status, index) =>
        h('button', { 'data-a': 'accountFilter:' + index, class: status === s.status ? 'pick' : '' }, [
          tr(status || '全部账号'),
          h('b', selected.filter((a) => !status || a.state === status).length),
        ]),
      ),
    ),
    div('bar', [
      div('controls', [
        h(
          'select',
          {
            'aria-label': msg('筛选站点'),
            id: 'accountSite',
            value: s.pool,
            onChange: (event: Event) => {
              if (event.target instanceof HTMLSelectElement) s.select(event.target.value)
            },
          },
          [
            h('option', { value: '' }, msg('全部资源池')),
            ...data.pools.map((p) => h('option', { key: p.key, value: p.key }, p.name)),
          ],
        ),
        h('input', {
          type: 'search',
          placeholder: msg('账号、用途、岗位'),
          'aria-label': msg('搜索账号'),
          id: 'accountSearch',
          value: s.query,
          onInput: onQuery,
          onCompositionend: onQuery,
        }),
        button(msg('清除'), 'clearAccount', 'ghost'),
      ]),
      button(msg('资源占用'), 'rtab:4'),
    ]),
    ...pools.rows.map((pool) => {
      const index = data.pools.indexOf(pool)
      const rows = grouped.get(pool.key) ?? []
      const group = listing(s, rows, 'pool' + index, 8)
      const open = s.opened.has(pool.key) || (!!(searching || s.pool) && !s.closed.has(pool.key))
      const busy = rows.filter((a) => a.state === '占用中').length
      return h('section', { class: 'pooltree', key: pool.key }, [
        div('poolHead', [
          h('button', { class: 'opener ghost', 'aria-expanded': open, 'data-a': 'expandPool:' + index }, [
            s.icon('right'),
            h('span', [
              h('b', pool.name),
              h('small', pool.domain + (pool.name === pool.key ? '' : ' · ' + pool.key)),
            ]),
          ]),
          h(
            'small',
            s.language === 'en'
              ? rows.length + ' accounts · ' + busy + ' busy'
              : rows.length + ' 个账号　·　' + busy + ' 占用中',
          ),
          pool.web ? button(msg('＋ 新增账号'), 'poolAdd:' + index) : null,
        ]),
        open
          ? div('accountlist tablebox', [
              h('table', [
                h('thead', [
                  h(
                    'tr',
                    ['登录账号 / 用途', '状态', '占用岗位 / 任务', '操作'].map((label) => h('th', tr(label))),
                  ),
                ]),
                h(
                  'tbody',
                  group.rows.length
                    ? group.rows.map((account) => accountRow(account, data.accounts.indexOf(account)))
                    : [h('tr', [h('td', { colspan: 4 }, msg('没有匹配的账号'))])],
                ),
              ]),
            ])
          : null,
        open ? group.pager : null,
      ])
    }),
    pools.rows.length ? null : empty(msg('未找到匹配的资源池或账号')),
    pools.pager,
    h('p', msg('同一认证域中同名账号共享占用与停用状态。密码仅在新增或更换时输入。')),
  ]
}

function usage(s: ResourcesState, data: Resources) {
  const en = s.language === 'en'
  return [
    div('bar', [
      h('h2', msg('本机资源占用')),
      chip(msg('在途') + ' ' + data.jobs.length + ' / ' + data.limit),
    ]),
    meter(en ? 'Workers' : '执行者', data.jobs.length, data.limit),
    ...data.jobs.map((job, i) =>
      div('binding bar', [
        h('div', [
          h('b', tr(job.role) + ' · ' + job.title),
          h('p', job.project + (en ? ' · Since ' : '　') + s.date(job.since) + (en ? '' : ' 起')),
        ]),
        h('div', [
          h('small', msg('登录账号')),
          h('br'),
          job.account ? button(job.account, 'usageInfo:' + i, 'tiny pick') : en ? 'No account' : '未使用账号',
        ]),
      ]),
    ),
    data.jobs.length ? null : empty(msg('当前没有在途派工')),
    div('bar', [h('h2', msg('资源池概览')), button(msg('查看任务看板'), 'go:8')]),
    div(
      'assetGrid',
      data.pools.map((pool, i) => {
        const rows = data.accounts.filter((account) => account.pool === pool.key)
        const scope = data.projects
          .filter((project) => project.pool === pool.key)
          .map((p) => p.name)
          .join('、')
        const inUse = rows.filter((account) => account.state === '占用中')
        return h('div', { class: 'assetTile', key: pool.key }, [
          div('bar', [
            h('b', pool.name),
            div('controls', [
              button(msg('管理账号'), 'poolAccounts:' + i),
              pool.web ? button(msg('配置资源池'), 'configPool:' + i, 'tiny ghost') : null,
            ]),
          ]),
          h('small', pool.domain + ' · ' + (scope || msg('未绑定项目'))),
          meter(
            en ? 'In use / enabled accounts' : '同域占用 / 启用账号',
            inUse.length,
            rows.filter((a) => a.state !== '停用').length,
          ),
          h('div', [
            msg('可用') + ' ' + rows.filter((a) => a.state === '可用').length + ' · ',
            msg('待核实') + ' ' + rows.filter((a) => a.state === '待核实').length + ' · ',
            msg('浏览器规划 ') + pool.browsers,
          ]),
          ...inUse.map((a) =>
            div('bar', [
              button(a.login, 'accountInfo:' + data.accounts.indexOf(a), 'tiny pick'),
              h('span', a.role + ' · ' + a.title),
            ]),
          ),
        ])
      }),
    ),
  ]
}

function contents(s: ResourcesState, data: Resources) {
  switch (s.tab) {
    case 0:
      return projectCards(s, data)
    case 1:
      return poolCards(s, data)
    case 2:
      return { body: accountList(s, data), pager: null }
    case 3:
      return environmentCards(s, data)
    case 4:
      return { body: usage(s, data), pager: null }
    default:
      return { body: [], pager: null }
  }
}

export const ResourceCenter = defineComponent({
  name: 'ResourceCenter',
  props: { state: { type: Object as PropType<ResourcesState>, required: true } },
  setup(props) {
    return () => {
      const s = props.state,
        data = s.data
      if (!data || 'error' in data)
        return empty(
          data ? configErrorText(data, s.language) : '暂时无法读取本机配置，请检查调度台账和配置文件',
        )
      const { body, pager } = contents(s, data)
      return h('section', { class: 'box resbox' }, [
        div('bar tools line', [
          div(
            'tabs',
            resourceTabs.map((label, i) => button(label, 'rtab:' + i, i === s.tab ? 'sel' : '')),
          ),
          s.tab === 4
            ? button(msg('管理账号'), 'rtab:2', 'tiny', s.icon('bot'))
            : button('＋ 新增' + resourceLabels[s.tab], 'addResource', 'primary'),
        ]),
        div('stack pad15', [
          div('bar', [
            h('small', tr(descriptions[s.tab])),
            s.tab === 1 ? chip(msg('全机并行上限 ') + data.limit, 'dim') : null,
          ]),
          div(
            s.tab === 2 || s.tab === 4 ? 'stack' : 'assetGrid',
            body.length ? body : [empty(msg('暂无配置，请点击上方新增。'))],
          ),
          pager,
        ]),
      ])
    }
  },
})
