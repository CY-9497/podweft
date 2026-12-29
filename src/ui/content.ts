import { h, type VNodeChild } from 'vue'
// Keep whitespace in the preformatted source, including blank lines at both ends.
export function highlightLines(
  text: string,
  changed: (line: string, index: number) => boolean,
): VNodeChild[] {
  const nodes: VNodeChild[] = []
  text.split('\n').forEach((line, i) => {
    if (i) nodes.push('\n')
    nodes.push(changed(line, i) ? h('mark', line) : line)
  })
  return nodes
}
