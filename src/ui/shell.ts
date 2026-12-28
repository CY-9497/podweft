import metadata from '../../orca-plugin.json'
import { defineComponent, h, Fragment, render, type PropType } from 'vue'
import { Board, type BoardState } from './board'
import { Replay, type ReplayState } from './replay'
import { Skills, type SkillsState } from './skills'
import { tr } from './i18n'

interface PanelState {
  page: number
  language: string
  team: string
  title: string
  subtitle: string
  loading: boolean
  stale: boolean
  notice: string
  nav: string[]
  icons: string[]
  symbol: (name: string) => string
  brand: string
  skills: number
  board?: BoardState
  run?: ReplayState
  skillsPage?: SkillsState
  body?: string
}
function icon(svg: string) {
  return h('span', { style: 'display:contents', innerHTML: svg })
}
function navigation(s: PanelState) {
  const items = [8, 1, 2, 3, 4, 5, 6, 7]
  const teamButton = (cls: string) =>
    h('button', { class: cls, 'data-a': 'teams' }, [tr(s.team), icon(s.symbol('chev'))])
  return {
    aside: h('aside', [
      icon(s.brand),
      teamButton('team'),
      ...items.flatMap((i) => {
        const title = tr(s.nav[i])
        const link = h(
          'button',
          {
            key: i,
            title,
            'aria-label': title,
            'aria-current': s.page === i ? 'page' : undefined,
            'data-a': 'go:' + i,
            class: s.page === i ? 'current' : '',
          },
          [icon(s.symbol(s.icons[i])), h('span', title)],
        )
        if (![8, 2, 6].includes(i)) return [link]
        return [h('label', tr(i === 8 ? '工作空间' : i === 2 ? '团队设计' : '管理')), link]
      }),
      h('div', { class: 'grow' }),
      h('div', { class: 'foot' }, [
        h('i', { class: 'light' }),
        '　' + tr('本机') + ' · Podweft ' + metadata.version,
      ]),
    ]),
    header: h('header', { class: 'bar line' }, [
      h('div', { class: 'row' }, [
        teamButton('ghost'),
        h('span', { class: 'pathtext' }, ' / ' + tr(s.nav[s.page])),
      ]),
      h('div', { class: 'controls' }, [
        h('button', { class: 'ghost', 'data-a': 'language' }, s.language === 'zh' ? 'EN' : '中文'),
        h('button', { class: 'ghost', 'data-a': 'refresh' }, [icon(s.symbol('reset')), tr('刷新')]),
      ]),
    ]),
  }
}
function content(s: PanelState) {
  if (s.loading)
    return h(
      'div',
      { class: 'box pad', role: 'status' },
      s.language === 'en' ? 'Loading ' + tr(s.nav[s.page]) + '…' : '正在加载「' + tr(s.nav[s.page]) + '」…',
    )
  if (s.skillsPage) return h(Skills, { state: s.skillsPage })
  if (s.run) return h(Replay, { state: s.run })
  if (s.board) return h(Board, { state: s.board })
  // Existing editors use delegated events. Keep them in a separate subtree
  // so rerendering the navigation never replaces the active form.
  return h('div', { key: s.page, style: 'display:contents', innerHTML: s.body })
}
const Panel = defineComponent({
  name: 'Podweft',
  props: { state: { type: Object as PropType<PanelState>, required: true } },
  setup(props) {
    return () => {
      const s = props.state,
        { aside, header } = navigation(s)
      return h(Fragment, [
        aside,
        h('main', [
          header,
          h('article', [
            s.stale
              ? h('div', { class: 'rule' }, [
                  tr('配置保存失败或其他窗口已更新，当前更改未保存。'),
                  h('button', { class: 'tiny', 'data-a': 'reloadConfig' }, tr('重新读取')),
                ])
              : null,
            s.notice ? h('div', { class: 'rule' }, tr(s.notice)) : null,
            h('div', { class: 'bar intro' }, [
              h('div', [h('h1', s.title), h('p', tr(s.subtitle))]),
              h('div', { class: 'controls' }, [
                s.page === 1 || s.page === 7
                  ? h('button', { class: 'tiny', 'data-a': 'pickTicketMenu' }, [
                      icon(s.symbol('chev')),
                      tr('切换需求'),
                    ])
                  : s.page === 5
                    ? h('span', { class: 'chip ok' }, [
                        h('i', { class: 'light' }),
                        s.skills + (s.language === 'en' ? ' bundled Skills' : ' 个内置 Skill'),
                      ])
                    : null,
              ]),
            ]),
            content(s),
          ]),
        ]),
      ])
    }
  },
})
export function paint(root: HTMLElement, state: PanelState) {
  if (!root.hasAttribute('data-v-app')) {
    root.replaceChildren()
    root.setAttribute('data-v-app', '')
  }
  render(h(Panel, { state }), root)
}
