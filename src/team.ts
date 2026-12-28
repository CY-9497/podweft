import { state } from './ui/state'
import {
  forms,
  scenarios,
  routes,
  dialog,
  esc,
  opt,
  $,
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
import { ui } from './setup'
import { skillLabel } from './ui/guides'
import { tr, language } from './ui/i18n'
const field = (s, c) => `<label class="field">${tr(s)}${c}</label>`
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
const kinds = ['执行任务', '人工确认', '独立验收'],
  replies = ['交原岗调整', '负责人裁决', '暂缓并保留进度']
const makeStep = (i, r) => ({
  label: forms[i],
  owner: r,
  kind: i === 3 ? 1 : i === 7 ? 2 : 0,
  work: descriptions[i],
  fail: i === 3 ? 0 : 1,
})
function defaults(t) {
  return scenarios.map((s, i) => ({
    name: s,
    steps: routes[i].map((a) => [a].flat().map((j) => makeStep(j, t.flows[i][j]))),
  }))
}

let xRow = 0,
  xCol = 0
const curr = () => state.draft || state.cfg.defs[state.flow]
function showFlow(i) {
  state.flow = i
  state.draft = null
  xRow = xCol = 0
}
function beginFlow(copy) {
  const name = copy ? curr().name + ' · 副本' : ''
  dialog(
    copy ? '复制为新流程' : '新增自定义流程',
    `<form id="newFlow" class="stack">${field('流程名称', `<input id="flowName" placeholder="${tr('例如 客户端快速交付')}" required maxlength="40" value="${esc(name)}">`)}${field('起始模板', `<select id="sourceFlow">${opt(['空白流程', ...state.cfg.defs.map((a) => a.name)], copy ? state.flow + 1 : 0)}</select>`)}<p>${tr('保留 5 个默认模板。自定义流程可自由增删步骤、设置并行岗位和人工确认。')}</p><div class="endrow"><button class="primary" type="submit">${tr('开始编排')}</button></div><small id="flowErr" role="alert"></small></form>`,
  )
  $('#flowName').focus()
}
function openFlow() {
  let name = $('#flowName').value.trim(),
    base = +$('#sourceFlow').value - 1
  if (!name || state.cfg.defs.some((d) => d.name === name)) {
    $('#flowErr').textContent = '请输入未使用的流程名称'
    return
  }
  state.draft = {
    name,
    steps:
      base < 0
        ? [[{ ...makeStep(0, 'r0'), label: '首个任务', work: '' }]]
        : structuredClone(state.cfg.defs[base].steps),
    idx: -1,
  }
  xRow = xCol = 0
  modal.close()
  render()
}
function wf() {
  const v = curr(),
    node = v.steps[xRow][xCol],
    def = state.flow < 5,
    lock = state.draft ? '' : 'disabled'
  const select = (id, labels, i) => `<select id="${id}" ${lock}>${opt(labels, i)}</select>`
  return `<section class="box"><div class="wftop line">${state.cfg.defs.map((d, i) => B(esc(d.name), 'flow:' + i, 'tiny ' + (i === state.flow && (!state.draft || state.draft.idx === i) ? 'pick' : 'ghost'))).join('')}<button aria-label="${tr('新增自定义流程')}" title="${tr('新增自定义流程')}" data-a="newFlow" class="add">＋</button></div>
 <div class="bar pad15 line"><div class="controls">${state.draft ? `<input aria-label="${tr('流程名称')}" id="draftTitle" maxlength="40" value="${esc(v.name)}">` : `<b>${esc(tr(v.name))}</b>`}${chip(state.draft ? '编辑中' : def ? '默认模板' : '自定义', state.draft ? 'warn' : def ? 'dim' : 'ok')}<small>${v.steps.length} ${ui('个阶段', 'stages')}</small></div><div class="controls">${state.draft ? B('取消编辑', 'cancelFlow', 'ghost') + B('保存流程', 'saveFlow', 'primary') : B('复制为新流程', 'cloneFlow', def ? 'primary' : '') + (def ? '' : B('编辑流程', 'editFlow', 'primary') + B('删除', 'dropFlow', 'ghost bad'))}</div></div>
 <div class="designer"><div class="dots stages">${v.steps.map((group, i) => `<div class="stepbox"><div class="cluster ${group.length > 1 ? 'many' : ''}">${group.length > 1 ? '<small>' + tr('并行执行 · 全部完成后继续') + '</small>' : ''}${group.map((s, j) => `<button class="stage ${xRow === i && xCol === j ? 'activecard' : ''}" data-a="choose:${i}:${j}">${avatar(s.kind === 1 ? 0 : Math.max(0, kind.indexOf(flowRole(s.owner)?.icon)))}<span class="grow"><b>${esc(tr(s.label)) || '未命名'}</b><small>${s.kind === 1 ? tr('用户确认') : esc(tr(flowRole(s.owner)?.name || '未配置'))}</small></span>${I('right')}</button>`).join('')}</div></div>`).join('')}</div>
 <div class="setting"><div class="bar"><h2>${tr('节点设置')}</h2><small>${ui('阶段', 'Step')} ${xRow + 1}</small></div>
 ${field('节点名称', `<input id="nodeName" maxlength="40" value="${esc(state.draft ? node.label : tr(node.label))}" ${lock}>`)}${field('节点类型', select('nodeKind', kinds, node.kind))}
 ${node.kind === 1 ? '<p>' + tr('需要用户本人确认') + '</p>' : field('执行岗位', roleSelect(node, lock))}
 ${field('要交付的内容', `<textarea id="nodeWork" maxlength="400" ${lock}>${esc(state.draft ? node.work : tr(node.work))}</textarea>`)}
 ${field(node.kind === 1 ? '不同意时' : '未通过时', select('nodeFail', replies, node.fail))}
 ${language === 'en' ? '<p>' + (node.kind === 1 ? 'On approval' : 'On completion') + (xRow === v.steps.length - 1 ? ', finish the workflow.' : ', continue to the next stage.') + (v.steps[xRow].length > 1 ? ' All parallel steps must finish.' : '') + '</p>' : `<p>${node.kind === 1 ? '同意' : '完成'}后${xRow === v.steps.length - 1 ? '结束流程' : '进入下一阶段'}${v.steps[xRow].length > 1 ? '，需同组岗位全部完成' : ''}。</p>`}
 ${state.draft ? `<div class="controls">${B('上移', 'upStep')}${B('下移', 'downStep')}${B('删除节点', 'rmStep', 'bad')}</div>` : `<div class="rule">${tr(def ? '复制后可自由调整默认步骤' : '点击编辑流程即可修改节点')}${ui('，不会改变历史回放。', '. Past replays stay unchanged.')}</div>`}</div></div>
 <div class="bar wfactions">${state.draft ? `<span class="mini">${tr('选中节点后，在当前阶段添加并行成员或插入下一阶段。')}</span><div class="controls">${B('＋ 并行节点', 'peerStep')}${B('＋ 后续阶段', 'addStep', 'primary')}</div>` : '<span class="mini">' + tr('顶部「＋」可从空白或已有模板开始。保存到插件的团队配置，不会派工。') + '</span>'}</div></section>`
}
function draftUpdate() {
  if (!state.draft || !$('#nodeName')) return
  let v = state.draft.steps[xRow][xCol]
  state.draft.name = $('#draftTitle').value.trim()
  v.label = $('#nodeName').value.trim()
  v.work = $('#nodeWork').value.trim()
  v.kind = +$('#nodeKind').value
  v.fail = +$('#nodeFail').value
  if ($('#nodeOwner')) v.owner = $('#nodeOwner').value
}
function flowAction(a: string, n?: number, col?: number) {
  const old = $('.stages')?.scrollTop || 0
  draftUpdate()
  const v = curr(),
    g = v.steps[xRow],
    j = g[xCol]
  if (state.draft && ['newFlow', 'flow'].includes(a)) return toast('请先保存或取消当前流程')
  switch (a) {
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
      return dialog(
        '删除自定义流程',
        `<p>仅移除当前团队中的「${esc(v.name)}」。</p>${B('确认删除', 'confirmDrop', 'bad')}`,
      )
    case 'confirmDrop':
      if (state.flow >= 5) {
        state.cfg.defs.splice(state.flow, 1)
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
    case 'saveFlow':
      if (
        !state.draft.name ||
        state.cfg.defs.some((d, i) => d.name === state.draft.name && i !== state.draft.idx)
      )
        return toast('请填写唯一的流程名称')
      if (state.draft.steps.flat().some((o) => o.kind !== 1 && !flowRole(o.owner)))
        return toast('请重新选择执行岗位')
      if (state.draft.steps.flat().some((o) => !o.label)) return toast('请补全所有节点名称')
      state.flow = state.draft.idx < 0 ? state.cfg.defs.length : state.draft.idx
      state.cfg.defs[state.flow] = { name: state.draft.name, steps: state.draft.steps }
      state.draft = null
      persist()
      break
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
      if (v.steps.flat().length === 1) return toast('至少保留一个节点')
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
      if (g.length === 1 && (k < 0 || k >= v.steps.length)) return toast('已到流程边界')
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
  }
  render()
  $('.stages').scrollTop = old
  if (!['flow', 'cancelFlow', 'confirmDrop'].includes(a))
    $('.stage.activecard')?.scrollIntoView({ block: 'nearest' })
  if (['peerStep', 'addStep'].includes(a)) $('#nodeName').select()
}
function roleSelect(node, lock) {
  return (
    '<select id="nodeOwner" ' +
    lock +
    '>' +
    state.cfg.roles
      .map(
        (r) =>
          '<option value="' +
          esc(r.id) +
          '" ' +
          (r.id === node.owner ? 'selected' : '') +
          '>' +
          esc(tr(r.name)) +
          (r.on ? '' : ' · 已停用') +
          '</option>',
      )
      .join('') +
    '</select>'
  )
}
function flowRole(id) {
  return state.cfg.roles.find((r) => r.id === id)
}

function affectedBots() {
  if (!state.sharedMounts) return '正在核对岗位目录…'
  return (
    state.sharedMounts
      .filter((b) => b.shared.includes(state.skillDetail.id))
      .map((b) => b.name)
      .join('、') || '暂无已识别的挂载'
  )
}
function dirtySkill() {
  return state.capTab === 2 && state.skillDetail && state.skillDraft !== state.skillDetail.text
}

async function loadSkill(i) {
  const seq = ++state.readSeq
  const s = await ask('read', { id: state.allSkills[i].id })
  if (seq !== state.readSeq || state.page !== 5 || dirtySkill()) return
  state.skillDetail = s
  state.skillDraft = s.text
  state.capTab = 2
  render()
}
function compareSkill() {
  const s = state.skillDetail
  const versions = [
    ['内置版本', s.builtin],
    ['当前编辑', state.skillDraft],
    ['本机共享文件', s.local ?? '未安装'],
  ]
  const compare = (body) => {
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
    return rows
      .map((line, i) => (i >= start && i < rows.length - end ? '<mark>' + esc(line) + '</mark>' : esc(line)))
      .join('\n')
  }
  dialog(
    '对比版本',
    `<p>${tr('高亮从首处到末处不一致的范围。当前编辑尚未保存时也能对比。')}</p><div class="compare">${versions.map(([label, body]) => `<div><h3>${label}</h3><small>${body === state.skillDraft ? '与编辑内容相同' : '与编辑内容不同'}</small><pre>${compare(body)}</pre></div>`).join('')}</div>`,
  )
}
async function editSkill(op) {
  const { id, rev } = state.skillDetail
  if (
    op === 'save' &&
    (!state.skillDraft.includes('name: ' + id + '\n') || !/^description:[ \t]+\S/m.test(state.skillDraft))
  )
    return toast('请保留文件顶部的 Skill 原名和描述。')
  const submitted = state.skillDraft
  const local = op === 'apply'
  if (local && dirtySkill()) return toast('请先保存修改，再应用到本机')
  const s = await ask(local ? 'apply' : 'update', {
    id,
    rev,
    op,
    confirmed: local,
    text: op === 'save' ? state.skillDraft : null,
  })
  if (s.busy) return toast('有岗位正在执行，未更新共享文件。请在派工结束后再应用。')
  if (s.conflict) return toast('内容已在其他窗口改变，请保留修改并刷新后再试。')
  if (state.skillDetail.id === s.id) {
    state.skillDetail = s
    if (state.skillDraft === submitted) state.skillDraft = s.text
  }
  state.allSkills = await ask('catalog')
  render()
  toast(local ? '已更新本机共享 Skill' : op === 'reset' ? '已还原该 Skill 的内置版本' : '已保存到插件')
}
function showMounts() {
  const requests = [],
    seen = new Set()
  for (let r = 0; r < state.cfg.roles.length; r++) {
    const bot = state.botList.find((b) => b.id === state.cfg.roles[r].bot)
    if (!state.cfg.roles[r].on || !bot?.known || bot.paused) continue
    for (let i = 0; i < state.allSkills.length; i++) {
      const s = state.allSkills[i],
        want = state.cfg.roles.some((x) => x.on && x.bot === bot.id && x.skills.includes(s.id)),
        has = bot.skills.includes(s.id)
      if (want === has || seen.has(bot.id + ':' + s.id) || want !== state.cfg.roles[r].skills.includes(s.id))
        continue
      seen.add(bot.id + ':' + s.id)
      const external = has && !bot.shared.includes(s.id)
      requests.push(
        `<div class="bar line pad15"><div><b>${esc(bot.name)}</b><p>${esc(skillLabel(s))} · ${tr(want ? '未挂载' : '已挂载')}</p></div>${external ? chip('独立目录，保留', 'dim') : s.local === '缺失' || s.local === '待核实' ? chip('先核实共享文件', 'warn') : B(want ? '挂载' : '解除链接', 'mount:' + r + ':' + i, 'tiny')}</div>`,
      )
    }
  }
  dialog(
    '已绑定岗位的挂载差异',
    `<p>同一 Bot 绑定多个启用岗位时按能力并集核对。逐项操作影响使用该 Bot 的所有团队。停用、暂停、未绑定或无法读取的岗位不参与核对。不会删除 Skill 文件。</p>${requests.join('') || empty('可核对的岗位暂无差异')}`,
  )
}
function confirmMount(r, i) {
  const bot = state.botList.find((b) => b.id === state.cfg.roles[r].bot),
    s = state.allSkills[i],
    attach = state.cfg.roles[r].skills.includes(s.id)
  const owners = teams.filter((name, idx) => templates[idx].roles.some((r) => r.bot === bot.id)).map(esc)
  dialog(
    '确认修改本机挂载',
    `<p>${language === 'en' ? `${attach ? 'Link' : 'Unlink'} ${esc(s.id)} for ${esc(bot.name)}? All chats using this Bot are affected. Existing chats may need to reload. Teams · ${owners.join(', ')}` : `将为 ${esc(bot.name)} ${attach ? '挂载' : '解除'} ${esc(s.id)} 的共享目录链接。此操作对同一 Bot 的所有会话生效。已启动的会话可能要下次启动才会发现变更。</p><p>关联团队　${owners.join('、')}`}</p><div class="endrow">${B('取消', 'close')}${B('确认操作', 'link:' + r + ':' + i, 'primary')}</div>`,
  )
}
async function linkSkill(r, i) {
  modal.close()
  const s = state.allSkills[i],
    botId = state.cfg.roles[r].bot
  await state.saveQueue
  if (state.stale) return toast('请先刷新并核对已保存的团队')
  const result = await ask('mount', {
    botId,
    id: s.id,
    attach: state.cfg.roles[r].skills.includes(s.id),
    confirmed: true,
    version: state.version,
    team: state.team,
    role: state.cfg.roles[r].id,
  })
  if (result.busy) return toast('仍有在途派工，未改变本机挂载。')
  if (!result.changed) return toast('请刷新后重新核对当前岗位。')
  await refresh(true)
  toast('已更新本机共享链接')
}
export {
  field,
  defaults,
  showFlow,
  wf,
  affectedBots,
  dirtySkill,
  loadSkill,
  flowAction,
  showMounts,
  confirmMount,
  linkSkill,
  compareSkill,
  editSkill,
  openFlow,
  draftUpdate,
}
