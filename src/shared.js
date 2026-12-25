let language = 'zh'
const englishLabels = new Map(
  Object.entries({
    运行工作台: 'Runs',
    组织架构: 'Organization',
    岗位配置: 'Roles',
    流程编排: 'Workflows',
    能力中心: 'Skills',
    资源中心: 'Resources',
    效能分析: 'Efficiency',
    任务看板: 'Task board',
    刷新: 'Refresh',
    工作空间: 'Workspace',
    团队设计: 'Team design',
    管理: 'Manage',
    '分组不转发任务 · 绑定只保存在插件': 'Groups organize roles. Bindings stay in Podweft.',
    '保存团队的目标岗位与现有 Bot 绑定': 'Map roles to existing Bots',
    '编辑团队流程模板 · 不触发实际派工': 'Edit templates without dispatching tasks',
    '团队配置、本机挂载和内置 Skill 版本': 'Team access, local mounts and bundled Skills',
    '本机项目、账号池与资源占用': 'Projects, accounts and allocations',
    按真实派工与本机可归属用量统计: 'Usage linked to recorded assignments',
    跨项目查看任务状态与执行时间: 'Track work and timing across projects',
    暂无选择: 'No request selected',
    '开始使用 Podweft': 'Welcome to Podweft',
    '可以先探索团队模板和内置 Skill。要管理本机资源，请先创建空台账。':
      'Explore team templates and Skills, or create an empty ledger to manage local resources.',
    查看组织架构: 'Explore roles',
    浏览能力中心: 'Browse Skills',
    本机调度台账: 'Local ledger',
    创建空台账: 'Create empty ledger',
    台账已就绪: 'Ledger ready',
    '前往资源中心配置环境和项目，按需添加账号。调度器登记首个需求后，时间线将在这里显示。':
      'Set up environments and projects. The timeline appears when the coordinator registers a request.',
    配置资源: 'Set up resources',
    绑定岗位: 'Assign Bots',
    全部需求: 'All',
    待开始: 'Queued',
    进行中: 'Active',
    待处理: 'Attention',
    已结束: 'Closed',
    时间线: 'Timeline',
    需求列表: 'Requests',
    重置: 'Reset',
    一周: 'Week',
    两周: 'Two weeks',
    本周: 'Today',
    全部项目: 'All projects',
    筛选项目: 'Filter projects',
    搜索需求: 'Search requests',
    搜索需求或进展: 'Search requests or progress',
    首页: 'First',
    上一页: 'Previous',
    下一页: 'Next',
    末页: 'Last',
    协作图: 'Handoffs',
    并行时序: 'Parallel runs',
    交付记录: 'Deliveries',
    切换需求: 'Switch request',
    查看协作图: 'View handoffs',
    运行状态: 'Run status',
    运行动态: 'Activity',
    项目与分支: 'Projects',
    共享资源池: 'Pools',
    账号管理: 'Accounts',
    环境与构建: 'Environments',
    资源占用: 'Allocations',
    管理账号: 'Manage accounts',
    '＋ 新增项目': '＋ Project',
    '＋ 新增账号': '＋ Account',
    '＋ 新增环境': '＋ Environment',
    '＋ 新增资源池': '＋ Pool',
    新增分组: 'Add group',
    新增岗位: 'Add role',
    恢复默认: 'Reset',
    恢复默认分组: 'Reset groups',
    团队矩阵: 'Team matrix',
    本机挂载: 'Local mounts',
    'Skill 管理': 'Manage Skills',
    基本信息: 'Basics',
    能力配置: 'Skills',
    协作规范: 'Collaboration',
    保存: 'Save',
    保存岗位: 'Save role',
    编辑: 'Edit',
    关闭: 'Close',
    取消: 'Cancel',
    删除: 'Delete',
    复制: 'Copy',
    复制为新流程: 'Duplicate',
    编辑流程: 'Edit flow',
    删除流程: 'Delete flow',
    节点设置: 'Step settings',
    岗位用量占比: 'Token share by role',
    执行观察与建议: 'Findings and suggestions',
    岗位与会话明细: 'Roles and sessions',
    需求跨度: 'Elapsed time',
    工具调用: 'Tool calls',
    派工次数: 'Assignments',
    '累计 Token': 'Total tokens',
    输入: 'Input',
    输出: 'Output',
    其中推理: 'Reasoning',
    '按已统计 Token 排序': 'Sorted by measured tokens',
    按项目或进展搜索: 'Search by project or progress',
    请先选择需求: 'Select a request first',
    切换主题: 'Toggle theme',
    恢复内置版本: 'Reset to bundled version',
    保存到插件: 'Save in plugin',
    应用到本机: 'Apply locally',
    取本机内容: 'Load local copy',
    查看: 'View',
    播放: 'Play',
    暂停: 'Pause',
    从头开始: 'Restart',
  }),
)
const tr = (label) => (language === 'en' ? (englishLabels.get(label) ?? label) : label)
const $ = (s) => document.querySelector(s),
  esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const icons = {
  board: 'M3 4h18v16H3zM7 8h6m-3 4h7m-4 4h5',
  overview: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  run: 'M4 5h6v5H4zM14 14h6v5h-6zM10 7h7v4M14 17H7v-4',
  tree: 'M9 2h6v5H9zM3 16h6v5H3zM15 16h6v5h-6zM12 7v5M6 16v-4h12v4',
  bot: 'M4 7h16v13H4zM12 3v4M10 3h4M8 12v2M16 12v2M1 12v4M23 12v4',
  flow: 'M9 4h6v5H9zM3 16h6v5H3zM15 16h6v5h-6zM9 6H6v10M15 6h3v10',
  skill: 'M12 2l3 7 7 3-7 3-3 7-3-7-7-3 7-3zM19 2v5M16.5 4.5h5',
  res: 'M3 3h18v7H3zM3 14h18v7H3zM6 6h1M6 17h1',
  data: 'M3 3v18h18M8 16v-5M13 16V5M18 16V9',
  lead: 'M3 6l5 5 4-8 4 8 5-5-2 12H5zM6 21h12',
  design: 'M3 7l9-5 9 5-9 5zM3 12l9 5 9-5M3 17l9 5 9-5',
  front: 'M3 4h18v16H3zM3 9h18M6 6.5h.2M9 6.5h.2',
  back: 'M7 7l-5 5 5 5M17 7l5 5-5 5M14 4l-4 16',
  qa: 'M12 2l8 4v6q0 6-8 10-8-4-8-10V6zM8 12l3 3 5-6',
  right: 'M9 5l7 7-7 7',
  play: 'M6 4l13 8-13 8z',
  pause: 'M8 5v14M16 5v14',
  moon: 'M21 13A9 9 0 0111 3a9 9 0 1010 10z',
  sun: 'M12 7a5 5 0 100 10 5 5 0 000-10M12 1v2M12 21v2M3 12H1M23 12h-2M4 4l2 2M18 18l2 2M4 20l2-2M18 6l2-2',
  clock: 'M12 3a9 9 0 100 18 9 9 0 000-18M12 7v5l4 2',
  chev: 'M6 9l6 6 6-6',
  reset: 'M3 4v6h6M3 10a9 9 0 119 11',
  doc: 'M5 3h10l4 4v14H5zM8 12h8M8 16h5',
  zoom: 'M8 3H3v5M16 3h5v5M3 16v5h5M21 16v5h-5',
}
const I = (k) =>
    `<svg class="ico" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="${icons[k]}"/></svg>`,
  B = (s, a, c = '', i = '') => `<button class="${c}" data-a="${a}">${i ? I(i) : ''}${tr(s)}</button>`,
  chip = (s, c = '') => `<span class="chip ${c}"><i class="light"></i>${s}</span>`,
  opt = (arr, k) =>
    arr.map((s, i) => `<option value="${i}" ${k === i ? 'selected' : ''}>${esc(s)}</option>`).join(''),
  tabs = (arr, k, a) =>
    `<div class="tabs">${arr.map((s, i) => B(s, a + ':' + i, k === i ? 'sel' : '')).join('')}</div>`,
  facts = (rows) =>
    `<div class="facts">${rows.map(([a, b]) => `<span>${a}</span><b>${b}</b>`).join('')}</div>`,
  progress = (n) => `<div class="progress"><i style="width:${n}%"></i></div>`,
  stats = (rows) =>
    `<div class="stats">${rows.map(([a, b, c]) => `<div class="box stat"><p>${tr(a)}</p><strong>${b}</strong><small>${c}</small></div>`).join('')}</div>`
const brand = `<div class="row brand"><svg viewBox="0 0 48 44" fill="none"><path d="M3 9c13-1 17 7 22 16C29 12 33 5 46 4c-1 14-8 20-19 23L22 40l-8-2 6-11C8 25 4 19 3 9Z" fill="#68e1cd"/><path d="M1 21c7 0 17 12 29 0C40 11 43 14 47 13c-7 3-10 12-17 16C17 36 10 24 1 26Z" fill="#8aaaff"/><path d="M5 30c11 0 16 12 33-1-8 13-22 10-33 1Z" fill="#fff"/></svg><b>Podweft</b></div>`
const nav = [
    '',
    '运行工作台',
    '组织架构',
    '岗位配置',
    '流程编排',
    '能力中心',
    '资源中心',
    '效能分析',
    '任务看板',
  ],
  ico = ['overview', 'run', 'tree', 'bot', 'flow', 'skill', 'res', 'data', 'board']
const names = [
    '研发总负责人',
    '架构师',
    '前端工程师',
    '后端工程师',
    '测试工程师',
    '实施运维工程师',
    '文档工程师',
    '需求分析师',
    '平台一技术顾问',
    '平台二技术顾问',
  ],
  kind = ['lead', 'design', 'front', 'back', 'qa', 'res', 'doc', 'doc', 'design', 'design'],
  colors = [
    '#5274f4',
    '#9470e1',
    '#5376f0',
    '#0aa996',
    '#d98935',
    '#a575d9',
    '#369bba',
    '#bf6bb2',
    '#d68839',
    '#d68839',
  ],
  avatar = (r) => `<span class="avatar" style="--c:${colors[r]}">${I(kind[r])}</span>`
const groups = ['团队入口', '需求与设计', '技术研发', '质量与交付', '项目顾问'],
  duties = [
    '受理、协调、验收与裁决',
    '核实技术选型与代码落点',
    '实现页面和真实交互，牵头页面联调',
    '完成接口、数据和运行逻辑，牵头接口联调',
    '按用户路径执行独立黑盒测试',
    '本机服务版本核对与按需更新',
    '编写用户手册和交付说明',
    '梳理业务范围与验收条件',
    '旧平台历史能力咨询',
    '新平台技术方案咨询',
  ]
const grants = [
  [
    'approval-manager',
    'architecture-design',
    'context-manager',
    'environment-diagnosis',
    'fault-diagnosis',
    'implementation-plan',
    'opensource-integration',
    'progress-report',
    'project-onboarding',
    'prototype-design',
    'quality-gate',
    'rd-orchestrator',
    'requirement-manager',
    'resource-manager',
    'task-recovery',
  ],
  [
    'architecture-design',
    'context-manager',
    'environment-diagnosis',
    'fault-diagnosis',
    'implementation-plan',
    'opensource-integration',
    'project-onboarding',
    'resource-manager',
  ],
  [
    'architecture-design',
    'context-manager',
    'environment-diagnosis',
    'fault-diagnosis',
    'implementation-plan',
    'project-onboarding',
    'prototype-design',
    'resource-manager',
  ],
  [
    'architecture-design',
    'context-manager',
    'environment-diagnosis',
    'fault-diagnosis',
    'implementation-plan',
    'project-onboarding',
    'resource-manager',
  ],
  [
    'context-manager',
    'environment-diagnosis',
    'fault-diagnosis',
    'project-onboarding',
    'quality-gate',
    'resource-manager',
  ],
  ['context-manager', 'environment-diagnosis', 'fault-diagnosis', 'resource-manager', 'task-recovery'],
  ['context-manager', 'progress-report'],
  ['context-manager', 'project-onboarding', 'prototype-design', 'requirement-manager'],
  [],
  [],
]
let page = 8,
  team = 0,
  flow = 0,
  notice,
  view = 0,
  step = 0,
  speed = 1,
  timer = null,
  zoom = 1,
  full = false,
  more = false
const scenarios = ['完整研发', '小改合批', '专项黑盒测试', '原型设计', '接口修复'],
  forms = [
    '需求分析',
    '原型设计',
    '技术方案',
    '人工确认',
    '前端开发',
    '后端开发',
    '主路径联调',
    '独立验收',
    '验收交付',
    '单岗自测',
  ],
  routes = [
    [0, 1, 2, 3, [4, 5], 6, 7, 8],
    [9, 8],
    [7, 8],
    [1, 3, 8],
    [5, 6, 7, 8],
  ]
function seed() {
  return {
    groups: [0, 1, 2, 2, 3, 3, 3, 1, 4, 4],
    owners: names.map(() => null),
    duties: [...duties],
    skills: grants.map((a) => [...a]),
    flows: routes.map(() => [7, 2, 1, 0, 2, 3, 2, 4, 0, 3]),
    enabled: names.map(() => true),
  }
}
const templates = [],
  teams = []
let cfg,
  botList = [],
  allSkills = [],
  data = [],
  selected = null,
  resourceData = null,
  version = 0,
  capTab = 0,
  resourceTab = 0,
  skillDetail = null,
  skillDraft = ''
const ask = (key, values = {}) => orca.plugin.request('pw.' + key, values)
const modal = $('#modal')
function dialog(title, body) {
  modal.innerHTML =
    '<div class="bar line pad15"><h2>' +
    esc(title) +
    '</h2>' +
    B('关闭', 'close', 'ghost') +
    '</div><div class="stack pad15">' +
    body +
    '</div>'
  if (!modal.open) modal.showModal()
}
const dt = (s) =>
  s
    ? new Date(s).toLocaleString('zh-CN', {
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      })
    : '—'
const duration = (s) =>
  s == null
    ? '—'
    : s >= 3600
      ? Math.floor(s / 3600) + ' 小时 ' + Math.floor((s % 3600) / 60) + ' 分'
      : s >= 60
        ? Math.floor(s / 60) + ' 分 ' + Math.floor(s % 60) + ' 秒'
        : s + ' 秒'
const excerpt = (s, n = 80) => esc(s?.length > n ? s.slice(0, n) + '…' : s || '暂无说明')
const empty = (t) => '<div class="emptyrow">' + esc(t) + '</div>'
function toast(t) {
  clearTimeout(notice)
  $('#status').innerHTML = `<div class="toast">${esc(t)}</div>`
  notice = setTimeout(() => ($('#status').innerHTML = ''), 2700)
}
const themes = ['#7492ff', '#9670ec', '#4c84ee', '#11b59c', '#ed9b44', '#bc79ea', '#51bcdf', '#dc84bd'],
  stroke = ['blue', 'green', 'orange']
function face(r) {
  const c = themes[r],
    k = ['L', 'A', 'F', 'B', 'T', 'S', 'D', 'P'][r],
    eye = r === 4 ? 'M17 26q2-4 4 0m6 0q2-4 4 0' : r === 1 ? 'M17 23l4 2-4 2m10-2h4' : 'M19 23v4m10-4v4'
  return `<span class="roleface"><svg viewBox="0 0 50 50" aria-hidden="true"><defs><linearGradient id="robot${k}" x1=".1" x2=".85" y1="0" y2=".95"><stop stop-color="${c}"/><stop offset="1" stop-color="color-mix(in srgb,${c} 80%,#122065)"/></linearGradient></defs>
 <rect x="1" y="1" width="48" height="48" rx="15" fill="${c}" opacity=".14"/>
 <ellipse cx="25" cy="41" rx="14" ry="2.4" fill="#142356" opacity=".09"/>
 <path d="M25 14V9" stroke="${c}" stroke-width="2.7"/>${r ? `<circle cx="25" cy="8" r="3" fill="${c}"/>` : `<path d="M16 5l5 3 4-5 4 5 5-3-2 7H18Z" fill="#fdd279"/>`}
 <rect x="5" y="21" width="40" height="12" rx="5" fill="${c}"/>
 <rect x="9" y="13" width="32" height="26" rx="11" fill="${c}"/>
 <rect x="9" y="11" width="32" height="26" rx="11" fill="url(#robot${k})"/><path d="M12 20q1-7 10-7h8q6 0 8 6" fill="none" stroke="#fff" opacity=".48" stroke-width="2" stroke-linecap="round"/>
 <rect x="12" y="18" width="26" height="15" rx="7.5" fill="#182746"/><path d="${eye}" transform="translate(1 0)" fill="none" stroke="#ecffff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
 <path d="M22 36h6" stroke="#fff" stroke-opacity=".8" stroke-width="1.8" stroke-linecap="round"/></svg></span>`
}
function docIcon(s) {
  return `<span class="file"><svg viewBox="0 0 28 34" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="M4 2h13l8 8v19q0 3-3 3H5q-3 0-3-3V5q0-3 2-3Z" fill="currentColor" fill-opacity=".07"/><path d="M17 2v6q0 2 2 2h6"/><path d="${['M8 21h.1M13.5 21h.1M19 21h.1', 'M8 20l4 4 7-8', 'M14 15v6m0 4v.3'][s]}" stroke-width="2.6"/></svg></span>`
}
