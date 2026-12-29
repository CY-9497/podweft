import { reviewerTemplate } from './ui/reviewer-template'
import { state, currentTeam, Page } from './ui/state'
import type { Team, TeamRole, Group } from './ui/contracts'
import type { Authority } from '../engine/authority'
import { $ as required, names, icons, esc, toast, dialog, B, modal, ask, seed } from './shared'
import { persist, handleError, upgradeTeam } from './app'
import { ui } from './setup'
import { Model } from './model'
import { render, h } from 'vue'
import { Organization, drawEdges, showOptions } from './ui/organization'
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
  let displayed: Team | null = null,
    view: number,
    chosen: string,
    draft: TeamRole | Group,
    sub = 0,
    drawer = false,
    collapsed = new Set<string>(),
    zoom = 1,
    customMode: number | null = null,
    query = '',
    drag: string | undefined,
    pan: [HTMLElement, number, number] | null = null
  const mobile = matchMedia('(max-width:930px)')
  const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>('#orgDesign ' + s)
  const control = <T extends Element = HTMLElement>(s: string) => required<T>('#orgDesign ' + s)
  const saveTeam = () => {
    persist().catch(handleError)
  }
  const group = (id: string) => currentTeam().groups.find((g) => g.id === id),
    role = (id: string) => currentTeam().roles.find((r) => r.id === id),
    child = (id: string) => currentTeam().groups.filter((g) => g.parent === id),
    members = (id: string) => currentTeam().roles.filter((r) => r.group === id)
  const contains = (id: string | undefined, ancestor: string): boolean =>
    !!id && (id === ancestor || contains(group(id)?.parent, ancestor))
  function choose(k: 'role' | 'group', id: string, open = true) {
    const selected = k === 'role' ? role(id) : group(id)
    if (!selected) return
    chosen = id
    draft = structuredClone(selected)
    sub = 0
    drawer = open
  }

  function dirty() {
    return (
      !!draft && JSON.stringify(draft) !== JSON.stringify('parent' in draft ? group(chosen) : role(chosen))
    )
  }
  icons.trash = 'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7'

  function screen() {
    if (displayed !== state.cfg) {
      displayed = currentTeam()
      query = ''
      collapsed.clear()
      zoom = 1
      customMode = null
      choose('role', role('r2') ? 'r2' : 'r0', false)
    } else if (!drawer && !dirty()) {
      choose('parent' in draft ? 'group' : 'role', chosen, false)
    }
    view = state.page === Page.Roles ? 1 : 0
    return undefined
  }
  icons.list = 'M8 5h13M8 12h13M8 19h13M3 5h.1M3 12h.1M3 19h.1'
  function props() {
    return {
      team: currentTeam(),
      bots: state.botList,
      skills: state.allSkills,
      profile: chosen === 'reviewer' || state.roleTemplates[language].some((p) => p.id === chosen),
      chosen,
      draft,
      onAuthorityChange(next: Authority) {
        if (!('bot' in draft)) return
        if (next.level === 0) delete draft.authority
        else draft.authority = next
        paint()
      },
      sub,
      roles: view === 1,
      mobile: mobile.matches,
      drawer,
      treeMode: customMode ?? (mobile.matches ? 1 : 0),
      zoom,
      collapsed,
      query,
    }
  }
  function paint() {
    const root = document.getElementById('orgDesign')
    if (!displayed || !root) return
    const pop = $('#pop')
    if (pop) render(null, pop)
    render(h(Organization, { state: props() }), root)
    drawEdges(root, zoom)
  }
  function picker(id: string, target: HTMLElement) {
    showOptions(props(), id, target, control('#pop'))
  }
  function save() {
    if (state.stale) return toast('团队配置已变化，请重新读取后再编辑')
    const d = draft,
      g = 'parent' in d,
      arr = g ? child(d.parent) : currentTeam().roles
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
    if (arr.some((x) => x.id !== chosen && x.name === d.name)) return toast('名称已存在，请换一个名称')

    if (!g && chosen !== 'r0' && !group(d.group)) return toast('请选择所属分组')
    if (g && !Model.canMove(currentTeam().groups, d.id, d.parent)) return toast('分组不能移入自身或下级')
    function upsert<T extends TeamRole | Group>(rows: T[], value: T) {
      const i = rows.findIndex((x) => x.id === chosen)
      if (i < 0) rows.push(structuredClone(value))
      else rows[i] = structuredClone(value)
    }
    if (g) upsert(currentTeam().groups, d)
    else upsert(currentTeam().roles, d)
    let k = g ? d.parent : d.group
    while (k) {
      collapsed.delete(k)
      k = group(k)?.parent || ''
    }
    saveTeam()
    drawer = false
    query = ''
    paint()
  }

  function remove() {
    let g = group(chosen)
    if (g && currentTeam().groups.length === 1) return toast('至少保留一个分组')
    if (!g) {
      const used = currentTeam().defs.filter((flow) =>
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
      ? g.parent || currentTeam().groups.find((x) => x.id !== chosen && !x.parent)?.id || child(chosen)[0]?.id
      : ''
    if (g && !group(to)) return toast('请选择所属分组')
    if (
      g &&
      child(chosen).some((n) => child(g.parent).some((other) => other.id !== g.id && other.name === n.name))
    )
      return toast('上一级已有同名分组，请先改名')
    const msg = g
      ? '删除「' + g.name + '」并将直属岗位移至「' + group(to)?.name + '」？子分组将提升一级。'
      : '从团队移除「' + role(chosen)?.name + '」？原生 Bot 和本机挂载会保留。'
    confirmAction('确认删除', msg, () => {
      if (g) {
        members(chosen).forEach((r) => (r.group = to))
        child(chosen).forEach((c) => (c.parent = g.parent))
        currentTeam().groups = currentTeam().groups.filter((x) => x !== g)
      } else {
        currentTeam().roles = currentTeam().roles.filter((r) => r.id !== chosen)
        currentTeam().roles.forEach((r) => (r.peers = r.peers?.filter((p) => p !== chosen)))
      }
      choose('role', 'r0', false)
      saveTeam()
      paint()
    })
  }
  function confirmAction(title: string, msg: string, fn: () => void) {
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
    required('#confirmOrg').onclick = () => {
      modal.close()
      fn()
    }
  }
  async function compareDuty(mode: string) {
    if (!('bot' in draft)) return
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
      if ('conflict' in result) return conflict()
      if (!('duty' in result)) return error()
      const local = target.duty.replaceAll('\r\n', '\n').trim()
      const same = result.duty === local
      const column = (name: string, text: string, other: string) => {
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
      const button = (label: string, action: string) =>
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
            if ('conflict' in out) return conflict()
            if ('busy' in out)
              return dialog(title, ui('有在途任务，请在任务结束后应用。', 'Wait for active work to finish.'))
            if (!('saved' in out) || !out.saved) return error()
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
  function act(a: string, b = '', c = '', target?: HTMLElement, discard = false) {
    if (a === 'newreviewer') {
      if (dirty()) return toast('请先保存或取消修改')
      const p = reviewerTemplate(language)
      const bots = state.botList.filter((b) => b.name === p.name && !b.paused)
      chosen = 'reviewer'
      draft = {
        ...p,
        group: role('r4')?.group || currentTeam().groups[0]?.id || '',
        bot: bots.length === 1 ? bots[0].id : '',
      }
      sub = 0
      drawer = true
      paint()
      return
    }
    if (a === 'profile') {
      const profile =
        chosen === 'reviewer'
          ? reviewerTemplate(language)
          : state.roleTemplates[language].find((p) => p.id === chosen)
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
          esc(peers.map((id) => tr(role(id)?.name || '')).join(', ')) +
          '</p><p>' +
          ui(
            '将替换编辑框中的职责、交付标准和协作岗位。保存后生效，不会写入 Bot 或更改能力挂载。',
            'Replace draft responsibilities, delivery criteria and collaborators. Save the role to keep changes. Bots and Skill links stay unchanged.',
          ) +
          '</p><button class="primary" id="applyProfile">' +
          ui('载入编辑框', 'Load into editor') +
          '</button>',
      )
      required('#applyProfile').onclick = () => {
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
          const advisors = currentTeam().roles.filter((r) => ['r8', 'r9'].includes(r.id))
          if (advisors.length) {
            base.groups.push({ id: 'g4', name: '项目顾问', parent: '', color: pal[3] })
            base.roles.push(...advisors.map((r) => ({ ...r, group: 'g4' })))
          }
          currentTeam().groups = currentTeam().starter
            ? base.groups.filter((g) =>
                currentTeam().roles.some((r) => base.roles.find((o) => o.id === r.id)?.group === g.id),
              )
            : base.groups
          const extra = { id: 'g-custom', name: '待分组', color: pal[5], parent: '' }
          for (const r of currentTeam().roles) {
            const orig = base.roles.find((o) => o.id === r.id)
            if (!orig && !group(extra.id)) currentTeam().groups.push(extra)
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
      if (!current) return
      const siblings = child(current.parent)
      const other = siblings[siblings.indexOf(current) + Number(b)]
      if (!other) return toast('已到同级分组边界')
      const x = currentTeam().groups.indexOf(current),
        y = currentTeam().groups.indexOf(other)
      currentTeam().groups[x] = other
      currentTeam().groups[y] = current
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
    if (a === 'foldall')
      collapsed = collapsed.size ? new Set() : new Set(currentTeam().groups.map((g) => g.id))
    if (a === 'plus' || a === 'minus')
      zoom = Math.max(0.35, Math.min(1.65, zoom + (a === 'plus' ? 0.1 : -0.1)))
    if (a === 'fit') {
      zoom = 1
      paint()
      zoom = Math.max(
        0.25,
        Math.min(
          1,
          (control('.scene').clientWidth - 4) / control('.drawing').scrollWidth,
          (control('.scene').clientHeight - 4) / control('.drawing').scrollHeight,
        ),
      )
    }
    if (a === 'sub') sub = +b

    if (a === 'switch' && 'on' in draft) draft.on = !draft.on
    if (a === 'color' && 'color' in draft) draft.color = pal[Number(b)]
    if (a === 'cancel') {
      if (group(chosen)) choose('group', chosen, false)
      else choose('role', role(chosen) ? chosen : 'r0', false)
    }
    if (a === 'save') return save()
    if (a === 'remove') return remove()
    if (a === 'newgroup' || a === 'newrole' || a === 'copy') {
      const old = draft
      chosen = (a === 'newgroup' ? 'g' : 'r') + (crypto.randomUUID?.() ?? Date.now().toString(36))
      draft =
        a === 'newgroup'
          ? { id: chosen, name: '', parent: b || '', color: pal[currentTeam().groups.length % pal.length] }
          : a === 'copy' && 'bot' in old
            ? {
                ...structuredClone(old),
                id: chosen,
                name: old.name + ' 副本',
                bot: '',
                roleKey: undefined,
                authority: undefined,
              }
            : {
                id: chosen,
                name: '',
                group: b || currentTeam().groups[0].id,
                bot: '',
                duty: '',
                skills: [],
                icon: 'bot',
                on: true,
              }
      sub = 0
      drawer = true
    }
    if (a === 'pick' && target) return picker(b, target)
    if (a === 'set') {
      if (b === 'parent' && 'parent' in draft) draft.parent = decodeURIComponent(c)
      if ((b === 'bot' || b === 'group') && 'bot' in draft) draft[b] = decodeURIComponent(c)
    }

    paint()
  }
  const closest = (e: Event, selector: string) =>
    e.target instanceof Element ? e.target.closest<HTMLElement>(selector) : null
  document.addEventListener('click', (e) => {
    const t = closest(e, '[data-act]')
    const pop = $('#pop')
    if (!pop) return
    if (!closest(e, '.picker')) render(null, pop)
    if (t?.dataset.act && t.closest('#orgDesign')) {
      const [a, b, c] = t.dataset.act.split(':')
      act(a, b, c, t)
    }
  })
  document.addEventListener('compositionend', (e) => {
    if (e.target instanceof HTMLInputElement && e.target.id === 'q')
      e.target.dispatchEvent(new Event('input', { bubbles: true }))
  })
  document.addEventListener('input', (e) => {
    const t = e.target
    if (!(t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement)) return
    if (e instanceof InputEvent && e.isComposing && t.id === 'q') return
    if (!t.closest('#orgDesign')) return
    const key = t.dataset.bind
    if (key === 'name') {
      if ('bot' in draft && !draft.roleKey && names.includes(draft.name)) draft.roleKey = draft.name
      draft.name = t.value
    }
    if ((key === 'duty' || key === 'delivery') && 'duty' in draft) draft[key] = t.value
    if (t.id === 'q') {
      let caret = t.selectionStart
      query = t.value
      paint()
      const input = control<HTMLInputElement>('#q')
      input.focus()
      input.setSelectionRange(caret, caret)
    }
  })
  document.addEventListener('change', (e) => {
    if (!(e.target instanceof HTMLInputElement) || !closest(e, '#orgDesign')) return
    if (e.target.dataset.bind === 'name' && 'bot' in draft && draft.authority?.level) {
      delete draft.authority
      toast(ui('岗位改名后，决策授权已重置为 L0', 'Renaming this role reset its authority to L0'))
    }
    const t = e.target,
      k: 'skills' | 'peers' = t.dataset.skill ? 'skills' : 'peers',
      v = t.dataset.skill || t.dataset.peer
    if (v && 'skills' in draft) {
      let a = (draft[k] ??= [])
      draft[k] = t.checked ? [...a, v] : a.filter((x) => x !== v)
    }
  })
  document.addEventListener('keydown', (e) => {
    if (!$('#pop') || modal.open) return
    if (e.key === 'Escape') {
      if ($('.picker')) render(null, control('#pop'))
      else if (drawer) act('cancel')
    }
    if (e.key === 'Enter' && e.target instanceof HTMLInputElement && e.target.id === 'filter')
      $('#options button')?.click()
  })
  document.addEventListener('dragstart', (e) => {
    drag = closest(e, '[data-id]')?.dataset.id
    if (drag) e.dataTransfer?.setData('text/plain', drag)
  })
  document.addEventListener('dragover', (e) => {
    const t = closest(e, '[data-to]')
    if (drag && t) {
      e.preventDefault()
      t.classList.add('drop')
    }
  })
  document.addEventListener('dragleave', (e) => closest(e, '[data-to]')?.classList.remove('drop'))
  document.addEventListener('dragend', () => {
    drag = undefined
    document.querySelectorAll('.drop').forEach((t) => t.classList.remove('drop'))
  })
  document.addEventListener('drop', (e) => {
    let to = closest(e, '[data-to]')?.dataset.to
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
      if (!e.ctrlKey || !closest(e, '#orgDesign .scene')) return
      e.preventDefault()
      act(e.deltaY < 0 ? 'plus' : 'minus')
    },
    { passive: false },
  )
  document.addEventListener('pointerdown', (e) => {
    let s = closest(e, '#orgDesign .scene')
    if (!s || closest(e, 'button,[draggable]')) return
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
    const root = document.getElementById('orgDesign')
    if (root) drawEdges(root, zoom)
    const pop = $('#pop')
    if (pop) render(null, pop)
  })
  mobile.addEventListener('change', () => {
    if (!displayed) return
    drawer = dirty()
    paint()
  })
  return {
    screen,
    paint,
    dirty: () => !!document.getElementById('orgDesign') && dirty(),
    sync: () => {
      displayed = null
    },
  }
})()
export { Org }
