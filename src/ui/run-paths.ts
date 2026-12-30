import { defineComponent, h, onMounted, onUnmounted, ref, shallowRef, watch, type PropType } from 'vue'
import type { ReplayState } from './replay'

function measure(loom: HTMLElement) {
  const lead = loom.querySelector<HTMLElement>('.leadbox')
  if (!lead || window.innerWidth <= 855) return []
  // Use the grid's own coordinates so CSS zoom applies to nodes and paths together.
  const right = lead.offsetLeft + lead.offsetWidth
  const center = lead.offsetTop + lead.offsetHeight / 2
  const members = loom.querySelectorAll<HTMLElement>('.member')
  // Keep the outside ports clear of the lead card's rounded corners.
  const spacing = Math.min(39, (lead.offsetHeight - 34) / Math.max(1, members.length - 1))
  const routes = []
  for (const [i, member] of members.entries()) {
    const id = Number(member.dataset.rid)
    const result = loom.querySelector<HTMLElement>(`.artifact[data-rid="${id}"]`)
    if (!result) continue
    const x = member.offsetLeft
    const y = member.offsetTop + member.offsetHeight / 2
    const start = center + (i - (members.length - 1) / 2) * spacing
    // A horizontal tangent alone bends away under the arrow on tall graphs.
    // Reserve a straight shaft at both ends, including during reverse playback.
    const from = right + 2
    const to = x - 8
    const shaft = Math.min(16, (to - from) / 4)
    const mid = (from + to) / 2
    routes.push({
      id,
      status: Number(member.dataset.state),
      spacing,
      assignment: `M${from} ${start} H${from + shaft} C${mid} ${start},${mid} ${y},${to - shaft} ${y} H${to}`,
      delivery: `M${x + member.offsetWidth + 6} ${y} H${result.offsetLeft - 7}`,
    })
  }
  return routes
}

export const RunPaths = defineComponent({
  name: 'RunPaths',
  props: {
    state: { type: Object as PropType<ReplayState>, required: true },
    active: Number,
  },
  setup(props) {
    const svg = ref<SVGSVGElement>()
    const routes = shallowRef<ReturnType<typeof measure>>([])
    const reduced = ref(false)
    let observer: ResizeObserver | undefined
    let motion: MediaQueryList | undefined
    function updateMotion() {
      reduced.value = !!motion?.matches
    }
    function update() {
      const loom = svg.value?.parentElement
      if (loom) routes.value = measure(loom)
    }
    onMounted(() => {
      motion = window.matchMedia('(prefers-reduced-motion: reduce)')
      motion.addEventListener('change', updateMotion)
      updateMotion()
      const loom = svg.value?.parentElement
      if (loom) {
        observer = new ResizeObserver(update)
        observer.observe(loom)
      }
      update()
    })
    // A replay step can change the arrows without resizing the grid.
    watch(() => props.state, update, { flush: 'post' })
    onUnmounted(() => {
      observer?.disconnect()
      motion?.removeEventListener('change', updateMotion)
    })
    return () =>
      h('svg', { ref: svg, class: 'paths' }, [
        h(
          'defs',
          props.state.stroke.flatMap((color) =>
            [true, false].map((inbound) => {
              const key = inbound ? 'return-' + color : color
              // Only return arrows share the lead's edge. Keep other markers full size.
              const size = inbound ? Math.min(12, (routes.value[0]?.spacing ?? 16) * 0.8) : 12
              return h(
                'marker',
                {
                  key,
                  id: key,
                  markerUnits: 'userSpaceOnUse',
                  viewBox: '0 0 7 7',
                  preserveAspectRatio: 'none',
                  markerWidth: Math.min(12, size * 1.35),
                  markerHeight: size,
                  orient: 'auto-start-reverse',
                  refX: 6.5,
                  refY: 3.5,
                },
                [h('path', { d: 'M0 0L7 3.5 0 7 2 3.5Z', fill: 'var(--' + color + ')' })],
              )
            }),
          ),
        ),
        ...routes.value.flatMap(({ id, status, assignment, delivery }) => {
          const color = props.state.stroke[status]
          const live = status === 0
          const lit = props.active === id
          const path = (d: string, start: boolean, part: string) =>
            h('path', {
              key: part + id,
              d,
              'data-rid': id,
              class: ['route', { live, lit }],
              style: { '--state': 'var(--' + color + ')' },
              [start ? 'marker-start' : 'marker-end']: 'url(#' + (start ? 'return-' : '') + color + ')',
            })
          return [
            path(assignment, !live, 'assignment'),
            live && !reduced.value
              ? h(
                  'circle',
                  { key: 'bead' + id, class: ['bead', { lit }], r: 3.7, 'data-rid': id, fill: 'var(--blue)' },
                  [h('animateMotion', { path: assignment, dur: '2s', repeatCount: 'indefinite' })],
                )
              : null,
            path(delivery, false, 'delivery'),
          ]
        }),
      ])
  },
})
