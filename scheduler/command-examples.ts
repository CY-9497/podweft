import { transferFields } from './transfer'
import type { ErrorLanguage } from './failures'

// Windows PowerShell 5 treats SQLite's experimental warning as a failed
// native command under 2>&1. Keep other stderr and real failures visible.
export const nodeCommand = 'node --disable-warning=ExperimentalWarning'
export const rdCommand = nodeCommand + (process.platform === 'darwin' ? ' "$rd"' : ' $rd')

export function submissionHelp(argv: string[], lang: ErrorLanguage) {
  const [name, flag, locale, language] = argv
  if (
    (name !== 'handoff' && name !== 'test-results') ||
    flag !== '--help' ||
    !(argv.length === 2 || (argv.length === 4 && locale === '--lang' && language === lang))
  )
    return
  const usage = rdCommand + ' ' + name + ' <ref> --file <UTF-8 JSON>'
  const hint =
    lang === 'en'
      ? 'Use the original assignment ID. Omit credentials and query strings.'
      : '使用本次原消息 ID，去掉凭据和查询串。'
  if (name === 'handoff') return { usage, hint, fields: transferFields, limit: 500 }
  return {
    usage,
    hint,
    fields: {
      results: {
        '<context.cases ID>': {
          via: '<channel>',
          status: 'PASS | FAIL | BLOCKED | UNTESTED',
          actual: '<text>',
          evidence: '<text>',
        },
      },
    },
    limit: 500,
  }
}
