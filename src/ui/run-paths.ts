import { defineComponent, h, onMounted, onUnmounted, ref, shallowRef, watch, type PropType } from 'vue'
import type { ReplayState } from './replay'

function measure(loom: HTMLElement) {
  const lead = loom.querySelector<HTMLElement>('.leadbox')
  if (!lead || window.innerWidth <= 855) return []
  // Use the grid's own coordinates so CSS zoom applies to nodes and paths together.
  const right = lead.offsetLeft + lead.offsetWidth
  const center = lead.offsetTop + lead.offsetHeight / 2
  const members = loom.querySelectorAll<HTMLElement>('.member')
  const spacing = Math.min(39, lead.offsetHeight / (members.length + 1))
  const probe = document.createElementNS('http://www.w3.org/2000/svg', 'path')
  const routes = []
  for (const [i, member] of members.entries()) {
    const id = Number(member.dataset.rid)
    const result = loom.querySelector<HTMLElement>(`.artifact[data-rid="${id}"]`)
    if (!result) continue
    const x = member.offsetLeft
    const y = member.offsetTop + member.offsetHeight / 2
    const start = center + (i - (members.length - 1) / 2) * spacing
    const a = right + (x - right) * 0.48
    const b = right + (x - right) * 0.52
    const assignment = `M${right + 2} ${start} C${a} ${start},${b} ${y},${x - 8} ${y}`
    const status = Number(member.dataset.state)
    const size = status === 0 ? 12 : Math.min(12, spacing * 0.8)
    // SVG auto orientation only sees the horizontal endpoint tangent.
    // Aim along the chord from the arrow's notch to its tip on the original curve.
    probe.setAttribute('d', assignment)
    const length = status === 0 ? probe.getTotalLength() : 0
    const tip = probe.getPointAtLength(length)
    const notch = probe.getPointAtLength(length + ((status === 0 ? -1 : 1) * size * 5) / 7)
    routes.push({
      id,
      status,
      size,
      angle: (Math.atan2(tip.y - notch.y, tip.x - notch.x) * 180) / Math.PI,
      assignment,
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
          [
            ...props.state.stroke.map((color) => ({ key: color, color, size: 12, angle: 0 })),
            ...routes.value.map(({ id, status, size, angle }) => ({
              key: 'assignment-' + id,
              color: props.state.stroke[status],
              size,
              angle,
            })),
          ].map(({ key, color, size, angle }) => {
            return h(
              'marker',
              {
                key,
                id: key,
                markerUnits: 'userSpaceOnUse',
                viewBox: '0 0 7 7',
                markerWidth: size,
                markerHeight: size,
                orient: angle,
                refX: 7,
                refY: 3.5,
              },
              [h('path', { d: 'M0 0L7 3.5 0 7 2 3.5Z', fill: 'var(--' + color + ')' })],
            )
          }),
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
              [start ? 'marker-start' : 'marker-end']:
                'url(#' + (part === 'assignment' ? 'assignment-' + id : color) + ')',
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
