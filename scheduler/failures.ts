import { DomainError } from '../engine/domain-error'
import { CliError, ValueError } from './collections'
import { InputError } from './inputs'
import { TextInputError } from './transfer'
import { CliShapeError } from '../host/cli-contract'
import { Invalid } from '../engine/config'
import { configMessage } from '../engine/config-errors'

export type ErrorLanguage = 'en' | 'zh'
const guidance = {
  verify: [
    '先核对原操作结果，不重复派工或写入。',
    'Check the original result. Do not repeat a dispatch or write.',
  ],
  correct: ['核对输入字段和命令参数后再继续。', 'Check the input fields and command arguments.'],
  stop: [
    '停止本动作，反馈原错误。条件改变后传 correction。',
    'Stop and report the original failure. Supply correction only after conditions change.',
  ],
  reload: [
    '先用 next 或 show 核对原事项和版本，只处理未完成项。',
    'Use next or show to verify the original request and revision. Continue only unfinished work.',
  ],
  host: [
    '检查本机 Orca 和 CLI 版本及安装状态，先核对原操作，勿重发。',
    'Check the local Orca installation and CLI version. Check the original operation. Do not resend.',
  ],
  ledger: [
    '保留原台账，打开 Podweft 安装检查核对台账状态。',
    'Preserve the ledger and check its status in Podweft setup.',
  ],
  config: ['在资源中心核对项目和环境配置。', 'Check project and environment settings in Resources.'],
} as const
const reasons = {
  invalid_json: ['Invalid JSON.', 'correct'],
  invalid_input: ['Check the listed fields.', 'correct'],
  invalid_arguments: ['Invalid command or arguments.', 'correct'],
  invalid_file: ['Check the input file path and UTF-8 encoding.', 'correct'],
  invalid_item: ['Specify the original positive request number.', 'correct'],
  missing_field: ['A required field is missing or invalid.', 'correct'],
  invalid_text: ['Use short, redacted text or a local reference.', 'correct'],
  action_stopped: ['The action stopped after two failures.', 'stop'],
  stale_request: ['The request or revision changed.', 'reload'],
  missing_request: ['Request not found. Check the original number.', 'reload'],
  duplicate_request: ['The request is already registered.', 'reload'],
  event_conflict: ['Another operation already used this event ID.', 'reload'],
  partial_steps: ['Some steps were already applied. Do not replay the batch.', 'reload'],
  assignment_missing: [
    'No unique active assignment. Use the original dispatch ID for context, not a follow-up message ID.',
    'verify',
  ],
  assignment_active: [
    'Role already active. Send additions to its assigned chat. Wait or choose another qualified role for independent work.',
    'reload',
  ],
  assignment_duplicate: [
    'This job was already sent. Check the original receipt. Use a new job only for a new verification round.',
    'reload',
  ],
  candidate_required: ['Verify the candidate before dispatching independent tests.', 'reload'],
  role_invalid: ['Select an active specialist role.', 'correct'],
  note_too_long: [
    'Keep dispatch notes to 1,000 characters or fewer. Omit details already available in context.',
    'correct',
  ],
  task_inactive: ['The request is paused or closed.', 'reload'],
  wrong_chat: ['Use the original assigned chat for this action.', 'verify'],
  binding_required: ['Bind the original card and run with coord.cjs init first.', 'verify'],
  project_required: ['Specify an unambiguous registered project or full path.', 'config'],
  project_changed: ['Project settings changed. Verify the workspace and branch policy.', 'config'],
  environment_missing: ['The requested environment is missing or unavailable for this project.', 'config'],
  config_invalid: ['Check the local resource configuration.', 'config'],
  ledger_missing: ['Local scheduler ledger not found.', 'ledger'],
  ledger_busy: ['The local ledger is busy.', 'verify'],
  ledger_unavailable: ['The local ledger could not be accessed.', 'ledger'],
  orca_unavailable: ['The configured Orca CLI is unavailable.', 'host'],
  orca_incompatible: ['The Orca CLI returned an incompatible result.', 'host'],
  orca_rejected: ['Orca rejected the request.', 'verify'],
  orca_unconfirmed: ['The result of the Orca command is unknown. Do not resend it.', 'verify'],
  operation_blocked: [
    'The scheduler blocked this operation. Check the current task and its prerequisites.',
    'verify',
  ],
  operation_failed: ['The operation did not complete.', 'verify'],
} as const
export type FailureCode = keyof typeof reasons
function classify(e: unknown): FailureCode {
  if (e instanceof InputError) return 'invalid_input'
  if (e instanceof SyntaxError) return 'invalid_json'
  if (e instanceof Invalid) return 'config_invalid'
  if (e instanceof ValueError) return e.reason
  if (e instanceof DomainError) return 'operation_blocked'
  if (e instanceof Error && 'code' in e && e.code === 'ERR_SQLITE_ERROR')
    return 'errcode' in e && (e.errcode === 5 || e.errcode === 6) ? 'ledger_busy' : 'ledger_unavailable'
  return 'operation_failed'
}

// Keep existing JSON fields and exit codes. Never copy raw SQLite messages,
// CLI output, exception stacks or submitted values into structured details.
export function failure(e: unknown, lang: ErrorLanguage = 'zh') {
  const code = classify(e)
  const [english, action] = reasons[code]
  const issues = e instanceof InputError || e instanceof TextInputError ? e.issues : undefined
  const field =
    e instanceof CliShapeError
      ? e.issue
      : e instanceof ValueError && e.field && /^[a-zA-Z0-9_.-]{1,80}$/.test(e.field)
        ? e.field
        : undefined
  const hostCode =
    e instanceof CliError && e.code && /^[a-z][a-z0-9_]{0,63}$/.test(e.code) ? e.code : undefined
  const englishText = e instanceof Invalid ? configMessage(e.code, 'en', e.item) : english
  const detail = issues?.map((issue) => issue.field).join(', ') ?? field
  const en = e instanceof TextInputError ? e.english() : englishText + (detail ? ' ' + detail : '')
  const zh =
    code === 'invalid_json'
      ? '输入不是有效 JSON'
      : code === 'ledger_busy'
        ? '本机调度台账正忙，请稍后核对原操作。'
        : code === 'ledger_unavailable'
          ? '本机调度台账无法访问。'
          : e instanceof DomainError || e instanceof Invalid
            ? e.message
            : '操作未完成'
  return {
    code,
    error: (lang === 'en' ? en : zh).slice(0, 420),
    next: guidance[action][lang === 'en' ? 1 : 0],
    ...(issues ? { issues } : {}),
    ...(e instanceof Invalid ? { configCode: e.code } : {}),
    ...(field ? { field } : {}),
    ...(hostCode ? { hostCode } : {}),
    ...(e instanceof ValueError && e.completed ? { completed: e.completed } : {}),
  }
}
