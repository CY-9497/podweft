export const casefold = (v: string) =>
  [...v].map((c) => (c === 'ı' ? c : c === 'ẞ' ? 'ss' : c.toUpperCase().toLowerCase())).join('')
export const encode = (s: string, _encoding = 'utf8') => Buffer.from(s, 'utf8')
export const decode = (s: Buffer, _encoding = 'utf8') => s.toString('utf8').replace(/^\uFEFF/, '')
export const html = {
  escape: (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;'),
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
