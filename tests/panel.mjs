// End-to-end panel checks. The worker only sees a disposable home and fake Bot list.
import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { chromium } from 'playwright-core'
import { start, deactivate } from '../worker.mjs'
import {
  realpathSync,
  mkdtempSync,
  rmSync,
  mkdirSync,
  cpSync,
  unlinkSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { seedPanel } from './panel-data.mjs'
import assert from 'node:assert/strict'
const home = realpathSync.native(mkdtempSync(join(tmpdir(), 'podweft-panel-'))),
  base = join(home, '.orca-rd'),
  cache = join(home, 'Orca')
const paths = { home, base, cache, db: join(base, 'state.sqlite') }
const handlers = new Map(),
  storage = new Map(),
  errors = []
mkdirSync(cache)
let browser, page
let freshBots,
  proposals = 0
async function runPanel() {
  start(
    {
      storage,
      commands: { register() {} },
      panels: {
        handle: (k, fn) => handlers.set(k, fn),
        post: (key, value) =>
          page?.evaluate(([key, value]) => window.handlers[key]?.(value), [key, value]).catch(() => {}),
      },
      log() {},
    },
    paths,
    async (...args) => {
      if (args[0] === 'status')
        return { app: { running: true }, runtime: { appVersion: '1.4.324' }, target: { kind: 'local' } }
      if (freshBots && args[0] === 'orchestration') {
        assert.equal(args[3], 'bot:freshLead')
        proposals++
        return { messageId: 'msg_test' }
      }
      assert.deepEqual(args, ['bot', 'list'])
      if (freshBots) return { bots: freshBots }
      return {
        bots: [
          { id: 'lead', name: '研发总负责人' },
          { id: 'customLead', name: 'Mobile Lead' },
          { id: 'paused', name: 'Old Lead', paused: true },
          { id: 'cr', name: '代码审查工程师' },
          { id: 'demo', name: '前端工程师' },
        ],
      }
    },
  )
  let denseGraph = false,
    emptyMode = ''
  let runProbe
  let sampleChecks = false
  let manyFlows
  const request = async (key, value) => {
    const data = await handlers.get(key)(value)
    if (key === 'pw.workflow' && manyFlows) return manyFlows
    if (key === 'pw.setupPreview' && sampleChecks) {
      const compatibility = { ...data.readiness.compatibility }
      compatibility.state = { status: 'ready', userVersion: 0, issues: [] }
      compatibility.items = { status: 'ready', userVersion: 8, issues: [] }
      compatibility.sessions = { status: 'ready', userVersion: 2, issues: [] }
      return {
        ...data,
        readiness: {
          ...data.readiness,
          compatibility,
          parity: {
            skill: 'match',
            scripts: 'match',
            references: 'different',
            versions: { references: { custom: 4 } },
          },
        },
      }
    }
    if (key === 'pw.run' && runProbe) return runProbe(data)
    if (key === 'pw.setupPreview' && emptyMode) {
      if (emptyMode === 'unknown') throw Error('offline')
      return {
        ...data,
        readiness: {
          ...data.readiness,
          cli: true,
          nodeReady: true,
          parity: { skill: 'match', scripts: 'match' },
        },
      }
    }
    if (key !== 'pw.run' || !denseGraph) return data
    const flow = []
    for (let i = 0; i < 32; i++) {
      const send = flow.length
      flow.push({ kind: 'send', chat: 'chat-' + i, role: '前端工程师', ts: data.created })
      if (i !== 15) flow.push({ kind: 'reply', send, ts: data.updated })
    }
    return { ...data, flow }
  }
  browser = await chromium.launch({ headless: true })
  page = await browser.newPage({ viewport: { width: 420, height: 800 } })
  page.setDefaultTimeout(4500)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await page.exposeFunction('requestFromTestHost', request)
  await page.addInitScript(() => {
    window.handlers = {}
    window.orca = {
      on: (key, cb) => (window.handlers[key] = cb),
      plugin: {
        on: (key, cb) => (window.handlers[key] = cb),
        request: async (key, payload) => {
          // Playwright preserves undefined. Orca's HTML bridge accepts JSON data only.
          JSON.stringify(payload, (field, value) => {
            if (value === undefined) throw Error(key + ' has an undefined property: ' + field)
            return value
          })
          return window.requestFromTestHost(key, payload)
        },
      },
    }
  })
  const el = (s) => page.locator(s),
    click = (a) => page.click('[data-a="' + a + '"]')
  const go = (n) => click('go:' + n)
  await page.goto(new URL('../src/sidebar.html', import.meta.url).href)
  if (process.argv.includes('--flows')) {
    const names = ['短视频生产', '快速成片', '纯制作', '文案脚本', '选题调研', '发布运营', '数据复盘']
    for (const count of [7, 36]) {
      const defs = Array.from({ length: count }, (_, i) => ({
        name: names[i] ?? '长流程名称'.repeat(5) + i,
        tags: [names[i] ?? '业务协作场景'.repeat(4) + i],
        steps: [[{ owner: 'writer', label: '选题策划', kind: 0, work: '提交选题卡', fail: 1 }]],
      }))
      storage.set('configuration', {
        version: 1,
        settings: {
          teams: ['自媒体团队'],
          templates: [
            {
              schema: 2,
              general: true,
              defs,
              roles: ['r0', 'writer'].map((id) => ({
                id,
                roleKey: id === 'writer' ? 'custom' : '研发总负责人',
                name: id === 'writer' ? '选题策划' : '总编',
                skills: [],
                group: 'g',
                on: true,
                bot: '',
                icon: 'doc',
                duty: '',
              })),
              groups: [{ id: 'g', name: '内容', parent: '', color: '#347d72' }],
            },
          ],
        },
      })
      manyFlows = {
        active: defs[0],
        tagged: Object.fromEntries(defs.map((d) => [d.tags[0], { name: d.name }])),
        revision: '1',
      }
      await page.reload()
      await go(4)
      await el('[data-a="deactivateFlow"]').waitFor()
      for (const width of [1536, 820, 420, 320]) {
        await page.setViewportSize({ width, height: 850 })
        const sizes = await el('.workflowStatus').evaluate((node) => ({
          height: node.clientHeight,
          excess: node.scrollWidth - node.clientWidth,
          tabs: node.previousElementSibling.clientHeight,
          page: document.documentElement.scrollWidth - innerWidth,
        }))
        await el('.businessRules summary').click()
        assert.ok(
          await el('.businessRuleList').evaluate(
            (node) => node.clientHeight <= 210 && node.scrollWidth <= node.clientWidth + 1,
          ),
        )
        await el('.businessRules summary').click()
        assert.ok(
          sizes.height <= (width >= 820 ? 165 : 260) &&
            sizes.excess <= 1 &&
            sizes.tabs <= 118 &&
            sizes.page <= 1,
        )
      }
      await el('.businessRules summary').click()
      assert.equal(await el('.tagRule').count(), count)
      await el('.tagRule').last().click()
      assert.equal(await el('[data-a="activateFlow"]').isDisabled(), true)
      await el('.businessSelection')
        .filter({ hasText: defs.at(-1).name })
        .waitFor()
      await click('flow:' + (count - 1))
      await el('#flowTag button')
        .filter({ hasText: defs.at(-1).tags[0] })
        .click()
      assert.equal(await el('[data-a="activateFlow"]').isEnabled(), true)
      assert.ok(
        await el('.workflowStatus').evaluate(
          (node) =>
            node.scrollWidth <= node.clientWidth + 1 &&
            document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      )
      assert.ok(
        await el('.flowChoices .pick').evaluate((node) => {
          const bounds = node.parentElement.getBoundingClientRect(),
            rect = node.getBoundingClientRect()
          return rect.top >= bounds.top - 1 && rect.bottom <= bounds.bottom + 1
        }),
      )
      await click('newFlow')
      await el('#flowName').waitFor()
      await el('#modal .ghost[data-a="close"]').click()
    }
    assert.deepEqual(errors, [])
    return
  }
  const mark = el('header img[alt="Podweft"]')
  await mark.waitFor()
  await el('article > .box.pad[role="status"]').waitFor({ state: 'detached' })
  assert.equal(
    await el('article [role=alert]').count(),
    0,
    'The initial All teams request must work through the HTML bridge',
  )
  await mark.evaluate((img) => img.decode())
  for (const width of [320, 420]) {
    await page.setViewportSize({ width, height: 800 })
    const logo = await mark.boundingBox()
    const team = await el('header [data-a="teams"]').boundingBox()
    const refresh = await el('header [data-a="refresh"]').boundingBox()
    assert.ok(logo.width >= 22 && logo.width === logo.height && logo.x >= 0)
    assert.ok(logo.x + logo.width <= team.x && refresh.x + refresh.width <= width)
    assert.ok(Math.abs(logo.y + logo.height / 2 - refresh.y - refresh.height / 2) < 2)
  }
  const installation = el('#modal .startChecks')
  const checkInstallation = async () => {
    await installation.waitFor()
    const checks = await installation.innerText()
    assert.match(checks, /Orca CLI\s*1\.4\.324/)
    assert.match(checks, /state\.sqlite/)
    assert.match(checks, /bot-items\.sqlite/)
    assert.equal(await el('#firstConsent').count(), 0)
    await el('#modal [data-a="close"]').click()
  }
  const verifyChecks = async () => {
    for (const width of [620, 420, 320]) {
      await page.setViewportSize({ width, height: 940 })
      const layout = await installation.evaluate((box) => {
        const container = box.getBoundingClientRect()
        return [...box.querySelectorAll('.chip')].map((badge) => {
          const row = badge.parentElement.getBoundingClientRect()
          const tag = badge.getBoundingClientRect()
          return {
            right: Math.round(container.right - tag.right),
            delta: Math.abs((row.top + row.bottom - tag.top - tag.bottom) / 2),
            overflow: badge.scrollWidth - badge.clientWidth,
          }
        })
      })
      assert.equal(layout.length, 9)
      assert.equal(
        new Set(layout.map((r) => r.right)).size,
        1,
        'All installation statuses must align at the right edge',
      )
      assert.ok(
        layout.every((r) => r.delta < 2 && r.right >= 0 && r.overflow < 2),
        'Keep statuses centered and visible at ' + width,
      )
      assert.ok(await installation.evaluate((box) => box.scrollWidth <= box.clientWidth + 1))
    }
    await page.setViewportSize({ width: 420, height: 800 })
  }
  if (process.argv.includes('--install')) {
    freshBots = []
    await go(5)
    await click('capTab:2')
    await el('#skillText').waitFor()
    await click('compare')
    await el('#modal [data-a="installScheduler"]').click()
    await el('#modal [data-a="close"]').last().click()
    await click('schedulerPreview')
    await el('#modal [data-a="installScheduler"]').click()
    await click('confirmSchedulerInstall')
    await el('.skillVersions').filter({ hasText: '已是最新' }).waitFor()
    const dir = join(home, '.agents', 'skills', 'rd-orchestrator')
    for (const name of ['SKILL.md', 'scripts/engine.cjs', 'references/actions.md'])
      assert.deepEqual(readFileSync(join(dir, name)), readFileSync(join('skills', 'rd-orchestrator', name)))
    assert.equal(proposals, 0)
    assert.deepEqual(errors, [])
    console.log('PASS · scheduler installation before creating any Bot')
    return
  }
  if (process.argv.includes('--fresh')) {
    freshBots = []
    await click('setup')
    await el('.firstBot').waitFor()
    assert.equal(await el('[data-a="starterSave"]').count(), 0)
    assert.equal(await el('.setupRows').count(), 0)
    assert.match(await installation.innerText(), /待创建/)
    const addBot = (id, name) => {
      const dir = join(home, '.orca', 'bots', id)
      mkdirSync(dir, { recursive: true })
      writeFileSync(join(dir, 'bot.json'), JSON.stringify({ id, name }))
      freshBots.push({ id, name })
    }
    addBot('freshLead', '研发总负责人')
    await el('.firstBot button').click()
    await el('#setup-r0').waitFor()
    assert.equal(await el('#setup-r0').inputValue(), 'freshLead')
    await click('starterSave')
    await el('.setupLead .chip').filter({ hasText: '已绑定' }).waitFor()
    assert.equal(proposals, 0)
    await click('starterOffer')
    await el('#retryOffers').waitFor({ state: 'attached' })
    assert.equal(proposals, 1)
    addBot('freshDev', '前端工程师')
    await el('.onboarding .bar [data-a="setup"]').first().click()
    await el('#setup-r2 option[value=freshDev]').waitFor({ state: 'attached' })
    await page.selectOption('#setup-r2', 'freshDev')
    await click('starterSave')
    await el('.setupSpecialists .chip').filter({ hasText: '已绑定' }).waitFor()
    await el('.startStep [data-a="starterSkills"]').first().click()
    await el('.startChecks').filter({ hasText: '已是最新' }).waitFor()
    assert.equal(await el('.startChecks').getByText('已是最新').count(), 3)
    assert.equal(proposals, 1)
    await page.reload()
    await el('[data-a="teams"]:visible').click()
    await el('#modal [data-a="setup"]').click()
    await el('#setup-r0').waitFor()
    assert.equal(await el('#setup-r0').inputValue(), 'freshLead')
    assert.equal(await el('#setup-r2').inputValue(), 'freshDev')
    assert.equal(await el('.startChecks').getByText('已是最新').count(), 3)
    await el('#modal [data-a="close"]').click()
    console.log('PASS · fresh installation · first Bot · offer · bind · install')
    return
  }
  sampleChecks = true
  await click('setup')
  await el('#setup-r0').waitFor()
  await verifyChecks()
  sampleChecks = false
  assert.equal(await el('.setupLead #setup-r0').count(), 1)
  assert.equal(await el('.setupSpecialists .startRole').count(), 7)
  assert.doesNotMatch(await el('.setupRows').innerText(), /可复用/)
  assert.match(await el('.setupLead .chip').innerText(), /待保存/)
  assert.equal(await el('#setupName-r0').inputValue(), '研发总负责人')
  for (const width of [320, 420, 620]) {
    await page.setViewportSize({ width, height: 800 })
    assert.ok(
      await el('.setupRows input').evaluateAll((nodes) =>
        nodes.every((n) => n.scrollWidth <= n.clientWidth + 1),
      ),
    )
    assert.ok(await el('.setupRows').evaluate((r) => r.scrollWidth <= r.clientWidth + 1))
  }
  await page.setViewportSize({ width: 420, height: 800 })
  assert.equal(await el('#setup-r0 option[value=customLead]').count(), 1)
  const selectBot = async (row, id) => {
    assert.deepEqual(await page.selectOption('#setup-' + row, id), [id])
    const selected = await el('.setupRows select').evaluateAll((nodes) =>
      nodes.map((s) => s.value).filter(Boolean),
    )
    assert.equal(new Set(selected).size, selected.length)
  }
  const disabledBot = async (row, id, disabled = true) =>
    assert.equal(
      await el('#setup-' + row + ' option[value="' + id + '"]').evaluate((o) => o.disabled),
      disabled,
    )
  for (let turn = 0; turn < 4; turn++) {
    await selectBot('r0', 'customLead')
    await disabledBot('r2', 'customLead')
    await disabledBot('r2', 'lead', false)
    await selectBot('r2', 'lead')
    await disabledBot('r0', 'lead')
    await selectBot('r0', '')
    await disabledBot('r2', 'customLead', false)
    await selectBot('r2', 'customLead')
    await disabledBot('r0', 'customLead')
    await selectBot('r0', 'lead')
    await disabledBot('r2', 'lead')
    await selectBot('r2', 'demo')
    await disabledBot('r0', 'demo')
    await disabledBot('r0', 'customLead', false)
  }
  await selectBot('r0', 'customLead')
  await disabledBot('r1', 'customLead')
  await disabledBot('r1', 'lead', false)
  assert.equal(await el('#setup-r0 option[value=paused]').count(), 0)
  await checkInstallation()
  await click('initialize')
  await page.getByText('环境未就绪', { exact: true }).waitFor()
  // Break only the disposable fixture, then verify recovery via a real refresh.
  const oldLedger = new DatabaseSync(paths.db)
  try {
    oldLedger.exec('PRAGMA user_version=803; ALTER TABLE tickets RENAME TO old_tickets')
    await click('refresh')
    const alert = el('article [role=alert]')
    await alert.waitFor()
    assert.match(await alert.innerText(), /user_version 803 · tickets/)
    assert.equal(await page.getByText('环境未就绪', { exact: true }).count(), 0)
    assert.equal(await el('[data-a="initialize"]').count(), 0)
    await alert.locator('[data-a="setup"]').click()
    await checkInstallation()
    oldLedger.exec('ALTER TABLE old_tickets RENAME TO tickets; PRAGMA user_version=0')
    await click('refresh')
    await page.getByText('环境未就绪', { exact: true }).waitFor()
    assert.equal(await alert.count(), 0)
  } finally {
    oldLedger.close()
  }
  for (const mode of ['unknown', 'roles']) {
    emptyMode = mode
    await click('refresh')
    await el('[data-empty="' + mode + '"]').waitFor()
  }
  emptyMode = ''
  await el('[data-empty="roles"] [data-a="go:3"]').click()
  await el('aside [aria-current="page"][data-a="go:3"]').waitFor({ state: 'attached' })
  await go(8)
  await el('[data-empty="env"]').waitFor()
  // With no tickets, Runs and Efficiency show their default headings too.
  const subtitle = el('.intro p')
  assert.equal(await subtitle.textContent(), '跨项目查看任务状态与执行时间')
  await click('language')
  await page.waitForFunction(() => document.documentElement.lang === 'en')
  sampleChecks = true
  await el('[data-a="teams"]:visible').click()
  await el('#modal [data-a="setup"]').click()
  await installation.waitFor()
  await verifyChecks()
  await el('#modal [data-a="close"]').click()
  sampleChecks = false
  for (const id of [1, 7, 2, 3, 4, 5, 6, 8]) {
    await go(id)
    await el('aside [aria-current="page"][data-a="go:' + id + '"]').waitFor({ state: 'attached' })
    await el('article > .box.pad[role="status"]').waitFor({ state: 'detached' })
    const text = await subtitle.textContent()
    assert.match(text, /[a-z]/i)
    assert.doesNotMatch(text, /\p{Script=Han}/u)
    if (id === 1) assert.equal(text, 'No request selected')
    if (id === 7) assert.equal(text, 'Usage linked to recorded assignments')
  }
  await click('language')
  await page.waitForFunction(() => document.documentElement.lang === 'zh-CN')
  assert.equal(await subtitle.textContent(), '跨项目查看任务状态与执行时间')
  seedPanel(paths)
  const count = el('[data-a="status:-1"] strong')
  await count.waitFor()
  assert.equal(await count.innerText(), '30')
  for (const width of [360, 420, 820, 1120]) {
    await page.setViewportSize({ width, height: 720 })
    assert.ok(
      await el('.tally button').evaluateAll((items) =>
        items.every((b) => b.scrollWidth <= b.clientWidth + 1),
      ),
    )
  }
  await click('status:1')
  await click('status:-1')
  await el('.calendar').waitFor()
  await click('mode:1')
  assert.equal(await count.innerText(), '45')
  await click('turn:1:requests')
  assert.equal(await el('.reqline.head').count(), 1)
  await page.fill('#findTask', '测试任务 1')
  await click('authority:1')
  await el('#modal [data-authority-level="2"]').click()
  await el('#modal [data-authority-scope="repair"]').uncheck()
  await el('#saveTicketAuthority').click()
  await el('#modal').waitFor({ state: 'hidden' })
  const ticket = await request('pw.run', { item: 1 })
  assert.equal(ticket.authority.level, 2)
  assert.equal(ticket.authority.scopes.includes('repair'), false)
  assert.equal(ticket.decisionLog.length, 1)
  await click('open:1')
  await el('.member').waitFor()
  assert.match(await el('.handoffStatus').innerText(), /已处理回执/)
  assert.match(await el('.member .turn').innerText(), /12/)
  assert.equal(await el('svg.paths .route').count(), 2)
  denseGraph = true
  await click('refresh')
  await el('.member').nth(31).waitFor({ state: 'attached' })
  const checkArrows = async () => {
    const result = await el('svg.paths .route').evaluateAll((paths) => {
      let deviation = 0,
        tilted = 0
      const starts = []
      for (const path of paths) {
        const inbound = path.hasAttribute('marker-start')
        if (!path.getAttribute('d').includes('C')) continue
        if (path.getAttribute('d').includes('H')) throw Error('unexpected horizontal segment')
        const marker = path.ownerSVGElement.querySelector(
          path.getAttribute(inbound ? 'marker-start' : 'marker-end').slice(4, -1),
        )
        const angle = (Number(marker.getAttribute('orient')) * Math.PI) / 180
        const at = inbound ? 0 : path.getTotalLength()
        const tip = path.getPointAtLength(at)
        if (inbound) starts.push(tip.y)
        const tail = path.getPointAtLength(at + (inbound ? 1 : -1) * marker.markerWidth.baseVal.value * 0.68)
        const dx = tip.x - tail.x,
          dy = tip.y - tail.y
        if (dx * Math.cos(angle) + dy * Math.sin(angle) <= 0) throw Error('reversed arrow')
        deviation = Math.max(deviation, Math.abs(dx * Math.sin(angle) - dy * Math.cos(angle)))
        if (Math.abs(Math.sin(angle)) > 0.1) tilted++
      }
      const marker = paths[0].ownerSVGElement.querySelector(
        paths[0].getAttribute('marker-start').slice(4, -1),
      )
      return { deviation, tilted, starts, height: marker.markerHeight.baseVal.value }
    })
    assert.equal(result.starts.length, 31)
    assert.ok(result.tilted > 20)
    assert.ok(result.deviation < 0.5, 'arrow shaft deviates by ' + result.deviation + 'px')
    assert.ok(result.starts.every((y, i) => !i || y - result.starts[i - 1] > result.height))
  }
  await checkArrows()
  await click('minus')
  await checkArrows()
  await click('plus')
  await click('plus')
  await checkArrows()
  await click('minus')
  denseGraph = false
  await click('refresh')
  await page.waitForFunction(() => document.querySelectorAll('.member').length === 1)
  const rail = el('#range')
  await rail.press('Home')
  assert.equal(await rail.inputValue(), '0')
  assert.equal(await el('.filament').evaluate((el) => el.style.getPropertyValue('--pos')), '0%')
  await rail.press('End')
  assert.equal(await el('.filament').evaluate((el) => el.style.getPropertyValue('--pos')), '100%')
  await click('restart')
  assert.match(await el('.member .turn').innerText(), /^1 /)
  await click('end')
  await click('view:1')
  assert.equal(await el('button.wf').count(), 12)
  assert.equal(await el('.wfGroup').count(), 2)
  for (const width of [360, 420, 820, 1120]) {
    await page.setViewportSize({ width, height: 720 })
    const bars = await el('.wfTrack i').evaluateAll((nodes) =>
      nodes.map((node) => {
        const r = node.getBoundingClientRect(),
          track = node.parentElement.getBoundingClientRect()
        return { width: r.width, inside: r.left >= track.left - 1 && r.right <= track.right + 1 }
      }),
    )
    assert.ok(
      bars.every((b) => b.inside && b.width >= 17),
      JSON.stringify(bars),
    )
    assert.ok(bars[5].width > bars[0].width, 'different execution times need different lengths')
    assert.ok(await el('.runIntervals').evaluate((e) => e.scrollWidth <= e.clientWidth + 1))
  }
  await click('axis:1')
  assert.equal(await el('.wfGroup').count(), 1)
  await click('axis:0')
  await el('.wf').nth(1).click()
  await el('#drawer[open]').waitFor()
  await page.mouse.click(1, 2)
  await el('#drawer').waitFor({ state: 'hidden' })
  await click('view:2')
  assert.equal(await el('.receiptrow').count(), 12)
  assert.equal(await el('.play,.events').count(), 0)
  await el('.receiptrow').first().click()
  await el('#drawer[open]').waitFor()
  await page.mouse.click(1, 2)
  await el('#drawer').waitFor({ state: 'hidden' })
  await click('view:3')
  assert.equal(await el('.play,.events,.handoffStatus').count(), 0)
  await el('.decisionRow summary').first().click()
  assert.match(await el('.decisionLog').innerText(), /本次需求单独设置/)
  await click('authority:1')
  await el('#restoreTicketAuthority').click()
  await el('#modal').waitFor({ state: 'hidden' })
  await page.getByText('L0 · 人工决策', { exact: true }).first().waitFor()
  await click('view:0')
  const db = new DatabaseSync(paths.db)
  try {
    const task = JSON.parse(db.prepare('SELECT data FROM tickets WHERE id=1').get().data)
    // An attach may arrive while an earlier read still has an unbound row.
    // Hold that read until the bridge has sent its last change notification.
    const changed = () =>
      page.evaluate(() => {
        window.handlers['pw.changed']()
      })
    const received = Promise.withResolvers()
    const finish = Promise.withResolvers()
    const reread = Promise.withResolvers()
    let reads = 0
    runProbe = async (data) => {
      if (++reads === 1) {
        received.resolve()
        await finish.promise
        return { ...data, recovery: [{ key: 'old', code: 'unbound', role: '后端工程师' }] }
      }
      reread.resolve()
      return data
    }
    await changed()
    await Promise.race([
      received.promise,
      new Promise((_, reject) => setTimeout(() => reject(Error('run read not started')), 4000)),
    ])
    await changed()
    await changed()
    finish.resolve()
    await Promise.race([
      reread.promise,
      new Promise((_, reject) => setTimeout(() => reject(Error('missing trailing update')), 4000)),
    ])
    await page.waitForFunction(
      () =>
        !document.querySelector('[data-recovery="unbound"]') &&
        !!document.querySelector('[data-health="reviewed"]'),
    )
    assert.equal(reads, 2)
    runProbe = undefined
    const hold = db.prepare('UPDATE tickets SET data=? WHERE id=1')
    const reservation = {
      role: '后端工程师',
      target: 'new',
      since: new Date(Date.now() - 27000).toISOString(),
      ref: '',
    }
    hold.run(JSON.stringify({ ...task, jobs: { dev: reservation } }))
    await el('[data-health="dispatching"]').waitFor()
    assert.equal(await el('.recoveryCenter').count(), 0)
    await el('[data-recovery="unbound"]').waitFor({ timeout: 6500 })
    await click('owner')
    await el('#drawer[open]').waitFor()
    hold.run(
      JSON.stringify({ ...task, jobs: { dev: { ...reservation, ref: 'msg_success', chat: randomUUID() } } }),
    )
    await changed()
    await click('dismiss')
    await el('[data-recovery="unbound"]').waitFor({ state: 'detached' })
    assert.equal(await el('[data-health="dispatching"]').count(), 0)
    await click('restart')
    const position = await el('#range').inputValue()
    hold.run(
      JSON.stringify({
        ...task,
        jobs: { dev: { ...reservation, since: new Date().toISOString(), sendFailed: true } },
      }),
    )
    await el('[data-recovery="sendFailed"]').waitFor()
    assert.equal(await el('#range').inputValue(), position)
    await click('end')
    const qaChat = randomUUID()
    const notice = {
      marker: ' [pw-example]',
      kind: 'results',
      state: 'pending',
      ref: 'msg_qa',
      question: 'msg_qa',
      from: qaChat,
      to: task.coordinatorChat,
      run: 'r1',
      candidate: 'v1',
      version: task.version,
    }
    Object.assign(task, {
      teamScope: { team: '测试组', revision: 1, bots: {} },
      codeReview: {
        status: 'blocked',
        head: 'e'.repeat(40),
        findings: [
          {
            file: 'core.ts',
            line: 9,
            problem: '遗漏空态',
            level: 'P1',
            suggestion: '补齐分支',
            evidence: '进入空数据页面',
          },
        ],
      },
      stage: 'test',
      run: 'r1',
      candidate: 'v1',
      chats: { 测试工程师: qaChat },
      jobs: {
        qa: {
          role: '测试工程师',
          ref: 'msg_qa',
          chat: qaChat,
          notice,
          receipt: { results: { A: { status: 'PASS' } } },
        },
      },
    })
    const save = db.prepare('UPDATE tickets SET data=? WHERE id=1')
    save.run(JSON.stringify(task))
    await click('refresh')
    await page.getByText(/仅从原会话续发/).waitFor()
    assert.doesNotMatch(await el('.handoffStatus').innerText(), /msg_qa/)
    notice.state = 'unknown'
    save.run(JSON.stringify(task))
    await click('refresh')
    await el('[data-health="unknown"]').waitFor()
    await el('.auditSummary details summary').click()
    assert.match(await el('.auditSummary').innerText(), /补齐分支/)
    assert.equal(await el('[data-recovery-action="verify"]').count(), 1)
    assert.equal(await el('[data-recovery-action="sender"]').count(), 0)
    assert.doesNotMatch(await el('.handoffStatus').innerText(), /仅从原会话续发/)
  } finally {
    db.close()
  }
  await click('pickTicketMenu')
  await click('turn:1:pick')
  assert.equal(await el('#pickRows .taskLink').count(), 8)
  await page.fill('#pickSearch', '测试任务 18')
  assert.equal(await el('#pickRows .taskLink').count(), 1)
  await click('pickStatus:1')
  assert.equal(await el('#pickRows .taskLink').count(), 0)
  await click('close')
  await go(2)
  await el('#orgDesign .scene').waitFor()
  assert.match(await el('#orgDesign').innerText(), /8 个岗位/)
  const org = (action) => page.click('#orgDesign [data-act="' + action + '"]:visible')
  const field = (name) => el('#orgDesign [data-bind="' + name + '"]')
  const groupName = '演练 <项目> & 研发'
  const group = el('#orgDesign .group').filter({ hasText: groupName })
  await org('newgroup:')
  await field('name').fill(groupName)
  await org('save')
  await group.waitFor()
  assert.equal(await el('#orgDesign .wire path').count(), await el('#orgDesign .branches > .cluster').count())
  assert.equal(await group.locator('b').innerText(), groupName)
  const groupId = await group.getAttribute('data-id')
  await org('newgroup:' + groupId)
  await field('name').fill('交付小组')
  await org('save')
  const subgroup = el('.cluster .cluster .group').filter({ hasText: '交付小组' })
  await subgroup.waitFor()
  const subgroupId = await subgroup.getAttribute('data-id')
  await org('fit')
  await el('.person[data-id="r2"]').dragTo(subgroup)
  const moved = el('[data-to="' + subgroupId + '"] + .children [data-id="r2"]')
  await moved.waitFor()
  await org('fold:' + groupId)
  assert.equal(await moved.count(), 0)
  await org('fold:' + groupId)
  await moved.waitFor()
  await org('mode:1')
  await page.fill('#q', '交付小组')
  assert.match(await el('#orgDesign .list').innerText(), /交付小组/)
  await page.fill('#q', '')
  await go(3)
  await el('[data-act="profile"]').waitFor()
  await org('role:r2')
  await org('pick:bot')
  assert.ok(await el('[data-act="set:bot:lead"]').isDisabled())
  await page.keyboard.press('Escape')
  await org('role:r0')
  await org('pick:bot')
  assert.ok(await el('[data-act="set:bot:demo"]').isDisabled())
  await page.keyboard.press('Escape')
  const pickBot = async (role, bot, save = true) => {
    await org('role:' + role)
    await org('pick:bot')
    await org('set:bot:' + bot)
    await org(save ? 'save' : 'cancel')
    if (!save) await el('#confirmOrg').click()
    const { settings } = await request('pw.settings')
    const roles = settings.templates[0].roles
    if (save) assert.equal(roles.find((r) => r.id === role).bot, bot)
    else assert.notEqual(roles.find((r) => r.id === role).bot, bot)
    const lead = roles.find((r) => r.id === 'r0').bot
    assert.ok(lead && roles.every((r) => r.id === 'r0' || r.bot !== lead))
  }
  const checkLink = async (role, bot) => {
    await org('role:' + role)
    await org('pick:bot')
    assert.ok(await el('[data-act="set:bot:' + bot + '"]').isDisabled())
    await page.keyboard.press('Escape')
  }
  await pickBot('r0', 'customLead', false)
  await checkLink('r2', 'lead')
  for (let turn = 0; turn < 2; turn++) {
    await pickBot('r0', 'customLead')
    await checkLink('r2', 'customLead')
    await pickBot('r2', 'lead')
    await checkLink('r0', 'lead')
    await pickBot('r0', 'demo')
    await checkLink('r2', 'demo')
    await pickBot('r2', 'customLead')
    await pickBot('r0', 'lead')
    await pickBot('r2', 'demo')
    await checkLink('r0', 'demo')
  }
  await page.reload()
  await count.waitFor()
  await go(3)
  await checkLink('r2', 'lead')
  await checkLink('r0', 'demo')
  await org('role:r3')
  await org('pick:bot')
  assert.ok(await el('[data-act="set:bot:demo"]').isDisabled())
  await page.keyboard.press('Escape')
  await el('#allowShared').check()
  await org('pick:bot')
  assert.ok(await el('[data-act="set:bot:demo"]').isEnabled())
  assert.ok(await el('[data-act="set:bot:lead"]').isDisabled())
  await page.keyboard.press('Escape')
  await page.selectOption('#roleKey', '测试工程师')
  assert.equal(await el('#allowShared').count(), 0)
  await org('pick:bot')
  assert.ok(await el('[data-act="set:bot:demo"]').isDisabled())
  await page.keyboard.press('Escape')
  await org('cancel')
  await el('#confirmOrg').click()
  // A Bot named after the optional reviewer might already be the lead.
  await pickBot('r0', 'cr')
  await org('newreviewer')
  assert.match(await el('[data-act="pick:bot"]').innerText(), /暂不绑定/)
  await org('cancel')
  await el('#confirmOrg').click()
  await pickBot('r0', 'lead')
  await org('role:r2')
  await org('newreviewer')
  assert.equal(await field('name').inputValue(), '代码审查工程师')
  await org('save')
  await org('role:reviewer')
  await click('publishScope')
  await el('#confirmScope').click()
  await el('#modal').waitFor({ state: 'hidden' })
  const bindings = await request('pw.teamSettings', { name: '研发团队' })
  assert.equal(bindings.scope.bots['代码审查工程师'].name, '代码审查工程师')
  assert.equal(bindings.defaultTeam, '研发团队')
  assert.equal(await el('#roleKey').inputValue(), '代码审查工程师')
  await org('role:r2')
  await org('pick:group')
  await page.fill('#filter', '交付小组')
  assert.equal(await el('#options button.selected').count(), 1)
  await page.keyboard.press('Escape')
  const duty = '核对交付内容 <文本> & 验证'
  await field('duty').fill(duty)
  await org('sub:2')
  await field('delivery').fill('保留验收条件')
  await org('save')
  await page.waitForFunction(() => !document.querySelector('#orgDesign .picker'))
  await page.reload()
  await count.waitFor()
  await go(3)
  await org('role:r2')
  assert.equal(await field('duty').inputValue(), duty)
  assert.match(await el('[data-act="pick:group"]').innerText(), /交付小组/)
  await org('sub:2')
  assert.equal(await field('delivery').inputValue(), '保留验收条件')
  await org('role:r0')
  await org('sub:3')
  await el('#orgDesign [data-authority-level="1"]').click()
  await org('save')
  await org('sub:3')
  await click('publishAuthority')
  await el('#publishTeamAuthority').click()
  await el('#modal').waitFor({ state: 'hidden' })
  assert.equal((await request('pw.teamAuthority', {})).roles['研发总负责人'].level, 1)
  assert.equal((await request('pw.run', { item: 1 })).authority.level, 0)
  await page.reload()
  await count.waitFor()
  await go(3)
  await org('role:r0')
  await org('sub:3')
  assert.equal(await el('#orgDesign [data-authority-level="1"]').getAttribute('aria-pressed'), 'true')
  await click('publishAuthority')
  await el('#disableTeamAuthority').click()
  await el('#modal').waitFor({ state: 'hidden' })
  assert.deepEqual((await request('pw.teamAuthority', {})).roles, {})
  await page.setViewportSize({ width: 360, height: 720 })
  await org('role:r2')
  await el('.inspector.open').waitFor()
  await page.keyboard.press('Escape')
  await el('.inspector.open').waitFor({ state: 'hidden' })
  await page.setViewportSize({ width: 1120, height: 720 })
  await go(4)
  await el('.workflowStatus').waitFor()
  await click('choose:5:0')
  assert.equal(await el('#nodeJoint').isChecked(), true)
  await click('flow:4')
  await click('choose:1:0')
  assert.equal(await el('#nodeOwner').inputValue(), 'r3')
  assert.equal(await el('#nodeJoint').isChecked(), true)
  await click('flow:0')
  await click('activateFlow')
  await click('confirmActivateFlow')
  await el('[data-a="deactivateFlow"]').waitFor()
  const active = await request('pw.workflow')
  assert.ok(active.active?.revision)
  await click('deactivateFlow')
  await click('confirmDeactivateFlow')
  await el('[data-a="deactivateFlow"]').waitFor({ state: 'hidden' })
  assert.equal((await request('pw.workflow')).active, null)
  await click('newFlow')
  await page.fill('#flowName', '    ')
  await el('#newFlow button[type=submit]').click()
  await page.getByText('请输入未使用的流程名称', { exact: true }).waitFor()
  await page.fill('#flowName', '自定义冒烟流程')
  await el('#newFlow button[type=submit]').click()
  await page.fill('#nodeName', '页面联调')
  await page.selectOption('#nodeOwner', 'r2')
  await click('peerStep')
  await page.fill('#nodeName', '接口联调')
  await page.selectOption('#nodeOwner', 'r3')
  await click('addStep')
  await page.selectOption('#nodeKind', '1')
  await page.fill('#nodeName', '人工确认范围')
  await click('addStep')
  await page.selectOption('#nodeKind', '2')
  await page.selectOption('#nodeOwner', 'r4')
  await page.fill('#nodeName', '独立验收')
  await click('saveFlow')
  await page.getByText('自定义冒烟流程', { exact: true }).first().waitFor()
  assert.equal((await request('pw.workflow')).active, null)
  await page.selectOption('#flowMode', 'strict')
  await page.selectOption('#flowScope', 'large')
  await click('activateFlow')
  await click('confirmActivateFlow')
  await el('[data-a="deactivateFlow"]').waitFor()
  const rules = await request('pw.workflow')
  assert.equal(rules.active, null)
  assert.equal(rules.routes.large.mode, 'strict')
  await page.reload()
  await count.waitFor()
  await go(4)
  await el('[data-a="activateFlow"]').waitFor()
  assert.match(await el('.workflowStatus').innerText(), /自定义冒烟流程/)
  await page.selectOption('#flowScope', 'large')
  await click('deactivateFlow')
  await click('confirmDeactivateFlow')
  await el('[data-a="deactivateFlow"]').waitFor({ state: 'hidden' })
  assert.equal((await request('pw.workflow')).routes?.large, undefined)
  await page.selectOption('#flowScope', 'small')
  await page.selectOption('#flowMode', 'smart')
  await click('activateFlow')
  await click('confirmActivateFlow')
  await el('[data-a="deactivateFlow"]').waitFor()
  assert.equal((await request('pw.workflow')).routes.small, null)
  await click('deactivateFlow')
  await click('confirmDeactivateFlow')
  await el('[data-a="deactivateFlow"]').waitFor({ state: 'hidden' })
  await page.selectOption('#flowMode', 'guided')
  await page.selectOption('#flowScope', 'default')
  await click('flow:5')
  await click('activateFlow')
  await click('confirmActivateFlow')
  await el('[data-a="deactivateFlow"]').waitFor()
  const customFlow = (await request('pw.workflow')).active
  assert.equal(customFlow.name, '自定义冒烟流程')
  await page.reload()
  await count.waitFor()
  await go(4)
  await el('[data-a="deactivateFlow"]').waitFor()
  assert.ok((await el('.workflowStatus').innerText()).includes(customFlow.revision))
  await click('deactivateFlow')
  await click('confirmDeactivateFlow')
  await el('[data-a="deactivateFlow"]').waitFor({ state: 'hidden' })
  const scheduler = join(home, '.agents', 'skills', 'rd-orchestrator')
  cpSync('skills/rd-orchestrator', scheduler, { recursive: true })
  const engineFile = join(scheduler, 'scripts', 'engine.cjs')
  const bundledEngine = readFileSync(engineFile)
  const oldEngine = Buffer.from('previously installed scheduler')
  const previousReceipt = storage.get('rd-orchestrator.installed')
  storage.set('rd-orchestrator.installed', {
    ...previousReceipt,
    'scripts/engine.cjs': createHash('sha256').update(oldEngine).digest('hex'),
  })
  writeFileSync(engineFile, oldEngine)
  const missing = join(scheduler, 'references', 'actions.md')
  unlinkSync(missing)
  await go(5)
  await el('#capQuery').fill('rd-orchestrator')
  assert.equal(await el('.capGrid tbody tr:visible').count(), 1)
  await el('#capQuery').fill('')
  assert.equal(await el('.capGrid tbody tr:visible').count(), 16)
  await el('.skillVersions').waitFor()
  assert.match(await el('.skillVersions').innerText(), /参考文档 · 未安装/)
  await click('schedulerPreview')
  await el('#modal .startWarn').waitFor()
  assert.match(await el('#modal').innerText(), /任务仍在执行或交接/)
  await el('#modal').getByText('查看原会话核验指引', { exact: true }).click()
  const guide = await el('#modal textarea[aria-label="原会话核验指引"]').inputValue()
  assert.match(guide, /act review/)
  assert.equal(
    JSON.parse(guide.split('\n').at(-1)),
    join(process.cwd(), 'skills', 'rd-orchestrator', 'scripts', 'rd.cjs'),
  )
  assert.deepEqual(readFileSync(engineFile), oldEngine)
  const applySync = el('#modal [data-a^="schedulerApply:"]')
  assert.equal(await applySync.innerText(), '空闲后同步')
  await applySync.click()
  const cancelSync = el('.skillVersions [data-a^="schedulerCancel:"]')
  await cancelSync.waitFor()
  assert.match(await el('.skillVersions').innerText(), /等待更新/)
  await cancelSync.click()
  await cancelSync.waitFor({ state: 'detached' })
  await click('schedulerPreview')
  await applySync.click()
  await cancelSync.waitFor()
  const syncDb = new DatabaseSync(paths.db)
  try {
    const ticket = JSON.parse(syncDb.prepare('SELECT data FROM tickets WHERE id=1').get().data)
    ticket.jobs = {}
    ticket.stage = 'done'
    syncDb.prepare('UPDATE tickets SET data=? WHERE id=1').run(JSON.stringify(ticket))
  } finally {
    syncDb.close()
  }
  await cancelSync.waitFor({ state: 'detached' })
  assert.equal(await el('.skillVersions [data-a="schedulerPreview"]').count(), 0)
  assert.equal(await el('.skillVersions .chip.ok').count(), 3)
  assert.deepEqual(readFileSync(engineFile), bundledEngine)
  assert.equal(
    readFileSync(missing, 'utf8'),
    readFileSync('skills/rd-orchestrator/references/actions.md', 'utf8'),
  )
  const original = readFileSync(missing, 'utf8')
  const custom = 'Local <tag> & rules\n' + original
  writeFileSync(missing, custom)
  await click('refresh')
  await el('.skillVersions .syncCustom').waitFor()
  await click('language')
  await page.waitForFunction(() => document.documentElement.lang === 'en')
  assert.match(await el('.skillVersions').innerText(), /References · Customized \(1\)/)
  assert.equal(await el('[data-a="schedulerPreview"]').innerText(), 'View details')
  await click('schedulerPreview')
  const owner = el('.syncOwner')
  assert.match(await owner.innerText(), /Engineering coordination/)
  assert.match(await el('.syncFile').innerText(), /Assignments and replies/)
  await owner.locator('button').click()
  await el('#modal').waitFor({ state: 'hidden' })
  await el('#skillText').waitFor()
  assert.match(await el('#skillText').inputValue(), /name: rd-orchestrator/)
  await click('capTab:0')
  await click('language')
  await page.waitForFunction(() => document.documentElement.lang === 'zh-CN')
  assert.match(await el('.skillVersions').innerText(), /已自定义（1）/)
  assert.equal(await el('.skillVersions .warn').count(), 0)
  assert.equal(await el('[data-a="schedulerPreview"]').innerText(), '查看详情')
  await page.setViewportSize({ width: 360, height: 720 })
  await click('schedulerPreview')
  await el('.syncFile').waitFor()
  assert.match(await owner.innerText(), /研发调度/)
  assert.match(await owner.innerText(), /rd-orchestrator/)
  assert.match(await el('.syncFile').innerText(), /派工与回执/)
  assert.match(await el('.syncFile').innerText(), /references\/actions.md/)
  assert.ok(await el('#modal').evaluate((d) => d.scrollWidth <= d.clientWidth + 1))
  assert.equal(await applySync.count(), 0)
  await el('.syncFile button').click()
  assert.match(await el('.syncLines .local').innerText(), /Local <tag> & rules/)
  assert.match(await owner.innerText(), /研发调度/)
  assert.match(await el('.syncFileName').innerText(), /派工与回执/)
  assert.equal(await el('.syncLines tag').count(), 0)
  assert.ok(await el('#modal').evaluate((d) => d.scrollWidth <= d.clientWidth + 1))
  await page.getByRole('button', { name: '本机版本', exact: true }).click()
  assert.equal(await el('.syncLines pre').textContent(), custom)
  await el('.syncDiff button').nth(2).click()
  assert.equal(await el('.syncLines pre').textContent(), original)
  await el('.syncReview .bad').click()
  assert.match(await owner.innerText(), /研发调度/)
  assert.match(await el('.syncFileName').innerText(), /references\/actions.md/)
  await el('.syncReview .endrow button').first().click()
  assert.equal(readFileSync(missing, 'utf8'), custom)
  await el('.syncReview .bad').click()
  await el('.syncReview .endrow .bad').click()
  await el('.skillVersions .syncCustom').waitFor({ state: 'detached' })
  assert.equal(readFileSync(missing, 'utf8'), original)
  await page.setViewportSize({ width: 1120, height: 720 })
  assert.equal(await el('.capGrid tbody tr').count(), 16)
  await click('capTab:1')
  await el('#syncHint').waitFor()
  await click('capTab:0')
  await click('resetMatrix')
  await click('resetMatrixYes')
  await click('capTab:2')
  await el('#skillText').waitFor()
  const builtin = await el('#skillText').inputValue()
  await page.fill('#skillText', builtin + '\n\nFixture')
  await click('saveSkill')
  await page.waitForFunction(() => document.querySelector('.skillmain .chip')?.textContent.includes('自定义'))
  await click('resetSkill')
  await click('restore')
  await page.waitForFunction((v) => document.querySelector('#skillText')?.value === v, builtin)
  await go(6)
  await click('rtab:3')
  await click('language')
  await page.waitForFunction(() => document.documentElement.lang === 'en')
  await click('addResource')
  await page.fill('#rc-key', 'bad id')
  await page.fill('#rc-entry', 'https://test.example.org')
  await el('#resForm [type=submit]').click()
  const formError = el('#resForm [role=alert]')
  await formError.waitFor()
  assert.match(await formError.innerText(), /Use only letters/)
  assert.doesNotMatch(await formError.innerText(), /\p{Script=Han}/u)
  assert.equal(await el('#rc-entry').inputValue(), 'https://test.example.org')
  await page.fill('#rc-key', 'en-example')
  await el('#resForm [type=submit]').click()
  await el('#modal').waitFor({ state: 'hidden' })
  await page.getByText('en-example', { exact: true }).first().waitFor()
  await click('language')
  await page.waitForFunction(() => document.documentElement.lang === 'zh-CN')
  await click('addResource')
  await page.fill('#rc-key', 'demo')
  await page.fill('#rc-entry', 'https://test.example.org')
  await el('#resForm [type=submit]').click()
  await el('#modal').waitFor({ state: 'hidden' })
  await page.getByText('https://test.example.org', { exact: true }).first().waitFor()
  for (const tab of [0, 1, 2, 4]) await click('rtab:' + tab)
  await click('rtab:0')
  await click('addResource')
  assert.equal(await el('#rc-codeReview').inputValue(), 'risk')
  await el('#rc-codeReview').selectOption('all')
  await click('close')
  await go(7)
  await el('.metricsRow').first().waitFor()
  await page.getByText('各阶段工具调用', { exact: true }).waitFor()
  assert.match(await el('.callSignals').innerText(), /检索无匹配/)
  assert.equal(await el('.phaseBreakdown[open]').count(), 0)
  assert.match(await el('.phaseTotals').innerText(), /v1\s+1\s+·\s+v2\s+2/)
  assert.match(
    await el('.metricsRow').filter({ hasText: '需求协调' }).innerText(),
    /发出 12 次派工 · 已确认回执 12/,
  )
  assert.doesNotMatch(await el('body').innerText(), /已结束派工 —|0 派工次数/)
  await el('.phaseBreakdown summary').click()
  assert.match(await page.getByText('v2 · second', { exact: true }).locator('..').innerText(), /测试工程师 2/)
  await el('.phaseTabs button').last().click()
  assert.equal(await el('.phaseLine').count(), 1)
  assert.equal(await el('.phaseTabs [aria-pressed=true]').innerText(), 'v2')
  assert.match(await el('.phaseComparison').innerText(), /v1 → v2.*调用 1 → 2/)
  assert.match(await el('.stats').innerText(), /工具调用\s*2/)
  await el('.phaseTabs button').first().click()
  assert.equal(await el('.phaseLine').count(), 2)
  assert.match(await el('.stats').innerText(), /工具调用\s*3/)
  assert.match(await el('.stat').first().innerText(), /无可归属的执行时段/)
  const longHistory = new DatabaseSync(paths.db)
  try {
    const extra = longHistory.prepare('INSERT INTO events VALUES(?,1,?,?)')
    for (let i = 2; i <= 12; i++)
      extra.run(
        randomUUID(),
        new Date(Date.now() - 60000 + i * 1000).toISOString(),
        JSON.stringify({ op: 'reopen', version: i, criteria: ['case-' + i] }),
      )
  } finally {
    longHistory.close()
  }
  await click('refresh')
  await el('.phaseTabs select').waitFor()
  if (!(await el('.phaseBreakdown[open]').count())) await el('.phaseBreakdown summary').click()
  assert.equal(await el('.phaseLine').count(), 5)
  await el('.phaseBreakdown .pager button').last().click()
  assert.equal(await el('.phaseLine').count(), 3)
  await page.getByText('v13 · case-12', { exact: true }).waitFor()
  await el('.phaseTabs select').selectOption('13')
  assert.equal(await el('.phaseLine').count(), 1)
  await el('.phaseTabs select').selectOption('0')
  await el('.phaseBreakdown summary').click()
  assert.equal(await el('.phaseLine').first().isVisible(), false)
  await click('language')
  await page.waitForFunction(() => document.documentElement.lang === 'en')
  assert.equal(await el('.intro h1').textContent(), '测试任务 1')
  assert.equal(await subtitle.textContent(), 'Example · Efficiency')
  await page.getByText('Tool calls by phase', { exact: true }).waitFor()
  assert.match(await el('.callSignals').innerText(), /Search misses/)
  const teamButton = el('header [data-a="teams"]')
  assert.equal(await teamButton.getAttribute('title'), await teamButton.innerText())
  await page.reload()
  await count.waitFor()
  await go(4)
  await page.getByText('自定义冒烟流程', { exact: true }).first().waitFor()
  assert.match(await el('.workflowStatus').innerText(), /Activate this workflow/)
  assert.equal(await el('html').getAttribute('lang'), 'en')
  await page.evaluate(() => window.handlers.theme({ colorScheme: 'dark' }))
  assert.equal(await el('body.dark').count(), 1)
  await page.evaluate(() => window.handlers['pw.showBoard']())
  await el('.calendar').waitFor()
  assert.equal(await count.innerText(), '30')
  await el('#filterTeam').selectOption('team:测试组')
  assert.equal(await count.innerText(), '1')
  await click('status:2')
  await el('.calendar').waitFor()
  await el('#filterTeam').selectOption('legacy')
  assert.equal(await count.innerText(), '29')
  // Manual closure vs verified acceptance: verify both screens.
  await click('language')
  await page.waitForFunction(() => document.documentElement.lang === 'zh-CN')
  await click('status:-1')
  await page.selectOption('#filterTeam', '')
  const now = new Date().toISOString()
  const dev = randomUUID(),
    qa = randomUUID()
  const outcomeDb = new DatabaseSync(paths.db)
  try {
    outcomeDb.exec('begin immediate')
    outcomeDb.prepare('INSERT INTO tickets VALUES(?,?)').run(
      46,
      JSON.stringify({
        item: 46,
        version: 1,
        stage: 'done',
        next: '已验收',
        owner: '研发总负责人',
        title: '验收通过事项',
        project: '示例项目',
        created: now,
        updated: now,
        criteria: ['AC1'],
        candidate: 'v1',
        assessment: { version: 1, candidate: 'v1', result: 'PASS' },
        jobs: {},
        rev: 3,
        synced: 3,
      }),
    )
    outcomeDb.prepare('INSERT INTO tickets VALUES(?,?)').run(
      47,
      JSON.stringify({
        item: 47,
        version: 1,
        stage: 'test',
        next: '等待独立验收',
        owner: '研发总负责人',
        title: '手动结束事项',
        project: '示例项目',
        created: now,
        updated: now,
        criteria: ['AC1'],
        candidate: 'v1',
        jobs: {},
        rev: 2,
        synced: 2,
      }),
    )
    outcomeDb.prepare('INSERT INTO config VALUES(?,?)').run('bot', 'lead')
    const event = outcomeDb.prepare('INSERT INTO events VALUES(?,?,?,?)')
    const add = (item, rows) => {
      for (const [op, extra] of rows) event.run(randomUUID(), item, now, JSON.stringify({ op, ...extra }))
    }
    const assignment = '只读复验\n' + '长任务'.repeat(220) + '\n派工末行'
    const receipt = '测试回执'.repeat(80) + '\n回执末行'
    const verdict = '验收内容\n' + 'longFilename_'.repeat(22) + '\n验收末行'
    add(46, [
      ['reserve', { job: 'dev', role: '前端工程师', note: '实现页面' }],
      ['attach', { job: 'dev', ref: 'msg_dev46', chat: dev }],
      ['release', { job: 'dev', ref: 'msg_dev46', confirmed: true, completed: true, note: '已提交候选' }],
      ['candidate', { candidate: 'v1', tester: '测试工程师' }],
      ['reserve', { job: 'qa', role: '测试工程师', note: assignment }],
      ['attach', { job: 'qa', ref: 'msg_qa46', chat: qa }],
      ['release', { job: 'qa', ref: 'msg_qa46', confirmed: true, completed: true, note: receipt }],
      ['verdict', { job: 'qa', result: 'PASS', candidate: 'v1', evidence: verdict, passed: ['AC1'] }],
    ])
    add(47, [
      ['reserve', { job: 'dev', role: '前端工程师', note: '实现页面' }],
      ['attach', { job: 'dev', ref: 'msg_dev47', chat: dev }],
      ['release', { job: 'dev', ref: 'msg_dev47', confirmed: true, completed: true, note: '已提交候选' }],
      ['candidate', { job: 'dev', candidate: 'v1', note: '提交候选 v1' }],
    ])
    for (const [number, title] of [
      [46, '验收通过事项'],
      [47, '手动结束事项'],
    ])
      outcomeDb
        .prepare('INSERT INTO native VALUES(?,?,?)')
        .run(number, JSON.stringify({ status: 'done', title }), 2)
    outcomeDb.exec('commit')
  } finally {
    outcomeDb.close()
  }
  const mirror = new DatabaseSync(join(cache, 'bot-items.sqlite'))
  try {
    mirror.exec('CREATE TABLE items(owner_bot_id,number,status,version,updated_at,closed_at)')
    for (const number of [46, 47])
      mirror.prepare("INSERT INTO items VALUES ('lead',?,'done',2,?,?)").run(number, Date.now(), Date.now())
  } finally {
    mirror.close()
  }
  await click('refresh')
  await page.waitForFunction(
    () => document.querySelector('[data-a="status:-1"] strong')?.textContent === '32',
  )
  await el('.calendar').waitFor()
  await click('turn:1:dates')
  await page.waitForFunction(() =>
    [...document.querySelectorAll('.calendar .rangeLabel')].some((e) => e.textContent === '已结束·未验收'),
  )
  assert.equal(await el('.calendar .rangeLabel').filter({ hasText: '已结束·未验收' }).count(), 1)
  assert.equal(await el('.calendar .rangeLabel').filter({ hasText: '已验收通过' }).count(), 1)
  await click('mode:1')
  await page.fill('#findTask', '手动结束事项')
  const manual = el('.reqline').filter({ hasText: '手动结束事项' })
  await manual.waitFor()
  assert.match(await manual.locator('.chip').innerText(), /已结束·未验收/)
  assert.match(await manual.locator('.chip').getAttribute('class'), /warn/)
  await page.fill('#findTask', '验收通过事项')
  const accepted = el('.reqline').filter({ hasText: '验收通过事项' })
  await accepted.waitFor()
  assert.match(await accepted.locator('.chip').innerText(), /已验收通过/)
  assert.match(await accepted.locator('.chip').getAttribute('class'), /(?:^|\s)ok(?:\s|$)/)
  // The manually closed item shows its closure in the delivery record, never a PASS.
  await page.fill('#findTask', '手动结束事项')
  await el('.reqline [data-a="open:47"]').click()
  await el('.runTabs').waitFor()
  await click('view:2')
  await el('.deliveryState').waitFor()
  assert.equal(await el('.deliveryState').getAttribute('data-delivery'), 'manual')
  const closure = await el('.deliveryState').innerText()
  assert.match(closure, /未验收/)
  assert.match(closure, /手动结束/)
  assert.match(closure, /未判验收通过/)
  assert.equal(
    await el('.deliveryLog .chip')
      .filter({ hasText: /^PASS$/ })
      .count(),
    0,
  )
  await click('view:0')
  await el('.leadbox').waitFor()
  await click('owner')
  await el('#drawer[open]').waitFor()
  assert.match(await el('#drawer .inspect').innerText(), /已结束·未验收/)
  await click('dismiss')
  await el('#drawer').waitFor({ state: 'hidden' })
  await click('go:8')
  await el('.tally').waitFor()
  // The verified item shows the acceptance state and its PASS verdict.
  await page.fill('#findTask', '验收通过事项')
  await el('.reqline [data-a="open:46"]').click()
  await el('.runTabs').waitFor()
  await click('view:2')
  await el('.deliveryState').waitFor()
  assert.equal(await el('.deliveryState').getAttribute('data-delivery'), 'accepted')
  assert.match(await el('.deliveryState').innerText(), /已验收通过/)
  assert.match(await el('.deliveryLog').innerText(), /PASS/)
  const record = el('.deliveryEntry').first()
  await record.locator('.deliveryToggle').click()
  assert.match(await record.locator('.deliveryNote').innerText(), /验收末行$/)
  await record.locator('.receiptrow').click()
  const drawer = el('#drawer[open]')
  await drawer.waitFor()
  for (const width of [1014, 360]) {
    await page.setViewportSize({ width, height: 640 })
    const content = await drawer.locator('.note').innerText()
    assert.match(content, /派工末行/)
    assert.match(content, /验收末行/)
    assert.ok(await drawer.evaluate((d) => d.scrollWidth <= d.clientWidth + 1))
    assert.ok(
      await drawer
        .locator('.note p')
        .evaluateAll(
          (nodes) =>
            nodes.length === 2 &&
            nodes.every(
              (p) =>
                p.scrollWidth <= p.clientWidth + 1 &&
                p.scrollHeight <= p.clientHeight + 1 &&
                getComputedStyle(p).whiteSpace === 'pre-wrap',
            ),
        ),
    )
  }
  await click('dismiss')
  await el('.deliveryEntry').nth(1).locator('.receiptrow').click()
  assert.match(await drawer.locator('.note').innerText(), /回执末行/)
  await click('dismiss')
  // Exercise a fresh setup separately so earlier legacy panel checks retain their baseline.
  storage.clear()
  await page.reload()
  await el('[data-a="teams"]:visible').click()
  await el('#modal [data-a="setup"]').click()
  await el('#setupName-r0').fill('协调人')
  await el('#setupName-r2').fill('   ')
  await click('starterSave')
  await el('.setupError:not(:empty)').waitFor()
  assert.equal(storage.has('configuration'), false)
  await el('#setupName-r2').fill('协调人')
  await selectBot('r0', 'customLead')
  await click('starterSave')
  await el('.setupError:not(:empty)').waitFor()
  assert.equal(storage.has('configuration'), false)
  await el('#setupName-r2').fill('客户端开发')
  await el('#setupName-r1').fill('技术设计')
  await click('starterSave')
  await el('.setupLead .chip').filter({ hasText: '已绑定' }).waitFor()
  const setupSettings = storage.get('configuration').settings
  assert.equal(setupSettings.templates.length, 1)
  const savedRole = (id) => storage.get('configuration').settings.templates[0].roles.find((r) => r.id === id)
  assert.equal(savedRole('r0').name, '协调人')
  assert.equal(savedRole('r0').bot, 'customLead')
  assert.equal(savedRole('r1').name, '技术设计')
  assert.equal(savedRole('r2').roleKey, '前端工程师')
  await page.reload()
  await el('[data-a="teams"]:visible').click()
  await el('#modal [data-a="setup"]').click()
  await el('#setupName-r0').waitFor()
  assert.equal(await el('#setupName-r0').inputValue(), '协调人')
  assert.equal(await el('#setupName-r2').inputValue(), '客户端开发')
  await disabledBot('r2', 'customLead')
  await selectBot('r2', '')
  await selectBot('r0', 'demo')
  await selectBot('r2', 'customLead')
  await disabledBot('r2', 'demo')
  await disabledBot('r0', 'customLead')
  await el('#setupName-r0').fill('移动交付')
  await el('.onboarding [data-a="publishScope"]').click()
  await el('.setupError:not(:empty)').waitFor()
  assert.equal(savedRole('r0').name, '协调人')
  await click('starterSave')
  await el('.setupLead .chip').filter({ hasText: '已绑定' }).waitFor()
  assert.equal(savedRole('r0').bot, 'demo')
  assert.equal(savedRole('r0').name, '移动交付')
  assert.equal(savedRole('r2').bot, 'customLead')
  assert.equal(savedRole('r2').roleKey, '前端工程师')
  await el('#modal [data-a="close"]').click()
  await el('[data-a="teams"]:visible').click()
  await el('#duplicate input').fill('第二团队')
  await el('#duplicate [name="blank"]').click()
  await el('header [data-a="teams"]:visible').filter({ hasText: '第二团队' }).waitFor()
  await el('[data-a="teams"]:visible').click()
  await el('#modal [data-a="setup"]').click()
  await el('#setup-r0').waitFor()
  assert.equal(await el('#setup-r0').inputValue(), '')
  await disabledBot('r0', 'demo', false)
  await disabledBot('r2', 'demo')
  await disabledBot('r0', 'customLead')
  await selectBot('r0', 'demo')
  await selectBot('r2', 'customLead')
  await click('starterSave')
  await el('.setupLead .chip').filter({ hasText: '已绑定' }).waitFor()
  const snapshot = storage.get('configuration').settings.templates
  assert.equal(snapshot.length, 2)
  for (const t of snapshot) {
    assert.equal(t.roles.find((r) => r.id === 'r0').bot, 'demo')
    assert.ok(t.roles.every((r) => r.id === 'r0' || r.bot !== 'demo'))
  }
  await el('#modal [data-a="close"]').click()
  const selectTeam = async (n) => {
    await el('[data-a="teams"]:visible').click()
    await click(n === 'all' ? 'teamAll' : 'team:' + n)
    await el('#modal').waitFor({ state: 'hidden' })
    await el('article > .box.pad[role="status"]').waitFor({ state: 'detached' })
  }
  await el('[data-a="teams"]:visible').click()
  await el('#duplicate input').fill('内容运营')
  await el('#duplicate [name="general"]').click()
  await el('header [data-a="teams"]:visible').filter({ hasText: '内容运营' }).waitFor()
  await el('[data-a="teams"]:visible').click()
  await click('editTeamTags')
  await el('#teamTags').fill('运营，品牌,运营')
  await el('#teamTags').press('Enter')
  assert.deepEqual(await el('#modal .labelEditor .pwLabel').allTextContents(), ['运营', '品牌'])
  await el('#modal [aria-label="移除标签 品牌"]').click()
  await el('#teamTags').fill('市场')
  await click('saveTeamTags')
  await el('[data-a="teams"]:visible').click()
  assert.deepEqual(await el('#modal [data-a="team:2"] .pwLabel').allTextContents(), ['运营', '市场'])
  await el('#modal [data-a="close"]').click()
  await go(3)
  await el('#orgDesign').getByText('业务专员', { exact: true }).first().waitFor()
  await org('role:contributor')
  await org('sub:1')
  const roleSkills = el('#orgDesign input[data-skill]')
  assert.equal(await roleSkills.count(), 6)
  await org('showEngineering')
  assert.equal(await roleSkills.count(), 16)
  await org('showEngineering')
  assert.equal(await roleSkills.count(), 6)
  await el('#orgDesign .inspector .actions [data-act="cancel"]').click()
  await go(4)
  await el('#flowTag').waitFor()
  await click('editFlow')
  await el('[aria-label="移除标签 business"]').click()
  await el('#flowTags').fill('文案, 周报')
  await el('#flowTags').blur()
  await click('saveFlow')
  const weekly = el('#flowTag button').filter({ hasText: '周报' })
  await weekly.click()
  await weekly.click()
  assert.equal(await weekly.getAttribute('aria-pressed'), 'true')
  const tagColor = await weekly.evaluate((el) => getComputedStyle(el).backgroundColor)
  assert.notEqual(tagColor, 'rgba(0, 0, 0, 0)')
  await click('activateFlow')
  await click('confirmActivateFlow')
  await el('[data-a="deactivateFlow"]').waitFor()
  assert.equal((await request('pw.workflow', { selected: '内容运营' })).tagged['周报'].name, '业务协作')
  await go(5)
  await click('capTab:2')
  await el('#skillText').waitFor()
  const entries = el('.skillmenu [data-a^="skill:"]:visible')
  assert.equal(await entries.count(), 6)
  assert.match(await el('#skillText').inputValue(), /businessTeams/)
  assert.doesNotMatch(await el('#skillText').inputValue(), /工作树|Jenkins|测试工程师/)
  assert.equal(await el('.skillmain h2').innerText(), '团队调度')
  await click('showEngineering')
  assert.equal(await entries.count(), 16)
  await entries.filter({ hasText: '架构设计' }).click()
  await page.waitForFunction(() =>
    document.querySelector('#skillText')?.value.includes('name: architecture-design'),
  )
  await click('showEngineering')
  await page.waitForFunction(() =>
    document.querySelector('#skillText')?.value.includes('name: rd-orchestrator'),
  )
  assert.equal(await entries.count(), 6)
  await click('capTab:0')
  await click('showEngineering')
  const architecture = el('.capGrid input[aria-label="业务专员 架构设计"]')
  await architecture.check()
  await click('showEngineering')
  assert.equal(await el('.capGrid tbody tr').count(), 7)
  assert.ok(await architecture.isChecked())
  await architecture.click()
  await architecture.waitFor({ state: 'detached' })
  assert.equal(await el('.capGrid tbody tr').count(), 6)
  await click('capTab:1')
  assert.equal(await el('.capGrid tbody tr').count(), 6)
  await click('capTab:2')
  await el('#skillText').waitFor()
  await click('newSkill')
  await el('#newSkillId').fill('weekly-editor')
  await el('#newSkillDescription').fill('整理周报')
  await click('createSkill')
  await page.waitForFunction(() => document.querySelector('#skillText')?.value.includes('weekly-editor'))
  await el('[aria-label="移除标签 自定义"]').click()
  await el('#skillTags').fill('运营, 周报')
  await el('#skillTags').press('Enter')
  await el('#skillTags').fill('撤回') // Check both keyboard and mouse removal.
  await el('#skillTags').press('Enter')
  await el('#skillTags').press('Backspace')
  assert.deepEqual(await el('.skillmain .labelEditor .pwLabel').allTextContents(), ['运营', '周报'])
  await click('saveSkill')
  const skillWeekly = el('#skillTagFilter button').filter({ hasText: '周报' })
  await skillWeekly.click()
  assert.equal(await skillWeekly.getAttribute('aria-pressed'), 'true')
  const colors = await el('.skillmenu .pick .pwLabel').evaluateAll((nodes) =>
    nodes.map((el) => getComputedStyle(el).backgroundColor),
  )
  assert.equal(new Set(colors).size, 2)
  assert.equal(tagColor, colors[1])
  await el('[aria-label="移除标签 运营"]').click()
  await el('#skillTags').fill('不保留')
  await click('discard')
  assert.deepEqual(await el('.skillmain .labelEditor .pwLabel').allTextContents(), ['运营', '周报'])
  await el('#skillTags').fill(
    '01234567890123456789012345678901,标签2,标签3,标签4,标签5,标签6,标签7,标签8,标签9,标签10',
  )
  assert.equal(await el('.skillmain .pwLabel').count(), 12)
  for (const width of [320, 420, 980]) {
    await page.setViewportSize({ width, height: 800 })
    assert.ok(
      await el('.labelEditor, #skillTagFilter').evaluateAll(
        (nodes) => nodes.length === 2 && nodes.every((n) => n.scrollWidth <= n.clientWidth + 1),
      ),
    )
  }
  await click('discard')
  await page.setViewportSize({ width: 420, height: 800 })
  await page.evaluate(() => window.handlers.theme({ colorScheme: 'dark' }))
  assert.notEqual(await skillWeekly.evaluate((el) => getComputedStyle(el).backgroundColor), tagColor)
  await page.evaluate(() => window.handlers.theme({ colorScheme: 'light' }))
  assert.equal(await el('.skillmenu [data-a^="skill:"]:visible').count(), 1)
  await skillWeekly.click()
  assert.equal(await entries.count(), 7)
  await skillWeekly.click()
  assert.match(await el('.skillmain').innerText(), /团队专属/)
  await click('capTab:0')
  await el('.capGrid input[aria-label="业务专员 weekly-editor"]').check()
  await go(4)
  await click('editFlow')
  await el('#nodeSkill').selectOption('weekly-editor')
  await el('#nodeReviewOnly').check()
  await click('saveFlow')
  await el('#nodeSkill:disabled').waitFor()
  assert.equal(await el('#nodeSkill').inputValue(), 'weekly-editor')
  assert.equal(await el('#nodeReviewOnly:disabled').isChecked(), true)
  await go(5)
  await click('capTab:2')
  await el('#skillText').waitFor()
  await selectTeam(0)
  await el('.capGrid').waitFor()
  await click('capTab:2')
  await el('#skillText').waitFor()
  assert.equal(await el('.skillmenu button').filter({ hasText: 'weekly-editor' }).count(), 0)
  assert.equal(await entries.count(), 16)
  assert.equal(await el('[data-a="showEngineering"]').count(), 0)
  assert.match(await el('#skillText').inputValue(), /研发流程调度/)
  await selectTeam(2)
  await el('.skillmenu button').filter({ hasText: 'weekly-editor' }).first().waitFor()
  const scopeDb = new DatabaseSync(paths.db)
  try {
    const add = scopeDb.prepare('INSERT INTO tickets VALUES(?,?)')
    for (const [idx, title] of [
      [0, '研发专属任务'],
      [2, '运营专属任务'],
    ]) {
      const cfg = storage.get('configuration').settings
      add.run(
        110 + idx,
        JSON.stringify({
          item: 110 + idx,
          stage: 'build',
          title,
          project: 'demo',
          created: now,
          updated: now,
          jobs: {},
          rev: 1,
          version: 1,
          teamScope: { team: cfg.teams[idx], teamId: cfg.templates[idx].teamId, revision: 1, bots: {} },
        }),
      )
    }
  } finally {
    scopeDb.close()
  }
  await go(8)
  await click('refresh')
  await el('.tally').waitFor()
  await click('mode:1')
  await el('[data-a="open:112"]').first().waitFor()
  assert.equal(await el('[data-a="open:110"]').count(), 0)
  await el('#findTask').fill('运营专属')
  await el('[data-a="open:112"]').first().click()
  await el('.intro h1').filter({ hasText: '运营专属任务' }).waitFor()
  await selectTeam(0)
  await el('.intro h1').filter({ hasText: '研发专属任务' }).waitFor()
  await go(7)
  await selectTeam(2)
  await el('.intro h1').filter({ hasText: '运营专属任务' }).waitFor()
  await go(8)
  assert.equal(await el('#findTask').inputValue(), '运营专属')
  await selectTeam('all')
  await el('#filterTeam').waitFor()
  await el('#filterTeam').selectOption('legacy')
  assert.equal(await el('[data-a="open:112"]').count(), 0)
  // Copy from the board before the catalog has loaded. Preserve the requirement
  // without linking the source team's private Skill.
  await selectTeam(2)
  await el('[data-a="teams"]:visible').click()
  await el('#duplicate input').fill('运营副本')
  await el('#duplicate [name="blank"]').click()
  await el('header [data-a="teams"]:visible').filter({ hasText: '运营副本' }).waitFor()
  const copy = storage.get('configuration').settings.templates.at(-1)
  assert.ok(copy.roles.every((r) => !r.skills.includes('weekly-editor')))
  assert.equal(copy.defs[0].steps[0][0].skill, 'weekly-editor')
  await go(4)
  await el('#nodeSkill option:checked').filter({ hasText: '需重新配置' }).waitFor({ state: 'attached' })
  const portable = execFileSync(
    process.execPath,
    ['--disable-warning=ExperimentalWarning', 'tools/preview.mjs', join(home, 'portable.html')],
    { encoding: 'utf8', windowsHide: true },
  ).trim()
  const offline = await browser.newPage({ offline: true })
  const requested = []
  offline.on('request', (req) => requested.push(req.url()))
  offline.on('pageerror', (e) => errors.push(e.message))
  await offline.goto(portable)
  await offline.locator('.calendar').waitFor({ timeout: 6000 })
  await offline.locator('[data-a="mode:1"]').click()
  await offline.locator('.reqline [data-a="open:1"]').click()
  await offline.locator('.runTabs').waitFor({ timeout: 6000 })
  assert.deepEqual(requested, [portable])
  await offline.close()
  assert.deepEqual(errors, [])
  console.log(
    'PASS · eight pages · 45 seed cards · 12 rounds · workflow reload · Skill reset · env save · 4 widths · theme/language · empty board · closure vs acceptance · offline preview',
  )
}
try {
  await runPanel()
} catch (e) {
  console.error('Panel errors', errors)
  console.error('Current page:', (await page?.locator('body').innerText())?.slice(0, 380))
  throw e
} finally {
  deactivate()
  await browser?.close()
  rmSync(home, { recursive: true, force: true })
}
