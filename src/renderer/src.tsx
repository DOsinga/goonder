import { memo, useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import Markdown from 'react-markdown'
import rehypeRaw from 'rehype-raw'
import rehypeSanitize from 'rehype-sanitize'
import remarkGfm from 'remark-gfm'
import { DAY, DEFAULT_RESEARCH, NO_REPLY, settingsSchema, statusSnoozeHours,
  type Api, type Command, type IssueDetail, type PreviousMessage, type Settings, type Shown, type Triage, type View } from '../shared/types'
import './style.css'
import { ReplyInput } from './reply-input'
import appIcon from '../shared/goonder.svg'

declare global { interface Window { goonder: Api } }

const api = window.goonder
type Send = (command: Command) => Promise<View | undefined>
const date = (stamp: string) => new Date(stamp).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
const age = (stamp: string) => {
  const days = Math.max(0, Math.floor((Date.now() - Date.parse(stamp)) / DAY))
  return days === 0 ? 'Today' : days + (days === 1 ? ' day old' : ' days old')
}
const snoozeDays = [1, 2, 3, 5, 7, 14, 30]
const active = (status?: string) => status === 'running' || status === 'queued' || status === 'stopping'
const open = (url: string) => { void api.open(url).catch(error => console.warn(error)) }

function Link({ href, children }: { href: string; children: ReactNode }) {
  return <a href={href} onClick={event => { event.preventDefault(); open(href) }}>{children}</a>
}

const Prose = memo(function Prose({ children, base = 'https://github.com/' }: { children: string; base?: string }) {
  return <div className="prose"><Markdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeRaw, rehypeSanitize]}
    components={{
      a: ({ href, children }) => {
        const url = href ? URL.parse(href, base) : null
        return url && ['https:', 'http:'].includes(url.protocol) ? <Link href={url.href}>{children}</Link> : <>{children}</>
      },
      img: ({ src, alt }) => {
        const url = src ? URL.parse(src, base) : null
        if (url?.protocol !== 'https:') return <span>{alt}</span>
        const github = url.hostname === 'github.com' || url.hostname.endsWith('.githubusercontent.com')
        return github ? <img src={url.href} alt={alt ?? ''} loading="lazy" referrerPolicy="no-referrer" />
          : <Link href={url.href}>{alt || 'Open external image'}</Link>
      },
    }}>{children}</Markdown></div>
})

function App() {
  const [view, setView] = useState<View>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [settings, setSettings] = useState(false)
  const [activity, setActivity] = useState(false)
  const [replies, setReplies] = useState<Record<string, string>>({})
  const [editing, setEditing] = useState(false)
  const locked = useRef(false)
  const offeredReply = useRef('')
  useEffect(() => {
    let sawUpdate = false
    const unsubscribe = api.subscribe(next => { sawUpdate = true; setView(next) })
    void api.snapshot().then(next => { if (!sawUpdate) setView(next) }).catch(e => setError(e.message))
    return unsubscribe
  }, [])
  const send: Send = useCallback(async command => {
    if (locked.current) return
    locked.current = true
    setBusy(true)
    setError('')
    try {
      const next = await api.command(command)
      setView(next)
      return next
    } catch (e) {
      setError((e as Error).message.replace(/^Error invoking remote method '[^']+': Error: /, ''))
    } finally {
      setBusy(false)
      locked.current = false
    }
  }, [])
  const counts = view?.counts
  const currentId = view?.issue?.id
  const incoming = view?.newReply
  const replyId = incoming?.id
  const replyAt = incoming?.at
  useEffect(() => {
    if (busy || settings || editing || !currentId || !replyId) return
    const key = currentId + ':' + replyId + ':' + replyAt
    if (offeredReply.current === key) return
    offeredReply.current = key
    void send({ type: 'openReply', current: currentId, target: replyId })
  }, [busy, settings, editing, currentId, replyId, replyAt, send])
  return <>
    <header className="topbar">
      <div className="identity"><img className="logo" src={appIcon} alt="" /> Goonder</div>
      <div className="workspace">{view?.settings.repo} {view?.viewer && <span>· @{view.viewer}</span>}</div>
      <div className="top-actions">
        <div className="activity">
          <button type="button" aria-expanded={activity} onClick={() => setActivity(v => !v)}>
            Goose activity{view?.activity.length ? ' · ' + view.activity.length : ''}
          </button>
          {activity && <div className="activity-popover">
            <strong>Background work</strong>
            {view?.activity.length ? view.activity.map(job => <div className="job" key={job.id}>
              <span><b>#{job.number}</b> {job.title}<small>{job.status}</small></span>
              <button disabled={busy || job.status === 'stopping'} onClick={() => void send({ type: 'cancel', id: job.id })}>Cancel</button>
            </div>) : <p className="quiet">No queued or running jobs.</p>}
          </div>}
        </div>
        {incoming && currentId && !settings &&
          <button type="button" className="new-reply" disabled={busy}
            onClick={() => void send({ type: 'openReply', current: currentId, target: incoming.id })}>
            New reply on #{incoming.number}
          </button>}
        <button type="button" disabled={busy} onClick={() => void send({ type: 'refresh' })}
          title="Refetch GitHub and restart the queue">↻ <span>Refresh</span></button>
        <button type="button" onClick={() => setSettings(v => !v)}>{settings ? 'Back to issue' : 'Settings'}</button>
      </div>
    </header>
    {error && <div className="banner error" role="alert">{error}<button onClick={() => setError('')}>Dismiss</button></div>}
    {view?.error && <div className="banner error" role="alert">{view.error}</div>}
    {settings && view ? <SettingsPane settings={view.settings} busy={busy} onSave={async value => {
      const next = await send({ type: 'settings', settings: value })
      if (next && !next.error) setSettings(false)
    }} /> : view?.issue ? <Card key={view.issue.id} view={view} issue={view.issue} busy={busy} send={send} setEditing={setEditing}
      reply={replies[view.issue.id] ?? ''} setReply={value => {
        const id = view.issue!.id
        setReplies(drafts => ({ ...drafts, [id]: typeof value === 'string' ? value : value(drafts[id] ?? '') }))
      }} /> :
      <main className="empty">
        <img className="empty-mark" src={appIcon} alt="" />
        <h1>{!view || view.loading ? 'Finding your issues…' : view.error ? 'Couldn’t load your issues' :
          !counts?.assigned ? 'Nothing assigned to you' : 'You’re caught up for now'}</h1>
        {view && !view.loading && !view.error && <p>{counts?.skipped ? counts.skipped + ' skipped this pass. ' : ''}
          {counts?.snoozed ? counts.snoozed + ' snoozed. ' : ''}
          {view.activity.length ? view.activity.length + ' waiting on Goose.' : ''}</p>}
        {!!counts?.skipped && <button className="primary" disabled={busy} onClick={() => void send({ type: 'newPass' })}>Start another pass</button>}
        {view?.error && <button onClick={() => setSettings(true)}>Open settings</button>}
      </main>}
    <footer><span>GitHub issue triage</span><span>{counts?.ready ?? 0} available · {counts?.assigned ?? 0} assigned</span></footer>
  </>
}

function SettingsPane({ settings, busy, onSave }: { settings: Settings; busy: boolean; onSave: (value: Settings) => Promise<void> }) {
  const [team, setTeam] = useState(settings.coreTeam.join(', '))
  const [value, setValue] = useState(settings)
  const [error, setError] = useState('')
  const field = (key: 'repo' | 'projectOwner' | 'inbox' | 'needsInfo' | 'goose', label: string) =>
    <label>{label}<input required value={value[key]} onChange={e => setValue({ ...value, [key]: e.target.value })} /></label>
  return <main className="settings"><h1>Settings</h1>
    <p>Goonder uses the account signed in to <code>gh</code> and your existing Goose configuration.</p>
    <form onSubmit={e => {
      e.preventDefault()
      const parsed = settingsSchema.safeParse({ ...value, coreTeam: [...new Set(team.split(/[,\s]+/).filter(Boolean).map(s => s.replace(/^@/, '')))] })
      if (!parsed.success) { setError(parsed.error.issues[0].path.join('.') + ': ' + parsed.error.issues[0].message); return }
      setError('')
      void onSave(parsed.data)
    }}>
      {field('repo', 'Repository (owner/name)')}
      <div className="form-row">{field('projectOwner', 'Project owner')}
        <label>Project number<input type="number" min="1" required value={value.projectNumber || ''}
          onChange={e => setValue({ ...value, projectNumber: Number(e.target.value) })} /></label></div>
      <div className="form-row">{field('inbox', 'Inbox status name')}{field('needsInfo', 'Needs info status name')}</div>
      <label>Core team GitHub logins<textarea rows={2} value={team} onChange={e => setTeam(e.target.value)} /></label>
      {field('goose', 'Goose command or binary path')}
      {error && <p className="error-text">{error}</p>}
      <button className="primary" disabled={busy}>Save settings</button>
    </form>
  </main>
}

function TopGooseHistory({ issueId, updatedAt }: { issueId: string; updatedAt?: string }) {
  const [expanded, setExpanded] = useState(false)
  const [history, setHistory] = useState<PreviousMessage[]>()
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  async function load() {
    setError('')
    setLoading(true)
    try {
      setHistory(await api.topGooseHistory(issueId))
    } catch (error) {
      setError((error as Error).message.replace(/^Error invoking remote method '[^']+': Error: /, ''))
    } finally {
      setLoading(false)
    }
  }
  return <section className="previous-history" aria-label="Previous Top Goose conversation">
    <button className="history-toggle" type="button" aria-expanded={expanded} onClick={() => {
      setExpanded(!expanded)
      if (!expanded && !history && !loading) void load()
    }}>
      <strong>{expanded ? '▾' : '▸'} Top Goose history</strong>
      <small>{updatedAt ? date(updatedAt) : 'Previous conversation'}</small>
    </button>
    {expanded && <div className="history-body">
      <p className="quiet">Read-only. New prompts run in Goonder’s own session.</p>
      {loading && <p role="status">Loading conversation…</p>}
      {error && <p role="alert">{error} <button type="button" onClick={() => void load()}>Retry</button></p>}
      {history?.length === 0 && <p>No visible messages yet.</p>}
      {history?.map((message, index) => message.role === 'user'
        ? <div className="prompt" key={index}><small>You</small>{message.text}</div>
        : <article className="turn" key={index}><Prose>{message.text}</Prose></article>)}
    </div>}
  </section>
}

function Card({ issue, view, busy, send, reply, setReply, setEditing }: {
  issue: IssueDetail; view: View; busy: boolean; send: Send; reply: string
  setReply: (value: string | ((previous: string) => string)) => void
  setEditing: (value: boolean) => void
}) {
  const [mode, setMode] = useState<'reply' | 'move' | 'assign' | 'research'>()
  const [research, setResearch] = useState(DEFAULT_RESEARCH)
  const [followup, setFollowup] = useState('')
  const editing = !!mode || !!followup.trim()
  useEffect(() => {
    setEditing(editing)
    return () => setEditing(false)
  }, [editing, setEditing])
  const [usedDraft, setUsedDraft] = useState<string>()
  const [selected, setSelected] = useState('leave')
  const [hours, setHours] = useState(24)
  const [replySnooze, setReplySnooze] = useState(0)
  const [assignee, setAssignee] = useState('')
  const [reason, setReason] = useState<'completed' | 'not_planned'>('completed')
  const [stock, setStock] = useState(false)
  const gooseScroll = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)
  const result = view.local?.result
  const run = view.local?.run
  const pending = view.pending
  const gooseBusy = active(run?.status)
  const shown: Shown = { id: issue.id, comments: issue.comments.map(c => c.id),
    result: result && view.local?.turns?.some(t => t.id === result.id && t.answer) ? result.id : undefined }
  const team = view.settings.coreTeam.filter(login => login.toLowerCase() !== view.viewer?.toLowerCase())
  const blocked = busy || Boolean(pending)
  const snooze = (days: number) => send({ type: 'snooze', shown, until: Date.now() + days * DAY })
  const snoozeControl = <div className="split">
    <button type="button" disabled={blocked} title="Snooze for 24 hours without sending a reply"
      onClick={() => void snooze(1)}>Snooze 1 day</button>
    <div className="snooze-picker">
      <span aria-hidden="true">⌄</span>
      <select aria-label="Snooze duration in days" title="Snooze without sending a reply" disabled={blocked}
        value="" onChange={event => {
          if (event.target.value) void snooze(Number(event.target.value))
        }}>
        <option value="" disabled>Snooze for…</option>
        {snoozeDays.map(days => <option key={days} value={days}>{days} {days === 1 ? 'day' : 'days'}</option>)}
      </select>
    </div>
  </div>
  const go = (kind: 'research' | 'followup' | 'draft', prompt: string) => send({ type: 'turn', shown, kind, prompt })
  const reset = () => {
    setMode(undefined); setSelected('leave'); setAssignee(''); setStock(false)
    setReplySnooze(0)
  }
  const pick = (next: string) => {
    setSelected(next)
    if (mode === 'move' && next.startsWith('move:')) setHours(statusSnoozeHours(next.slice(5), view.settings.needsInfo))
    if (next === 'close') setAssignee('')
  }
  const composing = mode === 'reply' || mode === 'move' || mode === 'assign'
  const canReplySnooze = selected !== 'close' && !assignee
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const outcome: Triage['outcome'] = selected === 'close' ? { kind: 'close', reason } :
      selected.startsWith('move:') ? { kind: 'move', status: selected.slice(5), hours: mode === 'move' ? hours : undefined } : { kind: 'leave' }
    const next = await send({ type: 'triage', shown, body: mode === 'reply' ? reply : undefined, outcome,
      assignee: assignee || undefined, snoozeHours: mode === 'reply' && canReplySnooze ? replySnooze * 24 : undefined })
    if (next && !next.pending) {
      reset()
      if (mode === 'reply') {
        setReply('')
        if (usedDraft) await send({ type: 'draftUsed', id: issue.id, draft: usedDraft })
        setUsedDraft(undefined)
      }
    }
  }
  useEffect(() => {
    if (stock && !view.waitingForReply) {
      setStock(false)
      if (reply === NO_REPLY) { setReply(''); setSelected('leave') }
    }
  }, [stock, view.waitingForReply, reply])
  useEffect(() => {
    const pane = gooseScroll.current
    if (pane && pinned.current) pane.scrollTop = pane.scrollHeight
  }, [view.local?.turns, view.local?.draft, run?.status])
  const useDraft = () => {
    const draft = view.local?.draft
    if (!draft) return
    setReply(prev => prev.trim() ? prev + '\n\n' + draft.text : draft.text)
    setUsedDraft(draft.id)
    setStock(false)
    if (mode !== 'reply') { reset(); setMode('reply') }
  }
  return <main className="desk">
    <section className="issue" aria-label="GitHub issue">
      <header className="issue-head">
        <div className="eyebrow"><Link href={issue.url}>Issue #{issue.number} ↗</Link><span>{age(issue.createdAt)}</span></div>
        <h1>{issue.title}</h1>
        <div className="meta">
          <span>by <b>{issue.author?.login ?? 'unknown'}</b></span>
          <span>assigned to <b>{issue.assignees.map(login => '@' + login).join(', ') || 'nobody'}</b></span>
          <span className="badge status">{issue.open ? issue.status ?? 'No board status' : 'Closed'}</span>
        </div>
      </header>
      <div className="issue-scroll">
        {(!!issue.labels.length || !!issue.pulls.length || view.waitingForReply) && <div className="issue-details">
          {!!issue.labels.length && <div className="tags">
            {issue.labels.map(label => <span className="badge" key={label}>{label}</span>)}
          </div>}
          {!!issue.pulls.length && <div className="tags pulls">{issue.pulls.map(p =>
            <Link key={p.url} href={p.url}>PR #{p.number} {p.title} · {p.state.toLowerCase()} ↗</Link>)}</div>}
          {view.waitingForReply && <div className="no-reply">
            No qualifying reply before the snooze expired.
            <button disabled={blocked} onClick={() => {
              reset(); setStock(true); setReply(NO_REPLY); setSelected('close'); setReason('not_planned'); setMode('reply')
            }}>Prepare close message</button>
          </div>}
        </div>}
        <article className="thread-entry issue-body"><Prose base={issue.url}>{issue.body || '*No description.*'}</Prose></article>
        <h2 className="discussion-title">Discussion <span>{issue.comments.length}</span></h2>
        {issue.comments.map(c => <article className="thread-entry" key={c.id}>
          <div className="thread-meta"><strong>{c.author?.login || 'Unknown user'}</strong><Link href={c.url}>{date(c.createdAt)}</Link></div>
          <Prose base={issue.url}>{c.body}</Prose>
        </article>)}
      </div>
      <div className="action-dock">
        {pending && <div className="pending" role="status">
          <strong>{pending.error ? 'Action not finished' : busy ? 'Updating GitHub…' : 'Resume GitHub action'}</strong>
          {!!pending.completed.length && <div>{pending.completed.join(' · ')}</div>}
          {pending.error && <p>{pending.error}</p>}
          {!busy && <div className="buttons">
            <button className="primary" onClick={async () => {
              const next = await send({ type: 'retryTriage', shown })
              if (next && !next.pending) { reset(); setReply('') }
            }}>Retry unfinished steps</button>
            <button onClick={async () => {
              const next = await send({ type: 'finishTriage', shown })
              if (next && !next.pending && pending.completed.includes('Reply posted')) setReply('')
            }}>Keep confirmed changes</button>
          </div>}
        </div>}
        {!pending && composing && <form className="action-form" onSubmit={submit}>
          {mode === 'reply' && <ReplyInput issue={issue} core={view.settings.coreTeam} text={reply} onChange={setReply} disabled={blocked} />}
          <div className="form-row compact">
            {mode !== 'assign' && <label>{mode === 'reply' ? 'After sending' : 'Move to'}
              <select required value={selected} onChange={e => pick(e.target.value)}>
                <option value="leave" disabled={mode === 'move'}>{mode === 'reply' ? 'Leave as is' : 'Choose a status'}</option>
                {mode === 'reply' && <option value="close">Close issue</option>}
                {view.board?.statuses.filter(s => s.name !== issue.status || s.name === view.settings.needsInfo).map(s =>
                  <option key={s.id} value={'move:' + s.name}>{mode === 'reply' ? 'Move to: ' : ''}{s.name}</option>)}
              </select></label>}
            {selected === 'close' ? <label>Close reason<select value={reason} onChange={e => setReason(e.target.value as typeof reason)}>
              <option value="completed">Completed</option><option value="not_planned">Not planned</option>
            </select></label> : (mode !== 'move' && <label>Assignee<select required={mode === 'assign'} value={assignee} onChange={e => setAssignee(e.target.value)}>
              <option value="">{mode === 'assign' ? 'Choose a core team member' : 'No change'}</option>
              {team.map(login => <option key={login} value={login}>@{login}</option>)}
            </select></label>)}
            {mode === 'reply' && <label>Snooze
              <select value={canReplySnooze ? replySnooze : 0} disabled={blocked || !canReplySnooze}
                onChange={event => setReplySnooze(Number(event.target.value))}>
                <option value={0}>No snooze</option>
                {snoozeDays.map(days => <option key={days} value={days}>{days} {days === 1 ? 'day' : 'days'}</option>)}
              </select>
            </label>}
            {mode === 'move' && selected.startsWith('move:') && <label>Snooze (hours)
              <input type="number" min="1" max="8760" required value={hours || ''} onChange={e => setHours(Number(e.target.value))} />
            </label>}
          </div>
          {((mode === 'move' && selected.startsWith('move:')) || (mode === 'reply' && canReplySnooze && replySnooze > 0)) &&
            <small className="quiet">The issue stays open on GitHub. A new reply can wake it sooner.</small>}
          <div className="buttons">
            <button className={selected === 'close' ? 'danger' : 'primary'} disabled={blocked || (mode === 'move' && selected === 'leave')}>
              {mode === 'assign' ? 'Reassign' : mode === 'move' ? 'Move & snooze' :
                selected === 'close' ? 'Send & close' : selected.startsWith('move:') && assignee ? 'Send, move & reassign' : selected.startsWith('move:') ?
                  (replySnooze > 0 ? 'Send, move & snooze' : 'Send & move') : assignee ? 'Send & reassign' :
                    replySnooze > 0 ? 'Send & snooze' : 'Send reply'}</button>
            {mode === 'reply' && <button type="button" disabled={gooseBusy || blocked} onClick={() =>
              void go('draft', 'Draft a concise public reply to this issue based on its discussion and our research, if any. Return only the proposed reply. Do not post it.')
            }>Ask Goose for a draft</button>}
            <button type="button" onClick={reset}>Cancel</button>
          </div>
        </form>}
        {!pending && mode === 'research' && <form className="action-form" onSubmit={e => {
          e.preventDefault(); void go('research', research)
        }}><label>Research prompt<textarea autoFocus required rows={3} value={research} onChange={e => setResearch(e.target.value)} /></label>
          <div className="buttons"><button className="primary" disabled={blocked || gooseBusy}>Start research</button>
            <button type="button" onClick={() => setResearch(DEFAULT_RESEARCH)}>Restore default</button>
            <button type="button" onClick={reset}>Cancel</button></div></form>}
        {!pending && !mode && <div className="buttons action-menu">
          <button className="primary" disabled={blocked || !issue.open} onClick={() => setMode('reply')}>Reply</button>
          <button disabled={blocked || gooseBusy || !issue.open} onClick={() => setMode('research')}>Research</button>
          {snoozeControl}
          <button disabled={blocked || !issue.open} onClick={() => { reset(); setMode('move') }}>Change status</button>
          <button disabled={blocked || !issue.open || !team.length} onClick={() => { reset(); setMode('assign') }}>Reassign</button>
          <button className="next" disabled={blocked} onClick={() => void send({ type: 'next', shown })}>Next <span>→</span></button>
        </div>}
      </div>
    </section>
    <aside className="goose" aria-label="Private Goose conversation">
      <div className="goose-head"><strong>Goose</strong><span>Private · never posted to GitHub</span></div>
      <div className="goose-scroll" ref={gooseScroll} onScroll={event => {
        const pane = event.currentTarget
        pinned.current = pane.scrollHeight - pane.scrollTop - pane.clientHeight < 64
      }}>
        {view.topGoose && <TopGooseHistory key={view.topGoose.updatedAt} issueId={issue.id} updatedAt={view.topGoose.updatedAt} />}
        {run?.worktree && <div className="worktree"><code>{run.worktree.branch} · {run.worktree.commit.slice(0, 9)}</code>
          {run.worktree.dirty && <span> · local changes</span>}{run.worktree.note && <div>{run.worktree.note}</div>}</div>}
        {!view.local?.turns?.length && <div className="goose-empty"><h2>{view.topGoose ? 'Investigate in Goonder' : 'Investigate privately'}</h2>
          <p>Ask Goose to check the report against the code. Research can keep running while you triage the next issue.</p></div>}
        {view.local?.turns?.map(turn => <article className="turn" key={turn.id}>
          <div className="prompt"><small>{turn.kind === 'draft' ? 'Draft request' : 'You'}</small>{turn.prompt}</div>
          {turn.answer && <Prose>{turn.answer}</Prose>}
          {turn.id === run?.id && gooseBusy && turn.tool && <small className="quiet">Working: {turn.tool}</small>}
        </article>)}
        {run && (gooseBusy || ['failed', 'canceled', 'interrupted'].includes(run.status)) && <div className="goose-state">
          <b>{run.status === 'running' ? 'Goose is working…' : run.status === 'queued' ? 'Queued for Goose' : run.status}</b>
          {run.error && <p>{run.error}</p>}
          {gooseBusy ? <button disabled={busy || run.status === 'stopping'} onClick={() => void send({ type: 'cancel', id: run.id })}>Cancel</button> :
            <button disabled={blocked || !issue.open} onClick={() => {
              if (run.kind === 'research') { setResearch(run.prompt); setMode('research') }
              else void go(run.kind, run.prompt)
            }}>Retry</button>}
        </div>}
        {view.local?.draft && <div className="draft-note"><b>Goose drafted a reply</b><div className="buttons">
          <button disabled={blocked || usedDraft === view.local.draft.id} onClick={useDraft}>
            {usedDraft === view.local.draft.id ? 'In reply' : 'Use draft'}
          </button>
          <button disabled={blocked} onClick={() => void send({ type: 'draftUsed', id: issue.id, draft: view.local!.draft!.id })}>Discard</button>
        </div></div>}
      </div>
      <form className="followup" onSubmit={async e => {
        e.preventDefault()
        if (!followup.trim()) return
        if (await go('followup', followup)) setFollowup('')
      }}>
        <textarea rows={2} aria-label="Ask Goose" placeholder="Ask Goose in the background…" value={followup}
          onChange={e => setFollowup(e.target.value)} onKeyDown={event => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault(); event.currentTarget.form?.requestSubmit()
            }
          }} disabled={blocked || gooseBusy || !issue.open} />
        <button className="primary" disabled={blocked || gooseBusy || !followup.trim() || !issue.open}>Send</button>
      </form>
    </aside>
  </main>
}

createRoot(document.getElementById('root')!).render(<App />)
