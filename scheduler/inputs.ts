import * as z from 'zod/mini'
import { scopes } from '../engine/authority'
import { ValueError } from './collections'

// Parse at the command edge, not on every historical ticket. Business guards
// still own role, branch, version, evidence and approval decisions.
const text = z.string().check(z.minLength(1))
const bool = z.optional(z.boolean())
const count = z.optional(z.literal([1, 2]))
const fields = { jointCheck: bool, fullRetest: bool, sharedLogic: bool, accountCount: count }
const outcome = z.literal(['PASS', 'FAIL', 'BLOCKED'])
const choice = {
  category: z.literal(scopes),
  reason: text,
  impact: text,
  plan: text,
  risk: z.literal(['low', 'normal', 'high']),
  reversible: z.literal(true),
  evidence: z.optional(text),
}
const verification = { decision: text, outcome: z.literal(['pass', 'fail', 'rework']), evidence: text }
const actions = {
  decision: z.strictObject({
    ...choice,
    reversible: z.boolean(),
    human: bool,
    action: z.literal('decision'),
    rev: z.optional(z.int()),
  }),
  'resolve-decision': z.looseObject({ action: z.literal('resolve-decision'), ...choice }),
  'decision-result': z.looseObject({ action: z.literal('decision-result'), ...verification }),
  authority: z.looseObject({
    action: z.literal('authority'),
    level: z.literal([0, 1, 2]),
    verified: z.literal(true),
    replyRef: text,
    note: text,
  }),
  'resume-notice': z.looseObject({ action: z.literal('resume-notice'), job: text, ref: text }),
  dispatch: z.looseObject({ action: z.literal('dispatch'), role: text, ...fields }),
  review: z.looseObject({
    action: z.literal('review'),
    job: text,
    ref: text,
    confirmed: z.boolean(),
    completed: z.boolean(),
    result: z.optional(z.literal(['PASS', 'FAIL'])),
  }),
  decide: z.looseObject({
    action: z.literal('decide'),
    result: outcome,
    candidate: text,
    reviewed: z.boolean(),
  }),
  'workflow-skip': z.looseObject({
    action: z.literal('workflow-skip'),
    workflowIndex: z.int().check(z.minimum(0)),
    role: text,
    note: text,
  }),
  approve: z.looseObject({ action: z.literal('approve'), step: text, artifact: text }),
}
const action = z.looseObject({ action: text, rev: z.optional(z.int()) })
const common = { item: z.int().check(z.positive()), event: text }
const event = z.looseObject({ ...common, op: text })
const events = {
  'resolve-decision': z.looseObject({ ...common, op: z.literal('resolve-decision'), ...choice }),
  'decision-result': z.looseObject({ ...common, op: z.literal('decision-result'), ...verification }),
  reserve: z.looseObject({ ...common, op: z.literal('reserve'), role: text, job: text, ...fields }),
  verdict: z.looseObject({ ...common, op: z.literal('verdict'), candidate: text, result: outcome }),
  release: z.looseObject({
    ...common,
    op: z.literal('release'),
    job: text,
    ref: z.string(),
    confirmed: z.boolean(),
    completed: bool,
    result: z.optional(z.literal(['PASS', 'FAIL'])),
  }),
}
const result = z.looseObject({
  status: z.literal(['PASS', 'FAIL', 'BLOCKED', 'UNTESTED']),
  via: text,
  actual: text,
  evidence: text,
})
const test = z.looseObject({
  results: z.record(text, result),
  temporary: z.optional(z.literal(['removed', 'retained', 'pending'])),
  accountStatus: z.optional(z.literal(['logged-out', 'unused', 'unknown'])),
})

export class InputError extends ValueError {
  constructor(readonly issues: { field: string; code: string }[]) {
    super('输入格式不完整，请核对 ' + issues.map((i) => i.field).join('、'))
  }
}
function checked<S extends z.ZodMiniType>(schema: S, value: unknown): z.output<S> {
  const parsed = z.safeParse(schema, value)
  if (!parsed.success)
    throw new InputError(
      parsed.error.issues.slice(0, 6).map((issue) => ({
        field:
          issue.path
            .map((k) =>
              String(k)
                .replace(/[^a-zA-Z0-9_-]/g, '_')
                .slice(0, 64),
            )
            .join('.') || 'JSON',
        code: issue.code,
      })),
    )
  return parsed.data
}
export function actInput(raw: unknown) {
  const input = checked(action, raw)
  if (Object.hasOwn(actions, input.action)) checked(actions[input.action as keyof typeof actions], raw)
  return input
}
export function eventInput(raw: unknown) {
  const input = checked(event, raw)
  if (Object.hasOwn(events, input.op)) checked(events[input.op as keyof typeof events], raw)
  return input
}
export const testInput = (raw: unknown) => checked(test, raw)

export function specialistDecision(op: 'resolve-decision' | 'decision-result', value: unknown) {
  return op === 'resolve-decision'
    ? { ...checked(z.strictObject(choice), value), op }
    : { ...checked(z.strictObject(verification), value), op }
}
