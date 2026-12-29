import { DAY, type Comment, type Issue, type IssueLocal, type Settings } from '../shared/types'

export const active = (local?: IssueLocal) => ['queued', 'running', 'stopping'].includes(local?.run?.status ?? '')

function fromSomeoneElse(comment: Comment, viewer: string) {
  const author = comment.author
  return !!author && !author.bot && author.login.toLowerCase() !== viewer.toLowerCase()
}

export function unreadReplyAt(issue: Issue, local: IssueLocal, viewer: string, now: number) {
  const seen = new Set(local.seen)
  let latest = 0
  for (const comment of issue.recentComments) {
    const time = Date.parse(comment.createdAt)
    if (time >= now - 7 * DAY && time > latest && !seen.has(comment.id) && fromSomeoneElse(comment, viewer)) latest = time
  }
  return latest
}

export function snoozeState(issue: Issue, local: IssueLocal, viewer: string, now: number) {
  const snooze = local.snooze
  if (!snooze) return 'clear'
  if (snooze.status && snooze.status !== issue.status &&
      !(snooze.justMoved?.from === issue.status && snooze.justMoved.until > now)) return 'clear'
  if (issue.recentComments.some(c => Date.parse(c.createdAt) > snooze.since && fromSomeoneElse(c, viewer))) return 'clear'
  if (snooze.until > now) return 'hidden'
  return snooze.waitForReply ? 'no-reply' : 'clear'
}

export function rank(
  issues: Issue[], local: Record<string, IssueLocal>, skipped: Set<string>,
  viewer: string, settings: Settings, now: number,
) {
  const counts = { ready: 0, assigned: issues.length, snoozed: 0, skipped: 0 }
  const candidates = issues.flatMap(issue => {
    const state = local[issue.id] ?? {}
    const snoozed = snoozeState(issue, state, viewer, now) === 'hidden'
    if (snoozed) counts.snoozed++
    if (snoozed || active(state)) return []
    const fresh = state.result && state.reviewed !== state.result.id ? state.result.finishedAt : 0
    const reply = unreadReplyAt(issue, state, viewer, now)
    if (skipped.has(issue.id) && !fresh && !reply) {
      counts.skipped++
      return []
    }
    const since = state.lastAction ?? Date.parse(issue.createdAt)
    const score = now - since + (issue.status === settings.inbox ? 7 * DAY : 0)
    return [{ issue, fresh, reply, since, score }]
  })
  candidates.sort((a, b) => b.reply - a.reply || b.fresh - a.fresh || b.score - a.score ||
    a.since - b.since || a.issue.number - b.issue.number)
  counts.ready = candidates.length
  const first = candidates[0]
  return { issues: candidates.map(row => row.issue), counts,
    newestReply: first?.reply ? { id: first.issue.id, number: first.issue.number, at: first.reply } : undefined }
}
