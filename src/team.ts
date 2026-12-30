import { tr, language, ui, msg, type MessageKey } from './ui/i18n'
import { h, ref, type VNode } from 'vue'
import { highlightLines } from './ui/content'
import { state, currentTeam, Page } from './ui/state'
import type { WorkflowState } from './ui/workflow'
import {
  forms,
  scenarios,
  routes,
  dialog,
  $,
  find,
  modal,
  B,
  chip,
  avatar,
  kind,
  I,
  toast,
  empty,
  ask,
  teams,
  templates,
} from './shared'
import { render, persist, refresh } from './app'
import { skillLabel } from './ui/guides'
const field = (s: string, c: VNode) => h('label', { class: 'field' }, [tr(s), c])
const descriptions = [
  '明确业务问题、范围和验收条件',
  '先交用户可操作的页面原型',
  '核对实现入口、接口契约及回归范围',
  '由用户审阅当前成果，提出修改或继续',
  '完成页面交互、真实请求和页面自测',
  '交付接口、数据处理和回归结果',
  '在同一组合版本验证最短用户路径',
  '独立执行主路径与边界用例',
  '汇总验收证据、交付和资源回收',
  '单岗小改按影响范围自测',
]
const makeStep = <T extends string | number>(i: number, r: T) => ({
  label: forms[i],
  owner: r,
  kind: i === 3 ? 1 : i === 7 ? 2 : 0,
  work: descriptions[i],
  fail: i === 3 ? 0 : 1,
})
function defaults(t: { flows: number[][] }) {
  return scenarios.map((s, i) => ({
    name: s,
    steps: routes[i].map((a) => [a].flat().map((j) => makeStep(j, t.flows[i][j]))),
  }))
}

let xRow = 0,
  xCol = 0
const curr = () => state.draft || currentTeam().defs[state.flow]
function showFlow(i: number) {
  state.flow = i
  state.draft = null
  xRow = xCol = 0
}
const flowError = ref('')
const FlowAlert = () => h('small', { id: 'flowErr', role: 'alert' }, flowError.value)
function beginFlow(copy: boolean) {
  flowError.value = ''
  const name = copy ? tr(curr().name) + msg(' · 副本') : ''
  dialog(
    copy ? '复制为新流程' : '新增自定义流程',
    h('form', { id: 'newFlow', class: 'stack' }, [
      field(
        '流程名称',
        h('input', {
          id: 'flowName',
          placeholder: msg('例如 客户端快速交付'),
          required: true,
          maxlength: 40,
          value: name,
        }),
      ),
      field(
        '起始模板',
        h(
          'select',
          { id: 'sourceFlow', value: String(copy ? state.flow + 1 : 0) },
          ['空白流程', ...currentTeam().defs.map((a) => a.name)].map((name, i) =>
            h('option', { value: i }, tr(name)),
          ),
        ),
      ),
      h('p', msg('保留 5 个默认模板。自定义流程可自由增删步骤、设置并行岗位和人工确认。')),
      h('div', { class: 'endrow' }, [h('button', { class: 'primary', type: 'submit' }, msg('开始编排'))]),
      h(FlowAlert),
    ]),
  )
  $('#flowName').focus()
}
function openFlow() {
  let name = $<HTMLInputElement>('#flowName').value.trim(),
    base = +$<HTMLSelectElement>('#sourceFlow').value - 1
  if (!name || currentTeam().defs.some((d) => d.name === name)) {
    flowError.value = msg('请输入未使用的流程名称')
    return
  }
  state.draft = {
    name,
    steps:
      base < 0
        ? [[{ ...makeStep(0, 'r0'), label: '首个任务', work: '' }]]
        : structuredClone(currentTeam().defs[base].steps),
    idx: -1,
  }
  xRow = xCol = 0
  modal.close()
  render()
}
function workflowPage(): WorkflowState {
  return {
    language,
    team: currentTeam(),
    current: curr(),
    editing: !!state.draft,
    index: state.draft?.idx ?? state.flow,
    row: xRow,
    column: xCol,
    defaultCount: scenarios.length,
    workflow: state.workflow,
    busy: state.workflowBusy || state.stale,
    roleAvatar: (icon) => avatar(Math.max(0, kind.indexOf(icon))),
    arrow: I('right'),
    update(patch, title) {
      if (!state.draft) return
      if (title != null) state.draft.name = title
      Object.assign(state.draft.steps[xRow][xCol], patch)
      if ('kind' in patch || 'owner' in patch || 'label' in patch) render()
    },
  }
}

// Capture the revision shown to the user. Never overwrite a newer activation
// or publish a different template after an intervening team/flow change.
function confirmWorkflow(enabled: boolean) {
  if (!state.workflow || state.workflowBusy || state.stale || state.draft) return
  const { team, flow, workflow } = state
  const template = curr()
  const active = workflow.active
  if (!enabled && !active) return
  const title = enabled ? msg('启用后续交付流程') : msg('停用交付流程')
  const effect = enabled
    ? msg(
        '本次只更新当前团队的流程，须发布岗位绑定后才能按团队指定受理。新交付任务会固定当前阶段和岗位建议，并在下一步提示人工确认。既有授权和操作规程优先。不会自动部署或派工，不影响在途任务。',
      )
    : msg('当前团队的新交付任务将停止使用此模板。在途任务保留原流程。')
  const targets = [
    active ? [tr(active.team), tr(active.name), active.revision].join(' / ') : '',
    enabled ? [tr(teams[team]), tr(template.name)].join(' / ') : '',
  ].filter(Boolean)
  const action = enabled ? 'confirmActivateFlow' : 'confirmDeactivateFlow'
  dialog(title, [
    h('b', targets.join(' → ')),
    h('p', effect),
    enabled && (!state.version || state.teamMigrationPending)
      ? h('p', msg('启用前会先保存当前团队配置。'))
      : null,
    h('div', { class: 'endrow' }, [B(msg('取消'), 'close'), B(msg('确认'), action, 'primary')]),
  ])
  const submit = modal.querySelector<HTMLButtonElement>('[data-a="' + action + '"]')
  if (!submit) return
  submit.onclick = async (event) => {
    event.stopPropagation()
    if (state.workflowBusy || !modal.open) return
    state.workflowBusy = true
    submit.disabled = true
    modal.close()
    render()
    try {
      await state.saveQueue
      if (enabled && (!state.version || state.teamMigrationPending)) await persist()
      if (
        state.stale ||
        team !== state.team ||
        flow !== state.flow ||
        curr() !== template ||
        state.workflow !== workflow ||
        state.draft
      )
        return toast(msg('配置已变化，请刷新后确认'))
      state.workflow = await ask('workflow', {
        version: state.version,
        revision: workflow.revision,
        team,
        flow,
        enabled,
        confirmed: true,
      })
      if (!state.workflow.error) toast(enabled ? msg('后续交付流程已更新') : msg('已停用流程模板'))
    } catch {
      state.workflow = null
      toast(msg('未能确认结果，请刷新核对'))
    } finally {
      state.workflowBusy = false
      if (state.page === Page.Workflows) render()
    }
  }
}
function flowAction(a: string, n: number, col: number) {
  const old = find('.stages')?.scrollTop || 0
  const v = curr(),
    g = v.steps[xRow],
    j = g[xCol]
  if (state.draft && ['newFlow', 'flow'].includes(a)) return toast(msg('请先保存或取消当前流程'))
  switch (a) {
    case 'activateFlow':
    case 'deactivateFlow':
      return confirmWorkflow(a === 'activateFlow')
    case 'flow':
      showFlow(n)
      break
    case 'newFlow':
      return beginFlow(false)
    case 'cloneFlow':
      return beginFlow(true)
    case 'editFlow':
      state.draft = { ...structuredClone(v), idx: state.flow }
      break
    case 'dropFlow':
      return dialog(msg('删除自定义流程'), [
        h(
          'p',
          ui('仅移除当前团队中的「' + v.name + '」。', 'Remove ' + v.name + ' from the current team only.'),
        ),
        B(msg('确认删除'), 'confirmDrop', 'bad'),
      ])
    case 'confirmDrop':
      if (state.flow >= scenarios.length) {
        currentTeam().defs.splice(state.flow, 1)
        showFlow(0)
        persist()
      }
      modal.close()
      break
    case 'choose':
      xRow = n
      xCol = col
      break
    case 'cancelFlow':
      state.draft = null
      xRow = xCol = 0
      break
    case 'saveFlow': {
      const draft = state.draft
      if (!draft) return
      draft.name = draft.name.trim()
      for (const step of draft.steps.flat()) {
        step.label = step.label.trim()
        step.work = step.work.trim()
      }
      if (!draft.name || currentTeam().defs.some((d, i) => d.name === draft.name && i !== draft.idx))
        return toast(msg('请填写唯一的流程名称'))
      if (draft.steps.flat().some((o) => o.kind !== 1 && !flowRole(o.owner)))
        return toast(msg('请重新选择执行岗位'))
      if (draft.steps.flat().some((o) => !o.label)) return toast(msg('请补全所有节点名称'))
      state.flow = draft.idx < 0 ? currentTeam().defs.length : draft.idx
      currentTeam().defs[state.flow] = { name: draft.name, steps: draft.steps }
      state.draft = null
      persist()
      break
    }
    case 'peerStep':
    case 'addStep': {
      const peer = { label: '新增任务', owner: 'r0', kind: 0, work: '', fail: 1 }
      if (a === 'peerStep') {
        g.push(peer)
        xCol = g.length - 1
      } else {
        v.steps.splice(++xRow, 0, [peer])
        xCol = 0
      }
      break
    }
    case 'rmStep':
      if (v.steps.flat().length === 1) return toast(msg('至少保留一个节点'))
      g.splice(xCol, 1)
      if (!g.length) {
        v.steps.splice(xRow, 1)
        xRow = Math.min(xRow, v.steps.length - 1)
      }
      xCol = 0
      break
    case 'upStep':
    case 'downStep': {
      let k = xRow + (a === 'upStep' ? -1 : 1)
      if (g.length === 1 && (k < 0 || k >= v.steps.length)) return toast(msg('已到流程边界'))
      if (g.length > 1) {
        g.splice(xCol, 1)
        v.steps.splice(a === 'upStep' ? xRow : xRow + 1, 0, [j])
        xRow = a === 'upStep' ? xRow : xRow + 1
        xCol = 0
      } else {
        v.steps[xRow] = v.steps[k]
        v.steps[k] = g
        xRow = k
      }
      break
    }
    default:
      return false
  }
  render()
  $('.stages').scrollTop = old
  if (!['flow', 'cancelFlow', 'confirmDrop'].includes(a))
    find('.stage.activecard')?.scrollIntoView({ block: 'nearest' })
  if (['peerStep', 'addStep'].includes(a)) $<HTMLInputElement>('#nodeName').select()
}
function flowRole(id: string) {
  return currentTeam().roles.find((r) => r.id === id)
}

function affectedBots() {
  const id = state.skillDetail?.id
  if (!id) return ''
  if (!state.sharedMounts) return '正在核对岗位目录…'
  return (
    state.sharedMounts
      .filter((b) => b.shared?.includes(id))
      .map((b) => b.name)
      .join('、') || '暂无已识别的挂载'
  )
}
function dirtySkill() {
  return state.capTab === 2 && state.skillDetail && state.skillDraft !== state.skillDetail.text
}

async function loadSkill(i: number) {
  const seq = ++state.readSeq
  const s = await ask('read', { id: state.allSkills[i].id })
  if (seq !== state.readSeq || state.page !== Page.Skills || dirtySkill()) return
  state.skillDetail = s
  state.skillDraft = s.text
  state.capTab = 2
  render()
}
function compareSkill() {
  const s = state.skillDetail
  if (!s) return
  const versions = [
    ['内置版本', s.builtin],
    ['当前编辑', state.skillDraft],
    ['本机共享文件', s.local ?? '未安装'],
  ]
  const compare = (body: string) => {
    const rows = body.split('\n'),
      base = state.skillDraft.split('\n')
    let start = 0,
      end = 0
    while (start < Math.min(rows.length, base.length) && rows[start] === base[start]) start++
    while (
      end < Math.min(rows.length, base.length) - start &&
      rows[rows.length - 1 - end] === base[base.length - 1 - end]
    )
      end++
    return highlightLines(body, (_, i) => i >= start && i < rows.length - end)
  }
  dialog(msg('对比版本'), [
    h('p', msg('高亮从首处到末处不一致的范围。当前编辑尚未保存时也能对比。')),
    h(
      'div',
      { class: 'compare' },
      versions.map(([label, body]) =>
        h('div', [
          h('h3', tr(label)),
          h('small', tr(body === state.skillDraft ? '与编辑内容相同' : '与编辑内容不同')),
          h('pre', compare(body)),
        ]),
      ),
    ),
  ])
}
async function editSkill(op: 'save' | 'reset' | 'apply') {
  if (!state.skillDetail) return
  const { id, rev } = state.skillDetail
  if (
    op === 'save' &&
    (!state.skillDraft.includes('name: ' + id + '\n') || !/^description:[ \t]+\S/m.test(state.skillDraft))
  )
    return toast(msg('请保留文件顶部的 Skill 原名和描述。'))
  const submitted = state.skillDraft
  const local = op === 'apply'
  if (local && dirtySkill()) return toast(msg('请先保存修改，再应用到本机'))
  const s = await ask(local ? 'apply' : 'update', {
    id,
    rev,
    op,
    confirmed: local,
    text: op === 'save' ? state.skillDraft : null,
  })
  if ('busy' in s) return toast(msg('有岗位正在执行，未更新共享文件。请在派工结束后再应用。'))
  if ('conflict' in s) return toast(msg('内容已在其他窗口改变，请保留修改并刷新后再试。'))
  if (state.skillDetail?.id === s.id) {
    state.skillDetail = s
    if (state.skillDraft === submitted) state.skillDraft = s.text
  }
  state.allSkills = await ask('catalog')
  if (local) state.diagnostics = await ask('diagnostics').catch(() => null)
  render()
  toast(local ? '已更新本机共享 Skill' : op === 'reset' ? '已还原该 Skill 的内置版本' : '已保存到插件')
}
const syncLabels = {
  add: '补齐缺失文件',
  update: '更新已知旧版',
  keep: '保留本机内容',
  check: '无法核对',
} as const
const syncWarnings = {
  queued: '已安排空闲后同步，可在能力中心取消。',
  busy: '有岗位正在执行，未更新共享文件。请在派工结束后再应用。',
  blocked: '本机脚本包含未识别的改动或有文件无法核对。请先手动核对，本次不会写入。',
  conflict: '内容已在其他窗口改变，请保留修改并刷新后再试。',
  rolledBack: '同步失败，已回退本次写入。',
  verify: '未能确认文件状态，请核对共享目录后再试。',
  unrecorded: '已同步，未能保存版本记录。下次更新时请手动核对。',
} as const satisfies Record<string, MessageKey>
async function previewScheduler() {
  const plan = await ask('schedulerPreview')
  if (state.page !== Page.Skills || dirtySkill() || modal.open) return
  const warning = plan.blocked
    ? plan.files.every((f) => f.action === 'add')
      ? '请先在 Skill 管理中选择 rd-orchestrator 并应用到本机。'
      : syncWarnings.blocked
    : !plan.files.some((f) => f.action === 'update' || f.action === 'add')
      ? '没有可自动同步的文件。'
      : null
  dialog(msg('查看差异与同步'), [
    h('b', '~/.agents/skills/rd-orchestrator'),
    h(
      'p',
      msg(
        '仅更新清单中的旧版与缺失文件，保留自定义内容。所有挂载此目录的团队共用这些文件，旧会话可能需要重新加载。',
      ),
    ),
    h(
      'div',
      { class: 'startChecks' },
      plan.files.map((f) =>
        h('div', [
          h('small', { style: { overflowWrap: 'anywhere' } }, f.name),
          chip(msg(syncLabels[f.action]), f.action === 'keep' || f.action === 'check' ? 'warn' : 'ok'),
        ]),
      ),
    ),
    !warning && plan.busy
      ? h(
          'p',
          { class: 'startWarn' },
          msg(
            '任务仍在执行或交接。可等所有团队空闲后同步本次清单。文件或目标版本变化时暂停，重启后保留安排。',
          ),
        )
      : null,
    warning
      ? h('p', { class: 'startWarn' }, msg(warning))
      : h('div', { class: 'endrow' }, [
          B(msg('取消'), 'close'),
          B(
            msg(plan.busy ? '空闲后同步' : '同步调度器'),
            'schedulerApply:' + plan.rev + (plan.busy ? ':idle' : ''),
            'primary',
          ),
        ]),
  ])
}
async function applyScheduler(rev: string, defer: boolean) {
  const result = await ask('schedulerApply', { rev, confirmed: true, defer }).catch(() => 'verify' as const)
  if (state.page === Page.Skills && !dirtySkill()) await refresh(true)
  if (result !== 'updated') return toast(msg(syncWarnings[result]))
  const d = state.diagnostics
  if (!d) return toast(msg(syncWarnings.verify))
  toast(
    msg(
      Object.values(d).every((v) => v === 'match')
        ? '已同步并复检，调度器与内置版本一致。'
        : '已同步并复检，仍有差异，请核对保留的本机文件。',
    ),
  )
}
function showMounts() {
  const requests = [],
    seen = new Set<string>()
  for (let r = 0; r < currentTeam().roles.length; r++) {
    const bot = state.botList.find((b) => b.id === currentTeam().roles[r].bot)
    if (!currentTeam().roles[r].on || !bot?.known || bot.paused) continue
    for (let i = 0; i < state.allSkills.length; i++) {
      const s = state.allSkills[i],
        want = currentTeam().roles.some((x) => x.on && x.bot === bot.id && x.skills.includes(s.id)),
        has = bot.skills?.includes(s.id) ?? false
      if (
        want === has ||
        seen.has(bot.id + ':' + s.id) ||
        want !== currentTeam().roles[r].skills.includes(s.id)
      )
        continue
      seen.add(bot.id + ':' + s.id)
      const external = has && !bot.shared?.includes(s.id)
      requests.push(
        h('div', { class: 'bar line pad15' }, [
          h('div', [h('b', bot.name), h('p', skillLabel(s) + ' · ' + tr(want ? '未挂载' : '已挂载'))]),
          external
            ? chip(msg('独立目录，保留'), 'dim')
            : s.local === '缺失' || s.local === '待核实'
              ? chip(msg('先核实共享文件'), 'warn')
              : B(want ? '挂载' : '解除链接', 'mount:' + r + ':' + i, 'tiny'),
        ]),
      )
    }
  }
  dialog(msg('已绑定岗位的挂载差异'), [
    h(
      'p',
      msg(
        '同一 Bot 绑定多个启用岗位时按能力并集核对。逐项操作影响使用该 Bot 的所有团队。停用、暂停、未绑定或无法读取的岗位不参与核对。不会删除 Skill 文件。',
      ),
    ),
    requests.length ? requests : empty(msg('可核对的岗位暂无差异')),
  ])
}
function confirmMount(r: number, i: number) {
  const bot = state.botList.find((b) => b.id === currentTeam().roles[r].bot),
    s = state.allSkills[i],
    attach = currentTeam().roles[r].skills.includes(s.id)
  if (!bot) return toast(msg('请刷新后重新核对当前岗位。'))
  const owners = teams.filter((name, idx) => templates[idx].roles.some((r) => r.bot === bot.id))
  dialog(msg('确认修改本机挂载'), [
    h(
      'p',
      ui(
        '将为 ' +
          bot.name +
          (attach ? ' 挂载 ' : ' 解除 ') +
          s.id +
          ' 的共享目录链接。此操作对同一 Bot 的所有会话生效。已启动的会话可能要下次启动才会发现变更。',
        (attach ? 'Link ' : 'Unlink ') +
          s.id +
          ' for ' +
          bot.name +
          '? All chats using this Bot are affected. Existing chats may need to reload.',
      ),
    ),
    h('p', msg('关联团队　') + owners.join(msg('、'))),
    h('div', { class: 'endrow' }, [
      B(msg('取消'), 'close'),
      B(msg('确认操作'), 'link:' + r + ':' + i, 'primary'),
    ]),
  ])
}
async function linkSkill(r: number, i: number) {
  modal.close()
  const s = state.allSkills[i],
    botId = currentTeam().roles[r].bot
  await state.saveQueue
  if (state.stale) return toast(msg('请先刷新并核对已保存的团队'))
  const result = await ask('mount', {
    botId,
    id: s.id,
    attach: currentTeam().roles[r].skills.includes(s.id),
    confirmed: true,
    version: state.version,
    team: state.team,
    role: currentTeam().roles[r].id,
  })
  if (result.busy) return toast(msg('仍有在途派工，未改变本机挂载。'))
  if (!result.changed) return toast(msg('请刷新后重新核对当前岗位。'))
  await refresh(true)
  toast(msg('已更新本机共享链接'))
}
export {
  defaults,
  showFlow,
  workflowPage,
  affectedBots,
  dirtySkill,
  loadSkill,
  flowAction,
  showMounts,
  confirmMount,
  linkSkill,
  compareSkill,
  previewScheduler,
  applyScheduler,
  editSkill,
  openFlow,
}
