import { configErrorText } from '../../engine/config-errors'
import { tr, msg } from './i18n'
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
  const active = s.workflow?.active
  return h('section', { class: 'workflowStatus line' }, [
    h('div', { role: 'status' }, [
      h('b', msg('后续交付任务')),
      h(
        'span',
        !s.workflow
          ? msg('状态不可用，请刷新重试。')
          : active
            ? [tr(active.team), tr(active.name), active.revision].join(' / ')
            : msg('未启用流程模板'),
      ),
      s.workflow?.error ? h('p', { role: 'alert' }, configErrorText(s.workflow, s.language)) : null,
    ]),
    s.workflow && !s.editing
      ? controls([
          button(active ? msg('替换为当前流程') : msg('启用当前流程'), 'activateFlow', 'tiny', s.busy),
          active ? button(msg('停用流程'), 'deactivateFlow', 'tiny ghost', s.busy) : null,
        ])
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
          preset ? null : button(msg('删除'), 'dropFlow', 'ghost bad'),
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
      options.map((label, i) => h('option', { value: i }, tr(label))),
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
                { key: role.id, value: role.id },
                tr(role.name) + (role.on ? '' : ' · ' + msg('已停用')),
              ),
            ),
          ),
        ),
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

export const Workflows = defineComponent({
  name: 'WorkflowEditor',
  props: { state: { type: Object as PropType<WorkflowState>, required: true } },
  setup(props) {
    return () => {
      const s = props.state
      return h('section', { class: 'box' }, [
        h('div', { class: 'wftop line' }, [
          ...s.team.defs.map((flow, i) =>
            button(flow.name, 'flow:' + i, 'tiny ' + (i === s.index ? 'pick' : 'ghost')),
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
