import { bindingIssue, assignmentKey, type RoleBinding } from '../../engine/binding-policy'
import { tr, msg, levelName, ui } from './i18n'
import { h, Fragment, render, type VNode, type VNodeChild } from 'vue'
import { skillLabel, engineeringToggle } from './guides'
import { icons } from '../shared'
import { Model } from '../model'
import type { Team, Group, TeamRole, Skill } from './contracts'
import type { Bot } from '../../host/types'
import { preset, type Authority } from '../../engine/authority'
import { ROLES } from '../../engine/labels'
import { authorityEditor } from './authority'

export interface OrganizationState {
  team: Team
  peerRoles?: RoleBinding[][]
  bots: Bot[]
  skills: Skill[]
  showEngineering?: boolean
  profile: boolean
  chosen: string
  draft: Group | TeamRole
  refreshRole?: () => void
  onAuthorityChange: (next: Authority) => void
  sub: number
  roles: boolean
  mobile: boolean
  drawer: boolean
  treeMode: number
  zoom: number
  collapsed: Set<string>
  query: string
}

const icon = (name: string) =>
  h(
    'svg',
    {
      class: 'ico',
      'aria-hidden': true,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 1.8,
      'stroke-linejoin': 'round',
      'stroke-linecap': 'round',
    },
    [h('path', { d: icons[name] })],
  )
const btn = (label: string, action: string, cls = '', symbol = '', title = '') =>
  h(
    'button',
    {
      type: 'button',
      'data-act': action,
      class: cls,
      title: title ? tr(title) : undefined,
      'aria-label': title ? tr(title) : undefined,
    },
    [symbol ? icon(symbol) : null, tr(label)],
  )
const search = (id: string, label: string, value = '') =>
  h('div', { class: 'search' }, [
    icon('search'),
    h('input', { id, type: 'search', placeholder: tr(label), 'aria-label': tr(label), value }),
  ])
const status = (r: TeamRole) => h('i', { class: ['dot', { off: !r.on || !r.bot }] })
function index(s: OrganizationState) {
  const byId = new Map(s.team.groups.map((g) => [g.id, g]))
  const paths = new Map<string, string[]>()
  function path(id: string): string[] {
    const cached = paths.get(id)
    if (cached) return cached
    const g = byId.get(id)
    const result = g ? [...path(g.parent), tr(g.name)] : []
    paths.set(id, result)
    return result
  }
  const children = (id: string) => s.team.groups.filter((g) => g.parent === id)
  const members = (id: string) => s.team.roles.filter((r) => r.group === id)
  const bot = (id: string) => s.bots.find((b) => b.id === id)?.name || tr(id ? '原绑定未找到' : '暂不绑定')
  const totals = new Map<string, number>()
  function total(id: string): number {
    if (!totals.has(id))
      totals.set(id, members(id).length + children(id).reduce((sum, g) => sum + total(g.id), 0))
    return totals.get(id)!
  }
  const avatar = (r: TeamRole) =>
    h('span', { class: 'avatar', style: { '--c': byId.get(r.group)?.color || '#3559d8' } }, [icon(r.icon)])
  return { path, bot, total, children, members, avatar }
}
type Index = ReturnType<typeof index>
function chart(s: OrganizationState, i: Index) {
  const lead = s.team.roles.find((r) => r.id === 'r0')
  const role = (r: TeamRole) =>
    h(
      'button',
      {
        key: r.id,
        draggable: true,
        'data-id': r.id,
        'data-act': 'role:' + r.id,
        class: ['person', { chosen: s.chosen === r.id, dim: !r.on }],
      },
      [
        i.avatar(r),
        h('span', [
          h('b', tr(r.name)),
          h('small', !r.on ? msg('已停用') : r.bot ? r.skills.length + msg(' 项能力') : msg('未绑定 Bot')),
        ]),
        status(r),
      ],
    )
  function cluster(g: Group): VNode {
    const folded = s.collapsed.has(g.id)
    const nodes = folded ? [] : [...i.children(g.id).map(cluster), ...i.members(g.id).map(role)]
    return h('div', { class: 'cluster', key: g.id }, [
      h(
        'div',
        {
          class: ['group', { chosen: s.chosen === g.id }],
          draggable: true,
          'data-id': g.id,
          'data-to': g.id,
          style: { '--c': g.color },
        },
        [
          h('button', { 'data-act': 'group:' + g.id }, [
            icon('folder'),
            h('b', tr(g.name)),
            h('em', i.total(g.id)),
          ]),
          btn('', 'fold:' + g.id, '', folded ? 'right' : 'chev', folded ? '展开' : '折叠'),
        ],
      ),
      folded
        ? null
        : h(
            'div',
            { class: 'children' },
            nodes.length
              ? nodes.map((n) => h('div', { key: n.key ?? undefined, class: 'branch' }, [n]))
              : [btn('添加岗位', 'newrole:' + g.id, 'ghost', 'plus')],
          ),
    ])
  }
  const roots = i.children('')
  return h('div', { class: 'scene', key: 'scene' }, [
    h('div', { class: 'drawing', style: { zoom: s.zoom } }, [
      h('svg', { class: 'wire', 'aria-hidden': true }),
      lead
        ? h('button', { 'data-act': 'role:r0', class: ['root', { chosen: s.chosen === lead.id }] }, [
            i.avatar(lead),
            h('span', [
              h('b', tr(lead.name)),
              h('small', msg('团队入口') + ' · ' + lead.skills.length + msg(' 项能力')),
            ]),
          ])
        : null,
      h('div', { class: 'branches', style: { '--count': roots.length } }, roots.map(cluster)),
    ]),
  ])
}
export function drawEdges(root: HTMLElement, zoom: number) {
  const drawing = root.querySelector('.drawing'),
    lead = root.querySelector('.root'),
    wire = root.querySelector<SVGSVGElement>('.wire')
  if (!drawing || !lead || !wire) return
  const rect = drawing.getBoundingClientRect(),
    r = lead.getBoundingClientRect()
  const x = (r.left + r.width / 2 - rect.left) / zoom,
    y = (r.bottom - rect.top) / zoom
  const nodes = [...drawing.querySelectorAll('.branches>.cluster>.group')].flatMap((el) => {
    const b = el.getBoundingClientRect(),
      u = (b.left + b.width / 2 - rect.left) / zoom,
      v = (b.top - rect.top) / zoom,
      dx = Math.sign(u - x) * 12
    const d = [
      'M',
      x,
      y,
      'V',
      y + 12,
      'Q',
      x,
      y + 24,
      x + dx,
      y + 24,
      'H',
      u - dx,
      'Q',
      u,
      y + 24,
      u,
      y + 36,
      'V',
      v,
    ].join(' ')
    return [
      h('path', { d, fill: 'none', stroke: '#afbfda', 'stroke-width': 1.5 }),
      h('circle', { cx: u, cy: v - 2, r: 3, fill: '#91a4c9' }),
    ]
  })
  render(h('g', nodes), wire, 'svg')
}
function directory(s: OrganizationState, i: Index) {
  const q = s.query.trim().toLowerCase()
  const row = (r: TeamRole, depth: number) =>
    h(
      'button',
      {
        key: r.id,
        draggable: r.id !== 'r0' ? true : undefined,
        'data-id': r.id !== 'r0' ? r.id : undefined,
        'data-act': 'role:' + r.id,
        style: { paddingLeft: Math.min(depth * 19 + 8, 85) + 'px' },
        class: { selected: s.chosen === r.id },
      },
      [i.avatar(r), tr(r.name), h('span', { style: { marginLeft: 'auto' } }, [status(r)])],
    )
  function branch(g: Group, depth: number): VNode {
    const folded = s.collapsed.has(g.id)
    return h(Fragment, { key: g.id }, [
      h(
        'div',
        {
          class: 'row',
          'data-to': g.id,
          style: { gap: '0', paddingLeft: Math.min(60, depth * 16) + 'px', '--c': g.color },
        },
        [
          h(
            'button',
            {
              'data-act': 'fold:' + g.id,
              class: 'ghost',
              style: { width: '26px' },
              title: tr(folded ? '展开' : '折叠'),
              'aria-label': tr(folded ? '展开' : '折叠'),
            },
            [icon(folded ? 'right' : 'chev')],
          ),
          h(
            'button',
            {
              class: ['groupRow', { selected: s.chosen === g.id }],
              'data-act': 'group:' + g.id,
              draggable: true,
              'data-id': g.id,
            },
            [icon('folder'), tr(g.name), h('small', i.total(g.id))],
          ),
        ],
      ),
      folded ? null : i.children(g.id).map((c) => branch(c, depth + 1)),
      folded ? null : i.members(g.id).map((r) => row(r, depth + 1)),
    ])
  }
  const found = q
    ? [
        ...s.team.groups
          .filter((g) => (g.name + ' ' + tr(g.name)).toLowerCase().includes(q))
          .map((g) => btn(i.path(g.id).join(' / '), 'group:' + g.id, 'ghost', 'folder')),
        ...s.team.roles
          .filter((r) => (r.name + ' ' + tr(r.name) + ' ' + i.bot(r.bot)).toLowerCase().includes(q))
          .map((r) => row(r, 0)),
      ]
    : [
        ...s.team.roles.filter((r) => r.id === 'r0').map((r) => row(r, 0)),
        ...i.children('').map((g) => branch(g, 0)),
      ]
  return h(
    'div',
    { class: 'list', key: 'list' },
    found.length ? found : [h('div', { class: 'empty' }, msg('没有匹配项'))],
  )
}
function inspector(s: OrganizationState, i: Index) {
  const d = s.draft,
    group = 'parent' in d,
    lead = s.chosen === 'r0'
  const exists = (group ? s.team.groups : s.team.roles).some((x) => x.id === s.chosen)
  const field = (name: string, content: VNode, wide = false) =>
    h('div', { class: ['field', { wide }] }, [h('span', tr(name)), content])
  const name = (ph: string) =>
    h('input', { 'data-bind': 'name', maxlength: 42, value: d.name, placeholder: tr(ph) })
  const pick = (key: string, value: string, symbol: string) =>
    h('button', { class: 'chooser', 'data-act': 'pick:' + key }, [
      h('span', [icon(symbol), tr(value)]),
      icon('chev'),
    ])
  const area = (key: string, value: string, ph: string) =>
    h('textarea', { 'data-bind': key, placeholder: tr(ph), value })
  const actions = (...buttons: VNode[]) => h('div', { class: 'wide dutyActions' }, buttons)
  const body: VNodeChild[] = []
  if (group) {
    body.push(
      field('分组名称', name('输入分组名称')),
      field('上级分组', pick('parent', i.path(d.parent).join(' / ') || '团队根节点', 'tree')),
      field(
        '分组颜色',
        h(
          'div',
          { class: 'row' },
          Model.palette.map((c, n) =>
            h(
              'button',
              {
                'aria-label': msg('颜色 ') + (n + 1),
                style: {
                  width: '24px',
                  height: '24px',
                  border: 0,
                  color: 'white',
                  padding: 0,
                  borderRadius: '50%',
                  background: c,
                },
                'data-act': 'color:' + n,
              },
              [c === d.color ? icon('check') : null],
            ),
          ),
        ),
      ),
      field(
        '组织层级',
        h('div', { class: 'chips' }, [
          h('span', { class: 'pill' }, levelName(i.path(d.parent).length + 1)),
          h('span', { class: 'tag' }, msg('直接派工')),
        ]),
      ),
      exists
        ? h('div', { class: 'row wide' }, [
            btn('子分组', 'newgroup:' + s.chosen, '', 'plus'),
            btn('岗位', 'newrole:' + s.chosen, '', 'plus'),
            h('div', { class: 'chooseOrder' }, [
              btn('', 'order:-1', 'ghost', 'up', '分组上移'),
              btn('', 'order:1', 'ghost', 'chev', '分组下移'),
            ]),
          ])
        : null,
      h('div', { class: 'tip' }, msg('组织层级仅用于分类。负责人直接联系执行岗位，分组不转发任务。')),
    )
  } else if (s.sub === 0) {
    body.push(
      field('岗位名称', name('填写岗位名称')),
      field(
        '所属分组',
        lead
          ? h('span', { class: 'tag' }, msg('团队入口'))
          : pick('group', i.path(d.group).join(' / ') || '选择分组', 'folder'),
      ),
      !lead
        ? field(
            msg('调度职能'),
            h(
              'select',
              {
                id: 'roleKey',
                class: 'chooser',
                value: d.roleKey || (ROLES.has(d.name) ? d.name : ''),
                onChange: (event: Event) => {
                  if (event.target instanceof HTMLSelectElement) {
                    d.roleKey = event.target.value
                    delete d.authority
                    if (['测试工程师', '代码审查工程师'].includes(assignmentKey(d))) delete d.allowShared
                    s.refreshRole?.()
                  }
                },
              },
              [
                !s.team.general ? h('option', { value: '' }, msg('按岗位名匹配')) : null,
                ...(s.team.general ? [h('option', { value: 'custom' }, msg('自定义执行岗'))] : []),
                ...[...ROLES]
                  .slice(1)
                  .filter(() => !s.team.general)
                  .map((value) => h('option', { value }, tr(value))),
              ],
            ),
            true,
          )
        : null,
      field('绑定 Orca Bot', pick('bot', i.bot(d.bot), 'bot'), true),
      !lead && !['测试工程师', '代码审查工程师'].includes(assignmentKey(d))
        ? h('label', { class: 'wide row' }, [
            h('input', {
              type: 'checkbox',
              id: 'allowShared',
              checked: !!d.allowShared,
              onChange: (e: Event) => {
                if (e.target instanceof HTMLInputElement) d.allowShared = e.target.checked
              },
            }),
            msg('允许此 Bot 兼任普通岗位'),
          ])
        : null,
      exists && d.on && !d.bot && (d.roleKey || d.name) === '代码审查工程师'
        ? actions(h('button', { 'data-a': 'reviewerOffer', class: 'tiny ghost' }, msg('申请创建审查 Bot')))
        : null,
      field('岗位职责', area('duty', d.duty, '描述工作范围与交付要求'), true),
      s.profile ? actions(btn(msg('使用通用模板'), 'profile', 'ghost hot')) : null,
      d.bot && exists
        ? actions(
            btn(msg('对比差异'), 'duty:compare', 'ghost hot'),
            btn(msg('从 Bot 导入'), 'duty:import', 'ghost hot'),
            btn(msg('应用到 Bot'), 'duty:apply', 'ghost hot'),
          )
        : h('small', { class: 'wide' }, msg('绑定 Bot 并保存后可同步职责')),
      h('div', { class: 'bar wide' }, [
        h('span', { class: 'sub' }, msg('已配置 ') + d.skills.length + msg(' 项能力')),
        btn('管理能力', 'sub:1', 'ghost hot', 'skill'),
      ]),
    )
  } else if (s.sub === 1) {
    body.push(
      s.team.general ? btn(engineeringToggle(s.showEngineering), 'showEngineering', 'tiny ghost wide') : null,
      h(
        'div',
        { class: 'checks' },
        s.skills.map((skill) =>
          h('label', { key: skill.id }, [
            h('input', { type: 'checkbox', 'data-skill': skill.id, checked: d.skills.includes(skill.id) }),
            skillLabel(skill),
          ]),
        ),
      ),
    )
  } else if (s.sub === 3 && s.team.general && !lead) {
    body.push(
      h(
        'p',
        { class: 'wide' },
        ui(
          '执行岗按已发布的流程节点接单。业务决策交给团队负责人，人工确认节点由用户本人处理。',
          'Contributors follow published steps. The lead handles decisions. Human approvals remain with the user.',
        ),
      ),
    )
  } else if (s.sub === 3) {
    const role = assignmentKey(d).trim()
    body.push(
      h('div', { class: 'wide roleAuthority' }, [
        !ROLES.has(role)
          ? h('p', { class: 'authorityWarning' }, msg('请先指定调度职能，当前岗位不会获得调度权限。'))
          : null,
        authorityEditor(d.authority ?? preset(0, role), role, s.onAuthorityChange),
        h('div', { class: 'authorityPublish' }, [
          h(
            'p',
            d.on
              ? msg('先保存岗位，再发布整个团队的授权。仅已启用岗位对后续新需求生效，已有需求保持原设置。')
              : msg('此岗位已停用。启用并保存后，再发布整个团队的授权，仅对后续新需求生效。'),
          ),
          h('button', { type: 'button', 'data-a': 'publishAuthority' }, msg('发布团队授权')),
        ]),
      ]),
    )
  } else {
    body.push(
      field('交付标准', area('delivery', d.delivery || '', '填写交付物、验收条件和回执要求'), true),
      field(
        '协作岗位',
        h(
          'div',
          { class: 'checks' },
          s.team.roles
            .filter((r) => r.id !== s.chosen)
            .map((r) =>
              h('label', { key: r.id }, [
                h('input', {
                  type: 'checkbox',
                  'data-peer': r.id,
                  checked: d.peers?.includes(r.id) ?? false,
                }),
                tr(r.name),
              ]),
            ),
        ),
        true,
      ),
    )
  }
  const hint = group
    ? i.total(s.chosen) + msg(' 个岗位 · ') + i.children(s.chosen).length + msg(' 个子分组')
    : lead
      ? msg('团队入口')
      : i.path(d.group).join(' / ') || msg('尚未分组')
  return h(Fragment, [
    s.drawer && s.mobile ? h('div', { class: 'shade', 'data-act': 'cancel' }) : null,
    h('section', { class: ['panel inspector', { open: s.drawer }] }, [
      h('div', { class: 'cap bar' }, [
        h('h3', tr(group ? '分组设置' : '岗位详情')),
        h('div', { class: 'row' }, [
          !group && !lead && exists ? btn('', 'copy', 'ghost', 'copy', '复制岗位') : null,
          h(
            'button',
            {
              class: 'ghost close',
              style: { display: 'none' },
              'data-act': 'cancel',
              title: msg('关闭'),
              'aria-label': msg('关闭'),
            },
            [icon('close')],
          ),
        ]),
      ]),
      h('div', { class: 'identity' }, [
        group ? h('span', { class: 'avatar', style: { '--c': d.color } }, [icon('folder')]) : i.avatar(d),
        h('div', [h('h2', tr(d.name || (group ? '新增分组' : '新增岗位'))), h('small', hint)]),
        !group && !lead
          ? h('button', {
              class: 'switch',
              role: 'switch',
              'aria-label': msg('本团队启用'),
              title: msg('本团队启用'),
              'aria-checked': d.on,
              'data-act': 'switch',
            })
          : null,
      ]),
      group
        ? null
        : h(
            'div',
            { class: 'tabs' },
            ['基本信息', '能力配置', '协作规范', msg('决策授权')].map((label, n) =>
              btn(label, 'sub:' + n, s.sub === n ? 'on' : ''),
            ),
          ),
      h('div', { class: 'fields', key: s.chosen + ':' + s.sub }, body),
      h('div', { class: 'actions' }, [
        !lead && exists
          ? h(
              'button',
              {
                'data-act': 'remove',
                class: 'danger ghost',
                style: { marginRight: 'auto' },
                title: msg('删除'),
                'aria-label': msg('删除'),
              },
              [icon('trash')],
            )
          : null,
        btn('取消', 'cancel'),
        btn('保存修改', 'save', 'primary', 'save'),
      ]),
    ]),
  ])
}
export function Organization({ state: s }: { state: OrganizationState }) {
  const i = index(s),
    list = s.roles || s.treeMode || s.query
  const summary =
    s.team.groups.length +
    msg(' 个分组　·　') +
    s.team.roles.length +
    msg(' 个岗位　·　') +
    s.team.roles.filter((r) => r.on).length +
    msg(' 个启用')
  return h(Fragment, [
    h('div', { id: 'pop', onVnodeBeforeUnmount: (v) => render(null, v.el as HTMLElement) }),
    h('div', { class: 'bar headline' }, [
      h('small', summary),
      h('div', { class: 'row' }, [
        !s.team.general && !s.roles ? btn('', 'resetGroups', 'ghost', 'reset', '恢复默认分组') : null,
        !s.team.general && s.roles && !s.team.roles.some((r) => (r.roleKey || r.name) === '代码审查工程师')
          ? btn(msg('加入审查岗'), 'newreviewer', '', 'plus')
          : null,
        s.roles ? h('button', { 'data-a': 'publishScope', class: 'ghost' }, msg('发布绑定')) : null,
        btn('新增分组', 'newgroup:', '', 'plus'),
        btn('新增岗位', 'newrole:', 'primary', 'plus'),
      ]),
    ]),
    h('div', { class: s.roles ? 'directory' : 'shell', 'aria-label': msg('团队组织与岗位') }, [
      h('section', { class: 'panel' }, [
        h('div', { class: 'toolbar bar' }, [
          !s.roles
            ? h('div', { class: 'seg' }, [
                btn(msg(' 架构图'), 'mode:0', s.treeMode === 0 ? 'on' : '', 'tree'),
                btn(msg(' 层级列表'), 'mode:1', s.treeMode === 1 ? 'on' : '', 'list'),
              ])
            : null,
          search('q', '查找岗位或分组', s.query),
          !s.roles
            ? btn(
                s.collapsed.size ? '全部展开' : '全部折叠',
                'foldall',
                'ghost',
                s.collapsed.size ? 'chev' : 'up',
              )
            : null,
        ]),
        list ? directory(s, i) : chart(s, i),
        h('div', { class: 'orgFoot bar' }, [
          h('div', { class: 'row' }, [
            h('i', { class: 'dot' }),
            ' ' + msg('已启用') + '　',
            h('i', { class: 'dot off' }),
            ' ' + msg('未启用或未绑定'),
          ]),
          list
            ? null
            : h('div', { class: 'row' }, [
                btn('', 'minus', 'ghost', 'minus', '缩小'),
                h('strong', Math.round(s.zoom * 100) + '%'),
                btn('', 'plus', 'ghost', 'plus', '放大'),
                btn('', 'fit', 'ghost', 'fit', '适应画布'),
              ]),
        ]),
      ]),
      inspector(s, i),
    ]),
  ])
}

export function bindingMessage(issue: NonNullable<ReturnType<typeof bindingIssue>>) {
  return issue === 'entry'
    ? msg('入口 Bot 不能兼任执行岗位')
    : issue === 'shared'
      ? msg('其他岗位已占用，需显式允许兼任')
      : msg('独立测试和代码审查须单独绑定')
}
export function showOptions(s: OrganizationState, id: string, target: HTMLElement, pop: HTMLElement) {
  const i = index(s),
    d = s.draft,
    selected = 'parent' in d ? d.parent : id === 'group' ? d.group : d.bot
  const rect = target.getBoundingClientRect(),
    w = Math.min(innerWidth - 20, Math.max(255, rect.width))
  const option = (key: string, label: string, depth = 0, reason = '') =>
    h(
      'button',
      {
        disabled: !!reason,
        title: reason || undefined,
        'data-act': 'set:' + id + ':' + encodeURIComponent(key),
        style: { paddingLeft: Math.min(depth * 16 + 8, 80) + 'px' },
        class: { selected: key === selected },
      },
      [
        icon(id === 'bot' ? 'bot' : 'folder'),
        label,
        reason ? h('small', reason) : null,
        selected === key ? icon('check') : null,
      ],
    )
  function paint(value = '') {
    const q = value.trim().toLowerCase()
    const results: VNode[] = []
    function branch(parent: string, depth: number) {
      for (const g of i.children(parent)) {
        if (g.id === s.chosen) continue
        if ((g.name + ' ' + tr(g.name)).toLowerCase().includes(q))
          results.push(option(g.id, q ? i.path(g.id).join(' / ') : tr(g.name), q ? 0 : depth))
        branch(g.id, depth + 1)
      }
    }
    if (id === 'bot') {
      if (!q) results.push(option('', msg('暂不绑定')))
      if ('bot' in d)
        for (const b of s.bots) {
          if (!b.name.toLowerCase().includes(q)) continue
          const issue = bindingIssue({ ...d, on: true, bot: b.id }, s.team.roles, s.peerRoles ?? [])
          const reason = b.paused
            ? msg('已暂停')
            : s.bots.some((o) => o.id !== b.id && o.name === b.name)
              ? msg('同名冲突')
              : issue
                ? bindingMessage(issue)
                : ''
          results.push(option(b.id, b.name, 0, reason))
        }
    } else {
      if (id === 'parent' && !q) results.push(option('', msg('团队根节点')))
      branch('', 0)
    }
    render(
      h(
        'section',
        {
          class: 'picker',
          style: { width: w + 'px', left: Math.max(10, Math.min(innerWidth - w - 10, rect.left)) + 'px' },
        },
        [
          search('filter', id === 'bot' ? '搜索 Bot' : '搜索分组', value),
          h(
            'div',
            { id: 'options' },
            results.length ? results : [h('div', { class: 'empty' }, msg('无匹配项'))],
          ),
        ],
      ),
      pop,
    )
    const menu = pop.querySelector<HTMLElement>('.picker')!
    const height = menu.offsetHeight
    menu.style.top =
      Math.max(6, rect.bottom + height + 10 > innerHeight ? rect.top - height - 5 : rect.bottom + 5) + 'px'
  }
  paint()
  const filter = pop.querySelector<HTMLInputElement>('#filter')!
  filter.focus()
  filter.oninput = () => paint(filter.value)
  pop.querySelector('.selected')?.scrollIntoView({ block: 'nearest' })
}
