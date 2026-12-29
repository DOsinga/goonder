import { describe, expect, it } from 'vitest'
import { DAY, DEFAULT_SETTINGS, type Comment, type Issue, type IssueLocal } from '../src/shared/types'
import { rank, snoozeState } from '../src/main/queue'

const now = Date.parse('2026-12-10T10:00:00Z')
const time = (days: number) => new Date(now - days * DAY).toISOString()
const settings = { ...DEFAULT_SETTINGS, coreTeam: ['me', 'teammate', 'reporter'] }
const comment = (id: string, login: string, days: number, bot = false): Comment => ({
  id, author: { login, bot }, body: 'A reply', createdAt: time(days), url: 'https://github.com/',
})
const issue = (number: number, days: number, status: string, recentComments: Comment[] = []): Issue => ({
  id: 'I_' + number, number, title: 'Issue ' + number, status, recentComments, assignees: ['me'],
  author: { login: 'reporter', bot: false }, url: 'https://github.com/', projectItemId: 'P_' + number,
  createdAt: time(days), updatedAt: time(0),
})

describe('triage queue', () => {
  it('cooperates with an active pass, research results, and snoozes', () => {
    const rows = [issue(1, 31, 'In Progress'), issue(2, 3, 'Ready'), issue(3, 3, 'Inbox'),
      issue(4, 3, 'Inbox'), issue(5, 3, 'Inbox'), issue(6, 25, 'Inbox')]
    const state: Record<string, IssueLocal> = {
      I_1: { lastAction: now },
      I_2: { result: { id: 'older', finishedAt: now - 20 } },
      I_3: { result: { id: 'latest', finishedAt: now - 10 } },
      I_4: { snooze: { until: now + DAY, since: now }, result: { id: 'hidden', finishedAt: now } },
      I_5: { run: { id: 'background', kind: 'research', prompt: 'Read', status: 'queued' } },
      I_6: { lastAction: now - 7 * DAY },
    }
    const skipped = new Set(['I_3', 'I_6'])
    const read = () => rank(rows, state, skipped, 'me', settings, now)
    expect(read().issues.map(i => i.number)).toEqual([3, 2, 1])
    expect(read().counts).toEqual({ assigned: 6, ready: 3, snoozed: 1, skipped: 1 })
    state.I_3.reviewed = 'latest'
    expect(read().issues.map(i => i.number)).toEqual([2, 1])
    skipped.clear()
    expect(read().issues.map(i => i.number)).toEqual([2, 6, 3, 1])
  })

  it('puts new human replies ahead of old issues and Goose results, even on a skipped card', () => {
    const rows = [issue(10, 10, 'Ready', [comment('author', 'reporter', 1)]),
      issue(11, 300, 'Inbox', [comment('mine', 'me', 0), comment('bot', 'robot', 0, true),
        comment('old', 'outside', 8)]),
      issue(12, 4, 'Ready', [comment('team', 'teammate', 0)])]
    const state: Record<string, IssueLocal> = {
      I_11: { result: { id: 'goose-done', finishedAt: now } },
    }
    const skipped = new Set(['I_12'])
    const read = () => rank(rows, state, skipped, 'me', settings, now)
    expect(read().issues.map(i => i.number)).toEqual([12, 10, 11])
    expect(read().newestReply).toMatchObject({ number: 12 })
    state.I_12 = { seen: ['team'] }
    expect(read().issues.map(i => i.number)).toEqual([10, 11])
  })

  it('wakes manual, Needs info, and Ready snoozes on new human replies, even from a teammate', () => {
    const row = issue(1, 30, 'Needs info', [
      comment('old', 'outside', 2), comment('self', 'ME', 0), comment('bot', 'robot', 0, true),
    ])
    const snooze = { since: now - DAY, until: now + DAY, status: 'Needs info', waitForReply: true }
    const manual = { snooze: { since: snooze.since, until: snooze.until } }
    const check = (at: number, choice: IssueLocal = { snooze }) => snoozeState(row, choice, 'me', at)
    expect(check(now)).toBe('hidden')
    expect(check(now, manual)).toBe('hidden')
    expect(check(now + 2 * DAY)).toBe('no-reply')
    row.recentComments.push(comment('answer', 'teammate', 0))
    expect(check(now)).toBe('clear')
    expect(check(now, manual)).toBe('clear')
    row.status = 'Ready'
    expect(check(now, { snooze: { ...snooze, status: 'Ready', waitForReply: false } })).toBe('clear')
  })

  it('keeps a move snoozed while GitHub still echoes the previous status, not an unrelated status', () => {
    const row = issue(1, 30, 'Inbox')
    const local = { snooze: { since: now, until: now + DAY, status: 'Ready',
      justMoved: { from: 'Inbox', until: now + 120_000 } } }
    expect(snoozeState(row, local, 'me', now + 60_000)).toBe('hidden')
    expect(snoozeState(row, local, 'me', now + 180_000)).toBe('clear')
    row.status = 'Design'
    expect(snoozeState(row, local, 'me', now + 60_000)).toBe('clear')
    row.status = 'Ready'
    expect(snoozeState(row, local, 'me', now + 180_000)).toBe('hidden')
  })
})
