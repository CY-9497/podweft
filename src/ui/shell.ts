import metadata from '../../orca-plugin.json'
import { defineComponent, h, Fragment, render, type PropType } from 'vue'
import { Board, type BoardState } from './board'
import { Replay, type ReplayState } from './replay'
import { Skills, type SkillsState } from './skills'
import { tr } from './i18n'
import { Page, pages, type PageId } from './state'
import { Workflows, type WorkflowState } from './workflow'
import { ResourceCenter, type ResourcesState } from './resources'

interface PanelState {
  firstTask?: import('../../host/onboarding').FirstTask
  page: PageId
  language: string
  team: string
  title: string
  subtitle: string
  loading: boolean
  stale: boolean
  notice: string
  symbol: (name: string) => string
  brand: string
  skills: number
  board?: BoardState
  run?: ReplayState
  skillsPage?: SkillsState
  workflows?: WorkflowState
  resources?: ResourcesState
  body?: string
}
function icon(svg: string) {
  return h('span', { style: 'display:contents', innerHTML: svg })
}
function navigation(s: PanelState) {
  const items = Object.values(Page)
  const teamButton = (cls: string) =>
    h('button', { class: cls, 'data-a': 'teams' }, [tr(s.team), icon(s.symbol('chev'))])
  return {
    aside: h('aside', [
      icon(s.brand),
      teamButton('team'),
      ...items.flatMap((i) => {
        const { section, icon: symbol } = pages[i]
        const title = tr(pages[i].title)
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
          [icon(s.symbol(symbol)), h('span', title)],
        )
        return section ? [h('label', tr(section)), link] : [link]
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
        h('span', { class: 'pathtext' }, ' / ' + tr(pages[s.page].title)),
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
      s.language === 'en'
        ? 'Loading ' + tr(pages[s.page].title) + '…'
        : '正在加载「' + tr(pages[s.page].title) + '」…',
    )
  if (s.page === Page.Organization || s.page === Page.Roles)
    return h('div', {
      key: s.page,
      id: 'orgDesign',
      onVnodeBeforeUnmount: (v) => render(null, v.el as HTMLElement),
    })
  if (s.workflows) return h(Workflows, { state: s.workflows })
  if (s.resources) return h(ResourceCenter, { state: s.resources })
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
                s.page === Page.Run || s.page === Page.Metrics
                  ? h('button', { class: 'tiny', 'data-a': 'pickTicketMenu' }, [
                      icon(s.symbol('chev')),
                      tr('切换需求'),
                    ])
                  : s.page === Page.Skills
                    ? h('span', { class: 'chip ok' }, [
                        h('i', { class: 'light' }),
                        s.skills + (s.language === 'en' ? ' bundled Skills' : ' 个内置 Skill'),
                      ])
                    : null,
              ]),
            ]),
            s.firstTask && !s.firstTask.closed ? firstStatus(s.firstTask, s.language === 'en') : null,
            content(s),
          ]),
        ]),
      ])
    }
  },
})
function firstStatus(first: NonNullable<PanelState['firstTask']>, en: boolean) {
  const status = first.received
    ? ['已收到回执', 'Receipt recorded']
    : first.stopped
      ? ['请核对原任务', 'Check original task']
      : first.assigned
        ? ['已派工，等待回执', 'Assigned, awaiting reply']
        : first.item
          ? ['已登记，等待派工', 'Awaiting assignment']
          : first.delivery === 'sent'
            ? ['已发送，等待登记', 'Awaiting registration']
            : ['请核对负责人聊天', 'Check lead chat']
  return h('div', { class: 'bar rule', role: 'status' }, [
    h(
      'span',
      (en ? 'First task' : '首次任务') + (first.item ? ' #' + first.item : '') + ' · ' + status[en ? 1 : 0],
    ),
    h(
      'button',
      { class: 'tiny', 'data-a': first.item ? 'open:' + first.item : 'setup' },
      en ? 'Review' : '查看进度',
    ),
  ])
}
export function paint(root: HTMLElement, state: PanelState) {
  if (!root.hasAttribute('data-v-app')) {
    root.replaceChildren()
    root.setAttribute('data-v-app', '')
  }
  render(h(Panel, { state }), root)
}
