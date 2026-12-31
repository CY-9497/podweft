import { ui, tr, msg } from './i18n'
import { h, defineComponent, Fragment, type PropType } from 'vue'
import { skillGuide, skillLabel } from './guides'
import type { state } from './state'
import type { Role } from '../../host/types'
import { versionBadges } from './scheduler-status'
export type SkillsState = Pick<
  typeof state,
  | 'capTab'
  | 'capabilityQuery'
  | 'skillDetail'
  | 'skillDraft'
  | 'skillTags'
  | 'skillTagFilter'
  | 'allSkills'
  | 'mountStatus'
  | 'botList'
  | 'diagnostics'
> & { teamId?: string; roles: Role[]; language: string; affected: string; reset: import('vue').VNodeChild }
const button = (a: string, label: string, cls = '') => h('button', { 'data-a': a, class: cls }, tr(label))
const badge = (label: string, cls = '') =>
  h('span', { class: 'chip ' + cls }, [h('i', { class: 'light' }), tr(label)])
export const matchesCapability = (skill: SkillsState['allSkills'][number], query: string) =>
  (skill.id + ' ' + skill.name + ' ' + (skillGuide[skill.id]?.join(' ') || ''))
    .toLowerCase()
    .includes(query.trim().toLowerCase())
const tagged = (s: SkillsState, skill: SkillsState['allSkills'][number]) =>
  !s.skillTagFilter || skill.tags?.includes(s.skillTagFilter)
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
      actual ? button('reviewMount', msg('核对挂载差异'), 'tiny') : null,
    ]),
    h('div', { class: 'capSearch bar' }, [
      h('input', {
        type: 'search',
        id: 'capQuery',
        placeholder: msg('搜索能力或 Skill 名称'),
        'aria-label': msg('搜索能力'),
        value: s.capabilityQuery,
      }),
      h('small', { id: 'syncHint' }, msg(actual ? s.mountStatus : '仅本团队矩阵')),
    ]),
    h('div', { class: 'tablebox capGrid' }, [
      h('table', [
        h('thead', [
          h('tr', [
            h('th', ui('岗位能力', 'Role Skills')),
            ...s.roles.map((r) => h('th', { title: tr(r.name) }, tr(r.name))),
          ]),
        ]),
        h(
          'tbody',
          s.allSkills.map((skill, k) =>
            h(
              'tr',
              { key: skill.id, hidden: !tagged(s, skill) || !matchesCapability(skill, s.capabilityQuery) },
              [
                h('td', [button('skill:' + k, skillLabel(skill), 'quiet')]),
                ...s.roles.map((role, i) => {
                  const bot = bots.get(role.bot)
                  const source = !bot?.known
                    ? '—'
                    : bot.skills?.includes(skill.id)
                      ? badge(
                          bot.privateSkills?.[skill.id]
                            ? !s.teamId || bot.privateSkills[skill.id] === s.teamId
                              ? '团队副本'
                              : ui('其他团队', 'Another team')
                            : bot.shared?.includes(skill.id)
                              ? '共享'
                              : '本地',
                          s.teamId &&
                            bot.privateSkills?.[skill.id] &&
                            bot.privateSkills[skill.id] !== s.teamId
                            ? 'warn'
                            : 'ok',
                        )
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
              ],
            ),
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
    button('newSkill', msg('新增团队 Skill'), 'tiny primary'),
    h('h3', 'Skill · ' + s.allSkills.filter((v) => tagged(s, v)).length),
    ...s.allSkills.map((skill, i) =>
      h(
        'button',
        {
          key: skill.id,
          style: !tagged(s, skill) ? { display: 'none' } : undefined,
          'data-a': 'skill:' + i,
          class: skill.id === item?.id ? 'pick' : 'ghost',
        },
        [
          h('span', [skillLabel(skill), h('small', [skill.id, ...(skill.tags ?? []).map(tr)].join(' · '))]),
          skill.custom ? badge('自定义') : null,
        ],
      ),
    ),
  ])
  if (!item)
    return h('div', { class: 'lib' }, [
      menu,
      h('div', { class: 'emptyrow' }, msg('选择一个 Skill 查看或编辑内容')),
    ])
  const match = s.allSkills.find((v) => v.id === item.id)
  return h('div', { class: 'lib' }, [
    menu,
    h('div', { class: 'skillmain stack', key: item.id }, [
      h('div', { class: 'bar' }, [
        h('h2', match ? skillLabel(match) : item.id),
        badge(
          item.custom
            ? '已自定义'
            : item.extra
              ? '团队副本'
              : item.inherited
                ? ui('继承旧版', 'Inherited')
                : '内置版本',
          item.custom ? '' : 'ok',
        ),
      ]),
      h(
        'p',
        item.id +
          ' / SKILL.md · ' +
          (item.extra
            ? ui('团队专属', 'Team only')
            : (en ? 'Shared baseline · ' : '共享基线 · ') +
              tr(item.local === null ? '未安装' : item.local === item.text ? '内容一致' : '内容不同')),
      ),
      h('div', { class: 'controls' }, [
        button('saveSkill', msg('保存修改'), 'primary'),
        button('discard', msg('放弃编辑')),
        button(
          'resetSkill',
          item.extra
            ? ui('恢复初始内容', 'Reset to original')
            : item.inherited
              ? ui('恢复继承版本', 'Reset to inherited')
              : msg('恢复内置版本'),
        ),
        button('compare', msg('对比版本')),
        item.local !== null && item.local !== item.text ? button('useLocal', msg('取本机内容')) : null,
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
      h('label', { class: 'field' }, [
        ui('Skill 标签', 'Skill tags'),
        h('input', {
          id: 'skillTags',
          value: s.skillTags,
          maxlength: 160,
          placeholder: msg('用逗号分隔标签'),
        }),
      ]),
      h('textarea', {
        id: 'skillText',
        'aria-label': msg('Skill 内容'),
        spellcheck: false,
        maxlength: 58000,
        value: s.skillDraft,
      }),
      h(
        'div',
        { class: 'rule' },
        ui(
          '保存和恢复只改本团队草稿。应用后仅更新本团队独用的 Bot，保留全局共享文件。',
          'Save and reset affect this team’s draft. Apply updates only dedicated Bots and preserves global files.',
        ),
      ),
      h('div', { class: 'bar' }, [
        h(
          'small',
          { class: 'affected' },
          item.targets?.length
            ? item.targets.join(' · ')
            : ui('先在团队矩阵勾选并绑定岗位', 'Select a Skill and bind a Bot in the matrix first'),
        ),
        item.conflicts?.length
          ? h(
              'p',
              { class: 'warn' },
              ui('共用 Bot，需先分开绑定 · ', 'Shared Bot, bind separately first · ') +
                item.conflicts.join(' / '),
            )
          : item.applied
            ? badge(ui('已应用', 'Applied'), 'ok')
            : item.targets?.length
              ? button('applySkill', msg('应用到团队岗位'), 'tiny')
              : null,
      ]),
    ]),
  ])
}
function versions(s: SkillsState) {
  const data = s.diagnostics
  if (!data) return null
  const items = versionBadges(data)
  const changed = items.filter((item) => item.state !== 'match')
  const customOnly = changed.length > 0 && changed.every((item) => item.state === 'custom')
  const available =
    changed.some((item) => item.state === 'update' || item.state === 'missing') &&
    !changed.some(
      (item) => item.state === 'unknown' || (item.group === 'scripts' && item.state === 'conflict'),
    ) &&
    !(data.skill === 'missing' && data.references === 'missing' && data.scripts === 'missing')
  return h('section', { class: 'skillVersions line' }, [
    h('b', { title: 'rd-orchestrator' }, msg('调度器版本') + ' · ' + ui('全局共享', 'Shared globally')),
    ...items.map((item) => badge(item.label + ' · ' + item.text, item.tone)),
    data.pending
      ? [
          badge(
            msg(data.pending.state === 'waiting' ? '等待更新' : '同步暂停，请重新核对'),
            data.pending.state === 'waiting' ? 'syncWaiting' : 'syncConflict',
          ),
          button(
            'schedulerCancel:' + data.pending.id,
            msg(data.pending.state === 'waiting' ? '取消待同步' : '清除并重新核对'),
            'tiny',
          ),
        ]
      : null,
    changed.length
      ? button('schedulerPreview', msg(available && !data.pending ? '核对更新' : '查看详情'), 'tiny')
      : null,
    customOnly && !data.pending ? h('small', msg('仅本机定制内容不同，无需更新。')) : null,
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
            s.reset,
            tr(s.capTab ? '刷新' : '恢复默认'),
          ]),
        ]),
        h('div', { class: 'bar pad15 line' }, [
          h(
            'select',
            { id: 'skillTagFilter', 'aria-label': ui('Skill 标签', 'Skill tags'), value: s.skillTagFilter },
            [
              h('option', { value: '' }, ui('全部标签', 'All tags')),
              ...[...new Set(s.allSkills.flatMap((skill) => skill.tags ?? []))].map((tag) =>
                h('option', { value: tag }, tr(tag)),
              ),
            ],
          ),
          h('small', ui('标签用于筛选，矩阵决定岗位能力', 'Tags filter Skills. The matrix assigns them.')),
        ]),
        versions(s),
        s.capTab === 2 ? library(s) : matrix(s),
      ])
    }
  },
})
