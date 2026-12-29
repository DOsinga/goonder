import { z } from 'zod'

export const DAY = 86_400_000
export const statusSnoozeHours = (status: string, needsInfo: string) => status === needsInfo ? 120 : 24
export const DEFAULT_RESEARCH = "Check whether what this issue describes is correct. Show the evidence, explain what's likely happening, and suggest the smallest fix. Don't make changes or post to GitHub."
export const NO_REPLY = 'Closing this for now because we haven’t received the information needed to investigate. If you can provide those details, please reply so we can take another look.'
const login = z.string().regex(/^[\w-]+$/)
const text = z.string().trim().min(1)
const number = z.number().int().positive()
export const settingsSchema = z.object({
  repo: z.string().trim().regex(/^[\w-]+\/[\w.-]+$/)
    .refine(repo => !['.', '..'].includes(repo.split('/')[1]), 'Enter a GitHub repository as owner/name.'),
  projectOwner: login,
  projectNumber: number,
  inbox: text,
  needsInfo: text,
  coreTeam: z.array(login),
  goose: text,
})
export type Settings = z.infer<typeof settingsSchema>
export const DEFAULT_SETTINGS: Settings = {
  repo: 'aaif-goose/goose',
  projectOwner: 'aaif-goose',
  projectNumber: 1,
  inbox: 'Inbox',
  needsInfo: 'Needs info',
  coreTeam: ['DOsinga', 'filipkujawa', 'jbg', 'michaelneale', 'lifeizhou-ap', 'jamadeo'],
  goose: 'goose',
}

export type Actor = { login: string; bot: boolean }
export type Comment = { id: string; author: Actor | null; body: string; createdAt: string; url: string }
export type Issue = {
  id: string
  number: number
  title: string
  url: string
  createdAt: string
  updatedAt: string
  author: Actor | null
  assignees: string[]
  status: string | null
  projectItemId: string | null
  recentComments: Comment[]
}
export type IssueDetail = Issue & {
  body: string
  open: boolean
  labels: string[]
  comments: Comment[]
  pulls: { url: string; number: number; title: string; state: string }[]
}
export type Board = { id: string; title: string; statusFieldId: string; statuses: { id: string; name: string }[] }
export type Snooze = {
  until: number; since: number; status?: string; waitForReply?: boolean
  justMoved?: { from: string | null; until: number }
}
export type Worktree = { commit: string; branch: string; dirty: boolean; note?: string }
export type TurnKind = 'research' | 'followup' | 'draft'
export type RunStatus = 'queued' | 'running' | 'stopping' | 'done' | 'failed' | 'interrupted' | 'canceled'
export type Run = {
  id: string; kind: TurnKind; status: RunStatus; prompt: string; finishedAt?: number
  error?: string; worktree?: Worktree
}
export type Turn = { id: string; kind: TurnKind; prompt: string; answer: string; tool?: string }
export type PreviousMessage = { role: 'user' | 'assistant'; text: string }
export type IssueLocal = {
  snooze?: Snooze
  lastAction?: number
  seen?: string[]
  reviewed?: string
  result?: { id: string; finishedAt: number }
  run?: Run
  turns?: Turn[]
  draft?: { text: string; id: string }
  session?: { id: string; cwd: string; discussionIds: string[]; description: string }
}
const outcome = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('leave') }),
  z.object({ kind: z.literal('close'), reason: z.enum(['completed', 'not_planned']) }),
  z.object({ kind: z.literal('move'), status: text, hours: z.number().finite().positive().max(8760).optional() }),
])
const shown = z.object({ id: text, comments: z.array(z.string()), result: z.string().optional() })
export const commandSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('settings'), settings: settingsSchema }),
  z.object({ type: z.literal('refresh') }),
  z.object({ type: z.literal('newPass') }),
  z.object({ type: z.literal('next'), shown }),
  z.object({ type: z.literal('openReply'), current: text, target: text }),
  z.object({ type: z.literal('snooze'), shown, until: number }),
  z.object({ type: z.literal('triage'), shown, body: text.optional(), outcome, assignee: login.optional(),
    snoozeHours: z.number().finite().min(0).max(8760).optional() }),
  z.object({ type: z.literal('retryTriage'), shown }),
  z.object({ type: z.literal('finishTriage'), shown }),
  z.object({ type: z.literal('turn'), shown, kind: z.enum(['research', 'followup', 'draft']), prompt: text }),
  z.object({ type: z.literal('cancel'), id: text }),
  z.object({ type: z.literal('draftUsed'), id: text, draft: text }),
])
export type Command = z.infer<typeof commandSchema>
export type Shown = z.infer<typeof shown>
export type Triage = Extract<Command, { type: 'triage' }>
export type Pending = {
  action: Triage
  number: number
  completed: string[]
  postedAt?: number
  startedAt?: number
  attemptedReply?: boolean
}
export type View = {
  settings: Settings
  viewer?: string
  board?: Board
  issue?: IssueDetail
  newReply?: { id: string; number: number; at: number }
  topGoose?: { updatedAt?: string }
  local?: Omit<IssueLocal, 'session' | 'seen'>
  pending?: { completed: string[]; error?: string }
  activity: { id: string; number: number; title: string; status: RunStatus }[]
  counts: { ready: number; assigned: number; snoozed: number; skipped: number }
  waitingForReply?: boolean
  loading: boolean
  error?: string
}
export type Api = {
  snapshot(): Promise<View>
  topGooseHistory(issueId: string): Promise<PreviousMessage[]>
  command(command: Command): Promise<View>
  subscribe(listener: (view: View) => void): () => void
  open(url: string): Promise<void>
}
