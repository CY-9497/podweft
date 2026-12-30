import type { FailureCode } from './failures'
import { DomainError } from '../engine/domain-error'
import { isDeepStrictEqual } from 'node:util'
export class ValueError extends DomainError {
  constructor(
    s: string,
    readonly reason: FailureCode = 'operation_blocked',
    readonly field?: string,
    readonly completed?: readonly string[],
  ) {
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
  code?: string
  constructor(err: { code?: string; message?: string }, reason: FailureCode = 'orca_rejected') {
    super(
      String(err?.code || 'Orca CLI') +
        ' ' +
        String(err?.message || '请求失败').slice(0, 320) +
        ' 请先核对实际结果，不要重复发送',
      reason,
    )
    this.code = err?.code
  }
}
export function ensure(ok: unknown, why: string, reason?: FailureCode) {
  if (!nonempty(ok)) throw new ValueError(why, reason)
}
const sensitiveText =
  /(?:bearer\s+\S+|(?:password|passwd|cookie|token|authorization|api[_-]?key|密码|口令)\s*[:=：]|https?:\/\/[^/\s]*@|[?&]\S+=|sk-[A-Za-z0-9_-]{12,})/i
export function textProblem(v: unknown, limit: number) {
  if (typeof v !== 'string' || !v.trim()) return 'empty'
  if ([...v].length > limit) return 'too_long'
  if (sensitiveText.test(v)) return 'redact'
}
export function safeText(v: unknown, n = 300) {
  ensure(!textProblem(v, n), '请用脱敏短文本或本地材料位置', 'invalid_text')
  return String(v).trim()
}
export const isKind = (v: unknown, k: string) =>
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
export function nonempty(v: unknown): boolean {
  if (!v) return false
  if (Array.isArray(v) || Buffer.isBuffer(v)) return v.length !== 0
  if (v instanceof Map || v instanceof Set) return v.size > 0
  return typeof v !== 'object' || v.constructor !== Object || Object.keys(v).length > 0
}
export const str = (v: unknown) =>
  v instanceof Error
    ? v.message
    : v === null
      ? 'None'
      : v === true
        ? 'True'
        : v === false
          ? 'False'
          : String(v)
export const int = (n: unknown) => {
  if ((typeof n === 'string' && !/^[+-]?\d+$/.test(n.trim())) || n == null || !Number.isFinite(Number(n)))
    throw new ValueError('需要整数')
  return Math.trunc(Number(n))
}
export const equal = (a: unknown, b: unknown): boolean => a === b || isDeepStrictEqual(a, b)
export const has = (v: object | string, k: PropertyKey) =>
  typeof v === 'string'
    ? v.includes(String(k))
    : Array.isArray(v)
      ? v.some((i) => equal(i, k))
      : v instanceof Set
        ? v.has(k) || (typeof k === 'object' && [...v].some((x) => equal(x, k)))
        : Object.hasOwn(v, k)
// Legacy ledger keys are looked up by name. Missing fields are distinct from false and null.
export function at<T, K extends keyof T>(v: T | null | undefined, k: K): Required<T>[K]
export function at(v: unknown, k: PropertyKey): unknown
export function at(v: unknown, k: PropertyKey) {
  if (v != null && Object.hasOwn(Object(v), k)) return Reflect.get(Object(v), k)
  throw new ValueError(
    '缺少字段 ' + String(k).slice(0, 80),
    'missing_field',
    String(k)
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, 80),
  )
}
