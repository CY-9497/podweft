import { tr, language, msg } from './i18n'
import { Fragment, h, render } from 'vue'
import { Model } from '../model'
import { state } from './state'
import { dt, dialog, $, modal } from '../shared'
export function pickerRows(index = 0) {
  const matches = Model.find(state.data, state.pickQuery, '').filter(
    (t) => !state.pickStatus || (state.pickStatus === 1 ? !t.closed : t.closed),
  )
  const list = Model.slice(matches, index, 8)
  const { start, pageCount, index: page } = list
  const turn = (label: string, n: number, disabled: boolean) =>
    h('button', { type: 'button', class: 'tiny ghost', 'data-a': 'turn:' + n + ':pick', disabled }, tr(label))
  render(
    h(Fragment, [
      h('div', { class: 'bar' }, [
        h('small', language === 'en' ? matches.length + ' requests' : '匹配 ' + matches.length + ' 项需求'),
        h(
          'div',
          { class: 'tabs' },
          ['全部', '未结束', '已结束'].map((name, n) =>
            h('button', { class: { sel: n === state.pickStatus }, 'data-a': 'pickStatus:' + n }, tr(name)),
          ),
        ),
      ]),
      list.rows.length
        ? list.rows.map((t) =>
            h(
              'button',
              {
                key: t.item,
                class: ['taskLink', { pick: t.item === state.selected?.item }],
                'data-a': 'pickTicket:' + t.item,
              },
              [
                h('div', [
                  h('b', t.title),
                  h('small', [t.team, t.project, dt(t.updated)].filter(Boolean).join(' · ')),
                ]),
                h(
                  'span',
                  {
                    class: ['chip', ['dim', '', 'warn', t.stage === 'done' ? 'ok' : 'dim'][Model.bucket(t)]],
                  },
                  [h('i', { class: 'light' }), tr(t.phase)],
                ),
              ],
            ),
          )
        : h('div', { class: 'emptyrow' }, msg('没有匹配的需求')),
      pageCount <= 1
        ? null
        : h('nav', { class: 'pager' }, [
            h('small', start + 1 + '–' + (start + list.rows.length) + ' / ' + matches.length),
            h('div', [
              turn('首页', 0, !page),
              turn('上一页', page - 1, !page),
              h('span', page + 1 + ' / ' + pageCount),
              turn('下一页', page + 1, page + 1 === pageCount),
              turn('末页', pageCount - 1, page + 1 === pageCount),
            ]),
          ]),
    ]),
    $('#pickRows'),
  )
}
export function showPicker() {
  state.pickQuery = ''
  state.pickStatus = 0
  dialog(msg('切换需求'), [h('input', { type: 'search', id: 'pickSearch' }), h('div', { id: 'pickRows' })])
  const field = $<HTMLInputElement>('#pickSearch')
  field.placeholder = msg('输入需求、项目或进展')
  field.setAttribute('aria-label', msg('搜索需求'))
  pickerRows()
  const root = $('#pickRows')
  modal.addEventListener('close', () => render(null, root), { once: true })
  field.focus()
}
