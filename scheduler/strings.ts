import { ValueError, items, str } from './collections'
export const chr = String.fromCodePoint,
  ord = (c: string) => c.codePointAt(0)!
export const issSpace = (c: string) => /^\s+$/u.test(c)
export const isspace = issSpace
export const lower = (v: string) => v.toLowerCase()
export const casefold = (v: string) =>
  [...v].map((c) => (c === 'ı' ? c : c === 'ẞ' ? 'ss' : c.toUpperCase().toLowerCase())).join('')
export const isascii = (v: string) => /^[\x00-\x7F]*$/.test(v)
export const isalnum = (v: string) => /^[\p{L}\p{N}]+$/u.test(v)
export const startswith = (v: string, p: any) =>
  Array.isArray(p) ? p.some((x) => v.startsWith(x)) : v.startsWith(p)
export const endswith = (v: string, p: string) => v.endsWith(p)
export const removeprefix = (v: string, k: string) => (v.startsWith(k) ? v.slice(k.length) : v)
export const removesuffix = (v: string, k: string) => (k && v.endsWith(k) ? v.slice(0, -k.length) : v)
export const lstrip = (s: string, c?: string) => {
  if (!c) return s.trimStart()
  let i = 0
  while (i < s.length && c.includes(s[i])) i++
  return s.slice(i)
}
export const rstrip = (s: string, c?: string) => {
  if (!c) return s.trimEnd()
  let i = s.length
  while (i && c.includes(s[i - 1])) i--
  return s.slice(0, i)
}
export const strip = (s: string, c?: string) => rstrip(lstrip(s, c), c)
export const replace = (v: string, a: string, b: string) => v.replaceAll(a, () => b)
export const join = (sep: string, v: any) => Array.from(items(v), str).join(sep)
export const partition = (s: string, sep: string) => {
  const i = s.indexOf(sep)
  return i === -1 ? [s, '', ''] : [s.slice(0, i), sep, s.slice(i + sep.length)]
}
export const split = (s: string, sep?: string, n?: number) => {
  if (sep == null) return s.trim() ? s.trim().split(/\s+/) : []
  const a = s.split(sep)
  if (n == null || a.length <= n + 1) return a
  return [...a.slice(0, n), a.slice(n).join(sep)]
}
export const rsplit = (s: string, sep: string, n: number) => {
  const a = s.split(sep)
  return a.length > n + 1 ? [a.slice(0, -n).join(sep), ...a.slice(-n)] : a
}
export const splitlines = (s: string) => (s ? s.replace(/\r?\n$/, '').split(/\r?\n/) : [])
export const encode = (s: string, _encoding = 'utf8') => Buffer.from(s, 'utf8')
export const decode = (s: Buffer, _encoding = 'utf8') => s.toString('utf8').replace(/^\uFEFF/, '')
export const html = {
  escape: (s: string, _options?: any) =>
    s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;'),
}
export function urlsplit(raw: string) {
  const m = /^(https?):\/\/([^/?#]*)([^?#]*)/i.exec(raw)
  if (!m)
    return { scheme: '', hostname: '', path: '', netloc: '', port: null, username: null, password: null }
  const u = new URL(raw)
  return {
    scheme: m[1].toLowerCase(),
    hostname: u.hostname,
    netloc: m[2],
    path: m[3],
    port: u.port ? +u.port : null,
    username: m[2].includes('@') ? u.username : null,
    password: u.password || null,
  }
}
function pattern(s: string, flags = 0, kind = '') {
  const inline = s.match(/^\(\?([isx]+)\)/)?.[1] || ''
  if (inline) s = s.slice(inline.length + 3)
  if (inline.includes('x')) s = s.replace(/\n\s*/g, '')
  s = s.replaceAll('(?P<', '(?<').replaceAll('\\w', '\\p{L}\\p{N}_')
  // Unicode word classes are used both inside and outside character sets.
  s = s.replace(/\\p\{L\}\\p\{N\}_(?![^\[\]]*\])/g, '[\\p{L}\\p{N}_]')
  return new RegExp(
    (kind ? '^(?:' : '') + s + (kind === 'full' ? ')$' : kind ? ')' : ''),
    'u' + (flags & 1 || inline.includes('i') ? 'i' : '') + (flags & 2 || inline.includes('s') ? 's' : ''),
  )
}
function compile(s: string, flags = 0) {
  function search(v: string, kind = '') {
    if (typeof v !== 'string') throw new ValueError('需要文本')
    return pattern(s, flags, kind).exec(v)
  }
  function matches(v: string) {
    const p = pattern(s, flags)
    return Array.from(v.matchAll(new RegExp(p, p.flags + 'g')))
  }
  return {
    search,
    match: (v: string) => search(v, 'match'),
    fullmatch: (v: string) => search(v, 'full'),
    finditer: (v: string) => matches(v).map((r) => ({ ...r.groups, start: () => r.index })),
    findall: (v: string) => matches(v).map((r) => r[1] ?? r[0]),
    sub: (b: string, v: string) => {
      const p = pattern(s, flags)
      return v.replace(new RegExp(p, p.flags + 'g'), b.replace(/\\(\d)/g, '$$$1'))
    },
  }
}
export const re = {
  I: 1,
  S: 2,
  compile,
  escape: (v: string) => v.replace(/[.*+?^$(){\}|[\]\\]/g, '\\$&'),
  fullmatch: (s: string, v: string, flags = 0) => compile(s, flags).fullmatch(v),
  search: (s: string, v: string, flags = 0) => compile(s, flags).search(v),
  match: (s: string, v: string, flags = 0) => compile(s, flags).match(v),
  findall: (s: string, v: string) => compile(s).findall(v),
  sub: (s: string, b: string, v: string) => compile(s).sub(b, v),
}
