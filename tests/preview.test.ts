import { spawnSync } from 'node:child_process'
import { writeFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { it, expect } from 'vitest'

const root = fileURLToPath(new URL('../', import.meta.url))
const script = join(root, 'tools', 'preview.mjs')
const run = (...args: string[]) =>
  spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', script, ...args], {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
  })
const variants = (path: string) => [path, path.replaceAll('\\', '/')].map((p) => p.toLowerCase())

it('writes one self-contained preview page without local paths or external files', () => {
  const dir = mkdtempSync(join(tmpdir(), 'podweft-preview-test-'))
  try {
    const out = join(dir, 'preview.html')
    const result = run(out)
    expect(result.status).toBe(0)
    expect(result.stdout.trim()).toBe(pathToFileURL(out).href)
    expect(readdirSync(dir)).toEqual(['preview.html'])
    const html = readFileSync(out, 'utf8')
    expect(html).toContain('<title>Podweft · 隔离预览</title>')
    expect(html).toContain('测试任务 1')
    expect(html).toContain('const fixture=')
    const data = JSON.parse(html.split('const fixture=')[1].split('\n')[0])
    expect(data.setupPreview.readiness.node).toBe('v22.16.0 (demo)')
    expect(data.setupPreview.readiness.nodeReady).toBe(true)
    expect(html).toContain('window.orca=')
    const sidebar = readFileSync(join(root, 'src', 'sidebar.html'), 'utf8')
    const sheets = [...sidebar.matchAll(/<link rel="stylesheet" href="\.\/([^"]+)" \/>/g)]
    expect(sheets.length).toBeGreaterThan(0)
    expect(html.match(/<style>/g)?.length).toBe(sheets.length)
    for (const [, file] of sheets)
      expect(html).toContain(readFileSync(join(root, 'src', file), 'utf8').trimEnd())
    expect(html).not.toMatch(/<base\b|<link\b|<script[^>]*\bsrc=|file:\/\//i)
    expect(html).not.toMatch(/href="\.\/|src="\.\//)
    for (const local of [root, process.cwd(), homedir(), tmpdir()])
      for (const path of variants(local)) expect(html.toLowerCase()).not.toContain(path)
    expect(html.length).toBeLessThan(2_000_000)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

it('defaults to a temporary page and rejects extra arguments', () => {
  const result = run()
  expect(result.status).toBe(0)
  const file = fileURLToPath(result.stdout.trim())
  try {
    expect(existsSync(file)).toBe(true)
    expect(readFileSync(file, 'utf8')).toContain('<title>Podweft · 隔离预览</title>')
  } finally {
    rmSync(file, { force: true })
  }
  const bad = run('a.html', 'b.html')
  expect(bad.status).not.toBe(0)
  expect(bad.stderr).toContain('npm run preview -- [输出.html]')
})

it('refuses existing files and non-html destinations', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pw-preview-'))
  try {
    const path = join(dir, 'previous.html')
    writeFileSync(path, 'preserve')
    expect(run(path).status).not.toBe(0)
    expect(readFileSync(path, 'utf8')).toBe('preserve')
    expect(run(join(dir, 'file.js')).status).not.toBe(0)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
