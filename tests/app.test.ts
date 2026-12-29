import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { Goonder } from '../src/main/app'
import type { IssueDetail, View } from '../src/shared/types'

const backend = vi.hoisted(() => ({
  rows: [] as IssueDetail[],
  live: new Map<number, { finish: () => void; signal: AbortSignal }>(),
  lag: false,
}))

vi.mock('../src/main/github', () => ({
  GitHub: class {
    async viewer() { return 'me' }
    async board() { return { id: 'board', statusFieldId: 'status', statuses: [{ name: 'Ready' }] } }
    async assigned() {
      const rows = structuredClone(backend.rows.filter(row => row.open))
      if (backend.lag) rows[0].status = 'Inbox'
      return rows
    }
    async detail(number: number) { return structuredClone(backend.rows.find(row => row.number === number)!) }
    async comment(number: number, body: string) {
      const row = backend.rows.find(row => row.number === number)!
      const createdAt = new Date(Math.floor(Date.now() / 1000) * 1000).toISOString()
      const comment = { id: 'sent', body, author: { login: 'me', bot: false }, createdAt, url: row.url }
      row.comments.push(comment)
      row.recentComments.push(comment)
      return Date.parse(createdAt)
    }
    async move(id: string, _item: string, _board: unknown, status: string) {
      backend.rows.find(row => row.id === id)!.status = status
      return 'item'
    }
  },
}))
vi.mock('../src/main/worktrees', () => ({
  Worktrees: class {
    async prepare(_repo: string, number: number) { return { cwd: String(number), branch: 'main', commit: '123' } }
  },
}))
vi.mock('../src/main/acp', () => ({
  Acp: {
    async connect(_exec: string, cwd: string, signal: AbortSignal, update: (value: { text: string }) => void) {
      return {
        async open() { return cwd },
        async useAutoMode() {},
        prompt() {
          return new Promise<string>(resolve => {
            const finish = () => {
              backend.live.delete(Number(cwd))
              update({ text: 'Issue ' + cwd + ' result' })
              resolve(signal.aborted ? 'cancelled' : 'end_turn')
            }
            backend.live.set(Number(cwd), { finish, signal })
          })
        },
        async stop() {},
      }
    },
  },
}))

it('keeps work alive across cards, enforces the limit, and cancels without taking over the current card', async () => {
  backend.rows = Array.from({ length: 7 }, (_, i) => ({
    id: 'I' + (i + 1), number: i + 1, title: 'Issue ' + (i + 1), status: 'Inbox',
    projectItemId: null, recentComments: [], comments: [], body: '', labels: [], pulls: [], open: true,
    assignees: ['me'], url: 'https://github.com/', author: null,
    createdAt: '2026-10-01T00:00:00Z', updatedAt: '2026-12-05T00:00:00Z',
  }))
  const root = await mkdtemp(join(tmpdir(), 'goonder-app-test-'))
  const app = new Goonder(root, () => {}, async () => undefined)
  const shown = (view: View) => ({ id: view.issue!.id, comments: [], result: view.local?.result?.id })
  const research = () => app.command({ type: 'turn', kind: 'research', shown: shown(app.view()), prompt: 'Check the report' })
  try {
    await app.refresh()
    expect(app.view().issue?.number).toBe(1)
    await app.command({ type: 'turn', kind: 'followup', shown: shown(app.view()), prompt: 'Do the work' })
    expect(app.view().issue?.number).toBe(2)
    for (let i = 0; i < 4; i++) await research()
    await vi.waitFor(() => expect([...backend.live.keys()]).toEqual([1, 2]))
    expect(app.view().issue?.number).toBe(6)
    await expect(research()).rejects.toThrow('queue is full')
    expect(app.view().issue?.number).toBe(6)
    const cancel = (n: number) => app.command({ type: 'cancel', id: app.view().activity.find(j => j.number === n)!.id })
    await cancel(4)
    await cancel(2)
    expect(backend.live.get(2)?.signal.aborted).toBe(true)
    expect([...backend.live.keys()]).toEqual([1, 2])
    backend.live.get(2)!.finish()
    await vi.waitFor(() => expect([...backend.live.keys()]).toEqual([1, 3]))
    backend.live.get(1)!.finish()
    await vi.waitFor(() => expect([...backend.live.keys()]).toEqual([3, 5]))
    expect(app.view().issue?.number).toBe(6)
    await app.command({ type: 'next', shown: shown(app.view()) })
    expect(app.view().issue?.number).toBe(1)
    expect(app.view().local?.turns?.at(-1)?.answer).toBe('Issue 1 result')
    await app.command({ type: 'snooze', shown: shown(app.view()), until: Date.now() + 86_400_000 })
    expect(app.view().issue?.number).not.toBe(1)
    const stopping = app.stop()
    for (const job of backend.live.values()) job.finish()
    await stopping
    const restart = new Goonder(root, () => {}, async () => undefined)
    await restart.refresh()
    expect(restart.view().issue?.number).not.toBe(1)
  } finally {
    const stopping = app.stop()
    for (const job of backend.live.values()) job.finish()
    await stopping
    await rm(root, { recursive: true, force: true })
  }
})

it('replies, moves to Ready with an explicit one-day snooze, and wakes on another person’s reply', async () => {
  const root = await mkdtemp(join(tmpdir(), 'goonder-ready-test-'))
  backend.rows = [1, 2].map(number => ({
    id: 'I' + number, number, title: 'Issue ' + number, status: 'Inbox', projectItemId: 'item',
    recentComments: [], comments: [], body: '', labels: [], pulls: [], open: true,
    assignees: ['me'], url: 'https://github.com/', author: null,
    createdAt: '2026-10-01T00:00:00Z', updatedAt: '2026-12-05T00:00:00Z',
  }))
  const app = new Goonder(root, () => {}, async () => undefined)
  const shown = (view: View) => ({ id: view.issue!.id, comments: view.issue!.comments.map(c => c.id) })
  try {
    await app.refresh()
    const result = await app.command({
      type: 'triage', shown: shown(app.view()), body: 'Ready for implementation.',
      outcome: { kind: 'move', status: 'Ready' }, snoozeHours: 24,
    })
    expect(result.issue?.number).toBe(2)
    expect(result.counts.snoozed).toBe(1)
    expect(backend.rows[0]).toMatchObject({ open: true, status: 'Ready' })
    const state = JSON.parse(await readFile(join(root, 'state.json'), 'utf8'))
    const local = Object.values(state.spaces)[0] as { issues: Record<string, { snooze: { until: number }; lastAction: number }> }
    expect(local.issues.I1.snooze.until - local.issues.I1.lastAction).toBe(86_400_000)
    backend.lag = true
    await app.refresh()
    expect(app.view().counts.snoozed).toBe(1)
    backend.lag = false
    await app.command({ type: 'next', shown: shown(app.view()) })
    expect(app.view().issue).toBeUndefined()
    const reply = { id: 'reply', author: { login: 'jbg', bot: false }, createdAt: new Date(Date.now() + 1000).toISOString(),
      url: 'https://github.com/', body: 'I have a question.' }
    backend.rows[0].comments.push(reply)
    backend.rows[0].recentComments.push(reply)
    await app.refresh()
    expect(app.view().issue?.number).toBe(1)
    expect(app.view().counts.snoozed).toBe(0)
  } finally {
    backend.lag = false
    await app.stop()
    await rm(root, { recursive: true, force: true })
  }
})

it('sends a plain reply without advancing, allows a move with no snooze, and snoozes a reply without a move', async () => {
  const root = await mkdtemp(join(tmpdir(), 'goonder-reply-snooze-'))
  backend.rows = [1, 2].map(number => ({
    id: 'I' + number, number, title: 'Issue ' + number, status: 'Inbox', projectItemId: 'item',
    recentComments: [], comments: [], body: '', labels: [], pulls: [], open: true,
    assignees: ['me'], url: 'https://github.com/', author: null,
    createdAt: '2026-10-01T00:00:00Z', updatedAt: '2026-12-05T00:00:00Z',
  }))
  const app = new Goonder(root, () => {}, async () => undefined)
  const shown = () => ({ id: app.view().issue!.id, comments: app.view().issue!.comments.map(c => c.id) })
  try {
    await app.refresh()
    const replied = await app.command({ type: 'triage', shown: shown(), body: 'Thanks!',
      outcome: { kind: 'leave' }, snoozeHours: 0 })
    expect(replied.issue?.number).toBe(1)
    expect(replied.counts.snoozed).toBe(0)
    const moved = await app.command({ type: 'triage', shown: shown(), body: 'Ready now.',
      outcome: { kind: 'move', status: 'Ready' }, snoozeHours: 0 })
    expect(moved.issue?.number).toBe(2)
    expect(moved.counts.snoozed).toBe(0)
    expect(backend.rows[0].status).toBe('Ready')
    const snoozed = await app.command({ type: 'triage', shown: shown(), body: 'I’ll follow up.',
      outcome: { kind: 'leave' }, snoozeHours: 72 })
    expect(snoozed.issue).toBeUndefined()
    expect(snoozed.counts.snoozed).toBe(1)
    expect(backend.rows[1].status).toBe('Inbox')
    expect(backend.rows[1].comments.map(c => c.body)).toEqual(['I’ll follow up.'])
    const refreshed = await app.command({ type: 'refresh' })
    expect(refreshed.issue?.number).toBe(1)
    expect(refreshed.counts.snoozed).toBe(1)
  } finally {
    await app.stop()
    await rm(root, { recursive: true, force: true })
  }
})

it('refetches the queue and clears Next skips only on manual refresh, keeping snoozed issues out', async () => {
  const root = await mkdtemp(join(tmpdir(), 'goonder-refresh-test-'))
  backend.rows = [1, 2, 3].map(number => ({
    id: 'I' + number, number, title: 'Issue ' + number, status: 'Inbox', projectItemId: 'item',
    recentComments: [], comments: [], body: '', labels: [], pulls: [], open: true,
    assignees: ['me'], url: 'https://github.com/', author: null,
    createdAt: '2026-10-01T00:00:00Z', updatedAt: '2026-12-05T00:00:00Z',
  }))
  const app = new Goonder(root, () => {}, async () => undefined)
  const shown = () => ({ id: app.view().issue!.id, comments: [] })
  try {
    await app.refresh()
    await app.command({ type: 'snooze', shown: shown(), until: Date.now() + 86_400_000 })
    await app.command({ type: 'next', shown: shown() })
    await app.refresh()
    expect(app.view().issue?.number).toBe(3)
    expect(app.view().counts.skipped).toBe(1)
    backend.rows[2].open = false
    backend.rows.push({ ...backend.rows[2], open: true, id: 'I4', number: 4 })
    const refreshed = await app.command({ type: 'refresh' })
    expect(refreshed.issue?.number).toBe(2)
    expect(refreshed.counts).toEqual({ assigned: 3, ready: 2, snoozed: 1, skipped: 0 })
    const advanced = await app.command({ type: 'next', shown: shown() })
    expect(advanced.issue?.number).toBe(4)
  } finally {
    await app.stop()
    await rm(root, { recursive: true, force: true })
  }
})

it('offers a snoozed issue with a new reply during an active pass, then returns to the interrupted card', async () => {
  const root = await mkdtemp(join(tmpdir(), 'goonder-reply-priority-'))
  backend.rows = [1, 2, 3].map(number => ({
    id: 'I' + number, number, title: 'Issue ' + number, status: 'Inbox', projectItemId: 'item',
    recentComments: [], comments: [], body: '', labels: [], pulls: [], open: true,
    assignees: ['me'], url: 'https://github.com/', author: null,
    createdAt: '2026-10-01T00:00:00Z', updatedAt: '2026-12-05T00:00:00Z',
  }))
  const app = new Goonder(root, () => {}, async () => undefined)
  const shown = () => ({ id: app.view().issue!.id, comments: app.view().issue!.comments.map(c => c.id) })
  try {
    await app.refresh()
    await app.command({ type: 'snooze', shown: shown(), until: Date.now() + 86_400_000 })
    expect(app.view().issue?.number).toBe(2)
    const reply = (id: string, delay: number) => ({
      id, author: { login: 'teammate', bot: false }, createdAt: new Date(Date.now() + delay).toISOString(),
      url: 'https://github.com/', body: 'Following up.',
    })
    const addReply = (index: number, id: string, delay: number) => {
      const row = backend.rows[index]
      const comment = reply(id, delay)
      row.comments.push(comment)
      row.recentComments.push(comment)
    }
    addReply(0, 'wakeup', 1_000)
    await app.refresh()
    expect(app.view().issue?.number).toBe(2)
    expect(app.view().counts.snoozed).toBe(0)
    expect(app.view().newReply?.number).toBe(1)
    const view = await app.command({ type: 'openReply', current: 'I2', target: 'I1' })
    expect(view.issue?.number).toBe(1)
    expect(view.issue?.comments.map(c => c.id)).toEqual(['wakeup'])
    expect(view.newReply).toBeUndefined()
    const resumed = await app.command({ type: 'next', shown: shown() })
    expect(resumed.issue?.number).toBe(2)
    expect(resumed.newReply).toBeUndefined()
    addReply(0, 'another', 2_000)
    await app.refresh()
    expect(app.view().newReply?.number).toBe(1)
  } finally {
    await app.stop()
    await rm(root, { recursive: true, force: true })
  }
})
