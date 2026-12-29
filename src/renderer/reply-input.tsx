import { useEffect, useId, useRef, useState, type ClipboardEvent } from 'react'
import type { IssueDetail } from '../shared/types'
import { insertMention, markdownLink, mentionAtCursor, mentionCandidates } from './reply-text'

function copiedLink(html: string) {
  if (!html) return
  const template = document.createElement('template')
  template.innerHTML = html
  const links = template.content.querySelectorAll('a[href]')
  if (links.length !== 1) return
  const link = links[0]
  const label = link.textContent?.trim() ?? ''
  if (template.content.textContent?.trim() !== label) return
  return markdownLink(label, link.getAttribute('href') ?? '')
}

export function ReplyInput({ issue, core, text, onChange, disabled }: {
  issue: IssueDetail; core: string[]; text: string; onChange: (text: string) => void; disabled: boolean
}) {
  const id = useId()
  const input = useRef<HTMLTextAreaElement>(null)
  const [mention, setMention] = useState<ReturnType<typeof mentionAtCursor>>(null)
  const [index, setIndex] = useState(0)
  const matches = mention ? mentionCandidates(issue, core, mention.query) : []
  useEffect(() => {
    document.getElementById(id + '-mention-' + index)?.scrollIntoView({ block: 'nearest' })
  }, [id, index])

  function updateMention(el: HTMLTextAreaElement) {
    const next = el.selectionStart === el.selectionEnd ? mentionAtCursor(el.value, el.selectionStart) : null
    if (next?.query !== mention?.query || next?.start !== mention?.start) setIndex(0)
    setMention(next)
  }

  function insert(value: string, cursor: number) {
    onChange(value)
    setMention(null)
    requestAnimationFrame(() => input.current?.setSelectionRange(cursor, cursor))
  }

  function choose(login: string) {
    if (!mention) return
    const next = insertMention(text, mention, login)
    insert(next.text, next.cursor)
  }

  function paste(event: ClipboardEvent<HTMLTextAreaElement>) {
    if (disabled) return
    const { selectionStart: start, selectionEnd: end } = event.currentTarget
    const plain = event.clipboardData.getData('text/plain')
    const html = event.clipboardData.getData('text/html')
    const link = markdownLink(text.slice(start, end), plain) ?? copiedLink(html)
    if (!link) return
    event.preventDefault()
    insert(text.slice(0, start) + link + text.slice(end), start + link.length)
  }

  return <div className="reply-input">
    <label htmlFor={id}>GitHub reply</label>
    <textarea id={id} ref={input} autoFocus required rows={4} value={text} readOnly={disabled}
      placeholder="Write a public reply…"
      aria-describedby={id + '-help'}
      aria-autocomplete="list"
      aria-controls={matches.length ? id + '-mentions' : undefined}
      aria-activedescendant={matches[index] ? id + '-mention-' + index : undefined}
      onBlur={() => setMention(null)}
      onClick={event => updateMention(event.currentTarget)}
      onChange={event => { onChange(event.target.value); updateMention(event.currentTarget) }}
      onPaste={paste}
      onKeyDown={event => {
        if (!matches.length || disabled || event.nativeEvent.isComposing || event.metaKey || event.ctrlKey) return
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault()
          setIndex((index + (event.key === 'ArrowDown' ? 1 : matches.length - 1)) % matches.length)
        } else if ((event.key === 'Enter' || event.key === 'Tab') && !event.shiftKey) {
          event.preventDefault()
          choose((matches[index] ?? matches[0]).login)
        } else if (event.key === 'Escape') {
          event.preventDefault()
          setMention(null)
        }
      }}
      onKeyUp={event => {
        if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) updateMention(event.currentTarget)
      }} />
    {!!matches.length && !disabled && <div className="mention-list" id={id + '-mentions'} role="listbox" aria-label="GitHub users">
      {matches.map((candidate, i) => <div key={candidate.login} id={id + '-mention-' + i}
        role="option" aria-selected={i === index}
        onMouseDown={event => { event.preventDefault(); choose(candidate.login) }}>
        <span>@{candidate.login}</span><small>{candidate.core ? 'Core team' : 'In this issue'}</small>
      </div>)}
    </div>}
    <small id={id + '-help'} className="quiet">Type @ to mention someone. Paste a URL as-is, or select text first to make it a link.</small>
  </div>
}
