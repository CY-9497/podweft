import { isDeepStrictEqual } from 'node:util'
export type Value = any
export class ValueError extends Error {
  constructor(s: string) {
    super(s)
    this.name = 'ValueError'
  }
}
export class Exit extends Error {
  constructor(public status: number) {
    super('exit')
  }
}
export class CliError extends ValueError {
  code: string
  constructor(err: Value) {
    super(
      String(err?.code || 'Orca CLI') +
        ' ' +
        String(err?.message || '请求失败').slice(0, 320) +
        ' 请先核对实际结果，不要重复发送',
    )
    this.code = err?.code
  }
}
export function ensure(ok: Value, why: string) {
  if (!nonempty(ok)) throw new ValueError(why)
}
export function safeText(v: unknown, n = 300) {
  ensure(
    typeof v === 'string' &&
      !!v.trim() &&
      [...v].length <= n &&
      !/(?:bearer\s+\S+|(?:password|passwd|cookie|token|authorization|api[_-]?key|密码|口令)\s*[:=：]|https?:\/\/[^/\s]*@|[?&]\S+=|sk-[A-Za-z0-9_-]{12,})/i.test(
        v,
      ),
    '请用脱敏短文本或本地材料位置',
  )
  return String(v).trim()
}
export const errorName = (e: Value) => e?.name || typeof e
export const isKind = (v: Value, k: string) =>
  k === 'dict'
    ? !!v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Set) && !Buffer.isBuffer(v)
    : k === 'int'
      ? Number.isSafeInteger(v) || typeof v === 'bigint'
      : k === 'bool'
        ? typeof v === 'boolean'
        : k === 'list'
          ? Array.isArray(v)
          : k === 'str'
            ? typeof v === 'string'
            : k === 'ValueError'
              ? v instanceof ValueError
              : typeof v === k
export function nonempty(v: Value): boolean {
  if (!v) return false
  if (Array.isArray(v) || Buffer.isBuffer(v)) return v.length !== 0
  if (v instanceof Map || v instanceof Set) return v.size > 0
  return typeof v !== 'object' || v.constructor !== Object || Object.keys(v).length > 0
}
export const bool = nonempty
export const first = (...f: (() => Value)[]) => {
  let result
  for (const x of f) {
    result = x()
    if (nonempty(result)) break
  }
  return result
}
export const chain = (...f: (() => Value)[]) => {
  let result
  for (const x of f) {
    result = x()
    if (!nonempty(result)) break
  }
  return result
}
export const str = (v: Value) =>
  v instanceof Error
    ? v.message
    : v === null
      ? 'None'
      : v === true
        ? 'True'
        : v === false
          ? 'False'
          : String(v)
export const int = (n: Value) => {
  if ((typeof n === 'string' && !/^[+-]?\d+$/.test(n.trim())) || n == null || !Number.isFinite(Number(n)))
    throw new ValueError('需要整数')
  return Math.trunc(Number(n))
}
export const round = Math.round
export const len = (v: Value) =>
  typeof v === 'string'
    ? [...v].length
    : v instanceof Set
      ? v.size
      : Array.isArray(v) || Buffer.isBuffer(v)
        ? v.length
        : Object.keys(v).length
export const equal = (a: Value, b: Value): boolean => a === b || isDeepStrictEqual(a, b)
export const has = (v: Value, k: Value) =>
  typeof v === 'string'
    ? v.includes(k)
    : Array.isArray(v)
      ? v.some((i) => equal(i, k))
      : v instanceof Set
        ? v.has(k) || (typeof k === 'object' && [...v].some((x) => equal(x, k)))
        : Object.hasOwn(v, k)
export const items = (v: Value): any =>
  v != null && typeof v[Symbol.iterator] === 'function' ? v : Object.keys(v)
export const list = (v: Value = []) => Array.from<any>(items(v))
export const set = (v: Value = []) => new Set<any>(items(v))
export const entries = (v: Value): any[] => Object.entries(v)
export const values = (v: Value): any[] => Object.values(v)
export const record = (pairs: Iterable<any>): Value => Object.fromEntries(pairs)
export const unique = (v: Value) => Array.from(set(v))
export const iter = items
export function next(v: Value, def: Value = null) {
  for (const x of items(v)) return x
  return def
}
export function all(v: Value) {
  for (const x of items(v)) if (!nonempty(x)) return false
  return true
}
export function any(v: Value) {
  for (const x of items(v)) if (nonempty(x)) return true
  return false
}
export function sum(v: Value) {
  let n = 0
  for (const x of items(v)) n += Number(x)
  return n
}
export const map = (f: (x: any) => any, v: Value) => list(v).map((x) => f(x))
export const enumerate = (v: Value) => list(v).map((x, i) => [i, x])
export const range = (n: number) => Array.from({ length: n }, (_, i) => i)
export const zip = (a: Value, b: Value) =>
  list(a)
    .slice(0, len(b))
    .map((x, i) => [x, b[i]])
export const reversed = (v: Value) => list(v).reverse()
export const union = (a: Value, b: Value): any =>
  a instanceof Set ? new Set([...a, ...items(b)]) : typeof a === 'number' ? a | b : { ...a, ...b }
export const intersect = (a: Set<any>, b: Value) => new Set([...a].filter((k) => has(b, k)))
export const intersection = intersect
export const difference = (a: Set<any>, b: Set<any>) =>
  new Set([...a, ...b].filter((k) => a.has(k) !== b.has(k)))
export const within = (a: Value, b: Value) => (a instanceof Set ? [...a].every((k) => has(b, k)) : a <= b)
export const plus = (a: Value, b: Value): any => (Array.isArray(a) ? a.concat(b) : a + b)
export const subtract = (a: Value, b: Value): any =>
  a instanceof Set ? new Set([...a].filter((k) => !has(b, k))) : a - b
export const total_seconds = (n: number) => n / 1000
export const clone = structuredClone
export const copy = (v: Value) => (Array.isArray(v) ? [...v] : { ...v })
const defaults = new WeakMap<object, () => any>()
export function at(v: Value, k: Value): Value {
  if (Object.hasOwn(v, k)) return v[k]
  if (defaults.has(v)) {
    const value = defaults.get(v)!()
    setdefault(v, k, value)
    return value
  }
  throw new ValueError('缺少字段 ' + String(k).slice(0, 80))
}
export const get = (v: Value, k: Value, d: Value = null): Value => (Object.hasOwn(v, k) ? v[k] : d)
export const getattr = get
export function setdefault(v: Value, k: Value, d: Value = null): Value {
  if (!Object.hasOwn(v, k))
    Object.defineProperty(v, k, { value: d, enumerable: true, writable: true, configurable: true })
  return v[k]
}
export function pop(v: Value, k?: Value, d?: Value): Value {
  if (Array.isArray(v)) return v.pop()
  if (v instanceof Set) {
    const a = next(v)
    v.delete(a)
    return a
  }
  if (!Object.hasOwn(v, k)) {
    if (d === undefined) throw new ValueError('缺少字段 ' + k)
    return d
  }
  const a = v[k]
  delete v[k]
  return a
}
export function Counter(v: Value = []): Value {
  const dict: Value = {}
  defaults.set(dict, () => 0)
  for (const x of items(v)) dict[x] = get(dict, x, 0) + 1
  return dict
}
export function defaultdict(f: () => any): Value {
  const dict = {}
  defaults.set(dict, f)
  return dict
}
export function update(v: Value, ...parts: Value[]) {
  for (const p of parts) {
    if (v instanceof Set) {
      for (const k of items(p)) v.add(k)
    } else if (typeof v.update === 'function') v.update(p)
    else
      for (const [k, x] of Object.entries(p))
        Object.defineProperty(v, k, { value: x, enumerable: true, configurable: true, writable: true })
  }
}
export const add = (v: Set<any>, x: Value) => v.add(x)
export const discard = (v: Set<any>, x: Value) => v.delete(x)
export const extend = (v: any[], x: Value) => v.push(...items(x))
export function clear(v: Value) {
  for (const k of Object.keys(v)) delete v[k]
}
function order(a: any, b: any): number {
  if (Array.isArray(a) && Array.isArray(b)) {
    for (let i = 0; i < Math.min(a.length, b.length); i++) {
      const delta = order(a[i], b[i])
      if (delta) return delta
    }
    return a.length - b.length
  }
  return a < b ? -1 : a > b ? 1 : 0
}
type Rank = { key?: (x: any) => any; default?: any }
export function sort(v: any[], opts: Rank = {}) {
  const score = opts.key || ((x: any) => x)
  return v.sort((a, b) => order(score(a), score(b)))
}
export const sorted = ([v]: any[], opts: Rank = {}) => sort(list(v), opts)
export function max(args: any[], opts: Rank = {}): any {
  const a = args.length === 1 ? items(args[0]) : args,
    key = opts.key || ((x: any) => x)
  let best
  for (const v of a) if (best === undefined || order(key(v), key(best)) > 0) best = v
  return best === undefined ? opts.default : best
}
export const min = (args: any[], opts: Rank = {}) => sorted([args.length === 1 ? args[0] : args], opts)[0]
export const index = (v: Value, k: Value) => v.indexOf(k)
export const find = index
export const count = (v: Value, k: Value) =>
  typeof v === 'string' ? v.split(k).length - 1 : v.filter((i: any) => equal(i, k)).length
export function TopologicalSorter(graph: Record<string, string[]>) {
  return {
    static_order: () => {
      const pending = new Map<string, string[]>(Object.entries(graph)),
        result: string[] = []
      while (pending.size) {
        const ready = [...pending].filter(([, deps]) => deps.every((d: string) => !pending.has(d)))
        if (!ready.length) throw new ValueError('任务之间存在循环依赖')
        for (const [key] of ready) {
          pending.delete(key)
          result.push(key)
        }
      }
      return result
    },
  }
}
