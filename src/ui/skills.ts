import { h, defineComponent, Fragment, type PropType } from 'vue'
import { tr } from './i18n'
import { skillGuide, skillLabel } from './guides'
import type { state } from './state'
import type { Role } from '../../host/types'
import type { Parity } from '../../host/diagnostics'
export type SkillsState = Pick<
  typeof state,
  | 'capTab'
  | 'capabilityQuery'
  | 'skillDetail'
  | 'skillDraft'
  | 'allSkills'
  | 'mountStatus'
  | 'botList'
  | 'diagnostics'
> & { roles: Role[]; language: string; affected: string; reset: string }
const button = (a: string, label: string, cls = '') => h('button', { 'data-a': a, class: cls }, tr(label))
const badge = (label: string, cls = '') =>
  h('span', { class: 'chip ' + cls }, [h('i', { class: 'light' }), tr(label)])
export const matchesCapability = (skill: SkillsState['allSkills'][number], query: string) =>
  (skill.id + ' ' + skill.name + ' ' + (skillGuide[skill.id]?.join(' ') || ''))
    .toLowerCase()
    .includes(query.trim().toLowerCase())
function matrix(s: SkillsState) {
  const actual = s.capTab === 1
  const help =
    s.language === 'en'
      ? actual
        ? 'Mounts by source. A dash means unavailable, a dot means not mounted.'
        : 'Edit the target matrix here. Check Local mounts separately. Links do not change automatically.'
      : actual
        ? '已挂载的 Skill 按来源显示。横线表示未绑定或无法读取，圆点表示未挂载。'
        : '勾选保存为本团队的目标配置。查看「本机挂载」核对当前 Bot 目录，配置不会自动增删目录链接。'
  const bots = new Map(s.botList.map((b) => [b.id, b]))
  return h(Fragment, [
    h('div', { class: 'pad15' }, [
      h('p', help),
      actual ? button('reviewMount', '核对挂载差异', 'tiny') : null,
    ]),
    h('div', { class: 'capSearch bar' }, [
      h('input', {
        type: 'search',
        id: 'capQuery',
        placeholder: tr('搜索能力或 Skill 名称'),
        'aria-label': tr('搜索能力'),
        value: s.capabilityQuery,
      }),
      h('small', { id: 'syncHint' }, tr(actual ? s.mountStatus : '配置只保存在本团队')),
    ]),
    h('div', { class: 'tablebox capGrid' }, [
      h('table', [
        h('thead', [
          h('tr', [
            h('th', tr('共享能力')),
            ...s.roles.map((r) => h('th', { title: tr(r.name) }, tr(r.name))),
          ]),
        ]),
        h(
          'tbody',
          s.allSkills.map((skill, k) =>
            h('tr', { key: skill.id, hidden: !matchesCapability(skill, s.capabilityQuery) }, [
              h('td', [button('skill:' + k, skillLabel(skill), 'quiet')]),
              ...s.roles.map((role, i) => {
                const bot = bots.get(role.bot)
                const source = !bot?.known
                  ? '—'
                  : bot.skills?.includes(skill.id)
                    ? badge(bot.shared?.includes(skill.id) ? '共享' : '本地', 'ok')
                    : '·'
                const check = h('input', {
                  type: 'checkbox',
                  'aria-label': tr(role.name) + ' ' + skillLabel(skill),
                  'data-k': k,
                  'data-r': i,
                  checked: role.skills.includes(skill.id),
                  disabled: !role.on,
                })
                return h('td', { class: 'center', key: role.id }, [actual ? source : check])
              }),
            ]),
          ),
        ),
      ]),
    ]),
  ])
}
function library(s: SkillsState) {
  const item = s.skillDetail,
    en = s.language === 'en'
  const guide = item && skillGuide[item.id]
  const menu = h('div', { class: 'skillmenu' }, [
    h('h3', (en ? 'Bundled Skills' : '内置 Skill') + ' · ' + s.allSkills.length),
    ...s.allSkills.map((skill, i) =>
      h(
        'button',
        { key: skill.id, 'data-a': 'skill:' + i, class: skill.id === item?.id ? 'pick' : 'ghost' },
        [h('span', [skillLabel(skill), h('small', skill.id)]), skill.custom ? badge('自定义') : null],
      ),
    ),
  ])
  if (!item)
    return h('div', { class: 'lib' }, [
      menu,
      h('div', { class: 'emptyrow' }, tr('选择一个 Skill 查看或编辑内容')),
    ])
  const match = s.allSkills.find((v) => v.id === item.id)
  return h('div', { class: 'lib' }, [
    menu,
    h('div', { class: 'skillmain stack', key: item.id }, [
      h('div', { class: 'bar' }, [
        h('h2', match ? skillLabel(match) : item.id),
        badge(item.custom ? '已自定义' : '内置版本', item.custom ? '' : 'ok'),
      ]),
      h(
        'p',
        item.id +
          ' / SKILL.md · ' +
          (en ? 'Local · ' : '本机') +
          tr(item.local === null ? '未安装' : item.local === item.text ? '内容一致' : '内容不同'),
      ),
      h('div', { class: 'controls' }, [
        button('saveSkill', '保存修改', 'primary'),
        button('discard', '放弃编辑'),
        button('resetSkill', '恢复内置版本'),
        button('compare', '对比版本'),
        item.local !== null && item.local !== item.text ? button('useLocal', '取本机内容') : null,
      ]),
      en && guide
        ? h('div', { class: 'rule' }, [
            h('b', 'Built-in guide'),
            h('p', guide[1]),
            h(
              'small',
              'The editor below shows the actual instructions. Custom edits may differ from this summary.',
            ),
          ])
        : null,
      h('textarea', {
        id: 'skillText',
        'aria-label': en ? 'Skill content' : 'Skill 内容',
        spellcheck: false,
        maxlength: 58000,
        value: s.skillDraft,
      }),
      h(
        'div',
        { class: 'rule' },
        en
          ? 'Save and reset affect the plugin copy. Applying locally affects all linked chats and may require a new chat.'
          : '保存与恢复仅影响当前 Skill 的插件版本。应用到本机会影响所有引用这份共享文件的会话，已加载的上下文可能要到下一会话才更新。',
      ),
      h('div', { class: 'bar' }, [
        h('small', { class: 'affected' }, tr('已挂载') + '　' + tr(s.affected)),
        item.local === item.text ? badge('与本机一致', 'ok') : button('applySkill', '应用到本机', 'tiny'),
      ]),
    ]),
  ])
}
const parityLabels: Record<Parity, [string, string]> = {
  match: ['一致', 'Match'],
  different: ['有差异', 'Different'],
  missing: ['缺失', 'Missing'],
  unknown: ['待核实', 'Unknown'],
}
function versions(s: SkillsState) {
  const data = s.diagnostics
  if (!data) return null
  const en = s.language === 'en'
  const item = (name: string, value: Parity) =>
    badge(
      name + ' · ' + (parityLabels[value] ?? parityLabels.unknown)[en ? 1 : 0],
      value === 'match' ? 'ok' : 'warn',
    )
  return h('section', { class: 'skillVersions line' }, [
    h('b', en ? 'rd-orchestrator · Local vs bundled' : 'rd-orchestrator · 本机与内置版本'),
    item('SKILL.md', data.skill),
    item(en ? 'Scripts' : '配套脚本', data.scripts),
  ])
}
export const Skills = defineComponent({
  name: 'SkillCenter',
  props: { state: { type: Object as PropType<SkillsState>, required: true } },
  setup(props) {
    return () => {
      const s = props.state
      return h('div', { class: 'box' }, [
        h('div', { class: 'bar tools line' }, [
          h(
            'div',
            { class: 'tabs' },
            ['团队矩阵', '本机挂载', 'Skill 管理'].map((label, i) =>
              button('capTab:' + i, label, i === s.capTab ? 'sel' : ''),
            ),
          ),
          h('button', { class: 'tiny', 'data-a': s.capTab ? 'refresh' : 'resetMatrix' }, [
            h('span', { style: 'display:contents', innerHTML: s.reset }),
            tr(s.capTab ? '刷新' : '恢复默认'),
          ]),
        ]),
        versions(s),
        s.capTab === 2 ? library(s) : matrix(s),
      ])
    }
  },
})
