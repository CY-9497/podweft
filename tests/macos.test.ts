import { it, expect, vi } from 'vitest'
import { join } from 'node:path'
import { openSync, closeSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { sandbox } from './fixture'
import { macCliPaths, macProfile, nodeDirectories } from '../host/mac'
import { macStamps, macTreeInUse } from '../scheduler/mac-process'
import { processStamp, processUsing } from '../scheduler/runtime'
import { orcaProfile } from '../host/cli'
import { locations } from '../engine/store'
import { workspaceAliases } from '../engine/queue'

const home = '/Users/开发 Team'
it('keeps the selected Orca bundle and user data, including spaces and nested helper apps', () => {
  const bin = '/Applications/Orca.app/Contents/Resources/bin/orca'
  expect(macCliPaths(home, '/Applications/Orca.app/Contents/MacOS/Orca')).toEqual([bin])
  expect(
    macCliPaths(home, '/Volumes/资料 1/Orca.app/Contents/Frameworks/Helper.app/Contents/MacOS/Helper'),
  ).toEqual(['/Volumes/资料 1/Orca.app/Contents/Resources/bin/orca'])
  expect(macCliPaths(home, '/opt/homebrew/bin/node')).toContain(bin)
  expect(macCliPaths(home, '/usr/local/bin/node')).toContain(home + bin)
  expect(macProfile(home, () => false)).toBe(home + '/Library/Application Support/Orca')
  expect(macProfile(home, (p) => p.endsWith('/orca'))).toBe(home + '/Library/Application Support/orca')
  expect(nodeDirectories('', 'darwin')).toEqual(['/opt/homebrew/bin', '/usr/local/bin'])
  expect(nodeDirectories('relative::/usr/bin:/opt/homebrew/bin', 'darwin')).toEqual([
    '/usr/bin',
    '/opt/homebrew/bin',
    '/usr/local/bin',
  ])
})
const ok = (stdout: string) => ({ status: 0, stdout, stderr: '' })
const empty = { status: 1, stdout: '', stderr: '' }
it('checks selected Darwin PIDs together using a fixed locale, preserving dates across time zones', () => {
  const run = vi.fn(() => ok('  512 Thu Jan  1 00:00:02 2026\n   7 Wed Dec 31 23:59:59 2025\n'))
  const result = macStamps([512, 7, 512, 80], run)
  expect(result.size).toBe(2)
  expect(result.get(512)).toBe(134116992020000000n)
  expect(result.get(7)).toBe(134116991990000000n)
  expect(run).toHaveBeenCalledOnce()
  expect(run).toHaveBeenCalledWith(
    '/bin/ps',
    ['-p', '512,7,80', '-o', 'pid=', '-o', 'lstart='],
    expect.any(Number),
    expect.objectContaining({ LC_ALL: 'C', TZ: 'UTC' }),
  )
  expect(() => macStamps([7], () => ok(' 7 Wed Feb 31 23:59:59 2025'))).toThrow()
  expect(macStamps([512], () => empty).size).toBe(0)
  expect(macStamps([], run).size).toBe(0)
  expect(() => macStamps([0], run)).toThrow()
  expect(() => macStamps([7], () => ok(' 7 malformed'))).toThrow()
  expect(() => macStamps([7], () => ok(' 8 Thu Jan  1 00:00:02 2026'))).toThrow()
  expect(() => macStamps([7], () => ({ ...empty, stderr: 'denied' }))).toThrow()
})
it('requires evidence of no open files, working directories or command references before removing a Mac worktree', () => {
  const tree = home + '/工作树'
  const probe = vi.fn((exe: string) => (exe === '/bin/ps' ? ok('   1 /sbin/launchd\n') : empty))
  expect(macTreeInUse(tree, probe)).toBe(false)
  expect(probe).toHaveBeenCalledWith(
    '/usr/sbin/lsof',
    expect.arrayContaining(['+D', tree]),
    expect.any(Number),
    expect.any(Object),
  )
  expect(macTreeInUse(tree, (exe) => (exe === '/bin/ps' ? ok(' 5 node ' + tree + '/app.js') : empty))).toBe(
    true,
  )
  expect(macTreeInUse(tree, (exe) => (exe === '/bin/ps' ? ok(' 1 /sbin/launchd') : ok('p522')))).toBe(true)
  expect(
    macTreeInUse('/private/var/folders/sample', (exe) =>
      exe === '/bin/ps' ? ok(' 5 node /var/folders/sample/build') : empty,
    ),
  ).toBe(true)
  expect(macTreeInUse(tree, () => empty)).toBe(true)
  expect(
    macTreeInUse(tree, (exe) =>
      exe === '/bin/ps' ? ok(' 1 /sbin/launchd') : { ...empty, stderr: 'denied' },
    ),
  ).toBe(true)
  expect(
    macTreeInUse(tree, () => {
      throw Error('timeout')
    }),
  ).toBe(true)
})
it.runIf(process.platform === 'darwin')(
  'runs real Mac process, open-file, path and zsh checks without Orca',
  () => {
    const p = sandbox()
    const stamp = processStamp(process.pid)
    expect(typeof stamp).toBe('bigint')
    expect(processStamp(process.pid)).toBe(stamp)
    const file = join(p.home, '空间 file')
    writeFileSync(file, 'ok')
    const fd = openSync(file, 'r')
    try {
      expect(processUsing(p.home)).toBe(true)
    } finally {
      closeSync(fd)
    }
    expect(processUsing(p.home)).toBe(false)
    const shortcut = p.home.replace(/^\/private\/var\//, '/var/')
    expect(workspaceAliases([], [shortcut]).get(shortcut) ?? shortcut).toBe(p.home)
    expect(locations(p.home).cache).toBe(join(p.home, 'Library/Application Support/Orca'))
    expect(orcaProfile({ ORCA_USER_DATA_PATH: p.home })).toBe(p.home)
    const shell = spawnSync(
      '/bin/zsh',
      [
        '-fc',
        'rd="$1"; node --disable-warning=ExperimentalWarning "$rd" list --sandbox "$2"',
        'test',
        join(process.cwd(), 'skills/rd-orchestrator/scripts/rd.cjs'),
        p.base,
      ],
      { encoding: 'utf8' },
    )
    expect(shell.status, shell.stderr).toBe(0)
    expect(JSON.parse(shell.stdout)).toBeDefined()
  },
  30000,
)
