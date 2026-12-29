import { h, type VNode } from 'vue'
import { levelLabel, permitted, preset, scopeLabel, scopes, type Authority } from '../../engine/authority'
import { LEAD } from '../../engine/labels'
import { language } from './i18n'

export function authorityEditor(value: Authority, role: string, onChange: (next: Authority) => void): VNode {
  const en = language === 'en'
  const text = (zh: string, english: string) => (en ? english : zh)
  const descriptions = [
    text('职责内常规工作照常执行，决策交由人工确认。', 'Routine work continues. People confirm decisions.'),
    text('仅自主处理低风险、可逆的事项。', 'Decide only low-risk, reversible matters.'),
    text('自主处理授权范围内全部可委托事项。', 'Decide all delegable matters within the selected scope.'),
  ]
  const allowed = permitted(role, value.level)
  const selected = allowed.filter((scope) => value.scopes.includes(scope))
  const available = permitted(role, 2)
  return h('div', { class: 'authorityEditor' }, [
    h('div', { class: 'authorityHead' }, [
      h('b', text('授权等级', 'Authority level')),
      h(
        'button',
        {
          type: 'button',
          'data-authority-reset': '',
          class: 'ghost hot',
          disabled: value.level === 0,
          onClick: () => onChange(preset(0, role)),
        },
        text('恢复默认（L0）', 'Reset to L0'),
      ),
    ]),
    h(
      'div',
      { class: 'authorityLevels' },
      ([0, 1, 2] as const).map((level) =>
        h(
          'button',
          {
            key: level,
            type: 'button',
            'data-authority-level': level,
            'aria-pressed': value.level === level,
            onClick: () => {
              if (level !== value.level) onChange(preset(level, role))
            },
          },
          [h('b', levelLabel(level, en)), h('small', descriptions[level])],
        ),
      ),
    ),
    h('div', { class: 'authorityHead' }, [
      h('b', text('可自主决策的类别', 'Delegated decisions')),
      h(
        'small',
        { 'aria-live': 'polite' },
        allowed.length
          ? selected.length + ' / ' + allowed.length + text(' 已选', ' selected')
          : text('需人工决策', 'Human decisions only'),
      ),
    ]),
    h(
      'div',
      { class: 'authorityScopes' },
      scopes.map((scope) => {
        const enabled = allowed.includes(scope)
        const checked = selected.includes(scope)
        const reason = !available.includes(scope)
          ? text('超出本岗位权限', 'Outside this role’s authority')
          : text('当前等级不可选', 'Unavailable at this level')
        return h('label', { key: scope, title: enabled ? undefined : reason }, [
          h('input', {
            type: 'checkbox',
            'data-authority-scope': scope,
            disabled: !enabled,
            checked,
            onChange() {
              if (!enabled) return
              const next = checked ? selected.filter((key) => key !== scope) : [...selected, scope]
              onChange({ level: value.level, scopes: next })
            },
          }),
          scopeLabel(scope, en),
        ])
      }),
    ),
    h(
      'small',
      text(
        '切换等级会选中该岗位在新等级下的全部可选类别。灰色类别受岗位或等级限制，只有 L2 研发总负责人可受托审批。',
        'Changing levels selects all available categories. Dimmed categories are restricted by role or level. Only an L2 engineering lead can receive delegated approvals.',
      ),
    ),
    h('div', { class: 'authorityBoundary' }, [
      h(
        'b',
        role === LEAD
          ? text('超出授权范围时，由用户决定', 'Ask the user for decisions outside this scope')
          : selected.length
            ? text(
                '超出授权范围时，上报原需求负责人',
                'Escalate other decisions to the original request owner',
              )
            : text('未授权自主决策，需上报原需求负责人', 'All decisions go to the original request owner'),
      ),
      h(
        'p',
        text(
          '用户或项目要求的审批、Jenkins / K8s 更新、不可逆操作、放宽验收标准和改变核心需求始终需要人工确认。',
          'User or project approval rules, Jenkins / K8s updates, irreversible actions, weaker acceptance criteria and changes to core requirements always require human approval.',
        ),
      ),
    ]),
  ])
}
