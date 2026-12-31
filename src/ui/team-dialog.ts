import { activeRule, ruleText } from './workflow-labels'
import { workflowScopes } from '../../engine/workflow-policy'
import { tr as label, msg } from './i18n'
import { h, render } from 'vue'
import { ask, dialog, teams, modal, toast } from '../shared'
import { state, currentTeam } from './state'
import { ROLES } from '../../engine/labels'
import { roleKey } from '../../engine/role-binding'

export async function scopeDialog(done: () => unknown) {
  await state.saveQueue
  if (state.stale || !state.version) return toast(msg('请先保存岗位并刷新配置'))
  const team = state.team,
    version = state.version,
    name = teams[team]
  const [bindings, workflow, authority] = await Promise.all([
    ask('teamSettings', { name }),
    ask('workflow', { selected: name }),
    ask('teamAuthority', { selected: name }),
  ])
  if (state.team !== team || state.version !== version) return
  if (bindings.error) return toast(msg('请先创建本机调度台账'))
  dialog(msg('发布岗位绑定'), h('div', { id: 'scopeDialog', class: 'policyContent' }))
  const root = modal.querySelector<HTMLElement>('#scopeDialog')!
  const roles = currentTeam().roles.filter(
    (r) => r.on && (ROLES.has(roleKey(r)) || (currentTeam().general && r.roleKey === 'custom')),
  )
  let makeDefault = !bindings.defaultTeam || bindings.defaultTeam === name,
    busy = false,
    error = ''
  function paint() {
    render(
      h('div', [
        h('b', name + ' · ' + msg('已发布版本 ') + bindings.revision),
        h(
          'p',
          msg('流程 ') +
            (currentTeam().general
              ? [
                  workflow.active?.name,
                  ...Object.entries(workflow.tagged ?? {}).map(([tag, v]) => tag + ' · ' + v.name),
                ]
                  .filter(Boolean)
                  .join(' / ') || msg('未发布')
              : workflowScopes
                  .filter((scope) => activeRule(workflow, scope) !== undefined)
                  .map((s) => ruleText(workflow, s))
                  .join(' / ') || msg('智能调度')) +
            ' · ' +
            msg('授权版本 ') +
            authority.revision,
        ),
        h(
          'p',
          msg('发布后新单由本团队的入口 Bot 受理。已有事项保留原入口，账号、工作区和环境仍由各团队共享。'),
        ),
        ...roles.map((r) =>
          h('div', { class: 'policySummary' }, [
            h('b', label(r.name)),
            h(
              'span',
              state.botList.find((bot) => bot.id === r.bot)?.name ??
                (r.bot ? msg('已选，发布时核实') : msg('未绑定')),
            ),
            h(
              'small',
              currentTeam().general ? msg(r.id === 'r0' ? '团队入口' : '自定义执行岗') : label(roleKey(r)),
            ),
          ]),
        ),
        h('p', msg('共用入口时优先使用 ') + (makeDefault ? name : bindings.defaultTeam || name)),
        h('label', [
          h('input', {
            type: 'checkbox',
            disabled: busy || !bindings.defaultTeam || bindings.defaultTeam === name,
            checked: makeDefault,
            onChange: () => {
              makeDefault = !makeDefault
              paint()
            },
          }),
          msg('设为默认受理团队'),
        ]),
        error ? h('p', { role: 'alert' }, error) : null,
        h('div', { class: 'policyActions' }, [
          h('button', { disabled: busy, 'data-a': 'close' }, msg('取消')),
          h(
            'button',
            { id: 'confirmScope', class: 'primary', disabled: busy, onClick: submit },
            msg('确认发布'),
          ),
        ]),
      ]),
      root,
    )
  }
  async function submit() {
    if (busy) return
    busy = true
    paint()
    try {
      const out = await ask('publishScope', {
        team,
        version,
        revision: bindings.revision,
        confirmed: true,
        makeDefault,
      })
      if (out.error) {
        error =
          out.error === 'lead'
            ? msg('请先绑定团队入口')
            : out.error === 'entry'
              ? msg('入口 Bot 不能兼任执行岗位') + ' · ' + msg('请核对未发布的入口变更、其他团队及在途事项。')
              : out.error === 'shared'
                ? msg('其他岗位已占用，需显式允许兼任')
                : out.error === 'independent'
                  ? msg('独立测试和代码审查须单独绑定')
                  : out.error === 'stale'
                    ? msg('配置已变化，请刷新')
                    : msg('核实岗位职能唯一、Bot 未暂停且无重名，审查岗须独立绑定')
        return
      }
      if (root.isConnected) {
        modal.close()
        toast(msg('已发布岗位绑定'))
        await done()
      }
    } catch {
      error = msg('发布未确认，请刷新核实')
    } finally {
      busy = false
      if (root.isConnected && modal.open) paint()
    }
  }
  modal.addEventListener('close', () => render(null, root), { once: true })
  paint()
}
