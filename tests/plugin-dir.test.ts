import { spawnSync } from 'node:child_process'
import { readdirSync, readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { it, expect } from 'vitest'
const run = (...args: string[]) =>
  spawnSync(process.execPath, ['tools/plugin-dir.mjs', ...args], { encoding: 'utf8', windowsHide: true })
it('exports only the required plugin files to a fresh directory and keeps existing output intact', () => {
  const folder = mkdtempSync(join(tmpdir(), 'pw-export-'))
  try {
    const target = join(folder, '可用 plugin')
    const exportResult = run('--out', target)
    expect(exportResult.status, exportResult.stderr).toBe(0)
    const files = readdirSync(target, { recursive: true, encoding: 'utf8' }).map((x) =>
      x.replaceAll('\\', '/'),
    )
    expect(files).toEqual(
      expect.arrayContaining([
        'orca-plugin.json',
        'worker.mjs',
        'src/sidebar.html',
        'src/panel.js',
        'skills/rd-orchestrator/scripts/engine.cjs',
        'general-guides/rd-orchestrator.md',
        'general-guides/routing.md',
        'THIRD-PARTY-NOTICES.md',
        'LICENSE',
      ]),
    )
    const manifest = JSON.parse(readFileSync(join(target, 'orca-plugin.json'), 'utf8'))
    const button = manifest.contributes.statusBarItems[0]
    expect(button.text).toBe('Ⓟ Podweft')
    expect(button.command).toBe('podweft.open')
    expect(button.icon).toBeUndefined()
    expect(manifest.contributes.panels[0].icon.path).toMatch(/^M/)
    expect(files).toContain(manifest.icon)
    expect(manifest.screenshots).toHaveLength(6)
    const images = [manifest.cover, ...manifest.screenshots]
    expect(new Set(images.map((asset) => asset.path)).size).toBe(7)
    for (const asset of images) {
      expect(asset.alt.trim()).toBeTruthy()
      expect(files).toContain(asset.path)
      const bytes = readFileSync(join(target, asset.path))
      expect(bytes.toString('ascii', 8, 12)).toBe('WEBP')
      expect(bytes.length).toBeLessThanOrEqual(asset === manifest.cover ? 1048576 : 1572864)
    }
    const icon = readFileSync(join(target, manifest.icon))
    expect(icon.toString('ascii', 1, 4)).toBe('PNG')
    expect(icon.readUInt32BE(16)).toBe(icon.readUInt32BE(20))
    expect(icon.readUInt32BE(16)).toBeGreaterThanOrEqual(128)
    expect(icon.length).toBeLessThanOrEqual(256 * 1024)
    expect(files.length).toBeLessThanOrEqual(2000)
    expect(files.some((f) => /^(node_modules|tests|\.git|coverage|docs|tools)\b|\.ts$/.test(f))).toBe(false)
    const html = readFileSync(join(target, 'src/sidebar.html'), 'utf8')
    for (const [, name] of html.matchAll(/(?:href|src)="\.\/([^"]+)"/g))
      expect(files).toContain('src/' + name)
    writeFileSync(join(target, 'keep.txt'), 'preserve')
    expect(run('--out', target).status).not.toBe(0)
    expect(readFileSync(join(target, 'keep.txt'), 'utf8')).toBe('preserve')
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
})
