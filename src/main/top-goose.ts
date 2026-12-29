import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import type { PreviousMessage } from '../shared/types'
import { gooseBinary } from './acp'
import { loginEnv, run } from './shell'

const binding = z.object({
  host: z.string().toLowerCase(),
  account: z.string().toLowerCase(),
  repo: z.string().toLowerCase(),
  issueNodeId: z.string(),
  kind: z.enum(['issue', 'pullRequest']).default('issue'),
  sessionId: z.string().regex(/^[\w-]+$/),
  lastUsedAt: z.string().optional(),
  createdAt: z.string().optional(),
})
const store = z.object({ sessions: z.record(z.string(), z.unknown()) })
type Link = { id: string; updatedAt?: string }
const messages = z.object({
  conversation: z.array(z.object({
    role: z.string(),
    content: z.array(z.object({ type: z.string(), text: z.string().optional() })),
    metadata: z.object({ userVisible: z.boolean().optional() }).optional(),
  })).nullish(),
})

export class TopGoose {
  constructor(private appData: string) {}

  async bindings(account: string, repo: string) {
    const sources = await Promise.all(['top-goose', 'Top Goose'].map(async name => {
      try {
        const file = await readFile(join(this.appData, name, 'issue-sessions.json'), 'utf8')
        return Object.values(store.parse(JSON.parse(file)).sessions)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
          console.warn('Could not read the Top Goose issue-session bindings:', name)
        }
        return []
      }
    }))
    const links = new Map<string, Link>()
    for (const value of sources.flat()) {
      const parsed = binding.safeParse(value)
      if (!parsed.success) continue
      const row = parsed.data
      if (row.host !== 'github.com' || row.account !== account.toLowerCase() ||
          row.repo !== repo.toLowerCase() || row.kind !== 'issue' || row.issueNodeId.startsWith('PR_')) continue
      const updatedAt = row.lastUsedAt ?? row.createdAt
      const previous = links.get(row.issueNodeId)
      if (!previous || (updatedAt ?? '') > (previous.updatedAt ?? '')) {
        links.set(row.issueNodeId, { id: row.sessionId, updatedAt })
      }
    }
    return links
  }

  async history(id: string, executable: string): Promise<PreviousMessage[]> {
    const binary = gooseBinary(executable, await loginEnv())
    try {
      const json = await run(binary, ['session', 'export', '--session-id', id, '--format', 'json'], { timeout: 15_000 })
      return parseTopGooseHistory(json)
    } catch {
      throw new Error('Could not read the saved Top Goose conversation. Check that it still exists in Goose and that Goonder uses the same Goose installation.')
    }
  }
}

export function parseTopGooseHistory(json: string): PreviousMessage[] {
  const { conversation } = messages.parse(JSON.parse(json))
  return (conversation ?? []).flatMap(message => {
    if (message.metadata?.userVisible === false || (message.role !== 'user' && message.role !== 'assistant')) return []
    const content = message.content.filter(block => block.type === 'text').map(block => block.text ?? '').join('\n\n')
    if (!content.trim()) return []
    return [{ role: message.role, text: message.role === 'user' ? visiblePrompt(content) : content }]
  })
}

function visiblePrompt(text: string): string {
  const start = '<top-goose-prompt>\n'
  const index = text.indexOf(start)
  const end = text.lastIndexOf('\n</top-goose-prompt>')
  if (index >= 0 && end > index) {
    try {
      const value = JSON.parse(text.slice(index + start.length, end)) as { userMessage?: unknown } | null
      if (typeof value?.userMessage === 'string') return value.userMessage
    } catch {}
    return '[Top Goose prompt unavailable]'
  }
  if (text.startsWith('<github-context>')) {
    const marker = '\n\nThe user said:\n\n<user-message>\n'
    const user = text.lastIndexOf(marker)
    const close = text.lastIndexOf('\n</user-message>')
    return user >= 0 && close > user ? text.slice(user + marker.length, close) : '[Top Goose prompt unavailable]'
  }
  return text
}
