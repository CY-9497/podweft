import { tr, msg, type MessageKey } from './i18n'
import mark from '../podweft.svg'
import metadata from '../../orca-plugin.json'
import { defineComponent, h, Fragment, render, type VNodeChild, type PropType } from 'vue'
import { Board, type BoardState } from './board'
import { Replay, type ReplayState } from './replay'
import { Skills, type SkillsState } from './skills'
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
  notice: MessageKey | ''
  schema?: import('../../engine/schema').DbProbe
  symbol: (name: string) => VNodeChild
  skills: number
  board?: BoardState
  run?: ReplayState
  skillsPage?: SkillsState
  workflows?: WorkflowState
  resources?: ResourcesState
  body?: VNodeChild
}

function navigation(s: PanelState) {
  const items = Object.values(Page)
  const teamButton = (cls: string) =>
    h('button', { class: cls, 'data-a': 'teams' }, [tr(s.team), s.symbol('chev')])
  return {
    aside: h('aside', [
      h('div', { class: 'row brand' }, [h('img', { src: mark, alt: '' }), h('b', 'Podweft')]),
      teamButton('team'),
      ...items.flatMap((i) => {
        const { section, icon: symbol } = pages[i]
        const title = msg(pages[i].title)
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
          [s.symbol(symbol), h('span', title)],
        )
        return section ? [h('label', msg(section)), link] : [link]
      }),
      h('div', { class: 'grow' }),
      h('div', { class: 'foot' }, [
        h('i', { class: 'light' }),
        '　' + msg('本机') + ' · Podweft ' + metadata.version,
      ]),
    ]),
    header: h('header', { class: 'bar line' }, [
      h('div', { class: 'row' }, [
        h('img', { class: 'sidebarMark', src: mark, alt: 'Podweft', width: 26, height: 26 }),
        teamButton('ghost'),
        h('span', { class: 'pathtext' }, ' / ' + msg(pages[s.page].title)),
      ]),
      h('div', { class: 'controls' }, [
        h('button', { class: 'ghost', 'data-a': 'language' }, s.language === 'zh' ? 'EN' : '中文'),
        h('button', { class: 'ghost', 'data-a': 'refresh' }, [s.symbol('reset'), msg('刷新')]),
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
        ? 'Loading ' + msg(pages[s.page].title) + '…'
        : '正在加载「' + msg(pages[s.page].title) + '」…',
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
  return h(Fragment, { key: s.page }, [s.body])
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
                  msg('配置保存失败或其他窗口已更新，当前更改未保存。'),
                  h('button', { class: 'tiny', 'data-a': 'reloadConfig' }, msg('重新读取')),
                ])
              : null,
            (s.schema || s.notice) && [Page.Board, Page.Run, Page.Metrics].some((p) => p === s.page)
              ? h('div', { class: 'rule', role: 'alert' }, [
                  s.schema
                    ? h('div', [
                        h(
                          'b',
                          s.schema.status === 'limited'
                            ? msg('仍可读取部分历史记录，请检查台账字段。')
                            : msg('台账结构不兼容，未加载任务。请保留原文件并检查以下字段。'),
                        ),
                        h(
                          'p',
                          { style: { overflowWrap: 'anywhere' } },
                          [
                            'state.sqlite',
                            s.schema.userVersion == null ? '' : 'user_version ' + s.schema.userVersion,
                            ...s.schema.issues,
                          ]
                            .filter(Boolean)
                            .join(' · '),
                        ),
                      ])
                    : s.notice && msg(s.notice),
                  h('button', { 'data-a': 'setup', class: 'tiny' }, msg('安装检查')),
                ])
              : s.notice
                ? h('div', { class: 'rule' }, msg(s.notice))
                : null,
            h('div', { class: 'bar intro' }, [
              h('div', [h('h1', s.title), h('p', s.subtitle)]),
              h('div', { class: 'controls' }, [
                s.page === Page.Run || s.page === Page.Metrics
                  ? h('button', { class: 'tiny', 'data-a': 'pickTicketMenu' }, [
                      s.symbol('chev'),
                      msg('切换需求'),
                    ])
                  : s.page === Page.Skills
                    ? h('span', { class: 'chip ok' }, [
                        h('i', { class: 'light' }),
                        s.skills + msg(' 个内置 Skill'),
                      ])
                    : null,
              ]),
            ]),
            s.firstTask && !s.firstTask.closed ? firstStatus(s.firstTask) : null,
            content(s),
          ]),
        ]),
      ])
    }
  },
})
function firstStatus(first: NonNullable<PanelState['firstTask']>) {
  const status = first.received
    ? msg('已收到回执')
    : first.stopped
      ? msg('请核对原任务')
      : first.assigned
        ? msg('已派工，等待回执')
        : first.item
          ? msg('已登记，等待派工')
          : first.delivery === 'sent'
            ? msg('已发送，等待登记')
            : msg('请核对负责人聊天')
  return h('div', { class: 'bar rule', role: 'status' }, [
    h('span', msg('首次任务') + (first.item ? ' #' + first.item : '') + ' · ' + status),
    h('button', { class: 'tiny', 'data-a': first.item ? 'open:' + first.item : 'setup' }, msg('查看进度')),
  ])
}
export function paint(root: HTMLElement, state: PanelState) {
  if (!root.hasAttribute('data-v-app')) {
    root.replaceChildren()
    root.setAttribute('data-v-app', '')
  }
  render(h(Panel, { state }), root)
}
