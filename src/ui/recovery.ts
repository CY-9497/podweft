import { tr, type MessageKey, msg } from './i18n'
import { h } from 'vue'
import type { RecoveryAction, RecoveryCode, RecoveryResult, RecoveryRow } from '../../engine/recovery'

const steps: Record<RecoveryCode, [MessageKey, MessageKey]> = {
  pending: [
    '通知尚未发出',
    '仅从原会话续发。请原发送人先用 next 核对本次记录，再用 resume-notice 补发这条通知。',
  ],
  unknown: ['投递结果未知', '仅核对原收件记录。没有匹配记录也不能重发、重派或重复重启。'],
  notified: ['通知已发出，送达待核实', '核对原收件记录。未确认送达前请勿重发或重派。'],
  delivered: ['通知已送达，等待处理', '请负责人核对原会话的回执及实际执行状态，再决定下一步。'],
  paused: ['事项已暂停', '保留现场，等用户明确同意恢复后，由负责人核对进度。'],
  planned: ['原事项已回到待安排', '请负责人核对是否由用户暂停，确认前保留现场。'],
  ruling: ['等待负责人裁定', '请负责人核对本轮失败回执和证据，再决定修复方案。'],
  approval: ['等待人工决定', '在原负责人会话核对材料并答复。答复前保持等待。'],
  blocked: ['执行条件未满足', '请负责人核对缺少的条件和实际影响，条件改变后再评估。'],
  attention: ['岗位执行异常', '请负责人核对执行记录、最后进展和已产生的变更，确认是否还在执行。'],
  sendFailed: ['派工发送失败', '请负责人核对发送错误和原会话，确认未送达前勿重复派工。'],
  unbound: ['派工消息未关联', '请负责人查明原消息是否已发出，核对收件会话后关联，勿重复派工。'],
  stopped: ['中断现场待核实', '先确认原岗位已停止，核对已有文件和服务变更。核实前不要释放资源或重派。'],
  handoff: ['中断已核实，等待接管', '请负责人按原检查点和已核实的变更安排接管，保留已完成的工作。'],
  limit: ['已到接管上限', '请负责人报告中断原因并等待用户决定，暂停自动接管。'],
  workspace: ['主工作区被占用', '请负责人核对占用事项，等待释放后再核对最新基线。勿强制释放或切换分支。'],
  restart: ['本机重启交接待确认', '请负责人核对原测试进程、产物和重启授权，保留测试占用。此处不会重启服务。'],
  service: ['服务交接异常', '请运维核对实际版本、业务就绪和影响范围。不要据此直接重启。'],
}
const serviceIssues = {
  down: '回执显示不可用',
  degraded: '回执显示降级',
  environment: '回执环境与当前环境不符',
  head: '回执版本与当前工作区不符',
} satisfies Record<string, MessageKey>

function evidence(row: RecoveryRow) {
  const counts = row.summary
  if (counts)
    return [
      msg('实测已登记'),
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
  if (row.kind === 'restart') return msg('已登记重启回执，原测试岗位待续验')
  if (row.serviceIssue)
    return [row.evidence, msg(serviceIssues[row.serviceIssue])].filter(Boolean).join(' · ')
  if (row.owners?.length) return msg('登记的占用事项') + ' · ' + row.owners.map((id) => '#' + id).join(', ')
  if (row.evidence) return row.evidence
  if (row.nativeHold) return msg('来自 Orca 原生事项状态')
  const source: Partial<Record<RecoveryCode, MessageKey>> = {
    paused: '台账已暂停调度',
    planned: '台账已开始执行，Orca 当前显示待安排',
    ruling: '台账已转交负责人裁定',
    approval: '台账尚未记录本次决定',
    blocked: '台账仍记录为阻塞',
    stopped: '未登记现场核实结果',
    unbound: '已有派工预留，缺少消息关联',
    sendFailed: '发送失败，已保留原派工记录',
    attention: '原岗位发出了异常信号',
    handoff: '已登记中断核实结果',
    workspace: '工作区申请仍在排队',
    restart: '原测试岗位已就绪，尚无重启回执',
    limit: '台账已禁止继续自动接管',
  }
  const fact = source[row.code]
  return fact ? msg(fact) : ''
}

function actionButton(key: string, action: RecoveryAction) {
  const names = {
    verify: msg('核对原收件记录'),
    inbox: msg('打开收件会话'),
    sender: msg('打开原发送会话'),
    coordinator: msg('打开负责人会话'),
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
  const title = msg('异常恢复中心')
  return h('section', { class: 'recoveryCenter', 'aria-label': title }, [
    h('h3', title),
    ...rows.map((row) => {
      const [reason, next] = steps[row.code]
      const proof = evidence(row)
      return h('article', { key: row.key, 'data-recovery': row.code, 'data-health': row.code }, [
        h('div', { class: 'recoveryCopy' }, [
          h('div', { class: 'recoveryTitle' }, [h('b', msg(reason)), h('span', tr(row.role))]),
          proof ? h('small', proof) : null,
          h('p', msg(next)),
        ]),
        h('div', { class: 'recoveryActions' }, [
          row.action ? actionButton(row.key, row.action) : null,
          row.inbox ? actionButton(row.key, 'inbox') : null,
          !row.action && !row.inbox ? h('small', msg('原会话不可定位，请在 Orca 核对原事项。')) : null,
        ]),
      ])
    }),
  ])
}

export function recoveryMessage(status: RecoveryResult['status'], action: RecoveryAction) {
  if (status === 'verified') return msg('已核实送达，原结果已保留。')
  if (status === 'unconfirmed') return msg('未找到唯一送达记录。请核对原收件会话，勿重发。')
  if (status === 'changed') return msg('事项状态已变，请核对最新记录。')
  if (status === 'unavailable')
    return action === 'verify'
      ? msg('无法读取原收件记录。请在原会话核对，勿重发。')
      : msg('原会话不可用或已关闭。')
  return ''
}
