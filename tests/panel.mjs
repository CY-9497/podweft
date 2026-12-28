// End-to-end panel checks. The worker only sees a disposable home and fake Bot list.
import { chromium } from 'playwright-core'
import { start, deactivate } from '../worker.mjs'
import { mkdtempSync, rmSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
const home = mkdtempSync(join(tmpdir(), 'podweft-panel-')),
  base = join(home, '.orca-rd'),
  cache = join(home, 'Orca')
const paths = { home, base, cache, db: join(base, 'state.sqlite') }
const handlers = new Map(),
  storage = new Map(),
  errors = []
mkdirSync(cache)
let browser, page
try {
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
      assert.deepEqual(args, ['bot', 'list'])
      return { bots: [{ id: 'demo', name: '前端工程师' }] }
    },
  )
  const request = (key, value) => handlers.get(key)(value)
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
      plugin: { on: (key, cb) => (window.handlers[key] = cb), request: window.requestFromTestHost },
    }
  })
  const el = (s) => page.locator(s),
    click = (a) => page.click('[data-a="' + a + '"]')
  const go = (n) => click('go:' + n)
  await page.goto(new URL('../src/sidebar.html', import.meta.url).href)
  await click('initialize')
  await page.getByText('台账已就绪', { exact: true }).waitFor()
  const db = new DatabaseSync(paths.db)
  const id = randomUUID(),
    startAt = Date.now() - 7 * 86400000,
    at = (i) => new Date(startAt + i).toISOString()
  try {
    db.exec('begin immediate')
    for (let item = 1; item <= 45; item++) {
      const stage = item % 3 === 0 ? 'canceled' : item % 2 === 0 ? 'done' : 'build'
      db.prepare('INSERT INTO tickets VALUES(?,?)').run(
        item,
        JSON.stringify({
          item,
          version: 1,
          stage,
          coordinatorChat: randomUUID(),
          title: '测试任务 ' + item,
          updated: at(2000 - item),
          created: at(1),
          project: 'Example',
          jobs: {},
        }),
      )
    }
    for (let i = 0; i < 12; i++) {
      const rows = [
        { op: 'reserve', role: '测试工程师', note: 'Check ' + i },
        { op: 'attach', chat: id, ref: 'run' + i },
        { op: 'release', ref: 'run' + i, confirmed: true, completed: true, note: 'Done ' + i },
      ]
      let n = 0
      for (const e of rows)
        db.prepare('INSERT INTO events VALUES(?,1,?,?)').run(
          randomUUID(),
          at(Math.floor(i / 6) * 5 * 86400000 + (i % 6) * 600000 + [0, 1000, 60000 * (1 + (i % 6))][n++]),
          JSON.stringify({ ...e, job: 'qa' }),
        )
    }
    db.exec('commit')
  } finally {
    db.close()
  }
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
  await click('open:1')
  await el('.member').waitFor()
  assert.match(await el('.member .turn').innerText(), /12/)
  assert.equal(await el('svg.paths .route').count(), 2)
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
  await go(2)
  await el('#orgDesign .scene').waitFor()
  assert.match(await el('#orgDesign').innerText(), /8 个岗位/)
  await go(3)
  await el('[data-act="profile"]').waitFor()
  await go(4)
  await click('newFlow')
  await page.fill('#flowName', '自定义冒烟流程')
  await el('#newFlow button[type=submit]').click()
  await click('saveFlow')
  await page.getByText('自定义冒烟流程', { exact: true }).first().waitFor()
  await go(5)
  await el('#capQuery').waitFor()
  assert.equal(await el('.capGrid tbody tr').count(), 15)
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
  await click('addResource')
  await page.fill('#rc-key', 'demo')
  await page.fill('#rc-entry', 'https://test.example.org')
  await el('#resForm [type=submit]').click()
  await el('#modal').waitFor({ state: 'hidden' })
  await page.getByText('https://test.example.org', { exact: true }).first().waitFor()
  for (const tab of [0, 1, 2, 4]) await click('rtab:' + tab)
  await go(7)
  await el('.metricsRow').first().waitFor()
  assert.match(await el('.stat').first().innerText(), /无可归属的执行时段/)
  await click('language')
  await page.waitForFunction(() => document.documentElement.lang === 'en')
  await page.reload()
  await count.waitFor()
  await go(4)
  await page.getByText('自定义冒烟流程', { exact: true }).first().waitFor()
  assert.equal(await el('html').getAttribute('lang'), 'en')
  await page.evaluate(() => window.handlers.theme({ colorScheme: 'dark' }))
  assert.equal(await el('body.dark').count(), 1)
  await page.evaluate(() => window.handlers['pw.showBoard']())
  await el('.calendar').waitFor()
  assert.equal(await count.innerText(), '30')
  assert.deepEqual(errors, [])
  console.log(
    'PASS · eight pages · 45 cards · 12 rounds · workflow reload · Skill reset · env save · 4 widths · theme/language',
  )
} catch (e) {
  console.error('Panel errors', errors)
  console.error('Current page:', (await page?.locator('body').innerText())?.slice(0, 380))
  throw e
} finally {
  deactivate()
  await browser?.close()
  rmSync(home, { recursive: true, force: true })
}
