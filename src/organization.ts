import { state } from './ui/state'
import { icons, esc, I, toast, dialog, B, modal, ask, seed } from './shared'
import { persist, handleError, upgradeTeam } from './app'
import { ui } from './setup'
import { Model } from './model'
import { skillLabel } from './ui/guides'
import { tr, language } from './ui/i18n'
const Org = (() => {
  Object.assign(icons, {
    plus: 'M5 12h14M12 5v14',
    minus: 'M5 12h14',
    search: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0m-2 5 6 6',
    close: 'M6 6l12 12M6 18 18 6',
    check: 'M4 12l5 5L20 6',
    copy: 'M9 8h11v13H9zM5 15H3V3h11v2',
    folder: 'M3 5h7l2 3h9v12H3z',
    save: 'M4 4h12l4 4v12H4zM8 4v6h7V4M8 20v-6h8v6',
    fit: 'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5',
    up: 'M6 15l6-6 6 6',
  })

  const pal = Model.palette
  let db,
    view,
    kind,
    chosen,
    draft,
    sub = 0,
    drawer = false,
    collapsed = new Set(),
    zoom = 1,
    customMode = null,
    query = '',
    drag,
    pan
  const mobile = matchMedia('(max-width:930px)')
  const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>('#orgDesign ' + s)
  const botName = (id) => state.botList.find((b) => b.id === id)?.name || (id ? '原绑定未找到' : '暂不绑定')
  const saveTeam = () => {
    persist().catch(handleError)
  }
  const clone = (x) => JSON.parse(JSON.stringify(x)),
    group = (id) => db.groups.find((g) => g.id === id),
    role = (id) => db.roles.find((r) => r.id === id),
    child = (id) => db.groups.filter((g) => g.parent === id),
    members = (id) => db.roles.filter((r) => r.group === id)
  const path = (id) => (group(id) ? [...path(group(id).parent), group(id).name] : [])
  const contains = (id, ancestor) => !!id && (id === ancestor || contains(group(id)?.parent, ancestor))
  const count = (id) => db.roles.filter((r) => contains(r.group, id)).length
  const btn = (s, a, c = '', i = '', title = '') =>
    '<button type="button" data-act="' +
    a +
    '" class="' +
    c +
    '" ' +
    (title ? 'title="' + esc(tr(title)) + '" aria-label="' + esc(tr(title)) + '"' : '') +
    '>' +
    (i ? I(i) : '') +
    tr(s) +
    '</button>'
  const avatar = (r) =>
    '<span class="avatar" style="--c:' + (group(r.group)?.color || '#3559d8') + '">' + I(r.icon) + '</span>'
  const dot = (r) => '<i class="dot ' + (r.on && r.bot ? '' : 'off') + '"></i>'
  const search = (id, hint, v = '') =>
    '<div class="search">' +
    I('search') +
    '<input type="search" id="' +
    id +
    '" aria-label="' +
    tr(hint) +
    '" placeholder="' +
    tr(hint) +
    '" value="' +
    esc(v) +
    '"></div>'
  const tabs = (list, n, cmd, style = 'tabs') =>
    '<div class="' +
    style +
    '">' +
    list.map((s, i) => btn(s, cmd + ':' + i, i === n ? 'on' : '')).join('') +
    '</div>'
  const empty = (t) => '<div class="empty">' + t + '</div>'

  function choose(k, id, open = true) {
    kind = k
    chosen = id
    draft = clone(k === 'role' ? role(id) : group(id))
    sub = 0
    drawer = open
  }

  function dirty() {
    return !!draft && JSON.stringify(draft) !== JSON.stringify(kind === 'role' ? role(chosen) : group(chosen))
  }
  function root() {
    let r = role('r0')
    return btn(
      avatar(r) +
        '<span><b>' +
        esc(tr(r.name)) +
        '</b><small>' +
        tr('团队入口') +
        ' · ' +
        r.skills.length +
        ui(' 项能力', ' Skills') +
        '</small></span>',
      'role:r0',
      'root ' + (chosen === r.id ? 'chosen' : ''),
    )
  }
  function orgRole(r) {
    return (
      '<button draggable="true" data-id="' +
      r.id +
      '" data-act="role:' +
      r.id +
      '" class="person ' +
      (chosen === r.id ? 'chosen ' : '') +
      (r.on ? '' : 'dim') +
      '">' +
      avatar(r) +
      '<span><b>' +
      esc(tr(r.name)) +
      '</b><small>' +
      (r.on ? (r.bot ? r.skills.length + ui(' 项能力', ' Skills') : tr('未绑定 Bot')) : tr('已停用')) +
      '</small></span>' +
      dot(r) +
      '</button>'
    )
  }
  function cluster(g) {
    const folded = collapsed.has(g.id),
      items = [...child(g.id).map(cluster), ...members(g.id).map(orgRole)]
    return (
      '<div class="cluster"><div class="group ' +
      (chosen === g.id ? 'chosen' : '') +
      '" draggable="true" data-id="' +
      g.id +
      '" data-to="' +
      g.id +
      '" style="--c:' +
      g.color +
      '">' +
      btn(I('folder') + '<b>' + esc(tr(g.name)) + '</b><em>' + count(g.id) + '</em>', 'group:' + g.id) +
      btn('', 'fold:' + g.id, '', folded ? 'right' : 'chev', folded ? '展开' : '折叠') +
      '</div>' +
      (folded
        ? ''
        : '<div class="children">' +
          (items.map((t) => '<div class="branch">' + t + '</div>').join('') ||
            btn('添加岗位', 'newrole:' + g.id, 'ghost', 'plus')) +
          '</div>') +
      '</div>'
    )
  }
  function chart() {
    return (
      '<div class="scene"><div class="drawing" style="zoom:' +
      zoom +
      '"><svg class="wire" aria-hidden="true"></svg>' +
      root() +
      '<div class="branches" style="--count:' +
      child('').length +
      '">' +
      child('').map(cluster).join('') +
      '</div></div></div>'
    )
  }
  function wires() {
    let d = $('.drawing')
    if (!d) return
    let rect = d.getBoundingClientRect(),
      r = $('.root').getBoundingClientRect(),
      x = (r.left + r.width / 2 - rect.left) / zoom,
      y = (r.bottom - rect.top) / zoom
    let points = [...document.querySelectorAll('#orgDesign .branches>.cluster>.group')].map((e) => {
      let b = e.getBoundingClientRect()
      return [(b.left + b.width / 2 - rect.left) / zoom, (b.top - rect.top) / zoom]
    })
    $('.wire').innerHTML = points
      .map(
        ([a, b]) =>
          '<path d="M' +
          x +
          ' ' +
          y +
          ' V' +
          (y + 12) +
          ' Q' +
          x +
          ' ' +
          (y + 24) +
          ' ' +
          (x + Math.sign(a - x) * 12) +
          ' ' +
          (y + 24) +
          ' H' +
          (a - Math.sign(a - x) * 12) +
          ' Q' +
          a +
          ' ' +
          (y + 24) +
          ' ' +
          a +
          ' ' +
          (y + 36) +
          ' V' +
          b +
          '" fill="none" stroke="#afbfda" stroke-width="1.5"/><circle cx="' +
          a +
          '" cy="' +
          (b - 2) +
          '" r="3" fill="#91a4c9"/>',
      )
      .join('')
  }
  function directory() {
    let q = query.trim().toLowerCase()
    function row(r, depth) {
      return (
        '<button ' +
        (r.id !== 'r0' ? 'draggable="true" data-id="' + r.id + '"' : '') +
        ' style="padding-left:' +
        Math.min(depth * 19 + 8, 85) +
        'px" data-act="role:' +
        r.id +
        '" class="' +
        (chosen === r.id ? 'selected' : '') +
        '">' +
        avatar(r) +
        esc(tr(r.name)) +
        '<span style="margin-left:auto">' +
        dot(r) +
        '</span></button>'
      )
    }
    function branch(g, d) {
      let folded = collapsed.has(g.id)
      return (
        '<div class="row" data-to="' +
        g.id +
        '" style="gap:0;padding-left:' +
        Math.min(60, d * 16) +
        'px;--c:' +
        g.color +
        '">' +
        btn('', 'fold:' + g.id, 'ghost', folded ? 'right' : 'chev', folded ? '展开' : '折叠').replace(
          'class=',
          'style="width:26px" class=',
        ) +
        '<button class="groupRow ' +
        (chosen === g.id ? 'selected' : '') +
        '" data-act="group:' +
        g.id +
        '" draggable="true" data-id="' +
        g.id +
        '">' +
        I('folder') +
        esc(tr(g.name)) +
        '<small>' +
        count(g.id) +
        '</small></button></div>' +
        (folded
          ? ''
          : child(g.id)
              .map((c) => branch(c, d + 1))
              .join('') +
            members(g.id)
              .map((r) => row(r, d + 1))
              .join(''))
      )
    }
    return (
      '<div class="list">' +
      (q
        ? db.groups
            .filter((g) => (g.name + ' ' + tr(g.name)).toLowerCase().includes(q))
            .map((g) => btn(esc(path(g.id).map(tr).join(' / ')), 'group:' + g.id, 'ghost', 'folder'))
            .join('') +
            db.roles
              .filter((r) => (r.name + ' ' + tr(r.name) + ' ' + botName(r.bot)).toLowerCase().includes(q))
              .map((r) => row(r, 0))
              .join('') || empty('没有匹配项')
        : row(role('r0'), 0) +
          child('')
            .map((g) => branch(g, 0))
            .join('')) +
      '</div>'
    )
  }
  function details() {
    let d = draft,
      g = kind === 'group',
      lead = chosen === 'r0'
    const field = (name, content, wide = '') =>
      '<div class="field ' + wide + '"><span>' + tr(name) + '</span>' + content + '</div>'
    const inp = (id, v, ph = '') =>
      '<input data-bind="' +
      id +
      '" maxlength="42" value="' +
      esc(v || '') +
      '" placeholder="' +
      tr(ph) +
      '">'
    const picker = (id, label, ic) =>
      btn('<span>' + I(ic) + esc(tr(label)) + '</span>' + I('chev'), 'pick:' + id, 'chooser')
    let body = ''
    if (g) {
      body =
        field('分组名称', inp('name', d.name, '输入分组名称')) +
        field('上级分组', picker('parent', path(d.parent).map(tr).join(' / ') || '团队根节点', 'tree')) +
        field(
          '分组颜色',
          '<div class="row">' +
            pal
              .map(
                (c, i) =>
                  '<button aria-label="颜色 ' +
                  (i + 1) +
                  '" style="width:24px;height:24px;border:0;color:white;padding:0;border-radius:50%;background:' +
                  c +
                  '" data-act="color:' +
                  i +
                  '">' +
                  (c === d.color ? I('check') : '') +
                  '</button>',
              )
              .join('') +
            '</div>',
        ) +
        field(
          '组织层级',
          '<div class="chips"><span class="pill">第 ' +
            (path(d.parent).length + 1) +
            ' 级</span><span class="tag">直接派工</span></div>',
        ) +
        (group(chosen)
          ? '<div class="row wide">' +
            btn('子分组', 'newgroup:' + chosen, '', 'plus') +
            btn('岗位', 'newrole:' + chosen, '', 'plus') +
            '<div class="chooseOrder">' +
            btn('', 'order:-1', 'ghost', 'up', '分组上移') +
            btn('', 'order:1', 'ghost', 'chev', '分组下移') +
            '</div>' +
            '</div>'
          : '') +
        '<div class="tip">' +
        tr('组织层级仅用于分类。负责人直接联系执行岗位，分组不转发任务。') +
        '</div>'
    } else if (sub === 0) {
      body =
        field('岗位名称', inp('name', d.name, '填写岗位名称')) +
        field(
          '所属分组',
          lead
            ? '<span class="tag">' + tr('团队入口') + '</span>'
            : picker('group', path(d.group).map(tr).join(' / ') || '选择分组', 'folder'),
        ) +
        field('绑定 Orca Bot', picker('bot', botName(d.bot), 'bot'), 'wide') +
        field(
          '岗位职责',
          '<textarea data-bind="duty" placeholder="' +
            tr('描述工作范围与交付要求') +
            '">' +
            esc(d.duty) +
            '</textarea>',
          'wide',
        ) +
        (state.roleTemplates[language].some((p) => p.id === d.id)
          ? '<div class="wide dutyActions">' +
            btn(ui('使用通用模板', 'Use role template'), 'profile', 'ghost hot') +
            '</div>'
          : '') +
        (d.bot && role(chosen)
          ? '<div class="wide dutyActions">' +
            btn(ui('对比差异', 'Compare'), 'duty:compare', 'ghost hot') +
            btn(ui('从 Bot 导入', 'Import from Bot'), 'duty:import', 'ghost hot') +
            btn(ui('应用到 Bot', 'Apply to Bot'), 'duty:apply', 'ghost hot') +
            '</div>'
          : '<small class="wide">' +
            ui('绑定 Bot 并保存后可同步职责', 'Link a Bot and save to sync responsibilities') +
            '</small>') +
        '<div class="bar wide"><span class="sub">' +
        ui('已配置 ', 'Assigned ') +
        d.skills.length +
        ui(' 项能力', ' Skills') +
        '</span>' +
        btn('管理能力', 'sub:1', 'ghost hot', 'skill') +
        '</div>'
    } else if (sub === 1) {
      body =
        '<div class="checks">' +
        state.allSkills
          .map((s) => [s.id, skillLabel(s)])
          .map(
            ([id, n]) =>
              '<label><input type="checkbox" data-skill="' +
              id +
              '" ' +
              (d.skills.includes(id) ? 'checked' : '') +
              '>' +
              n +
              '</label>',
          )
          .join('') +
        '</div>'
    } else {
      body =
        field(
          '交付标准',
          '<textarea data-bind="delivery" placeholder="' +
            tr('填写交付物、验收条件和回执要求') +
            '">' +
            esc(d.delivery || '') +
            '</textarea>',
          'wide',
        ) +
        field(
          '协作岗位',
          '<div class="checks">' +
            db.roles
              .filter((r) => r.id !== chosen)
              .map(
                (r) =>
                  '<label><input type="checkbox" data-peer="' +
                  r.id +
                  '" ' +
                  (d.peers?.includes(r.id) ? 'checked' : '') +
                  '>' +
                  esc(tr(r.name)) +
                  '</label>',
              )
              .join('') +
            '</div>',
          'wide',
        )
    }
    return (
      (drawer && mobile.matches ? '<div class="shade" data-act="cancel"></div>' : '') +
      '<section class="panel inspector ' +
      (drawer ? 'open' : '') +
      '"><div class="cap bar"><h3>' +
      tr(g ? '分组设置' : '岗位详情') +
      '</h3><div class="row">' +
      (!g && !lead && role(chosen) ? btn('', 'copy', 'ghost', 'copy', '复制岗位') : '') +
      btn('', 'cancel', 'ghost close', 'close', '关闭').replace('class=', 'style="display:none" class=') +
      '</div></div>' +
      '<div class="identity">' +
      (g ? '<span class="avatar" style="--c:' + d.color + '">' + I('folder') + '</span>' : avatar(d)) +
      '<div><h2>' +
      esc(tr(d.name || (g ? '新增分组' : '新增岗位'))) +
      '</h2><small>' +
      esc(
        g
          ? (group(chosen) ? count(chosen) : 0) +
              ui(' 个岗位 · ', ' roles · ') +
              child(chosen).length +
              ui(' 个子分组', ' subgroups')
          : lead
            ? '团队入口'
            : path(d.group).map(tr).join(' / ') || '尚未分组',
      ) +
      '</small></div>' +
      (!g && !lead
        ? '<button class="switch" role="switch" aria-label="' +
          tr('本团队启用') +
          '" title="' +
          tr('本团队启用') +
          '" aria-checked="' +
          d.on +
          '" data-act="switch"></button>'
        : '') +
      '</div>' +
      (g ? '' : tabs(['基本信息', '能力配置', '协作规范'], sub, 'sub')) +
      '<div class="fields">' +
      body +
      '</div><div class="actions">' +
      (!lead && (group(chosen) || role(chosen))
        ? btn('', 'remove', 'danger ghost', 'trash', '删除').replace(
            'class=',
            'style="margin-right:auto" class=',
          )
        : '') +
      btn('取消', 'cancel') +
      btn('保存修改', 'save', 'primary', 'save') +
      '</div></section>'
    )
  }
  icons.trash = 'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7'

  function screen() {
    if (db !== state.cfg) {
      db = state.cfg
      query = ''
      collapsed.clear()
      zoom = 1
      customMode = null
      choose('role', role('r2') ? 'r2' : 'r0', false)
    } else if (!drawer && !dirty()) {
      choose(kind, chosen, false)
    }
    view = state.page - 2
    return '<div id="orgDesign"></div>'
  }
  function paint() {
    if (!db || !document.getElementById('orgDesign')) return
    const last = $('.scene'),
      left = last?.scrollLeft || 0,
      top = last?.scrollTop || 0,
      oldList = $('.list')?.scrollTop || 0

    const treeMode = customMode ?? (mobile.matches ? 1 : 0)
    const stats =
      db.groups.length +
      ui(' 个分组　·　', ' groups · ') +
      db.roles.length +
      ui(' 个岗位　·　', ' roles · ') +
      db.roles.filter((r) => r.on).length +
      ui(' 个启用', ' active')
    let head =
      '<div class="bar headline"><small>' +
      stats +
      '</small><div class="row">' +
      (!view ? btn('', 'resetGroups', 'ghost', 'reset', '恢复默认分组') : '') +
      btn('新增分组', 'newgroup:', '', 'plus') +
      btn('新增岗位', 'newrole:', 'primary', 'plus') +
      '</div></div>'
    let listMode = treeMode || query
    document.getElementById('orgDesign').innerHTML =
      '<div id="pop"></div>' +
      head +
      '<div class="' +
      (view === 0 ? 'shell' : 'directory') +
      '"><section class="panel"><div class="toolbar bar">' +
      (view === 0
        ? tabs(
            [
              I('tree') + (language === 'en' ? ' Chart' : ' 架构图'),
              I('list') + (language === 'en' ? ' List' : ' 层级列表'),
            ],
            treeMode,
            'mode',
            'seg',
          )
        : '') +
      search('q', '查找岗位或分组', query) +
      (view === 0
        ? btn(collapsed.size ? '全部展开' : '全部折叠', 'foldall', 'ghost', collapsed.size ? 'chev' : 'up')
        : '') +
      '</div>' +
      (view || listMode ? directory() : chart()) +
      '<div class="orgFoot bar"><div class="row"><i class="dot"></i> ' +
      ui('已启用', 'Active') +
      '　<i class="dot off"></i> ' +
      ui('未启用或未绑定', 'Disabled or unlinked') +
      '</div>' +
      (!view && !listMode
        ? '<div class="row">' +
          btn('', 'minus', 'ghost', 'minus', '缩小') +
          '<strong>' +
          Math.round(zoom * 100) +
          '%</strong>' +
          btn('', 'plus', 'ghost', 'plus', '放大') +
          btn('', 'fit', 'ghost', 'fit', '适应画布') +
          '</div>'
        : '') +
      '</div></section>' +
      details() +
      '</div>'
    if ($('.scene')) {
      $('.scene').scrollLeft = left
      $('.scene').scrollTop = top
      wires()
    }
    if ($('.list')) $('.list').scrollTop = oldList
  }
  icons.list = 'M8 5h13M8 12h13M8 19h13M3 5h.1M3 12h.1M3 19h.1'
  function picker(id, target) {
    let p = $('#pop'),
      rect = target.getBoundingClientRect()
    p.innerHTML =
      '<section class="picker">' +
      search('filter', id === 'bot' ? '搜索 Bot' : '搜索分组') +
      '<div id="options"></div></section>'
    let menu = $('.picker'),
      w = Math.min(innerWidth - 20, Math.max(255, rect.width))
    menu.style.width = w + 'px'
    menu.style.left = Math.max(10, Math.min(innerWidth - w - 10, rect.left)) + 'px'
    function options() {
      let q = $<HTMLInputElement>('#filter').value.trim().toLowerCase()
      let option = (v, name, depth = 0) =>
        '<button data-act="set:' +
        id +
        ':' +
        encodeURIComponent(v) +
        '" style="padding-left:' +
        Math.min(depth * 16 + 8, 80) +
        'px" class="' +
        (draft[id] === v ? 'selected' : '') +
        '">' +
        I(id === 'bot' ? 'bot' : 'folder') +
        esc(name) +
        (draft[id] === v ? I('check') : '') +
        '</button>'
      let branch = (k, level) =>
        child(k)
          .filter((g) => g.id !== chosen)
          .map(
            (g) =>
              ((g.name + ' ' + tr(g.name)).toLowerCase().includes(q)
                ? option(g.id, q ? path(g.id).map(tr).join(' / ') : g.name, q ? 0 : level)
                : '') + branch(g.id, level + 1),
          )
          .join('')
      let html =
        id === 'bot'
          ? (!q ? option('', '暂不绑定') : '') +
            state.botList
              .filter((b) => b.name.toLowerCase().includes(q))
              .map((b) => option(b.id, b.name + (b.paused ? ' · 暂停' : '')))
              .join('')
          : (id === 'parent' && !q ? option('', '团队根节点') : '') + branch('', 0)
      $('#options').innerHTML = html || empty('无匹配项')
      let h = menu.offsetHeight
      menu.style.top =
        Math.max(6, rect.bottom + h + 10 > innerHeight ? rect.top - h - 5 : rect.bottom + 5) + 'px'
    }
    options()
    $('#filter').focus()
    $('#filter').oninput = options
    $('.picker .selected')?.scrollIntoView({ block: 'nearest' })
  }
  function save() {
    if (state.stale) return toast('团队配置已变化，请重新读取后再编辑')
    let d = draft,
      g = kind === 'group',
      arr = g ? db.groups : db.roles
    d.name = d.name.trim()
    if (!g && !d.duty.trim()) {
      sub = 0
      paint()
      return toast('请填写岗位职责')
    }
    if (!d.name) {
      sub = 0
      paint()
      return toast('请填写名称')
    }
    if (arr.some((x) => x.id !== chosen && x.name === d.name && (!g || x.parent === d.parent)))
      return toast('名称已存在，请换一个名称')

    if (!g && chosen !== 'r0' && !group(d.group)) return toast('请选择所属分组')
    if (g && !Model.canMove(db.groups, d.id, d.parent)) return toast('分组不能移入自身或下级')
    let i = arr.findIndex((x) => x.id === chosen)
    if (i < 0) arr.push(clone(d))
    else arr[i] = clone(d)
    let k = g ? d.parent : d.group
    while (k) {
      collapsed.delete(k)
      k = group(k).parent
    }
    saveTeam()
    drawer = false
    query = ''
    paint()
  }

  function remove() {
    let g = group(chosen)
    if (g && db.groups.length === 1) return toast('至少保留一个分组')
    if (!g) {
      const used = db.defs.filter((flow) =>
        flow.steps.flat().some((step) => step.kind !== 1 && step.owner === chosen),
      )
      if (used.length)
        return dialog(
          '岗位仍在流程中',
          '<p>以下流程引用此岗位，请先调整流程，或停用岗位。</p><p>' +
            used.map((t) => esc(t.name)).join('、') +
            '</p>',
        )
    }
    const to = g
      ? g.parent || db.groups.find((x) => x.id !== chosen && !x.parent)?.id || child(chosen)[0]?.id
      : null
    if (
      g &&
      child(chosen).some((n) => child(g.parent).some((other) => other.id !== g.id && other.name === n.name))
    )
      return toast('上一级已有同名分组，请先改名')
    const msg = g
      ? '删除「' + g.name + '」并将直属岗位移至「' + group(to).name + '」？子分组将提升一级。'
      : '从团队移除「' + role(chosen).name + '」？原生 Bot 和本机挂载会保留。'
    confirmAction('确认删除', msg, () => {
      if (g) {
        members(chosen).forEach((r) => (r.group = to))
        child(chosen).forEach((c) => (c.parent = g.parent))
        db.groups = db.groups.filter((x) => x !== g)
      } else {
        db.roles = db.roles.filter((r) => r.id !== chosen)
        db.roles.forEach((r) => (r.peers = r.peers?.filter((p) => p !== chosen)))
      }
      choose('role', 'r0', false)
      saveTeam()
      paint()
    })
  }
  function confirmAction(title, msg, fn) {
    dialog(
      title,
      '<p>' +
        esc(msg) +
        '</p><div class="endrow">' +
        B('返回', 'close') +
        '<button class="primary" id="confirmOrg">' +
        tr('确认') +
        '</button></div>',
    )
    document.getElementById('confirmOrg').onclick = () => {
      modal.close()
      fn()
    }
  }
  async function compareDuty(mode) {
    const target = draft
    const request = { team: state.team, role: chosen, botId: target.bot, version: state.version }
    const title = ui('岗位职责对比', 'Compare responsibilities')
    const error = () =>
      dialog(
        title,
        ui('无法核对 Bot，请检查绑定和 SOUL.md 格式后重试。', 'Check the Bot binding and SOUL.md format.'),
      )
    const conflict = () =>
      dialog(
        title,
        ui('岗位或 Bot 已变化，请刷新后重新对比。', 'Role or Bot changed. Refresh and compare again.'),
      )
    dialog(title, ui('正在读取 Bot 职责…', 'Reading Bot responsibilities…'))
    try {
      const result = await ask('roleDuty', { ...request, action: 'preview' })
      if (!modal.open || target !== draft) return
      if (result.conflict) return conflict()
      const local = target.duty.replaceAll('\r\n', '\n').trim()
      const same = result.duty === local
      const column = (name, text, other) => {
        const lines = new Set(other.split('\n'))
        const html = text
          .split('\n')
          .map((line) => (!line || lines.has(line) ? esc(line) : '<mark>' + esc(line) + '</mark>'))
          .join('\n')
        return '<section><b>' + esc(name) + '</b><pre>' + (html || '—') + '</pre></section>'
      }
      const writing = mode === 'apply'
      const importing = mode === 'import'
      const note = same
        ? ui('职责一致', 'Responsibilities match')
        : writing
          ? ui(
              '将替换此 Bot 的 SOUL.md 标题下、首个子章节前的全部正文。其他章节不变。所有使用该 Bot 的团队都会受影响，已有聊天可能需重载。',
              'Replace all introductory text before the first section in SOUL.md. Other sections stay intact. All teams using this Bot are affected. Existing chats may need reloading.',
            )
          : importing
            ? ui(
                '将 Bot 职责载入岗位编辑框，检查后点击保存修改。不更改 Bot。',
                'Load into the role editor. Review and save changes. No Bot changes.',
              )
            : ui(
                '高亮对方没有的行。仅对比职责，不包含后续章节。',
                'Highlighted lines are absent from the other side. Later sections are excluded.',
              )
      const button = (label, action) =>
        '<button type="button" class="primary" id="' + action + '">' + label + '</button>'
      dialog(
        title,
        '<p>' +
          esc(target.name) +
          ' ↔ ' +
          esc(result.name) +
          '</p><div class="dutyDiff">' +
          column(ui('岗位模板', 'Role template'), local, result.duty) +
          column('Orca Bot', result.duty, local) +
          '</div><p>' +
          note +
          '</p><div class="controls">' +
          (same
            ? ''
            : (!writing && result.duty ? button(ui('导入到编辑框', 'Load into editor'), 'dutyImport') : '') +
              (!importing && !result.paused
                ? button(
                    writing ? ui('确认写入 Bot', 'Confirm write') : ui('应用到 Bot', 'Apply to Bot'),
                    'dutyWrite',
                  )
                : '')) +
          '</div>' +
          (result.paused ? ui('Bot 已暂停，仅可读取', 'Paused Bot · read only') : ''),
      )
      const load = document.getElementById('dutyImport')
      if (load)
        load.onclick = () => {
          if (target !== draft || state.version !== request.version) return conflict()
          target.duty = result.duty
          modal.close()
          paint()
          const editor = $('[data-bind="duty"]')
          editor?.focus()
          editor?.scrollIntoView({ block: 'nearest' })
        }
      const apply = document.querySelector<HTMLButtonElement>('#dutyWrite')
      if (apply)
        apply.onclick = async () => {
          if (!writing) return compareDuty('apply')
          if (target !== draft || state.version !== request.version) return conflict()
          apply.disabled = true
          try {
            if (!state.version) {
              await persist()
              if (state.stale || !state.version) return conflict()
              request.version = state.version
            }
            const out = await ask('roleDuty', {
              ...request,
              action: 'apply',
              confirmed: true,
              rev: result.rev,
            })
            if (out.conflict) return conflict()
            if (out.busy)
              return dialog(title, ui('有在途任务，请在任务结束后应用。', 'Wait for active work to finish.'))
            if (!out.saved) return error()
            modal.close()
            toast(ui('Bot 职责已更新并回读核对', 'Bot responsibilities updated and verified'))
          } catch {
            error()
          }
        }
    } catch {
      error()
    }
  }
  function act(a: string, b?: string, c?: string, target?: HTMLElement, discard = false) {
    if (a === 'profile') {
      const profile = state.roleTemplates[language].find((p) => p.id === chosen)
      if (!profile) return
      const target = draft
      const peers = profile.peers.filter((id) => role(id))
      dialog(
        ui('使用通用岗位模板', 'Use role template'),
        '<h3>' +
          esc(tr(profile.name)) +
          '</h3><div class="profileGuide">' +
          profile.duty
            .split('\n\n')
            .map((part, i) => {
              const [heading, ...body] = part.split('\n')
              return i && body.length
                ? '<h4>' + esc(heading) + '</h4><p>' + esc(body.join('\n')) + '</p>'
                : '<p>' + esc(part) + '</p>'
            })
            .join('') +
          '</div><h3>' +
          tr('协作岗位') +
          '</h3><p>' +
          esc(peers.map((id) => tr(role(id).name)).join(', ')) +
          '</p><p>' +
          ui(
            '将替换编辑框中的职责、交付标准和协作岗位。保存后生效，不会写入 Bot 或更改能力挂载。',
            'Replace draft responsibilities, delivery criteria and collaborators. Save the role to keep changes. Bots and Skill links stay unchanged.',
          ) +
          '</p><button class="primary" id="applyProfile">' +
          ui('载入编辑框', 'Load into editor') +
          '</button>',
      )
      document.getElementById('applyProfile').onclick = () => {
        if (target !== draft) return
        Object.assign(draft, { duty: profile.duty, delivery: profile.delivery, peers })
        modal.close()
        paint()
      }
      return
    }
    if (a === 'duty') {
      if (dirty() || state.saving || state.stale)
        return toast(ui('请先保存岗位并核对版本', 'Save this role and check the version first'))
      return compareDuty(b)
    }
    if (a === 'resetGroups') {
      if (dirty()) return toast('请先保存或取消修改')
      return confirmAction(
        '恢复默认分组',
        ui(
          '恢复默认分组及内置岗位归属。自定义岗位移入「待分组」，保留岗位职责、Bot 绑定和能力设置。',
          'Restore default groups. Custom roles move to Unassigned. Responsibilities, Bot bindings and Skills are preserved.',
        ),
        () => {
          const base = upgradeTeam({ ...seed(), defs: [] })
          const advisors = db.roles.filter((r) => ['r8', 'r9'].includes(r.id))
          if (advisors.length) {
            base.groups.push({ id: 'g4', name: '项目顾问', parent: '', color: pal[3] })
            base.roles.push(...advisors.map((r) => ({ id: r.id, group: 'g4' })))
          }
          db.groups = db.starter
            ? base.groups.filter((g) =>
                db.roles.some((r) => base.roles.find((o) => o.id === r.id)?.group === g.id),
              )
            : base.groups
          const extra = { id: 'g-custom', name: '待分组', color: pal[5], parent: '' }
          for (const r of db.roles) {
            const orig = base.roles.find((o) => o.id === r.id)
            if (!orig && !group(extra.id)) db.groups.push(extra)
            r.group = orig ? orig.group : extra.id
          }
          collapsed.clear()
          query = ''
          zoom = 1
          choose('role', 'r0', false)
          saveTeam()
          paint()
        },
      )
    }
    if (a === 'order') {
      if (dirty()) return toast('请先保存或取消修改')
      const current = group(chosen)
      const siblings = child(current.parent)
      const other = siblings[siblings.indexOf(current) + Number(b)]
      if (!other) return toast('已到同级分组边界')
      const x = db.groups.indexOf(current),
        y = db.groups.indexOf(other)
      db.groups[x] = other
      db.groups[y] = current
      saveTeam()
      paint()
      return
    }
    if (a === 'copy' && dirty()) return toast('请先保存修改再复制')
    if (a === 'remove' && dirty()) return toast('请先保存或取消修改')
    if (!discard && ['group', 'role', 'newgroup', 'newrole', 'cancel'].includes(a) && dirty()) {
      return confirmAction('放弃修改', '当前编辑尚未保存，确定放弃？', () => {
        choose('role', 'r0', false)
        act(a, b, c, target, true)
      })
    }
    if (a === 'role' || a === 'group') choose(a, b)
    if (a === 'mode') {
      customMode = +b
      query = ''
    }
    if (a === 'fold') {
      collapsed.has(b) ? collapsed.delete(b) : collapsed.add(b)
    }
    if (a === 'foldall') collapsed = collapsed.size ? new Set() : new Set(db.groups.map((g) => g.id))
    if (a === 'plus' || a === 'minus')
      zoom = Math.max(0.35, Math.min(1.65, zoom + (a === 'plus' ? 0.1 : -0.1)))
    if (a === 'fit') {
      zoom = 1
      paint()
      zoom = Math.max(
        0.25,
        Math.min(
          1,
          ($('.scene').clientWidth - 4) / $('.drawing').scrollWidth,
          ($('.scene').clientHeight - 4) / $('.drawing').scrollHeight,
        ),
      )
    }
    if (a === 'sub') sub = +b

    if (a === 'switch') draft.on = !draft.on
    if (a === 'color') draft.color = pal[b]
    if (a === 'cancel') {
      if (group(chosen)) choose('group', chosen, false)
      else choose('role', role(chosen) ? chosen : 'r0', false)
    }
    if (a === 'save') return save()
    if (a === 'remove') return remove()
    if (a === 'newgroup' || a === 'newrole' || a === 'copy') {
      const old = draft
      chosen = (a === 'newgroup' ? 'g' : 'r') + (crypto.randomUUID?.() ?? Date.now().toString(36))
      kind = a === 'newgroup' ? 'group' : 'role'
      draft =
        kind === 'group'
          ? { name: '', parent: b || '', color: pal[db.groups.length % pal.length] }
          : a === 'copy'
            ? { ...clone(old), name: old.name + ' 副本', bot: '' }
            : { name: '', group: b || db.groups[0].id, bot: '', duty: '', skills: [], icon: 'bot', on: true }
      draft.id = chosen
      sub = 0
      drawer = true
    }
    if (a === 'pick') return picker(b, target)
    if (a === 'set') draft[b] = decodeURIComponent(c)

    paint()
  }
  document.addEventListener('click', (e) => {
    const t = (e.target as Element).closest<HTMLElement>('[data-act]')
    if (!$('#pop')) return
    if (!(e.target as Element).closest<HTMLElement>('.picker')) $('#pop').innerHTML = ''
    if (t && t.closest('#orgDesign')) {
      const [a, b, c] = t.dataset.act.split(':')
      act(a, b, c, t)
    }
  })
  document.addEventListener('compositionend', (e) => {
    if ((e.target as Element).id === 'q') e.target.dispatchEvent(new Event('input', { bubbles: true }))
  })
  document.addEventListener('input', (e) => {
    let t = e.target as HTMLInputElement
    if ((e as InputEvent).isComposing && t.id === 'q') return
    if (!t.closest('#orgDesign')) return
    if (t.dataset.bind) draft[t.dataset.bind] = t.value
    if (t.id === 'q') {
      let caret = t.selectionStart
      query = t.value
      paint()
      $('#q').focus()
      $<HTMLInputElement>('#q').setSelectionRange(caret, caret)
    }
  })
  document.addEventListener('change', (e) => {
    if (!(e.target as Element).closest<HTMLElement>('#orgDesign')) return
    let t = e.target as HTMLInputElement,
      k = t.dataset.skill ? 'skills' : 'peers',
      v = t.dataset.skill || t.dataset.peer
    if (v) {
      let a = (draft[k] ??= [])
      draft[k] = t.checked ? [...a, v] : a.filter((x) => x !== v)
    }
  })
  document.addEventListener('keydown', (e) => {
    if (!$('#pop') || modal.open) return
    if (e.key === 'Escape') {
      if ($('.picker')) $('#pop').innerHTML = ''
      else if (drawer) act('cancel')
    }
    if (e.key === 'Enter' && (e.target as Element).id === 'filter') $('#options button')?.click()
  })
  document.addEventListener('dragstart', (e) => {
    drag = (e.target as Element).closest<HTMLElement>('[data-id]')?.dataset.id
    if (drag) e.dataTransfer.setData('text/plain', drag)
  })
  document.addEventListener('dragover', (e) => {
    let t = (e.target as Element).closest<HTMLElement>('[data-to]')
    if (drag && t) {
      e.preventDefault()
      t.classList.add('drop')
    }
  })
  document.addEventListener('dragleave', (e) =>
    (e.target as Element).closest<HTMLElement>('[data-to]')?.classList.remove('drop'),
  )
  document.addEventListener('dragend', () => {
    drag = null
    document.querySelectorAll('.drop').forEach((t) => t.classList.remove('drop'))
  })
  document.addEventListener('drop', (e) => {
    let to = (e.target as Element).closest<HTMLElement>('[data-to]')?.dataset.to
    if (!to || !drag || !$('#pop')) return
    e.preventDefault()
    if (contains(to, drag)) return toast('不能移入自身或下级')
    if (dirty()) return toast('请先保存或取消编辑')
    const r = role(drag),
      g = group(drag)
    if (r) r.group = to
    else if (g) {
      if (child(to).some((x) => x.name === g.name && x !== g)) return toast('已存在同名分组')
      g.parent = to
    } else return
    collapsed.delete(to)
    choose(r ? 'role' : 'group', drag, false)
    saveTeam()
    paint()
  })
  document.addEventListener(
    'wheel',
    (e) => {
      if (!e.ctrlKey || !(e.target as Element).closest<HTMLElement>('#orgDesign .scene')) return
      e.preventDefault()
      act(e.deltaY < 0 ? 'plus' : 'minus')
    },
    { passive: false },
  )
  document.addEventListener('pointerdown', (e) => {
    let s = (e.target as Element).closest<HTMLElement>('#orgDesign .scene')
    if (!s || (e.target as Element).closest<HTMLElement>('button,[draggable]')) return
    pan = [s, e.clientX + s.scrollLeft, e.clientY + s.scrollTop]
    s.classList.add('pan')
    s.setPointerCapture(e.pointerId)
  })
  document.addEventListener('pointermove', (e) => {
    if (pan) {
      pan[0].scrollLeft = pan[1] - e.clientX
      pan[0].scrollTop = pan[2] - e.clientY
    }
  })
  function stopPan() {
    if (pan) pan[0].classList.remove('pan')
    pan = null
  }
  document.addEventListener('pointerup', stopPan)
  document.addEventListener('pointercancel', stopPan)

  window.addEventListener('resize', () => {
    wires()
    if ($('#pop')) $('#pop').innerHTML = ''
  })
  mobile.addEventListener('change', () => {
    if (!db) return
    drawer = dirty()
    paint()
  })
  return {
    screen,
    paint,
    dirty: () => !!document.getElementById('orgDesign') && dirty(),
    sync: () => {
      draft = null
      db = null
    },
  }
})()
export { Org }
