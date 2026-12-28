import type { Row } from '../engine/store'
import type { Bot } from './types'
import { createHash, randomUUID } from 'node:crypto'
import { readFile, realpath, readdir, lstat, writeFile, rename, unlink } from 'node:fs/promises'
import { join } from 'node:path'

const normalize = (text: string) => text.replace(/\r\n/g, '\n').trim()
const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')

// Only the prose between the Bot title and the first Markdown section is editable.
function section(raw: string) {
  const title = raw.match(/^\uFEFF?# [^\r\n]+\r?\n/)
  if (!title) throw Error('unrecognized soul')
  const rest = raw.slice(title[0].length)
  const boundary = rest.search(/^ {0,3}#{1,6}(?:\s|$)/m)
  const body = boundary < 0 ? rest : rest.slice(0, boundary)
  const suffix = boundary < 0 ? '' : rest.slice(boundary)
  const nl = title[0].endsWith('\r\n') ? '\r\n' : '\n'
  const duty = normalize(body)
  return {
    duty,
    replace(text: string) {
      const next = normalize(text)
      if (!next || /^ {0,3}#{1,6}(?:\s|$)/m.test(next) || next.includes('\0')) throw Error('invalid duty')
      const start = body.match(/^\s*/)![0]
      const end = body.match(/\s*$/)![0]
      return title[0] + (duty ? start : nl) + next.replaceAll('\n', nl) + (duty ? end : nl + nl) + suffix
    },
  }
}

async function locate(home: string, bot: Bot) {
  const base = join(home, '.orca', 'bots')
  const matches = []
  for (const item of await readdir(base, { withFileTypes: true })) {
    if (!item.isDirectory()) continue
    const dir = join(base, item.name)
    let info
    try {
      info = JSON.parse(await readFile(join(dir, 'bot.json'), 'utf8'))
    } catch {
      continue
    }
    if (info.id === bot.id && info.name === bot.name) matches.push(dir)
  }
  if (matches.length !== 1) throw Error('unknown bot')
  const file = join(matches[0], 'SOUL.md')
  const stat = await lstat(file)
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > 256 * 1024 || (await realpath(file)) !== file)
    throw Error('unexpected soul file')
  return file
}

export async function syncDuty(home: string, bot: Bot, request: Row) {
  const file = await locate(home, bot)
  const bytes = await readFile(file)
  const raw = bytes.toString('utf8')
  if (!Buffer.from(raw).equals(bytes)) throw Error('invalid encoding')
  const part = section(raw)
  const rev = digest(bytes)
  if (request.action === 'preview') return { name: bot.name, duty: part.duty, rev, paused: !!bot.paused }
  if (request.action !== 'apply' || request.confirmed !== true || bot.paused) throw Error('not approved')
  if (request.rev !== rev) return { conflict: true }
  const next = part.replace(request.duty)
  if (next === raw) return { saved: true }
  const tmp = file + '.' + randomUUID() + '.tmp'
  try {
    await writeFile(tmp, next, { flag: 'wx', mode: 0o600 })
    if ((await locate(home, bot)) !== file || digest(await readFile(file)) !== rev) return { conflict: true }
    await rename(tmp, file)
    return { saved: (await readFile(file, 'utf8')) === next }
  } finally {
    await unlink(tmp).catch(() => {})
  }
}
