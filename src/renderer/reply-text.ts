import type { IssueDetail } from '../shared/types'

export function mentionAtCursor(text: string, cursor: number) {
  const part = text.slice(0, cursor).match(/(?:^|[\s([{,;:])@([a-z0-9-]*)$/i)
  if (!part) return null
  const query = part[1]
  const tail = text.slice(cursor).match(/^[a-z0-9-]*/i)![0]
  return { start: cursor - query.length - 1, end: cursor + tail.length, query }
}

export function mentionCandidates(issue: IssueDetail, core: string[], query: string) {
  const logins = new Map<string, { login: string; core: boolean }>()
  const add = (login: string | undefined, core: boolean) => {
    if (!login || !/^[a-z0-9-]+$/i.test(login)) return
    const key = login.toLowerCase()
    if (!logins.has(key)) logins.set(key, { login, core })
  }
  for (const login of core) add(login, true)
  for (const login of [issue.author?.login, ...issue.assignees, ...issue.comments.map(c => c.author?.login)]) {
    add(login, false)
  }
  const needle = query.toLowerCase()
  const matches = [...logins.values()].filter(c => c.login.toLowerCase().includes(needle))
  return matches.sort((a, b) => Number(b.login.toLowerCase().startsWith(needle)) -
    Number(a.login.toLowerCase().startsWith(needle))).slice(0, 8)
}

export function insertMention(text: string, range: { start: number; end: number }, login: string) {
  const rest = text.slice(range.end)
  const mention = '@' + login + (!rest || !/^[\s.,;:!?)}\]]/.test(rest) ? ' ' : '')
  return { text: text.slice(0, range.start) + mention + rest, cursor: range.start + mention.length }
}

export function markdownLink(label: string, href: string) {
  const address = href.trim()
  if (/\s/.test(address)) return
  const url = URL.parse(address)
  if (!url || !['https:', 'http:'].includes(url.protocol)) return
  const title = label.trim().replace(/\s+/g, ' ')
  if (!title) return
  if (title === address) return address
  return '[' + title.replace(/[\\[\]`*_~]/g, '\\$&') + '](<' +
    url.href.replace(/</g, '%3C').replace(/>/g, '%3E') + '>)'
}
