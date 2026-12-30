import type { Diagnostics, VersionGroup, VersionCounts } from '../../host/diagnostics'
import { msg, ui, type MessageKey } from './i18n'
const names: Record<VersionGroup, MessageKey> = {
  skill: '核心指南',
  scripts: '调度引擎',
  references: '参考文档',
}
const states = {
  match: ['已是最新', 'ok'],
  custom: ['已自定义', 'syncCustom'],
  update: ['可更新', 'warn'],
  missing: ['未安装', 'dim'],
  conflict: ['更新冲突', 'syncConflict'],
  unknown: ['待核实', 'warn'],
} as const
export function versionTag(state: keyof typeof states, count = 0) {
  const [key, tone] = states[state]
  return { state, tone, text: msg(key) + (count ? ui('（' + count + '）', ' (' + count + ')') : '') }
}
export function versionBadges(data: Diagnostics) {
  return (Object.keys(names) as VersionGroup[]).flatMap((group) => {
    const label = msg(names[group])
    const counts = data.versions?.[group]
    if (!counts) {
      const state = data[group]
      return [{ group, label, ...versionTag(state === 'different' ? 'unknown' : state) }]
    }
    return (['conflict', 'unknown', 'update', 'missing', 'custom'] satisfies (keyof VersionCounts)[])
      .filter((key) => counts[key])
      .map((key) => ({ group, label, ...versionTag(key, group === 'skill' ? 0 : counts[key]) }))
  })
}
