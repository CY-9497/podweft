// Counts are portable. Never persist the command, output, digest or a path.
interface Call {
  name?: unknown
  command?: unknown
  code?: number | null
  ms?: number | null
  state?: string | null
  digest?: string | null
  bytes?: number | null
}
const read =
  /(?:^|[\s;|"'&])(?:Get-Content|Select-String|Get-ChildItem|cat|type|more|head|tail|sed\s+-n|rg(?:\.exe)?|git\s+(?:grep|show))\s/i
const check =
  /(?:^|[\s"';&|/\\])(?:(?:jest|vitest|pytest)(?:\.cmd|\.exe)?|playwright(?:\.cmd)?\s+test|(?:npm|pnpm|bun|yarn)(?:\.cmd)?\s+(?:run\s+)?test(?::[\w-]+)?|(?:mvnw?|gradlew?)(?:\.cmd|\.bat)?\s+(?:[^;|\r\n]*\s)?(?:test|verify))(?=$|[\s"';&|])/i
const search = /(?:^|[\s;|"'])((?:rg(?:\.exe)?|git\s+grep)\s)/i
const install = /\bplaywright(?:\.cmd)?\s+install\b/i
export class CallSignals {
  private digests = new Set<string>()
  private totals = {
    duplicateContent: 0,
    searchMiss: 0,
    testExit: 0,
    unclassified: 0,
    browserSetup: 0,
    lookupsBeforeTest: 0,
    checks: 0,
    largeReads: 0,
  }
  record(call: Call) {
    if (['running', 'cancelled', 'canceled'].includes(call.state ?? '')) return
    const cmd = typeof call.command === 'string' ? call.command : ''
    const failed = call.state === 'failed' || (Number.isInteger(call.code) && call.code !== 0)
    const test = check.test(cmd) && (!read.test(cmd) || /[;\n]|&&/.test(cmd))
    const lookup = !test && (call.name === 'read' || read.test(cmd))
    if (test) this.totals.checks++
    if (lookup && !this.totals.checks) this.totals.lookupsBeforeTest++
    if (install.test(cmd) && (failed || (call.ms ?? 0) >= 60000)) this.totals.browserSetup++
    if (failed) {
      if (test) this.totals.testExit++
      else if (call.code === 1 && call.bytes === 0 && search.test(cmd)) this.totals.searchMiss++
      else this.totals.unclassified++
      return
    }
    if (!lookup) return
    if ((call.bytes ?? 0) >= 128 * 1024) this.totals.largeReads++
    if (typeof call.digest !== 'string' || !call.digest || (call.bytes ?? 0) < 256) return
    if (this.digests.has(call.digest)) this.totals.duplicateContent++
    this.digests.add(call.digest)
  }
  counts() {
    return { ...this.totals }
  }
}
export type SignalCounts = ReturnType<CallSignals['counts']>
export function suggestions(s: SignalCounts, en = false) {
  const reasons: string[] = []
  if (s.browserSetup)
    reasons.push(
      en
        ? 'Check installed browser versions, paths and test settings before retrying setup.'
        : '浏览器准备耗时或失败，先核实本机兼容版本、可执行路径和现有测试配置。',
    )
  if (s.checks && s.lookupsBeforeTest >= 30)
    reasons.push(
      en
        ? 'Try a targeted reproduction earlier to narrow the search.'
        : '首次识别到测试命令前检索较多，可提前构造最小复现，缩小检索范围。',
    )
  if (s.duplicateContent >= 3)
    reasons.push(
      en
        ? 'Several reads returned identical content. Check what changed before rereading.'
        : '多次读取相同内容，先核对是否有新变更，仅补差异。',
    )
  if (s.largeReads)
    reasons.push(
      en
        ? 'Some reads returned at least 128 KiB. Narrow the scope to relevant files or lines.'
        : '单次检索输出达 128 KiB，可先定位相关文件和片段。',
    )
  return reasons
}

// Keep thresholds per chat. Three unrelated short searches are not one
// expensive investigation, even when all belong to the same role.
export function summarizeSignals(
  rows: readonly { activity?: { signals?: SignalCounts } | null }[],
  en = false,
) {
  const samples = rows.flatMap((r) => (r.activity?.signals ? [r.activity.signals] : []))
  if (!samples.length) return null
  const sum = (k: keyof SignalCounts) => samples.reduce((n, s) => n + s[k], 0)
  const measured = samples.filter((s) => s.checks > 0)
  return {
    coverage: samples.length,
    duplicateContent: sum('duplicateContent'),
    searchMiss: sum('searchMiss'),
    testExit: sum('testExit'),
    unclassified: sum('unclassified'),
    browserSetup: sum('browserSetup'),
    largeReads: sum('largeReads'),
    checks: sum('checks'),
    maxLookupsBeforeTest: measured.length ? Math.max(...measured.map((s) => s.lookupsBeforeTest)) : null,
    recommendations: [...new Set(samples.flatMap((s) => suggestions(s, en)))],
  }
}
