import { roleKey } from '../../engine/role-binding'
import { h, render, type VNodeChild } from 'vue'
import { ask, modal, toast, dialog, teams } from '../shared'
import { tr, language } from './i18n'
import { state, currentTeam } from './state'
import { authorityEditor } from './authority'
import { LEAD, ROLES } from '../../engine/labels'
import { levelLabel, preset, scopeLabel, type Authority } from '../../engine/authority'
import type { ErrorCode } from '../../engine/authority-store'
import type { BoardItem } from '../model'
const text = (s: string, en: string) => (language === 'en' ? en : s)
const messages: Record<ErrorCode, [string, string]> = {
  invalid: ['请核实已启用的负责人、岗位名称和授权范围', 'Check the enabled lead, role names and permissions'],
  stale: ['设置已变化，请刷新后重试', 'Settings changed. Refresh to continue.'],
  closed: ['该事项已结束或仅有原生记录，不能调整授权', 'Closed or native-only requests cannot be edited.'],
  missing: ['请先在任务看板初始化调度台账', 'Initialize the ledger on the board first.'],
}
function show(
  title: string,
  content: (update: () => void, save: (job: () => Promise<ErrorCode | undefined>) => void) => VNodeChild[],
  refresh?: () => Promise<void>,
) {
  dialog(title, '<div class="policyDialog"></div>')
  const root = modal.querySelector<HTMLElement>('.policyDialog')!
  let busy = false,
    error = ''
  const update = () => {
    if (!root.isConnected) return
    render(
      h('div', { class: 'policyContent' }, [
        h('fieldset', { disabled: busy }, content(update, save)),
        error ? h('p', { role: 'alert' }, error) : null,
      ]),
      root,
    )
  }
  async function save(job: () => Promise<ErrorCode | undefined>) {
    if (busy) return
    busy = true
    error = ''
    update()
    try {
      const code = await job()
      if (code) {
        error = text(...messages[code])
        return
      }
      if (root.isConnected) modal.close()
      toast(text('授权已更新', 'Authority updated'))
      await refresh?.()
    } catch {
      error = text('更新未确认，请刷新后核对', 'Update unconfirmed. Refresh to check.')
    } finally {
      busy = false
      if (modal.open) update()
    }
  }
  modal.addEventListener('close', () => render(null, root), { once: true })
  update()
}
function saveButton(id: string, label: string, fn: () => void, primary = false) {
  return h('button', { type: 'button', id, class: primary ? 'primary' : 'ghost', onClick: fn }, label)
}
export async function publishAuthority() {
  await state.saveQueue
  if (state.stale || !state.version)
    return toast(text('请先保存岗位并核实最新配置', 'Save the role and check its revision first.'))
  const team = state.team,
    version = state.version
  const status = await ask('teamAuthority', { selected: teams[team] })
  if (status.error) return toast(text(...messages[status.error]))
  if (team !== state.team || version !== state.version) return
  const name = teams[team]
  const rows = currentTeam().roles.filter((r) => r.on && ROLES.has(roleKey(r)))
  show(text('发布团队授权', 'Publish team authority'), (_update, save) => {
    const publish = (enabled: boolean) =>
      save(
        async () =>
          (await ask('teamAuthority', { version, team, revision: status.revision, enabled, confirmed: true }))
            .error,
      )
    return [
      h(
        'p',
        text('当前生效团队 · ', 'Active team · ') +
          (status.team ?? text('未发布，默认 L0', 'None, default L0')),
      ),
      h('b', name + ' · ' + text('本次发布的岗位', 'Roles to publish')),
      ...rows.map((r) => {
        const a = r.authority ?? preset(0)
        return h('div', { class: 'policySummary' }, [
          h('strong', tr(r.name)),
          h('span', levelLabel(a.level, language === 'en')),
          a.scopes.length
            ? h('small', a.scopes.map((s) => scopeLabel(s, language === 'en')).join(' · '))
            : null,
        ])
      }),
      h(
        'p',
        text(
          '仅影响该团队后续受理的需求。已有事项和待审请求保持原样。',
          'Only new requests for this team are affected. Existing approvals are unchanged.',
        ),
      ),
      h('div', { class: 'policyActions' }, [
        status.team
          ? saveButton('disableTeamAuthority', text('停用当前授权', 'Disable current policy'), () =>
              publish(false),
            )
          : null,
        saveButton('publishTeamAuthority', text('确认发布', 'Publish'), () => publish(true), true),
      ]),
    ]
  })
}
export function ticketDialog(card: BoardItem, refresh: () => Promise<void>) {
  const current = card.authority,
    version = card.version
  if (!current?.editable || !version || card.closed) return toast(text(...messages.closed))
  let draft: Authority = { level: current.level, scopes: [...current.scopes] }
  show(
    text('设置需求授权', 'Request authority'),
    (update, save) => {
      const commit = (authority: Authority | null) =>
        save(async () => {
          const reply = await ask('ticketAuthority', {
            item: card.item,
            version,
            revision: current.revision,
            authority,
            confirmed: true,
          })
          return 'error' in reply ? reply.error : undefined
        })
      return [
        h('b', card.title),
        h(
          'p',
          text(
            '只调整本需求负责人的授权。降低等级也会限制岗位权限。已提交的人工审批、暂停和验收条件保持不变。',
            'Applies to this request’s lead. Lower limits also constrain specialists. Existing reviews, pauses and acceptance criteria stay intact.',
          ),
        ),
        authorityEditor(draft, LEAD, (next) => {
          draft = next
          update()
        }),
        h('div', { class: 'policyActions' }, [
          current.source === 'ticket' || current.source === 'user'
            ? saveButton('restoreTicketAuthority', text('恢复受理时设置', 'Use intake defaults'), () =>
                commit(null),
              )
            : null,
          saveButton(
            'saveTicketAuthority',
            text('仅应用到本需求', 'Apply to this request'),
            () => commit(draft),
            true,
          ),
        ]),
      ]
    },
    refresh,
  )
}
