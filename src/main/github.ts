import { DAY, type Board, type Comment, type Issue, type IssueDetail, type Settings } from '../shared/types'
import { run } from './shell'

type Page<T> = { nodes: T[]; pageInfo: { hasNextPage: boolean; endCursor: string | null }; totalCount: number }
type Author = { login: string; __typename: string } | null
type GHComment = Omit<Comment, 'author'> & { author: Author }
type Item = { id: string; project: { id: string }; fieldValueByName: { name?: string } | null }
type GHIssue = Omit<Issue, 'author' | 'assignees' | 'status' | 'projectItemId' | 'recentComments'> & {
  author: Author; assignees: { nodes: { login: string }[] }; projectItems: Page<Item>
  comments: Page<GHComment>; body: string; closed: boolean; labels: { nodes: { name: string }[] }
}
const page = 'pageInfo { hasNextPage endCursor }'
const author = 'author { login __typename }'
const comment = `id ${author} body createdAt url`
const item = 'id project { id } fieldValueByName(name:"Status") { ... on ProjectV2ItemFieldSingleSelectValue { name } }'
const issue = `id number title url createdAt updatedAt ${author}
  assignees(first: 50) { nodes { login } }
  projectItems(first: 15) { ${page} nodes { ${item} } }`
const pull = 'id number title url state'
const actor = (a: Author) => a && { login: a.login, bot: a.__typename === 'Bot' || /\[bot\]$/i.test(a.login) }
const asComment = (c: GHComment): Comment => ({ ...c, author: actor(c.author) })

export class GitHubError extends Error {
  constructor(message: string, public status: number) { super(message) }
}

export class GitHub {
  private token?: string
  private owner: string
  private name: string
  constructor(readonly settings: Settings) {
    ;[this.owner, this.name] = settings.repo.split('/')
  }

  private async request<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
    try {
      this.token ??= await run('gh', ['auth', 'token', '--hostname', 'github.com'])
    } catch {
      throw new Error('GitHub sign-in required. Run gh auth login in Terminal, then refresh.')
    }
    const res = await fetch('https://api.github.com' + path, {
      method,
      headers: {
        Authorization: 'Bearer ' + this.token,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'Goonder',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    })
    const response = await res.json()
    if (!res.ok) {
      if (res.status === 401) this.token = undefined
      throw new GitHubError(response.message || res.statusText, res.status)
    }
    return response as T
  }

  private async graphql<T>(query: string, variables: Record<string, unknown>): Promise<T> {
    const result = await this.request<{ data: T; errors?: { message: string }[] }>(
      '/graphql', 'POST', { query, variables },
    )
    if (result.errors?.length) throw new GitHubError(result.errors.map(e => e.message).join('; '), 400)
    return result.data
  }

  async viewer(): Promise<string> {
    const response = await this.request<{ login: string }>('/user')
    return response.login
  }

  async board(): Promise<Board> {
    const result = await this.graphql<{
      repositoryOwner: { projectV2: { id: string; title: string; field: { id: string; options: Board['statuses'] } } | null } | null
    }>(`query ($owner:String!, $number:Int!) {
      repositoryOwner(login:$owner) {
        ... on Organization { projectV2(number:$number) { ...board } }
        ... on User { projectV2(number:$number) { ...board } }
      }
    } fragment board on ProjectV2 {
      id title field(name:"Status") { ... on ProjectV2SingleSelectField { id options { id name } } }
    }`, { owner: this.settings.projectOwner, number: this.settings.projectNumber })
    const project = result.repositoryOwner?.projectV2
    if (!project?.field?.id) throw new Error('Cannot read the project or its Status field. Check Settings and your GitHub project scope (gh auth refresh -s project).')
    const statuses = project.field.options
    const missing = [this.settings.inbox, this.settings.needsInfo].filter(name => !statuses.some(s => s.name === name))
    if (missing.length) throw new Error('The board has no status named ' + missing.join(', ') + '. Check Settings.')
    return { id: project.id, title: project.title, statusFieldId: project.field.id, statuses }
  }

  private async findItem(id: string, board: Board, initial: Page<Item>): Promise<Item | undefined> {
    let items = initial
    for (;;) {
      const match = items.nodes.find(row => row.project.id === board.id)
      if (match || !items.pageInfo.hasNextPage) return match
      const result = await this.graphql<{ node: { projectItems: Page<Item> } }>(`query ($id:ID!,$after:String) {
        node(id:$id) { ... on Issue {
          projectItems(first:50, after:$after) { ${page} nodes { ${item} } }
        } }
      }`, { id, after: items.pageInfo.endCursor })
      items = result.node.projectItems
    }
  }

  private async row(raw: GHIssue, board: Board): Promise<Issue> {
    const found = await this.findItem(raw.id, board, raw.projectItems)
    return {
      id: raw.id, number: raw.number, title: raw.title, url: raw.url,
      createdAt: raw.createdAt, updatedAt: raw.updatedAt, author: actor(raw.author),
      assignees: raw.assignees.nodes.map(a => a.login),
      status: found?.fieldValueByName?.name ?? null, projectItemId: found?.id ?? null,
      recentComments: raw.comments.nodes.map(asComment),
    }
  }

  async assigned(viewer: string, board: Board, waitingSince: (id: string) => number | undefined): Promise<Issue[]> {
    let after: string | null = null
    const rows: Issue[] = []
    do {
      const result: { repository: { issues: Page<GHIssue> } | null } = await this.graphql(`query (
        $owner:String!, $name:String!, $viewer:String!, $after:String
      ) {
        repository(owner:$owner,name:$name) {
          issues(first:50, after:$after, filterBy:{states:[OPEN],assignee:$viewer}) {
            ${page} nodes { ${issue} comments(last:20) { totalCount nodes { ${comment} } } }
          }
        }
      }`, { owner: this.owner, name: this.name, viewer, after })
      if (!result.repository) throw new Error('Could not find ' + this.settings.repo)
      const connection: Page<GHIssue> = result.repository.issues
      const batch = await Promise.all(connection.nodes.map(async raw => {
        const row = await this.row(raw, board)
        const since = Math.min(Date.now() - 7 * DAY, waitingSince(row.id) ?? Infinity)
        if (raw.comments.totalCount > row.recentComments.length &&
            Date.parse(row.recentComments[0]?.createdAt ?? '') >= since) {
          row.recentComments = await this.comments(row.number, since)
        }
        return row
      }))
      rows.push(...batch)
      after = connection.pageInfo.hasNextPage ? connection.pageInfo.endCursor : null
    } while (after)
    return rows
  }

  private async comments(number: number, since?: number): Promise<Comment[]> {
    type RestComment = { node_id: string; user: { login: string; type: string } | null; body: string; created_at: string; html_url: string }
    const comments: Comment[] = []
    const cutoff = since === undefined ? '' : '&since=' + encodeURIComponent(new Date(since).toISOString())
    for (let offset = 1; ; offset++) {
      const batch = await this.request<RestComment[]>(this.issuePath(number) +
        '/comments?per_page=100&page=' + offset + cutoff)
      comments.push(...batch.map(c => ({
        id: c.node_id, body: c.body, createdAt: c.created_at, url: c.html_url,
        author: c.user && { login: c.user.login, bot: c.user.type === 'Bot' || /\[bot\]$/i.test(c.user.login) },
      })))
      if (batch.length < 100) return comments
    }
  }

  private async linkedPulls(number: number, pulls: Page<IssueDetail['pulls'][number] & { id: string }>,
    timeline: Page<{ source?: IssueDetail['pulls'][number] & { id: string }; subject?: IssueDetail['pulls'][number] & { id: string } }>,
  ) {
    const found = new Map(pulls.nodes.map(p => [p.id, p]))
    for (const event of timeline.nodes) {
      const p = event.source?.id ? event.source : event.subject
      if (p?.id) found.set(p.id, p)
    }
    for (let after = pulls.pageInfo.hasNextPage ? pulls.pageInfo.endCursor : null; after;) {
      const result: { repository: { issue: { closedByPullRequestsReferences: typeof pulls } } } =
        await this.graphql(`query ($owner:String!, $name:String!, $number:Int!, $after:String!) {
          repository(owner:$owner,name:$name) { issue(number:$number) {
            closedByPullRequestsReferences(first:100, after:$after, includeClosedPrs:true) { ${page} nodes { ${pull} } }
          } }
        }`, { owner: this.owner, name: this.name, number, after })
      const next = result.repository.issue.closedByPullRequestsReferences
      for (const p of next.nodes) found.set(p.id, p)
      after = next.pageInfo.hasNextPage ? next.pageInfo.endCursor : null
    }
    return [...found.values()]
  }

  async detail(number: number, board: Board): Promise<IssueDetail> {
    type Pull = IssueDetail['pulls'][number] & { id: string }
    type Result = { repository: { issue: GHIssue & {
      closedByPullRequestsReferences: Page<Pull>
      timelineItems: Page<{ source?: Pull; subject?: Pull }>
    } | null } | null }
    const [result, comments] = await Promise.all([
      this.graphql<Result>(`query ($owner:String!, $name:String!, $number:Int!) {
        repository(owner:$owner,name:$name) { issue(number:$number) {
          ${issue} body closed labels(first:100) { nodes { name } }
          closedByPullRequestsReferences(first:100, includeClosedPrs:true) { ${page} nodes { ${pull} } }
          timelineItems(last:100, itemTypes:[CROSS_REFERENCED_EVENT, CONNECTED_EVENT]) { nodes {
            ... on CrossReferencedEvent { source { ... on PullRequest { ${pull} } } }
            ... on ConnectedEvent { subject { ... on PullRequest { ${pull} } } }
          } }
          comments(last:1) { nodes { ${comment} } }
        } }
      }`, { owner: this.owner, name: this.name, number }),
      this.comments(number),
    ])
    const raw = result.repository?.issue
    if (!raw) throw new Error('Could not find issue #' + number)
    return {
      ...await this.row(raw, board), recentComments: comments, body: raw.body, open: !raw.closed,
      labels: raw.labels.nodes.map(l => l.name), comments,
      pulls: await this.linkedPulls(number, raw.closedByPullRequestsReferences, raw.timelineItems),
    }
  }

  private issuePath(number: number) { return '/repos/' + this.settings.repo + '/issues/' + number }

  async comment(number: number, body: string): Promise<number> {
    const posted = await this.request<{ created_at: string }>(this.issuePath(number) + '/comments', 'POST', { body })
    return Date.parse(posted.created_at)
  }

  async findPostedComment(number: number, viewer: string, body: string, startedAt: number) {
    const comments = await this.comments(number, startedAt - 3000)
    const match = comments.find(c => c.author?.login.toLowerCase() === viewer.toLowerCase() &&
      c.body.trim() === body.trim() && Date.parse(c.createdAt) >= startedAt - 1500)
    return match ? Date.parse(match.createdAt) : undefined
  }

  async close(number: number, reason: 'completed' | 'not_planned'): Promise<void> {
    await this.request(this.issuePath(number), 'PATCH', { state: 'closed', state_reason: reason })
  }

  async assign(number: number, login: string): Promise<void> {
    const updated = await this.request<{ assignees: { login: string }[] }>(this.issuePath(number), 'PATCH', { assignees: [login] })
    if (updated.assignees.length !== 1 || updated.assignees[0].login.toLowerCase() !== login.toLowerCase()) {
      throw new Error('GitHub did not assign the issue to @' + login + '. Check that they can be assigned in this repository.')
    }
  }

  async move(id: string, itemId: string | null, board: Board, name: string): Promise<string> {
    const optionId = board.statuses.find(s => s.name === name)?.id
    if (!optionId) throw new Error('Status no longer exists: ' + name)
    if (!itemId) {
      const added = await this.graphql<{ addProjectV2ItemById: { item: { id: string } } }>(`mutation ($projectId:ID!, $contentId:ID!) {
        addProjectV2ItemById(input:{projectId:$projectId,contentId:$contentId}) { item { id } }
      }`, { projectId: board.id, contentId: id })
      itemId = added.addProjectV2ItemById.item.id
    }
    await this.graphql(`mutation ($projectId:ID!, $itemId:ID!, $fieldId:ID!, $optionId:String!) {
      updateProjectV2ItemFieldValue(input:{projectId:$projectId,itemId:$itemId,fieldId:$fieldId,value:{singleSelectOptionId:$optionId}}) {
        projectV2Item { id }
      }
    }`, { projectId: board.id, itemId, fieldId: board.statusFieldId, optionId })
    return itemId
  }
}
