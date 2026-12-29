import { language, msg } from './i18n'
import { h, type VNode } from 'vue'
import { levelLabel, permitted, preset, scopeLabel, scopes, type Authority } from '../../engine/authority'
import { LEAD } from '../../engine/labels'

export function authorityEditor(value: Authority, role: string, onChange: (next: Authority) => void): VNode {
  const en = language === 'en'

  const descriptions = [
    msg('职责内常规工作照常执行，决策交由人工确认。'),
    msg('仅自主处理低风险、可逆的事项。'),
    msg('自主处理授权范围内全部可委托事项。'),
  ]
  const allowed = permitted(role, value.level)
  const selected = allowed.filter((scope) => value.scopes.includes(scope))
  const available = permitted(role, 2)
  return h('div', { class: 'authorityEditor' }, [
    h('div', { class: 'authorityHead' }, [
      h('b', msg('授权等级')),
      h(
        'button',
        {
          type: 'button',
          'data-authority-reset': '',
          class: 'ghost hot',
          disabled: value.level === 0,
          onClick: () => onChange(preset(0, role)),
        },
        msg('恢复默认（L0）'),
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
      h('b', msg('可自主决策的类别')),
      h(
        'small',
        { 'aria-live': 'polite' },
        allowed.length ? selected.length + ' / ' + allowed.length + msg(' 已选') : msg('需人工决策'),
      ),
    ]),
    h(
      'div',
      { class: 'authorityScopes' },
      scopes.map((scope) => {
        const enabled = allowed.includes(scope)
        const checked = selected.includes(scope)
        const reason = !available.includes(scope) ? msg('超出本岗位权限') : msg('当前等级不可选')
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
      msg(
        '切换等级会选中该岗位在新等级下的全部可选类别。灰色类别受岗位或等级限制，只有 L2 研发总负责人可受托审批。',
      ),
    ),
    h('div', { class: 'authorityBoundary' }, [
      h(
        'b',
        role === LEAD
          ? msg('超出授权范围时，由用户决定')
          : selected.length
            ? msg('超出授权范围时，上报原需求负责人')
            : msg('未授权自主决策，需上报原需求负责人'),
      ),
      h(
        'p',
        msg(
          '用户或项目要求的审批、Jenkins / K8s 更新、不可逆操作、放宽验收标准和改变核心需求始终需要人工确认。',
        ),
      ),
    ]),
  ])
}
