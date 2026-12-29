import type { Pending } from '../shared/types'
import { GitHubError } from './github'

export async function applyTriage(
  pending: Pending,
  operations: {
    post(body: string): Promise<number>
    find(body: string, startedAt: number): Promise<number | undefined>
    move(status: string): Promise<unknown>
    close(reason: 'completed' | 'not_planned'): Promise<void>
    assign(login: string): Promise<void>
    save(): void
  },
) {
  const { action, completed } = pending
  if (action.body && !completed.includes('Reply posted')) {
    if (pending.attemptedReply) {
      pending.postedAt = await operations.find(action.body, pending.startedAt!)
      if (!pending.postedAt) throw new Error('GitHub did not confirm the earlier send. Check the thread before sending again. You can keep the confirmed changes and start a new reply if nothing posted.')
    } else {
      pending.startedAt = Date.now()
      pending.attemptedReply = true
      operations.save()
      try {
        pending.postedAt = await operations.post(action.body)
      } catch (error) {
        if (error instanceof GitHubError && error.status < 500 && error.status !== 408) {
          pending.attemptedReply = false
          operations.save()
        }
        throw error
      }
    }
    completed.push('Reply posted')
    operations.save()
  }
  if (action.outcome.kind === 'move' && !completed.includes('Status moved')) {
    await operations.move(action.outcome.status)
    completed.push('Status moved')
    operations.save()
  } else if (action.outcome.kind === 'close' && !completed.includes('Issue closed')) {
    await operations.close(action.outcome.reason)
    completed.push('Issue closed')
    operations.save()
  }
  if (action.assignee && !completed.includes('Assignee changed')) {
    await operations.assign(action.assignee)
    completed.push('Assignee changed')
    operations.save()
  }
}
