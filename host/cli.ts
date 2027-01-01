import { itemStatus } from './item-status'
import { execFile, spawnSync } from 'node:child_process'
import { macCliPaths, macProfile } from './mac'
import { statSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join, normalize, resolve } from 'node:path'
import { CliError } from '../scheduler/collections'
import type { Cli, Row } from '../engine/store'
import { CliShapeError, cliIssue, isReadCommand } from './cli-contract'
export { CliShapeError, runtimeVersion } from './cli-contract'

const windows = process.platform === 'win32'
const key = (file: string) => (windows ? normalize(file).toLowerCase() : normalize(file))
const unavailable = () =>
  new CliError({ message: '请核对当前实例的 Orca CLI 路径与安装状态。' }, 'orca_unavailable')
const uncertain = () => new CliError({ message: '无法确认本次命令的执行结果。' }, 'orca_unconfirmed')

export function orcaProfile(env: NodeJS.ProcessEnv = process.env): string {
  return env.ORCA_USER_DATA_PATH
    ? resolve(env.ORCA_USER_DATA_PATH)
    : process.platform === 'darwin'
      ? macProfile(homedir())
      : join(env.APPDATA || join(homedir(), 'AppData', 'Roaming'), 'Orca')
}

// Select one installation before dispatch. A broken pin is not a reason to
// send the same request to a different running desktop or PATH entry.
function executable(option: string | null, env: NodeJS.ProcessEnv) {
  const pinned = env.ORCA_CLI_COMMAND
  if (option && pinned && key(option) !== key(pinned))
    throw new CliError({ message: '请使用当前 Orca 实例指定的 CLI。' }, 'orca_unavailable')
  let file = option || pinned
  if (!file) {
    const resources =
      env.ORCA_APP_RESOURCES_PATH || (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath
    if (resources) file = join(resources, 'bin', windows ? 'orca.exe' : 'orca')
    else if (process.platform === 'darwin' && !env.ORCA_DEV_REPO_ROOT) {
      const found = macCliPaths(homedir(), process.execPath).filter((path) => {
        try {
          return statSync(path, { throwIfNoEntry: false })?.isFile()
        } catch {
          throw unavailable()
        }
      })
      if (found.length !== 1) throw unavailable()
      file = found[0]
    } else if (windows && !env.ORCA_DEV_REPO_ROOT) {
      const local = env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local')
      file = join(local, 'Programs', 'orca', 'resources', 'bin', 'orca.exe')
    }
  }
  if (!file || !isAbsolute(file) || (windows && !/^[a-z]:[\\/].*\.exe$/i.test(file))) throw unavailable()
  try {
    if (statSync(file).isFile()) return file
  } catch {
    /* Never forward filesystem errors to the panel. */
  }
  throw unavailable()
}

function argsFor(args: string[]) {
  const at = args.indexOf('--environment')
  if (
    (at >= 0 && (args[at + 1] !== 'local' || at !== args.lastIndexOf('--environment'))) ||
    args.some((arg) => /^--(?:environment=|pairing-code(?:=|$))/.test(arg))
  )
    throw new CliError({ message: '只能使用当前实例的本机环境。' })
  return at < 0 ? [...args, '--environment', 'local', '--json'] : [...args, '--json']
}

type Parser = (raw: string) => Row
function result(status: number | null, stdout: string, parse: Parser, args: string[]): Row {
  if (status === null) throw uncertain()
  const invalid = () => (status === 0 && isReadCommand(args) ? new CliShapeError('ok/result') : uncertain())
  let doc: Row
  try {
    doc = parse(stdout.replace(/^\uFEFF/, ''))
  } catch {
    throw invalid()
  }
  if (doc?.ok === false) {
    const code = doc.error?.code
    if (
      args[0] === 'orchestration' &&
      args[1] === 'send' &&
      (doc.result?.messageId ||
        doc.result?.sent === true ||
        (typeof code === 'string' && /(?:timeout|timed_out)/i.test(code)))
    )
      throw uncertain()
    throw new CliError({
      code: typeof code === 'string' && /^[a-z][a-z0-9_]{0,63}$/.test(code) ? code : undefined,
    })
  }
  if (
    status !== 0 ||
    doc?.ok !== true ||
    !doc.result ||
    typeof doc.result !== 'object' ||
    Array.isArray(doc.result)
  )
    throw invalid()
  // A refusal is definitive only without a conflicting message receipt.
  if (
    args[0] === 'orchestration' &&
    args[1] === 'send' &&
    doc.result.sent === false &&
    doc.result.messageId == null
  )
    throw new CliError({ message: 'Orca 未发出派工消息。' })
  // A contradictory receipt is never positive evidence of delivery.
  if (
    args[0] === 'orchestration' &&
    ['send', 'reply'].includes(args[1]) &&
    (doc.result.sent === false || doc.result.ok === false)
  )
    throw uncertain()
  const issue = cliIssue(args, doc.result)
  if (issue) throw new CliShapeError(issue)
  if (args[0] === 'bot' && args[1] === 'item') {
    const cards = args[2] === 'list' ? doc.result.items : [doc.result.item ?? doc.result]
    for (const card of cards) if (typeof card?.status === 'string') card.status = itemStatus(card.status)
  }
  return doc.result
}

const options = { encoding: 'utf8' as const, windowsHide: true, maxBuffer: 16 * 1024 * 1024 }

export function runOrcaSync(option: string | null, args: string[], parse: Parser) {
  const file = executable(option, process.env)
  const argv = argsFor(args)
  let response
  try {
    response = spawnSync(file, argv, { ...options, env: process.env, timeout: 45000 })
  } catch {
    throw uncertain()
  }
  if (response.error) throw uncertain()
  return result(response.status, response.stdout, parse, args)
}

// Capture the worker's original profile. Missing CLI must not block offline
// board reads, so validate lazily when an operation actually needs the host.
export function createOrcaCli(): Cli {
  const env = { ...process.env }
  return async (...args) => {
    const file = executable(null, env)
    const argv = argsFor(args)
    const response = await new Promise<{ status: number | null; stdout: string }>((resolve) => {
      execFile(file, argv, { ...options, env, timeout: 18000 }, (error, stdout) => {
        const status = !error ? 0 : !error.killed && typeof error.code === 'number' ? error.code : null
        resolve({ status, stdout })
      })
    }).catch(() => {
      throw uncertain()
    })
    return result(response.status, response.stdout, JSON.parse, args)
  }
}
