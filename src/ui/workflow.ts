import {
  workflowModes,
  workflowScopes,
  type WorkflowMode,
  type WorkflowScope,
} from '../../engine/workflow-policy'
import { activeRule, modeText, scopeText, ruleText } from './workflow-labels'
import { labels as labelList, labelFilter, LabelEditor } from './labels'
import { roleKey } from '../../engine/role-binding'
import { configErrorText } from '../../engine/config-errors'
import { ui, tr, msg } from './i18n'
import { defineComponent, h, type PropType, type VNode, type VNodeChild } from 'vue'
import type { Language, Team, Step, Workflow, WorkflowStatus } from './contracts'

export interface WorkflowState {
  language: Language
  team: Team
  current: Workflow
  editing: boolean
  index: number
  row: number
  column: number
  defaultCount: number
  workflow: WorkflowStatus | null
  ready: boolean
  mode: WorkflowMode
  tag: string
  selectTag: (s: string) => void
  editTags: (s: string) => void
  scope: WorkflowScope
  selectRule: (mode: WorkflowMode, scope: WorkflowScope) => void
  busy: boolean
  roleAvatar: (icon: string) => VNodeChild
  arrow: VNodeChild
  update: (patch: Partial<Step>, title?: string) => void
}

const kinds = ['执行任务', '人工确认', '独立验收']
const replies = ['交原岗调整', '负责人裁决', '暂缓并保留进度']
const button = (label: string, action: string, cls = '', disabled = false) =>
  h('button', { 'data-a': action, class: cls, disabled }, tr(label))
const controls = (children: (VNode | null)[]) => h('div', { class: 'controls' }, children)
const field = (name: string, control: VNode) => h('label', { class: 'field' }, [tr(name), control])
const input = (set: (value: string) => void) => (event: Event) => {
  const target = event.target
  if (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  )
    set(target.value)
}

function workflowStatus(s: WorkflowState) {
  const policy = s.workflow
  if (s.team.general) {
    const selected = s.tag ? policy?.tagged?.[s.tag] : policy?.active
    const rules = Object.entries(policy?.tagged ?? {})
    const choices = [...(s.current.tags ?? []), ...(s.tag ? [s.tag] : [])]
    const canBind = !s.tag || !!s.current.tags?.includes(s.tag)
    return h('section', { class: 'workflowStatus businessStatus line' }, [
      h('div', { class: 'businessHeading' }, [
        h('b', msg('业务流程')),
        h(
          'small',
          ui(
            '指定标签时精确匹配，否则使用默认流程。',
            'Explicit tags match exactly. Otherwise the default applies.',
          ),
        ),
      ]),
      !s.editing
        ? labelFilter(
            'flowTag',
            msg('流程标签'),
            ui('默认流程', 'Default workflow'),
            choices,
            s.tag,
            s.selectTag,
          )
        : null,
      h('div', { class: 'businessSelection', role: 'status' }, [
        h('span', (s.tag ? s.tag : ui('默认流程', 'Default workflow')) + ' → '),
        h('b', !policy ? msg('状态不可用，请刷新重试。') : (selected?.name ?? ui('未设置', 'Unset'))),
        policy?.error ? h('p', { role: 'alert' }, configErrorText(policy, s.language)) : null,
      ]),
      !s.editing
        ? controls([
            button(msg('启用当前流程'), 'activateFlow', 'tiny primary', !policy || s.busy || !canBind),
            selected ? button(msg('停用流程'), 'deactivateFlow', 'tiny', s.busy) : null,
          ])
        : null,
      rules.length
        ? h('details', { class: 'businessRules', key: s.index }, [
            h('summary', ui('标签映射', 'Tag mappings') + ' · ' + rules.length),
            h(
              'div',
              { class: 'businessRuleList' },
              rules.map(([tag, rule]) =>
                h(
                  'button',
                  {
                    class: 'tagRule ghost',
                    type: 'button',
                    key: tag,
                    disabled: s.editing || s.busy,
                    'aria-pressed': s.tag === tag,
                    onClick: (event: MouseEvent) => {
                      const details = (event.currentTarget as HTMLElement).closest('details')
                      if (details) {
                        details.open = false
                        details.querySelector('summary')?.focus({ preventScroll: true })
                      }
                      s.selectTag(tag)
                    },
                  },
                  [labelList([tag]), h('small', '→'), h('span', rule.name)],
                ),
              ),
            ),
          ])
        : null,
    ])
  }
  const current = policy ? activeRule(policy, s.scope) : undefined
  const rules = policy ? workflowScopes.filter((k) => activeRule(policy, k) !== undefined) : []
  const smart = s.mode === 'smart'
  const help = smart
    ? msg('按原有 SOP 调度，不套用模板。')
    : s.mode === 'strict'
      ? msg('按阶段派工。跳过普通节点需要本人逐项同意，人工确认、审查与独立验收不可跳过。')
      : msg('可临时协作。省略普通节点须记录理由，人工确认、审查与独立验收保留。')
  return h('section', { class: 'workflowStatus line' }, [
    h('div', { role: 'status' }, [
      h('b', msg('已发布规则')),
      !s.ready
        ? h(
            'p',
            { role: 'alert' },
            msg('本机调度脚本尚未与插件同步。新规则需在能力中心同步脚本后才能可靠执行。'),
          )
        : null,
      !policy
        ? h('span', msg('状态不可用，请刷新重试。'))
        : rules.length
          ? rules.map((k) => h('span', { key: k, class: { applied: k === s.scope } }, ruleText(policy, k)))
          : h('span', msg('未设置模板，使用智能调度。')),
      policy?.error ? h('p', { role: 'alert' }, configErrorText(policy, s.language)) : null,
    ]),
    policy && !s.editing
      ? h('div', { class: 'workflowRules' }, [
          field(
            '适用需求',
            h(
              'select',
              {
                id: 'flowScope',
                disabled: s.busy,
                value: s.scope,
                onChange: input((v) => {
                  const scope = workflowScopes.find((k) => k === v)
                  if (scope) s.selectRule(s.mode, scope)
                }),
              },
              workflowScopes.map((k) => h('option', { value: k }, scopeText(k))),
            ),
          ),
          field(
            '执行模式',
            h(
              'select',
              {
                id: 'flowMode',
                disabled: s.busy,
                value: s.mode,
                onChange: input((v) => {
                  const mode = workflowModes.find((k) => k === v)
                  if (mode) s.selectRule(mode, s.scope)
                }),
              },
              workflowModes.map((k) => h('option', { value: k }, modeText(k))),
            ),
          ),
          h('small', help),
          controls([
            button(
              smart
                ? msg('设为智能调度')
                : current !== undefined
                  ? msg('替换为当前流程')
                  : msg('启用当前流程'),
              'activateFlow',
              'tiny primary',
              s.busy,
            ),
            current !== undefined
              ? button(
                  s.scope === 'default' ? msg('停用流程') : msg('移除场景规则'),
                  'deactivateFlow',
                  'tiny ghost',
                  s.busy,
                )
              : null,
          ]),
        ])
      : null,
    !s.editing
      ? h(
          'small',
          msg(
            '按受理信息匹配。专项测试单独配置，交付优先匹配大需求或高风险、指定类型、小改，最后使用默认交付。',
          ),
        )
      : null,
  ])
}

function header(s: WorkflowState) {
  const { current, editing, index } = s
  const preset = index < s.defaultCount
  return h('div', { class: 'bar pad15 line' }, [
    controls([
      editing
        ? h('input', {
            id: 'draftTitle',
            'aria-label': msg('流程名称'),
            maxlength: 40,
            value: current.name,
            onInput: input((v) => s.update({}, v)),
          })
        : h('b', tr(current.name)),
      h('span', { class: 'chip ' + (editing ? 'warn' : preset ? 'dim' : 'ok') }, [
        h('i', { class: 'light' }),
        tr(editing ? '编辑中' : preset ? '默认模板' : '自定义'),
      ]),
      editing
        ? h(LabelEditor, {
            id: 'flowTags',
            label: msg('流程标签'),
            value: current.tags?.join(', ') ?? '',
            change: s.editTags,
          })
        : labelList(current.tags),
      h('small', current.steps.length + msg(' 个阶段')),
    ]),
    editing
      ? controls([
          button(msg('取消编辑'), 'cancelFlow', 'ghost'),
          button(msg('保存流程'), 'saveFlow', 'primary'),
        ])
      : controls([
          button(msg('复制为新流程'), 'cloneFlow', preset ? 'primary' : ''),
          preset ? null : button(msg('编辑流程'), 'editFlow', 'primary'),
          preset || s.team.defs.length === 1 ? null : button(msg('删除'), 'dropFlow', 'ghost bad'),
        ]),
  ])
}

function stages(s: WorkflowState) {
  return h(
    'div',
    { class: 'dots stages' },
    s.current.steps.map((group, i) =>
      h('div', { class: 'stepbox', key: i }, [
        h('div', { class: ['cluster', { many: group.length > 1 }] }, [
          group.length > 1 ? h('small', msg('并行执行 · 全部完成后继续')) : null,
          ...group.map((step, j) => {
            const role = s.team.roles.find((r) => r.id === step.owner)
            return h(
              'button',
              {
                key: j,
                class: ['stage', { activecard: s.row === i && s.column === j }],
                'data-a': 'choose:' + i + ':' + j,
              },
              [
                s.roleAvatar(step.kind === 1 ? 'lead' : role?.icon || 'lead'),
                h('span', { class: 'grow' }, [
                  h('b', tr(step.label || '未命名')),
                  h('small', tr(step.kind === 1 ? '用户确认' : role?.name || '未配置')),
                ]),
                s.arrow,
              ],
            )
          }),
        ]),
      ]),
    ),
  )
}

function settings(s: WorkflowState) {
  const en = s.language === 'en'
  const group = s.current.steps[s.row],
    step = group[s.column]
  const approval = step.kind === 1,
    last = s.row === s.current.steps.length - 1
  const owner = s.team.roles.find((r) => r.id === step.owner)
  const disabled = !s.editing
  const select = (id: string, options: string[], key: 'kind' | 'fail') =>
    h(
      'select',
      {
        id,
        disabled,
        value: String(step[key]),
        onChange: input((v) => s.update({ [key]: Number(v) })),
      },
      options.map((label, i) =>
        h('option', { value: i, disabled: s.team.general && key === 'kind' && i === 2 }, tr(label)),
      ),
    )
  return h('div', { class: 'setting' }, [
    h('div', { class: 'bar' }, [h('h2', msg('节点设置')), h('small', msg('阶段 ') + (s.row + 1))]),
    field(
      '节点名称',
      h('input', {
        id: 'nodeName',
        maxlength: 40,
        value: disabled ? tr(step.label) : step.label,
        disabled,
        onInput: input((label) => s.update({ label })),
      }),
    ),
    field('节点类型', select('nodeKind', kinds, 'kind')),
    approval
      ? h('p', msg('需要用户本人确认'))
      : field(
          '执行岗位',
          h(
            'select',
            {
              id: 'nodeOwner',
              value: step.owner,
              disabled,
              onChange: input((owner) => s.update({ owner })),
            },
            s.team.roles.map((role) =>
              h(
                'option',
                { key: role.id, value: role.id, disabled: s.team.general && role.id === 'r0' },
                tr(role.name) + (role.on ? '' : ' · ' + msg('已停用')),
              ),
            ),
          ),
        ),
    s.team.general && step.kind === 0 && owner
      ? field(
          ui('本节点需要的 Skill', 'Required Skill'),
          h(
            'select',
            {
              id: 'nodeSkill',
              disabled,
              value: step.skill ?? '',
              onChange: input((value) => s.update({ skill: value || undefined })),
            },
            [
              h('option', { value: '' }, ui('使用岗位已挂载能力', 'Use mounted role Skills')),
              step.skill && !owner.skills.includes(step.skill)
                ? h(
                    'option',
                    { value: step.skill, disabled: true },
                    step.skill + ui(' · 需重新配置', ' · Configure for this role'),
                  )
                : null,
              ...owner.skills.map((id) => h('option', { value: id }, id)),
            ],
          ),
        )
      : null,
    s.team.general && step.kind === 0 && owner
      ? h('label', { class: 'row' }, [
          h('input', {
            type: 'checkbox',
            id: 'nodeReviewOnly',
            checked: !!step.reviewOnly,
            disabled,
            onChange: (e: Event) => {
              if (e.target instanceof HTMLInputElement) s.update({ reviewOnly: e.target.checked })
            },
          }),
          ui('仅审核，不承担上游修订', 'Review only · exclude from upstream revisions'),
        ])
      : null,
    step.kind === 0 && owner && ['前端工程师', '后端工程师'].includes(roleKey(owner))
      ? h('label', { class: 'row' }, [
          h('input', {
            type: 'checkbox',
            id: 'nodeJoint',
            checked: !!step.acceptJoint,
            disabled,
            onChange: (e: Event) => {
              if (e.target instanceof HTMLInputElement) s.update({ acceptJoint: e.target.checked })
            },
          }),
          msg('允许同岗联调回执完成此节点'),
        ])
      : null,
    field(
      '要交付的内容',
      h('textarea', {
        id: 'nodeWork',
        maxlength: 400,
        disabled,
        value: disabled ? tr(step.work) : step.work,
        onInput: input((work) => s.update({ work })),
      }),
    ),
    h(
      'p',
      msg(
        '系统核对完成记录和审批。验收失败、审查返工或人工退回时，暂缓策略会在裁决后暂停。派工与裁决由负责人执行。',
      ),
    ),
    field(approval ? '不同意时' : '未通过时', select('nodeFail', replies, 'fail')),
    h(
      'p',
      en
        ? (approval ? 'On approval' : 'On completion') +
            (last ? ', finish the workflow.' : ', continue to the next stage.') +
            (group.length > 1 ? ' All parallel steps must finish.' : '')
        : (approval ? '同意' : '完成') +
            '后' +
            (last ? '结束流程' : '进入下一阶段') +
            (group.length > 1 ? '，需同组岗位全部完成' : '') +
            '。',
    ),
    s.editing
      ? controls([
          button(msg('上移'), 'upStep'),
          button(msg('下移'), 'downStep'),
          button(msg('删除节点'), 'rmStep', 'bad'),
        ])
      : h(
          'div',
          { class: 'rule' },
          tr(s.index < s.defaultCount ? '复制后可自由调整默认步骤' : '点击编辑流程即可修改节点') +
            msg('，不会改变历史回放。'),
        ),
  ])
}

function revealFlow(button: HTMLElement) {
  const list = button.parentElement
  if (!list) return
  const top = button.offsetTop
  if (top < list.scrollTop) list.scrollTop = top
  else if (top + button.offsetHeight > list.scrollTop + list.clientHeight)
    list.scrollTop = top + button.offsetHeight - list.clientHeight
}
export const Workflows = defineComponent({
  name: 'WorkflowEditor',
  props: { state: { type: Object as PropType<WorkflowState>, required: true } },
  setup(props) {
    return () => {
      const s = props.state
      return h('section', { class: 'box' }, [
        h('div', { class: 'wftop line' }, [
          h(
            'div',
            { class: 'flowChoices' },
            s.team.defs.map((flow, i) =>
              h(
                'button',
                {
                  key: i,
                  'data-a': 'flow:' + i,
                  class: 'tiny ' + (i === s.index ? 'pick' : 'ghost'),
                  title: tr(flow.name),
                  'aria-pressed': i === s.index,
                  onVnodeMounted: ({ el }) => {
                    if (i === s.index && el instanceof HTMLElement) revealFlow(el)
                  },
                  onVnodeUpdated: ({ el }, prev) => {
                    if (i === s.index && !prev?.props?.['aria-pressed'] && el instanceof HTMLElement)
                      revealFlow(el)
                  },
                },
                tr(flow.name),
              ),
            ),
          ),
          h(
            'button',
            {
              'aria-label': msg('新增自定义流程'),
              title: msg('新增自定义流程'),
              'data-a': 'newFlow',
              class: 'add',
            },
            '＋',
          ),
        ]),
        workflowStatus(s),
        header(s),
        h('div', { class: 'designer' }, [stages(s), settings(s)]),
        h('div', { class: 'bar wfactions' }, [
          h(
            'span',
            { class: 'mini' },
            tr(
              s.editing
                ? '选中节点后，在当前阶段添加并行成员或插入下一阶段。'
                : '顶部「＋」可从空白或已有模板开始。保存到插件的团队配置，不会派工。',
            ),
          ),
          s.editing
            ? controls([
                button(msg('＋ 并行节点'), 'peerStep'),
                button(msg('＋ 后续阶段'), 'addStep', 'primary'),
              ])
            : null,
        ]),
      ])
    }
  },
})
