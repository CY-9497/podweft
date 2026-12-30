import { defineComponent, h, ref, type PropType } from 'vue'
import { msg } from './i18n'
import type { SchedulerContent } from '../../host/scheduler-sync'

type Change = { side: 'local' | 'builtin'; line: number; value: string }
// Match the next shared line without building a quadratic table for large bundles.
// Repeated lines are matched in order. Every unmatched line retains its original number.
export function changedLines({ local, builtin }: SchedulerContent) {
  const before = local ? local.split('\n') : []
  const after = builtin ? builtin.split('\n') : []
  const changes: Change[] = []
  let left = before.length,
    right = after.length
  while (left && right && before[left - 1] === after[right - 1]) {
    left--
    right--
  }
  let a = 0,
    b = 0
  while (a < left || b < right) {
    if (a < left && b < right && before[a] === after[b]) {
      a++
      b++
      continue
    }
    const seenA = new Map<string, number>(),
      seenB = new Map<string, number>()
    let nextA = left,
      nextB = right
    for (let i = 0; a + i < left || b + i < right; i++) {
      const x = a + i,
        y = b + i
      // Check prior lines first: matching the two new lines immediately can
      // turn one insertion before repeated text into a deletion and two additions.
      if (x < left && seenB.has(before[x])) {
        nextA = x
        nextB = seenB.get(before[x])!
        break
      }
      if (y < right && seenA.has(after[y])) {
        nextA = seenA.get(after[y])!
        nextB = y
        break
      }
      if (x < left && y < right && before[x] === after[y]) {
        nextA = x
        nextB = y
        break
      }
      if (x < left && !seenA.has(before[x])) seenA.set(before[x], x)
      if (y < right && !seenB.has(after[y])) seenB.set(after[y], y)
    }
    while (a < nextA) changes.push({ side: 'local', line: a + 1, value: before[a++] })
    while (b < nextB) changes.push({ side: 'builtin', line: b + 1, value: after[b++] })
  }
  return changes
}

export const SchedulerDiff = defineComponent({
  props: { content: { type: Object as PropType<SchedulerContent>, required: true } },
  setup(props) {
    const changes = changedLines(props.content)
    const mode = ref(0),
      page = ref(0),
      size = 80
    const list = ref<HTMLElement>()
    function show(i: number, n = 0) {
      mode.value = i
      page.value = n
      if (list.value) list.value.scrollTop = 0
    }
    return () =>
      h('section', { class: 'syncDiff' }, [
        h(
          'div',
          { class: 'controls' },
          [msg('逐行对比'), msg('本机版本'), msg('内置版本')].map((label, i) =>
            h(
              'button',
              { class: 'tiny', type: 'button', 'aria-pressed': mode.value === i, onClick: () => show(i) },
              label,
            ),
          ),
        ),
        !mode.value ? h('small', msg('− 本机内容　+ 内置内容')) : null,
        h(
          'div',
          { class: 'syncLines', ref: list, tabindex: 0 },
          mode.value
            ? h(
                'pre',
                mode.value === 1 ? (props.content.local ?? msg('本机文件未安装。')) : props.content.builtin,
              )
            : changes
                .slice(page.value * size, (page.value + 1) * size)
                .map((c) =>
                  h('div', { class: c.side }, [
                    h('span', (c.side === 'local' ? '−' : '+') + ' ' + c.line),
                    h('code', c.value || ' '),
                  ]),
                ),
        ),
        !mode.value && changes.length > size
          ? h('div', { class: 'controls' }, [
              h(
                'button',
                { class: 'tiny', disabled: !page.value, onClick: () => show(0, page.value - 1) },
                msg('上一页'),
              ),
              h('small', page.value + 1 + ' / ' + Math.ceil(changes.length / size)),
              h(
                'button',
                {
                  class: 'tiny',
                  disabled: (page.value + 1) * size >= changes.length,
                  onClick: () => show(0, page.value + 1),
                },
                msg('下一页'),
              ),
            ])
          : null,
      ])
  },
})
