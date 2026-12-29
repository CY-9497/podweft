import { h, render } from 'vue'
import { ask, dialog, teams, modal, toast } from '../shared'
import { state, currentTeam } from './state'
import { tr as label, language } from './i18n'
import { ROLES } from '../../engine/labels'
import { roleKey } from '../../engine/role-binding'
const tr = (zh: string, en: string) => (language === 'en' ? en : zh)
export async function scopeDialog(done: () => unknown) {
  await state.saveQueue
  if (state.stale || !state.version) return toast(tr('请先保存岗位并刷新配置', 'Save and refresh first'))
  const team = state.team,
    version = state.version,
    name = teams[team]
  const [bindings, workflow, authority] = await Promise.all([
    ask('teamSettings', { name }),
    ask('workflow', { selected: name }),
    ask('teamAuthority', { selected: name }),
  ])
  if (state.team !== team || state.version !== version) return
  if (bindings.error) return toast(tr('请先创建本机调度台账', 'Initialize the ledger first'))
  dialog(tr('发布岗位绑定', 'Publish role bindings'), '<div id="scopeDialog" class="policyContent"></div>')
  const root = modal.querySelector<HTMLElement>('#scopeDialog')!
  const roles = currentTeam().roles.filter((r) => r.on && ROLES.has(roleKey(r)))
  let makeDefault = !bindings.defaultTeam || bindings.defaultTeam === name,
    busy = false,
    error = ''
  function paint() {
    render(
      h('div', [
        h('b', name + ' · ' + tr('已发布版本 ', 'Published version ') + bindings.revision),
        h(
          'p',
          tr('流程 ', 'Workflow ') +
            (workflow.active?.name ?? '—') +
            ' · ' +
            tr('授权版本 ', 'Policy version ') +
            authority.revision,
        ),
        h(
          'p',
          tr(
            '发布后仅影响本团队新单。旧单沿用原绑定。原生事项共用研发总负责人，账号、工作区和环境占用全局协调。',
            'Only new work for this team uses these bindings. Native cards use the shared lead. Resources remain shared.',
          ),
        ),
        ...roles.map((r) =>
          h('div', { class: 'policySummary' }, [
            h('b', label(r.name)),
            h(
              'span',
              state.botList.find((bot) => bot.id === r.bot)?.name ??
                (r.bot ? tr('已选，发布时核实', 'Check on publish') : tr('未绑定', 'Unbound')),
            ),
            h('small', label(roleKey(r))),
          ]),
        ),
        h('p', tr('未指定团队时使用 ', 'Default intake team ') + (bindings.defaultTeam || name)),
        h('label', [
          h('input', {
            type: 'checkbox',
            disabled: busy || !bindings.defaultTeam || bindings.defaultTeam === name,
            checked: makeDefault,
            onChange: () => {
              makeDefault = !makeDefault
            },
          }),
          tr('设为默认受理团队', 'Use for new unscoped requests'),
        ]),
        error ? h('p', { role: 'alert' }, error) : null,
        h('div', { class: 'policyActions' }, [
          h('button', { disabled: busy, 'data-a': 'close' }, tr('取消', 'Cancel')),
          h(
            'button',
            { id: 'confirmScope', class: 'primary', disabled: busy, onClick: submit },
            tr('确认发布', 'Publish'),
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
            ? tr('请绑定原生事项所属的研发总负责人', 'Bind the native card owner as lead')
            : out.error === 'stale'
              ? tr('配置已变化，请刷新', 'Configuration changed. Refresh first')
              : tr(
                  '核实岗位职能唯一、Bot 未暂停且无重名，审查岗须独立绑定',
                  'Check unique roles, active and unique Bot names and an independent reviewer',
                )
        return
      }
      if (root.isConnected) {
        modal.close()
        toast(tr('已发布岗位绑定', 'Bindings published'))
        await done()
      }
    } catch {
      error = tr('发布未确认，请刷新核实', 'Publication unconfirmed. Refresh to check')
    } finally {
      busy = false
      if (root.isConnected && modal.open) paint()
    }
  }
  modal.addEventListener('close', () => render(null, root), { once: true })
  paint()
}
