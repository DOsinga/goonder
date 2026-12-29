import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { parseTopGooseHistory, TopGoose } from '../src/main/top-goose'

it('matches only local issue bindings for the active account and repo, in either app folder', async () => {
  const root = await mkdtemp(join(tmpdir(), 'goonder-top-goose-'))
  const row = { host: 'github.com', repo: 'aaif-goose/goose', account: 'DOsinga', issueNodeId: 'I_42', sessionId: 'abc-123' }
  const write = async (folder: string, sessions: Record<string, unknown>) => {
    await mkdir(join(root, folder))
    await writeFile(join(root, folder, 'issue-sessions.json'), JSON.stringify({ sessions }))
  }
  try {
    await write('top-goose', {
      newer: { ...row, sessionId: 'new-session', lastUsedAt: '2026-12-10T12:00:00Z' },
      pr: { ...row, issueNodeId: 'PR_43', kind: 'pullRequest' },
      otherAccount: { ...row, issueNodeId: 'I_44', account: 'someone-else' },
      otherRepo: { ...row, issueNodeId: 'I_45', repo: 'example/repo' },
      otherHost: { ...row, issueNodeId: 'I_46', host: 'example.com' },
      badSession: { ...row, issueNodeId: 'I_47', sessionId: '--bad arg' },
    })
    await write('Top Goose', {
      older: { ...row, lastUsedAt: '2026-12-09T12:00:00Z' },
      legacy: { ...row, issueNodeId: 'I_48' },
    })
    const links = await new TopGoose(root).bindings('dosinga', 'AAIF-Goose/Goose')
    expect([...links.entries()]).toEqual([
      ['I_42', { id: 'new-session', updatedAt: '2026-12-10T12:00:00Z' }],
      ['I_48', { id: 'abc-123', updatedAt: undefined }],
    ])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

it('restores visible conversation text without replaying embedded GitHub context or tools', () => {
  const word = (text: string) => ({ type: 'text', text })
  const result = parseTopGooseHistory(JSON.stringify({ conversation: [
    { role: 'user', content: [word('Instructions\n<top-goose-prompt>\n' +
      JSON.stringify({ githubContext: 'untrusted issue body', userMessage: 'Check the report.' }) + '\n</top-goose-prompt>')] },
    { role: 'assistant', content: [{ type: 'thinking', text: 'hidden reasoning' }, word('I verified it.')] },
    { role: 'user', content: [{ type: 'toolResponse' }] },
    { role: 'assistant', metadata: { userVisible: false }, content: [word('hidden context')] },
    { role: 'user', content: [word('<github-context>\nissue context\n\nThe user said:\n\n<user-message>\nWhat next?\n</user-message>')] },
    { role: 'assistant', content: [word('Fix the test.')] },
  ] }))
  expect(result).toEqual([
    { role: 'user', text: 'Check the report.' },
    { role: 'assistant', text: 'I verified it.' },
    { role: 'user', text: 'What next?' },
    { role: 'assistant', text: 'Fix the test.' },
  ])
})
