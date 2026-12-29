import { expect, it, vi } from 'vitest'
import type { Pending } from '../src/shared/types'
import { applyTriage } from '../src/main/triage'
import { GitHubError } from '../src/main/github'

function handoff(): Pending {
  return { number: 42, completed: [], action: {
    type: 'triage', shown: { id: 'issue', comments: [] }, body: 'Fixed in the linked PR.',
    outcome: { kind: 'move', status: 'Ready', hours: 24 }, assignee: 'teammate',
  } }
}

it('persists each successful step and resumes a failed handoff after restart without reposting', async () => {
  const pending = handoff()
  let saved = ''
  const operations = {
    post: vi.fn(async () => Date.now()), find: vi.fn(async () => undefined),
    move: vi.fn(async () => {}), close: vi.fn(async () => {}),
    assign: vi.fn(async () => {}).mockRejectedValueOnce(new Error('Permission denied')),
    save: () => { saved = JSON.stringify(pending) },
  }
  await expect(applyTriage(pending, operations)).rejects.toThrow('Permission denied')
  const restored = JSON.parse(saved) as Pending
  expect(restored.completed).toEqual(['Reply posted', 'Status moved'])
  await applyTriage(restored, operations)
  expect(restored.completed).toEqual(['Reply posted', 'Status moved', 'Assignee changed'])
  expect(operations.post).toHaveBeenCalledTimes(1)
  expect(operations.move).toHaveBeenCalledTimes(1)
  expect(operations.assign).toHaveBeenCalledTimes(2)
})

it('checks whether an ambiguous send arrived before attempting another write', async () => {
  const pending = handoff()
  const operations = {
    post: vi.fn(async () => Date.now()).mockRejectedValueOnce(new Error('Connection reset')),
    find: vi.fn(async (): Promise<number | undefined> => undefined),
    move: vi.fn(async () => {}), close: vi.fn(async () => {}), assign: vi.fn(async () => {}),
    save: vi.fn(),
  }
  await expect(applyTriage(pending, operations)).rejects.toThrow('Connection reset')
  expect(operations.move).not.toHaveBeenCalled()
  await expect(applyTriage(pending, operations)).rejects.toThrow('Check the thread')
  operations.find.mockResolvedValueOnce(Date.now())
  await applyTriage(pending, operations)
  expect(operations.post).toHaveBeenCalledTimes(1)
  expect(operations.move).toHaveBeenCalledTimes(1)
})

it('allows a reply to be retried when GitHub explicitly rejected it', async () => {
  const pending = handoff()
  const operations = {
    post: vi.fn(async () => Date.now()).mockRejectedValueOnce(new GitHubError('Too many requests', 429)),
    find: vi.fn(async () => undefined),
    move: vi.fn(async () => {}), close: vi.fn(async () => {}), assign: vi.fn(async () => {}),
    save: vi.fn(),
  }
  await expect(applyTriage(pending, operations)).rejects.toThrow('Too many requests')
  await applyTriage(pending, operations)
  expect(operations.post).toHaveBeenCalledTimes(2)
  expect(operations.find).not.toHaveBeenCalled()
})
