import { expect, it, vi } from 'vitest'
import { readInbox, inboxLimits } from '../host/run-inbox'
import { matchesReply, noAnswerNotice, type InboxMessage } from '../host/orchestration-reply'
import { readFileSync } from 'node:fs'

// Only synthetic handles, example text and structural associations are retained.
const mail: InboxMessage[] = JSON.parse(readFileSync('tests/fixtures/orca-mail.json', 'utf8'))
const filler = (n: number) => Array.from({ length: n }, (_, i) => ({ ...mail[1], id: 'later' + i }))
it('replays the 1.4.324 and 1.4.329 message shapes after recent activity pushes an answer out of view', () => {
  for (const index of [2, 3]) {
    const old = mail[index]
    const all = [...filler(141), old, mail[0]]
    const cli = vi.fn((...args: string[]) => ({ messages: all.slice(0, Number(args.at(-1))) }))
    const found = readInbox(cli, 'run_demo', (rows) => rows.some((m) => m.id === old.id))
    expect(cli.mock.calls.map((args) => args.at(-1))).toEqual(['100', '500'])
    expect(found).toHaveLength(143)
    expect(matchesReply(old, found, 'run_demo', 'msg_q', 'editor', 'lead')).toBe(true)
    for (const m of [mail[1], mail[4]])
      expect(matchesReply(m, mail, 'run_demo', 'msg_q', 'editor', 'lead')).toBe(false)
    expect(noAnswerNotice(mail[4], 'msg_q', 'Editor')).toBe(true)
    expect(noAnswerNotice(old, 'msg_q', 'Editor')).toBe(false)
  }
})
it('stops on a hit or a short snapshot, bounds a miss, and rejects unavailable evidence', () => {
  const cli = vi.fn((...args: string[]) => ({ messages: filler(Number(args.at(-1))) }))
  expect(readInbox(cli, 'run_demo', () => true)).toHaveLength(100)
  expect(cli).toHaveBeenCalledTimes(1)
  cli.mockClear()
  readInbox(cli, 'run_demo', () => false)
  expect(cli.mock.calls.map((a) => Number(a.at(-1)))).toEqual(inboxLimits)
  expect(
    readInbox(
      () => ({ messages: [] }),
      'run_demo',
      () => false,
    ),
  ).toEqual([])
  expect(() =>
    readInbox(
      () => ({}),
      'run_demo',
      () => false,
    ),
  ).toThrow()
})
