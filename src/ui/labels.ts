import { defineComponent, h, ref, watch, type PropType } from 'vue'
import { msg, ui } from './i18n'

const limit = 12
export const parseTags = (value: string) =>
  [
    ...new Set(
      value
        .split(/[,，]/)
        .map((s) => s.trim().slice(0, 32))
        .filter(Boolean),
    ),
  ].slice(0, limit)

// Keep a label's color stable across workspaces, sorting and language changes.
function tone(tag: string) {
  let n = 0
  for (const c of tag) n = (Math.imul(n, 31) + c.codePointAt(0)!) >>> 0
  return 'pwLabel tone' + ((n ^ (n >>> 13)) & 7)
}
const title = (tag: string) => (tag === '通用协作' || tag === '研发' || tag === '自定义' ? msg(tag) : tag)

export const labels = (tags: string[] = [], compact = false) => {
  if (!tags.length) return null
  const shown = compact ? tags.slice(0, 2) : tags
  return h('span', { class: 'pwLabels' }, [
    ...shown.map((tag) => h('span', { key: tag, class: tone(tag) }, title(tag))),
    tags.length > shown.length
      ? h(
          'span',
          { class: 'labelOverflow', title: tags.slice(shown.length).join(', ') },
          '+' + (tags.length - shown.length),
        )
      : null,
  ])
}

export function labelFilter(
  id: string,
  name: string,
  all: string,
  tags: string[],
  value: string,
  select: (tag: string) => void,
) {
  return h(
    'div',
    { class: 'pwLabels labelFilter', id, role: 'group', 'aria-label': name },
    ['', ...new Set(tags)].map((tag) => {
      const checked = tag === value
      return h(
        'button',
        {
          key: tag,
          type: 'button',
          class: tag ? tone(tag) : 'pwLabel labelAll',
          'aria-pressed': checked,
          onClick: () => select(tag),
        },
        [
          checked
            ? h('svg', { 'aria-hidden': 'true', viewBox: '0 0 16 16', width: 13, height: 13 }, [
                h('path', {
                  d: 'M3 8l3 3 7-7',
                  fill: 'none',
                  stroke: 'currentColor',
                  'stroke-width': 2,
                  'stroke-linecap': 'round',
                  'stroke-linejoin': 'round',
                }),
              ])
            : null,
          tag ? title(tag) : all,
        ],
      )
    }),
  )
}

export const LabelEditor = defineComponent({
  name: 'LabelEditor',
  props: {
    id: { type: String, required: true },
    label: { type: String, required: true },
    value: { type: String, required: true },
    change: { type: Function as PropType<(value: string) => void>, required: true },
  },
  setup(props) {
    const tags = ref(parseTags(props.value)),
      text = ref('')
    const draft = () => parseTags([...tags.value, text.value].join(', ')).join(', ')
    // A discarded draft or a reset from the host replaces both chips and pending text.
    watch(
      () => props.value,
      (value) => {
        if (value !== draft()) {
          tags.value = parseTags(value)
          text.value = ''
        }
      },
    )
    function commit() {
      tags.value = parseTags(draft())
      text.value = ''
      props.change(draft())
    }
    function remove(tag: string) {
      tags.value = tags.value.filter((t) => t !== tag)
      props.change(draft())
    }
    function input(event: Event) {
      if (!(event.target instanceof HTMLInputElement)) return
      text.value = event.target.value
      if ((event as InputEvent).isComposing) return
      if (/[,，]/.test(text.value)) commit()
      else props.change(draft())
    }
    function keydown(e: KeyboardEvent) {
      if (e.isComposing || e.keyCode === 229) return
      if (e.key === 'Enter' || e.key === ',' || e.key === '，') {
        e.preventDefault()
        commit()
      } else if (e.key === 'Backspace' && !text.value && tags.value.length) {
        e.preventDefault()
        remove(tags.value.at(-1)!)
      }
    }
    return () =>
      h('div', { class: 'pwLabelField' }, [
        h('label', { for: props.id }, props.label),
        h('div', { class: 'pwLabels labelEditor' }, [
          ...tags.value.map((tag) =>
            h('span', { key: tag, class: tone(tag) }, [
              title(tag),
              h(
                'button',
                {
                  type: 'button',
                  class: 'labelRemove',
                  'aria-label': ui('移除标签 ', 'Remove label ') + title(tag),
                  onClick: () => remove(tag),
                },
                [
                  h('svg', { width: 12, height: 12, viewBox: '0 0 12 12', 'aria-hidden': 'true' }, [
                    h('path', {
                      d: 'M3 3l6 6M3 9l6-6',
                      stroke: 'currentColor',
                      'stroke-width': 1.5,
                      'stroke-linecap': 'round',
                    }),
                  ]),
                ],
              ),
            ]),
          ),
          h('input', {
            id: props.id,
            autocomplete: 'off',
            maxlength: 160,
            disabled: tags.value.length >= limit,
            placeholder:
              tags.value.length >= limit
                ? ui('已达上限', 'Limit reached')
                : ui('添加标签，回车确认', 'Add label, press Enter'),
            value: text.value,
            onInput: input,
            onCompositionend: input,
            onKeydown: keydown,
            onBlur: commit,
          }),
        ]),
      ])
  },
})
