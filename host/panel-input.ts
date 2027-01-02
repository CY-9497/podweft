import * as z from 'zod/mini'
import { workflowScopes, workflowModes } from '../engine/workflow-policy'
import { scopes } from '../engine/authority'

const empty = z.strictObject({})
const text = z.string()
const ref = text.check(z.minLength(1))
const index = z.int().check(z.minimum(0))
const item = z.int().check(z.positive())
const bool = z.boolean()
const confirmed = z.literal(true)
const language = z.literal(['en', 'zh'])
const team = { version: index, team: index, confirmed }
const publication = { ...team, revision: index }
const assignment = { team: index, role: ref, botId: ref, version: index }

const authority = z.object({ level: z.literal([0, 1, 2]), scopes: z.array(z.literal(scopes)) })
const file = { rev: ref, name: ref }
const skill = { id: ref, rev: ref, selected: z.optional(ref) }
const task = z.object({ item, force: z.optional(bool), selected: z.optional(ref) })
// Persist additional view settings and legacy team fields during upgrades.
// Validate the parts used by the worker without projecting away user settings.
const role = z.looseObject({
  roleKey: z.optional(text),
  allowShared: z.optional(bool),
  id: ref,
  name: text,
  on: bool,
  group: text,
  icon: text,
  bot: text,
  skills: z.array(text),
  duty: text,
  authority: z.optional(authority),
})
const step = z.looseObject({
  skill: z.optional(ref),
  reviewOnly: z.optional(bool),
  acceptJoint: z.optional(bool),
  label: text,
  owner: z.union([text, index]),
  kind: index,
  work: text,
  fail: index,
})
const template = z.looseObject({
  general: z.optional(bool),
  teamId: z.optional(ref),
  tags: z.optional(z.array(ref)),
  roles: z.optional(z.array(role)),
  owners: z.optional(z.array(z.nullable(text))),
  defs: z.optional(
    z.array(z.looseObject({ name: text, tags: z.optional(z.array(ref)), steps: z.array(z.array(step)) })),
  ),
  groups: z.optional(
    z.array(z.union([index, z.looseObject({ id: ref, name: text, parent: text, color: text })])),
  ),
})
const settings = z.looseObject({ teams: z.array(text), templates: z.array(template) })
const settingsQuery = { selected: z.optional(text) }
// Old webviews submit {} for reads. A mixed read/write payload must never
// fall through to a different operation on the same endpoint.
export const inputs = {
  setupPreview: z.object({ team: z.optional(index) }),
  initialize: empty,
  directory: empty,
  shared: empty,
  diagnostics: empty,
  schedulerPreview: empty,
  schedulerReviewEntry: z.strictObject({ rev: ref }),
  catalog: z.object(settingsQuery),
  createSkill: z.object({ selected: ref, id: ref, description: ref }),
  settings: empty,
  resources: empty,
  studio: empty,
  list: z.object({ ...settingsQuery, force: z.optional(bool) }),
  run: task,
  detail: task,
  bots: z.object({ refresh: z.optional(bool) }),
  teamView: z.object({ section: z.literal(['organization', 'roles', 'skills', 'metrics']) }),
  firstTask: z.object({ ...publication, role: ref, language }),
  reviewerOffer: z.object({ ...team, name: ref, language }),
  setupOffer: z.object({
    team: z.optional(index),
    version: z.optional(index),
    confirmed,
    host: ref,
    missing: z.array(ref),
    retry: z.optional(bool),
    language,
  }),
  setupSkills: z.object(team),
  recovery: z.object({ item, key: ref, action: z.literal(['verify', 'inbox', 'sender', 'coordinator']) }),
  'resource-save': z.object({
    kind: z.literal(['project', 'pool', 'account', 'env']),
    create: bool,
    confirmed,
    rev: ref,
    fields: z.record(text, z.union([text, bool])),
  }),
  schedulerFile: z.object(file),
  schedulerReset: z.object({ ...file, confirmed }),
  schedulerApply: z.object({ rev: ref, confirmed, defer: z.optional(bool) }),
  schedulerCancel: z.object({ id: ref }),
  read: z.object({ id: ref, ...settingsQuery }),
  update: z.union([
    z.object({ ...skill, op: z.literal('save'), text, tags: z.optional(z.array(ref)) }),
    z.object({ ...skill, op: z.literal('reset'), text: z.optional(z.null()) }),
  ]),
  apply: z.object({ ...skill, confirmed, missingOnly: z.optional(bool), op: z.optional(z.literal('apply')) }),
  mount: z.object({ ...assignment, id: ref, attach: bool, confirmed }),
  language: z.object({ language: z.optional(language) }),
  pushPlan: z.object({ item }),
  pushConsent: z.object({ item, digest: ref, confirmed, revoke: z.optional(bool) }),
  teamSettings: z.object({ name: text }),
  publishScope: z.object({ ...publication, makeDefault: z.optional(bool) }),
  teamAuthority: z.union([
    z.strictObject(settingsQuery),
    z.strictObject({ ...publication, enabled: z.optional(bool) }),
  ]),
  ticketAuthority: z.object({
    item,
    version: index,
    revision: index,
    authority: z.nullable(authority),
    confirmed,
  }),
  workflow: z.union([
    z.strictObject(settingsQuery),
    z.strictObject({
      ...team,
      revision: ref,
      flow: index,
      enabled: bool,
      mode: z.optional(z.literal(workflowModes)),
      tag: z.optional(ref),
      scope: z.optional(z.literal(workflowScopes)),
    }),
  ]),
  roleDuty: z.union([
    z.object({ ...assignment, action: z.literal('preview') }),
    z.object({ ...assignment, action: z.literal('apply'), rev: ref, confirmed }),
  ]),
  chooseTeam: z.object({ index, all: z.optional(bool) }),
  save: z.object({ version: index, settings }),
  chat: z.object({ item, chat: text }),
} satisfies Record<string, z.ZodMiniType>

export type PanelKey = keyof typeof inputs
export type Payload<K extends PanelKey> = z.output<(typeof inputs)[K]>
export function decodeRequest<K extends PanelKey>(key: K, raw: unknown): Payload<K> {
  // Orca sends null for request(name) and CLI calls without --data. Keep
  // required fields mandatory even when the host omits the payload.
  const parsed = z.safeParse(inputs[key], raw ?? {})
  if (!parsed.success) {
    // Never include raw validation values (e.g. resource credentials) in errors.
    const hint = parsed.error.issues.some((issue) => issue.path[0] === 'confirmed')
      ? 'confirmation required, refresh before continuing'
      : 'invalid input'
    throw Object.assign(Error('pw.' + key + ': ' + hint), { code: 'invalid_input' })
  }
  return parsed.data as Payload<K>
}
