import { h } from 'vue'
import type { RecoveryAction, RecoveryCode, RecoveryResult, RecoveryRow } from '../../engine/recovery'
import { language, tr } from './i18n'

const ui = (zh: string, en: string) => (language === 'en' ? en : zh)
type Pair = [string, string]

const steps: Record<RecoveryCode, [Pair, Pair]> = {
  pending: [
    ['通知尚未发出', 'Notification pending'],
    [
      '仅从原会话续发。请原发送人先用 next 核对本次记录，再用 resume-notice 补发这条通知。',
      'Only the original sender may resume. Check this record with next, then use resume-notice in that chat.',
    ],
  ],
  unknown: [
    ['投递结果未知', 'Delivery unconfirmed'],
    [
      '仅核对原收件记录。没有匹配记录也不能重发、重派或重复重启。',
      'Check the original inbox only. Even if there is no match, do not resend, reassign or restart.',
    ],
  ],
  notified: [
    ['通知已发出，送达待核实', 'Notification sent, delivery unverified'],
    [
      '核对原收件记录。未确认送达前请勿重发或重派。',
      'Check the original inbox. Do not resend or reassign while delivery is unconfirmed.',
    ],
  ],
  delivered: [
    ['通知已送达，等待处理', 'Delivered, awaiting review'],
    [
      '请负责人核对原会话的回执及实际执行状态，再决定下一步。',
      'The lead should review the original receipt and execution status before proceeding.',
    ],
  ],
  paused: [
    ['事项已暂停', 'Request paused'],
    [
      '保留现场，等用户明确同意恢复后，由负责人核对进度。',
      'Preserve the current state. The lead can review progress once the user explicitly authorizes resumption.',
    ],
  ],
  planned: [
    ['原事项已回到待安排', 'Request moved back to planned'],
    [
      '请负责人核对是否由用户暂停，确认前保留现场。',
      'Ask the lead to check for a user pause. Preserve the current state until confirmed.',
    ],
  ],
  ruling: [
    ['等待负责人裁定', 'Lead ruling required'],
    [
      '请负责人核对本轮失败回执和证据，再决定修复方案。',
      'The lead should review the failed checks and evidence before choosing a fix.',
    ],
  ],
  approval: [
    ['等待人工决定', 'Decision required'],
    [
      '在原负责人会话核对材料并答复。答复前保持等待。',
      'Review the materials and reply in the original lead chat. Wait for the decision before continuing.',
    ],
  ],
  blocked: [
    ['执行条件未满足', 'Execution blocked'],
    [
      '请负责人核对缺少的条件和实际影响，条件改变后再评估。',
      'Ask the lead to check what is missing and reassess when conditions change.',
    ],
  ],
  attention: [
    ['岗位执行异常', 'Worker needs attention'],
    [
      '请负责人核对执行记录、最后进展和已产生的变更，确认是否还在执行。',
      'Ask the lead to check activity, the latest checkpoint and changes before deciding whether work has stopped.',
    ],
  ],
  unbound: [
    ['派工消息未关联', 'Assignment not linked'],
    [
      '请负责人查明原消息是否已发出，核对收件会话后关联，勿重复派工。',
      'Ask the lead to locate and link the original message after checking its recipient. Do not reassign.',
    ],
  ],
  stopped: [
    ['中断现场待核实', 'Interruption not yet checked'],
    [
      '先确认原岗位已停止，核对已有文件和服务变更。核实前不要释放资源或重派。',
      'Confirm the worker stopped and check file and service changes before releasing resources or reassigning.',
    ],
  ],
  handoff: [
    ['中断已核实，等待接管', 'Interruption confirmed, awaiting takeover'],
    [
      '请负责人按原检查点和已核实的变更安排接管，保留已完成的工作。',
      'The lead should arrange takeover from the existing checkpoint and preserve confirmed changes.',
    ],
  ],
  limit: [
    ['已到接管上限', 'Takeover limit reached'],
    [
      '请负责人报告中断原因并等待用户决定，暂停自动接管。',
      'The lead should report the interruption and wait for a user decision before further takeover.',
    ],
  ],
  workspace: [
    ['主工作区被占用', 'Main workspace occupied'],
    [
      '请负责人核对占用事项，等待释放后再核对最新基线。勿强制释放或切换分支。',
      'The lead should check the holder and recheck the baseline after release. Do not force release or switch branches.',
    ],
  ],
  restart: [
    ['本机重启交接待确认', 'Local restart handoff pending'],
    [
      '请负责人核对原测试进程、产物和重启授权，保留测试占用。此处不会重启服务。',
      'The lead should verify the original process, artifact and authorization. Keep the test reservation. No restart runs here.',
    ],
  ],
  service: [
    ['服务交接异常', 'Service handoff needs review'],
    [
      '请运维核对实际版本、业务就绪和影响范围。不要据此直接重启。',
      'Operations should verify the running version, readiness and impact before considering a restart.',
    ],
  ],
}
const serviceIssues = {
  down: ['回执显示不可用', 'Service reported down'],
  degraded: ['回执显示降级', 'Service reported degraded'],
  environment: ['回执环境与当前环境不符', 'Receipt environment differs from the current environment'],
  head: ['回执版本与当前工作区不符', 'Receipt revision differs from the workspace'],
} satisfies Record<string, Pair>

function evidence(row: RecoveryRow) {
  const counts = row.summary
  if (counts)
    return [
      ui('实测已登记', 'Results recorded'),
      [
        ['PASS', counts.passed],
        ['FAIL', counts.failed],
        ['BLOCKED', counts.blocked],
        ['UNTESTED', counts.untested],
      ]
        .filter(([, n]) => n)
        .map((pair) => pair.join(' '))
        .join(' / '),
    ]
      .filter(Boolean)
      .join(' · ')
  if (row.kind === 'restart')
    return ui(
      '已登记重启回执，原测试岗位待续验',
      'Restart recorded. The original QA chat should continue testing.',
    )
  if (row.serviceIssue)
    return [row.evidence, ui(...serviceIssues[row.serviceIssue])].filter(Boolean).join(' · ')
  if (row.owners?.length)
    return ui('登记的占用事项', 'Recorded holders') + ' · ' + row.owners.map((id) => '#' + id).join(', ')
  if (row.evidence) return row.evidence
  if (row.nativeHold) return ui('来自 Orca 原生事项状态', 'Source · Orca request status')
  const source: Partial<Record<RecoveryCode, Pair>> = {
    paused: ['台账已暂停调度', 'Scheduling paused in the ledger'],
    planned: [
      '台账已开始执行，Orca 当前显示待安排',
      'The ledger records a start, but Orca shows this request as planned.',
    ],
    ruling: ['台账已转交负责人裁定', 'The ledger records an escalation to the lead'],
    approval: ['台账尚未记录本次决定', 'No decision recorded for this request'],
    blocked: ['台账仍记录为阻塞', 'The ledger still marks this request blocked'],
    stopped: ['未登记现场核实结果', 'No verification of the interruption recorded'],
    unbound: ['已有派工预留，缺少消息关联', 'An assignment is reserved without a linked message'],
    attention: ['原岗位发出了异常信号', 'The assigned worker reported an interruption'],
    handoff: ['已登记中断核实结果', 'Interruption check recorded'],
    workspace: ['工作区申请仍在排队', 'Workspace request still queued'],
    restart: ['原测试岗位已就绪，尚无重启回执', 'QA is ready. No restart receipt recorded.'],
    limit: ['台账已禁止继续自动接管', 'The ledger blocks further automatic takeover'],
  }
  const fact = source[row.code]
  return fact ? ui(...fact) : ''
}

function actionButton(key: string, action: RecoveryAction) {
  const names = {
    verify: ui('核对原收件记录', 'Check original inbox'),
    inbox: ui('打开收件会话', 'Open recipient chat'),
    sender: ui('打开原发送会话', 'Open sender chat'),
    coordinator: ui('打开负责人会话', 'Open lead chat'),
  }
  return h(
    'button',
    {
      type: 'button',
      class: action === 'inbox' ? 'tiny ghost' : 'tiny',
      'data-a': 'recover:' + key + ':' + action,
      'data-recovery-action': action,
    },
    names[action],
  )
}
export function recoveryCenter(rows?: RecoveryRow[]) {
  if (!rows?.length) return null
  const title = ui('异常恢复中心', 'Handoff recovery')
  return h('section', { class: 'recoveryCenter', 'aria-label': title }, [
    h('h3', title),
    ...rows.map((row) => {
      const [reason, next] = steps[row.code]
      const proof = evidence(row)
      return h('article', { key: row.key, 'data-recovery': row.code, 'data-health': row.code }, [
        h('div', { class: 'recoveryCopy' }, [
          h('div', { class: 'recoveryTitle' }, [h('b', ui(...reason)), h('span', tr(row.role))]),
          proof ? h('small', proof) : null,
          h('p', ui(...next)),
        ]),
        h('div', { class: 'recoveryActions' }, [
          row.action ? actionButton(row.key, row.action) : null,
          row.inbox ? actionButton(row.key, 'inbox') : null,
          !row.action && !row.inbox
            ? h(
                'small',
                ui(
                  '原会话不可定位，请在 Orca 核对原事项。',
                  'Original chat unavailable. Check this request in Orca.',
                ),
              )
            : null,
        ]),
      ])
    }),
  ])
}

export function recoveryMessage(status: RecoveryResult['status'], action: RecoveryAction) {
  if (status === 'verified')
    return ui('已核实送达，原结果已保留。', 'Delivery verified. The original result was preserved.')
  if (status === 'unconfirmed')
    return ui(
      '未找到唯一送达记录。请核对原收件会话，勿重发。',
      'No unique match. Check the recipient chat and do not resend.',
    )
  if (status === 'changed')
    return ui('事项状态已变，请核对最新记录。', 'The request changed. Review its current state.')
  if (status === 'unavailable')
    return action === 'verify'
      ? ui(
          '无法读取原收件记录。请在原会话核对，勿重发。',
          'Inbox unavailable. Check the original chat and do not resend.',
        )
      : ui('原会话不可用或已关闭。', 'The original chat is unavailable or closed.')
  return ''
}
