import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import { Acp } from '../src/main/acp'

it('resumes a session, streams only live updates, and cancels an active ACP prompt', async () => {
  const root = await mkdtemp(join(tmpdir(), 'goonder-acp-'))
  const executable = join(root, 'fake-goose')
  const fixture = fileURLToPath(new URL('./fixtures/acp.mjs', import.meta.url))
  await writeFile(executable, '#!/bin/sh\nexec "' + process.execPath + '" "' + fixture + '"\n')
  await chmod(executable, 0o700)
  const controller = new AbortController()
  const live: string[] = []
  let started: (() => void) | undefined
  let client: Acp | undefined
  try {
    client = await Acp.connect(executable, root, controller.signal, event => {
      if (event.text) { live.push(event.text); started?.() }
    }, async () => undefined)
    expect(await client.open(root, 'issue-test')).toBe('issue-test')
    await client.useAutoMode()
    expect(await client.prompt('read-mode')).toBe('end_turn')
    expect(live.pop()).toBe('auto')
    expect(await client.prompt('complete')).toBe('end_turn')
    expect(live).toEqual(['first', ' second'])
    const running = new Promise<void>(resolve => { started = resolve })
    const stopped = client.prompt('wait')
    await running
    controller.abort()
    expect(await stopped).toBe('cancelled')
    expect(live).toEqual(['first', ' second', 'first'])
  } finally {
    await client?.stop()
    await rm(root, { recursive: true, force: true })
  }
}, 15_000)

it('applies the advertised config option before the first prompt in a new session', async () => {
  const root = await mkdtemp(join(tmpdir(), 'goonder-acp-mode-'))
  const executable = join(root, 'fake-goose')
  const fixture = fileURLToPath(new URL('./fixtures/acp.mjs', import.meta.url))
  await writeFile(executable, '#!/bin/sh\nexec "' + process.execPath + '" "' + fixture + '"\n', { mode: 0o700 })
  let client: Acp | undefined
  let answer = ''
  try {
    client = await Acp.connect(executable, root, new AbortController().signal,
      event => { answer += event.text ?? '' }, async () => undefined)
    await client.open(root)
    await client.useAutoMode()
    await client.prompt('read-mode')
    expect(answer).toBe('auto')
  } finally {
    await client?.stop()
    await rm(root, { recursive: true, force: true })
  }
}, 15_000)
