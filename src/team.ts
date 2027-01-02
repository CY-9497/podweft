import { SchedulerDialog } from './ui/scheduler-dialog'
import { versionBadges } from './ui/scheduler-status'
import { tr, language, ui, msg, type MessageKey } from './ui/i18n'
import { h, ref, type VNode } from 'vue'
import { highlightLines } from './ui/content'
import { state, currentTeam, Page, type Team } from './ui/state'
import { activeRule, scopeText, modeText, ruleText } from './ui/workflow-labels'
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
import { parseTags } from './ui/labels'
import { render, persist, refresh, getCatalog } from './app'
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
  ...(i === 6 ? { acceptJoint: true } : {}),
  owner: r,
  kind: i === 3 ? 1 : i === 7 ? 2 : 0,
  work: descriptions[i],
  fail: i === 3 ? 0 : 1,
})
// Default templates are immutable. Older saved copies predate the flag
// distinguishing a joint verification receipt from a development receipt.
export function upgradeIntegration(team: Team) {
  let changed = false
  for (const [idx, stages] of routes.entries()) {
    const row = stages.indexOf(6)
    const node = team.defs[idx]?.steps[row]?.[0]
    if (row < 0 || !node || node.acceptJoint !== undefined || node.label !== forms[6]) continue
    node.acceptJoint = true
    if (idx === 4 && node.owner === 'r2' && team.roles.some((r) => r.id === 'r3')) node.owner = 'r3'
    changed = true
  }
  return changed
}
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
  state.flowTag = ''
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
      currentTeam().general
        ? null
        : h('p', msg('保留 5 个默认模板。自定义流程可自由增删步骤、设置并行岗位和人工确认。')),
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
        ? [
            [
              {
                ...makeStep(
                  0,
                  currentTeam().general ? (currentTeam().roles.find((r) => r.id !== 'r0')?.id ?? '') : 'r0',
                ),
                label: '首个任务',
                work: '',
              },
            ],
          ]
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
    defaultCount: currentTeam().general ? 0 : scenarios.length,
    tag: state.flowTag,
    selectTag(tag) {
      state.flowTag = tag
      render()
    },
    editTags(text) {
      if (state.draft) state.draft.tags = parseTags(text)
    },
    workflow: state.workflow,
    ready: state.workflowReady,
    scope: state.flowScope,
    mode: state.flowMode,
    selectRule(mode, scope) {
      state.flowScope = scope
      state.flowMode = mode
      render()
    },
    busy: state.workflowBusy || state.stale,
    roleAvatar: (icon) => avatar(Math.max(0, kind.indexOf(icon))),
    arrow: I('right'),
    update(patch, title) {
      if (!state.draft) return
      if (title != null) state.draft.name = title
      if ('kind' in patch || 'owner' in patch) {
        delete state.draft.steps[xRow][xCol].reviewOnly
        delete state.draft.steps[xRow][xCol].acceptJoint
        delete state.draft.steps[xRow][xCol].skill
      }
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
  const tag = state.flowTag,
    mode = currentTeam().general ? 'strict' : state.flowMode,
    scope = state.flowScope
  const active = tag ? workflow.tagged?.[tag] : activeRule(workflow, scope)
  if (!enabled && active === undefined) return
  const title = currentTeam().general
    ? enabled
      ? ui('发布业务流程', 'Publish business workflow')
      : ui('移除业务规则', 'Remove business rule')
    : enabled
      ? mode === 'smart'
        ? msg('设为智能调度')
        : msg('启用后续交付流程')
      : scope === 'default'
        ? msg('停用交付流程')
        : msg('移除场景规则')
  const effect = enabled
    ? msg('只影响本团队新受理的匹配需求。在途任务保留原流程，既有审批与验收要求继续生效。')
    : currentTeam().general
      ? ui(
          '只移除此条匹配规则，在途任务继续使用原版本。',
          'Remove this rule only. Existing requests keep their version.',
        )
      : scope === 'default'
        ? msg('停用默认流程后，已有场景规则仍然生效。')
        : msg('移除后按默认交付处理。专项测试独立匹配，不继承默认交付。')
  const targets = [
    tag ? tag + ' · ' + (active?.name ?? '') : active !== undefined ? ruleText(workflow, scope) : '',
    enabled
      ? [teams[team], tag || scopeText(scope), modeText(mode), mode === 'smart' ? '' : tr(template.name)]
          .filter(Boolean)
          .join(' / ')
      : '',
  ].filter(Boolean)
  const action = enabled ? 'confirmActivateFlow' : 'confirmDeactivateFlow'
  dialog(title, [
    h('b', targets.join(' → ')),
    h('p', effect),
    enabled && !state.workflowReady
      ? h(
          'p',
          { class: 'warn' },
          msg('本机调度脚本尚未与插件同步。新规则需在能力中心同步脚本后才能可靠执行。'),
        )
      : null,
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
        (!currentTeam().general && state.flowMode !== mode) ||
        state.flowTag !== tag ||
        state.flowScope !== scope ||
        state.workflow !== workflow ||
        state.draft
      )
        return toast(msg('配置已变化，请刷新后确认'))
      state.workflow = await ask('workflow', {
        version: state.version,
        revision: workflow.revision,
        ...(tag ? { tag } : {}),
        mode,
        scope,
        team,
        flow,
        enabled,
        confirmed: true,
      })
      if (!state.workflow.error) toast(msg('流程规则已保存'))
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
      if (currentTeam().general ? currentTeam().defs.length > 1 : state.flow >= scenarios.length) {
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
      currentTeam().defs[state.flow] = { name: draft.name, steps: draft.steps, tags: draft.tags }
      state.draft = null
      persist()
      break
    }
    case 'peerStep':
    case 'addStep': {
      const peer = { label: '新增任务', owner: 'r0', kind: 0, work: '', fail: 1 }
      if (currentTeam().general) peer.owner = currentTeam().roles.find((r) => r.id !== 'r0')?.id ?? ''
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
  return (
    state.capTab === 2 &&
    state.skillDetail &&
    (state.skillDraft !== state.skillDetail.text ||
      state.skillTags !== (state.skillDetail.tags?.join(', ') ?? ''))
  )
}

async function loadSkill(i: number) {
  const seq = ++state.readSeq
  const s = await ask('read', { id: state.allSkills[i].id, selected: teams[state.team] })
  if (seq !== state.readSeq || state.page !== Page.Skills || dirtySkill()) return
  state.skillDetail = s
  state.skillDraft = s.text
  state.skillTags = s.tags?.join(', ') ?? ''
  state.capTab = 2
  render()
}
function compareSkill() {
  const s = state.skillDetail
  if (!s) return
  const localLabel = s.guide ? ui('本团队文件', 'Team file') : '本机共享文件'
  const versions = [
    [
      s.extra ? ui('初始内容', 'Original') : s.inherited ? ui('继承版本', 'Inherited') : '内置版本',
      s.builtin,
    ],
    ['当前编辑', state.skillDraft],
    ...(s.extra ? [] : [[localLabel, s.local ?? '未安装']]),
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
          label === localLabel && s.local === null
            ? h('div', { class: 'stack' }, [
                h('small', ui('本机尚未安装，无文件可对比。', 'No local file is installed for comparison.')),
                !s.guide && s.id === 'rd-orchestrator' && !dirtySkill()
                  ? B(ui('安装完整调度器', 'Install scheduler bundle'), 'installScheduler', 'primary')
                  : null,
              ])
            : [
                h('small', tr(body === state.skillDraft ? '与编辑内容相同' : '与编辑内容不同')),
                h('pre', compare(body)),
              ],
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
  const submitted = state.skillDraft,
    selected = teams[state.team],
    submittedTags = state.skillTags
  await state.saveQueue
  if (state.stale || selected !== teams[state.team]) return
  const local = op === 'apply'
  if (local && dirtySkill()) return toast(msg('请先保存修改，再应用到本机'))
  const s = local
    ? await ask('apply', { id, rev, confirmed: true, selected })
    : await ask(
        'update',
        op === 'save'
          ? { id, rev, op, text: submitted, tags: parseTags(submittedTags), selected }
          : { id, rev, op, selected },
      )
  if (selected !== teams[state.team]) return
  if ('busy' in s) return toast(msg('有岗位正在执行，未更新共享文件。请在派工结束后再应用。'))
  if ('conflict' in s) return toast(msg('内容已在其他窗口改变，请保留修改并刷新后再试。'))
  if (state.skillDetail?.id === s.id) {
    state.skillDetail = s
    if (state.skillDraft === submitted) state.skillDraft = s.text
    if (state.skillTags === submittedTags) state.skillTags = s.tags?.join(', ') ?? ''
  }
  await getCatalog(true)
  if (state.skillTagFilter && !state.skillDetail?.tags?.includes(state.skillTagFilter))
    state.skillTagFilter = ''
  if (local) state.diagnostics = await ask('diagnostics').catch(() => null)
  render()
  toast(local ? ui('已应用到团队岗位', 'Applied to team Bots') : ui('已更新本团队草稿', 'Team draft updated'))
}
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
  const index = state.allSkills.findIndex((skill) => skill.id === 'rd-orchestrator')
  dialog(
    msg('调度器版本'),
    h(SchedulerDialog, {
      plan,
      owner: index < 0 ? undefined : { label: skillLabel(state.allSkills[index]), index },
      pending: !!state.diagnostics?.pending,
      reset: (name: string) => {
        modal.close()
        void applyScheduler(plan.rev, false, name).catch(() => toast(msg(syncWarnings.verify)))
      },
    }),
  )
}
async function applyScheduler(rev: string, defer: boolean, name?: string) {
  const request = name
    ? ask('schedulerReset', { rev, name, confirmed: true })
    : ask('schedulerApply', { rev, confirmed: true, defer })
  const result = await request.catch(() => 'verify' as const)
  if (state.page === Page.Skills && !dirtySkill()) await refresh(true)
  if (result !== 'updated') return toast(msg(syncWarnings[result]))
  if (name) return toast(msg('已恢复本机文件并重新核对版本。'))
  const d = state.diagnostics
  if (!d) return toast(msg(syncWarnings.verify))
  const remaining = versionBadges(d).filter((v) => v.state !== 'match')
  if (!remaining.length) return toast(msg('已同步并复检，调度器与内置版本一致。'))
  toast(
    msg(
      remaining.every((v) => v.state === 'custom')
        ? '部分内容为本机定制，已保留。'
        : '请在能力中心查看版本详情。',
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
        (want === has && !(s.guide && want && bot.shared?.includes(s.id))) ||
        seen.has(bot.id + ':' + s.id) ||
        want !== currentTeam().roles[r].skills.includes(s.id)
      )
        continue
      seen.add(bot.id + ':' + s.id)
      const external = has && !bot.shared?.includes(s.id) && !bot.privateSkills?.[s.id]
      requests.push(
        h('div', { class: 'bar line pad15' }, [
          h('div', [
            h('b', bot.name),
            h(
              'p',
              skillLabel(s) +
                ' · ' +
                (want && has ? ui('仍用共享指引', 'Using shared guide') : tr(want ? '未挂载' : '已挂载')),
            ),
          ]),
          (s.extra || s.custom || s.guide) && want
            ? B(msg('应用到团队岗位'), 'skill:' + i, 'tiny')
            : external
              ? chip(msg('独立目录，保留'), 'dim')
              : want && (s.local === '缺失' || s.local === '待核实')
                ? chip(msg('先核实共享文件'), 'warn')
                : B(want ? '挂载' : '解除链接', 'mount:' + r + ':' + i, 'tiny'),
        ]),
      )
    }
  }
  dialog(msg('已绑定岗位的挂载差异'), [
    h(
      'p',
      ui(
        '同团队内按 Bot 合并启用岗位的能力。跨团队共用的 Bot 保留原挂载。团队自定义内容请在 Skill 管理中应用。',
        'Skills are combined per Bot in this team. Shared Bots keep existing links. Apply team drafts in Manage Skills.',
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
  if (owners.length > 1)
    return toast(
      ui('该 Bot 由多个团队使用，请先分开绑定。', 'This Bot is shared. Bind a dedicated Bot first.'),
    )
  dialog(msg('确认修改本机挂载'), [
    h(
      'p',
      ui(
        '将为 ' +
          bot.name +
          (attach ? ' 挂载 ' : ' 解除 ') +
          s.id +
          ' 的目录链接。同一 Bot 的已有会话可能需要重新加载。',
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
