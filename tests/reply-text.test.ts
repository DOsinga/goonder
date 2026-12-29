import { expect, it } from 'vitest'
import type { IssueDetail } from '../src/shared/types'
import { insertMention, markdownLink, mentionAtCursor, mentionCandidates } from '../src/renderer/reply-text'

it('completes core team and discussion logins without duplicating people or leaving a partial username', () => {
  const issue = {
    author: { login: 'Reporter', bot: false }, assignees: ['Core'],
    comments: [
      { author: { login: 'CORE', bot: false } },
      { author: { login: 'reviewer', bot: false } },
    ],
  } as IssueDetail
  expect(mentionCandidates(issue, ['core', 'maintainer'], '').map(c => [c.login, c.core])).toEqual([
    ['core', true], ['maintainer', true], ['Reporter', false], ['reviewer', false],
  ])
  expect(mentionCandidates(issue, ['core'], 're').map(c => c.login)).toEqual(['Reporter', 'reviewer', 'core'])
  const text = 'Thanks @rev-old, that helps'
  const range = mentionAtCursor(text, 'Thanks @rev'.length)!
  expect(insertMention(text, range, 'reviewer')).toEqual({ text: 'Thanks @reviewer, that helps', cursor: 16 })
  expect(mentionAtCursor('mail@example', 12)).toBeNull()
  expect(mentionAtCursor('https://github.com/@abc', 23)).toBeNull()
})

it('creates GitHub Markdown links without treating the label as markup or accepting unsafe URLs', () => {
  expect(markdownLink('See [the docs]', 'https://example.com/a_(b)')).toBe('[' +
    'See \\[the docs\\]](<https://example.com/a_(b)>)')
  expect(markdownLink('https://example.com', 'https://example.com')).toBe('https://example.com')
  expect(markdownLink('docs', 'javascript:alert(1)')).toBeUndefined()
  expect(markdownLink('docs', 'See https://example.com')).toBeUndefined()
})
