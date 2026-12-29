// SQLite stores Windows FILETIME as a JSON integer. Never pass it through a
// rounded JS number when a worker rewrites an unrelated field of the ticket.
export function decodeLedger<T = unknown>(raw: string): T {
  return JSON.parse(raw, (_key: string, value: unknown, ctx?: { source?: string }) => {
    const literal = ctx?.source
    return typeof value === 'number' &&
      Number.isInteger(value) &&
      !Number.isSafeInteger(value) &&
      literal &&
      /^-?\d+$/.test(literal)
      ? BigInt(literal)
      : value
  }) as T
}

export interface Encoding {
  sort_keys?: boolean
  ensure_ascii?: boolean
}
// Existing project and receipt fingerprints include separators, key ordering and
// escaped UTF-16 code units. Preserve these when reading old records.
export function encodeLedger(value: unknown, options: Encoding = {}): string {
  const encode = (v: unknown): string => {
    if (v == null) return 'null'
    if (typeof v === 'bigint') return v.toString()
    if (Array.isArray(v) || v instanceof Set) return '[' + Array.from(v, encode).join(', ') + ']'
    if (typeof v === 'object') {
      if ('toJSON' in v && typeof v.toJSON === 'function') return encode(v.toJSON())
      const record = v as Record<string, unknown>
      const keys = Object.keys(record)
      if (options.sort_keys) keys.sort()
      return '{' + keys.map((k) => encode(k) + ': ' + encode(record[k])).join(', ') + '}'
    }
    const encoded = JSON.stringify(v)
    return options.ensure_ascii === false
      ? encoded
      : encoded.replace(/[^\x20-\x7e]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'))
  }
  return encode(value)
}
export const canonicalJson = (value: unknown) => encodeLedger(value, { sort_keys: true })
