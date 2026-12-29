import { spawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

const cwd = await mkdtemp(join(tmpdir(), 'goonder-live-acp-'))
const child = spawn(process.argv[2] || 'goose', ['acp'], { cwd, stdio: ['pipe', 'pipe', 'ignore'] })
const closed = new Promise(resolve => child.once('close', resolve))
child.on('error', error => console.error(error.message))
child.stdin.on('error', () => {})
const pending = new Map()
let id = 0
let answer = ''
const write = message => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n')
createInterface({ input: child.stdout }).on('line', line => {
  let message
  try { message = JSON.parse(line) } catch { return }
  if (message.method === 'session/update' && message.params.update.sessionUpdate === 'agent_message_chunk') {
    answer += message.params.update.content.text ?? ''
  } else if (message.method === 'session/request_permission') {
    write({ id: message.id, result: { outcome: { outcome: 'cancelled' } } })
  } else if (!message.method) {
    pending.get(message.id)?.(message)
  }
})
const call = (method, params) => new Promise((resolve, reject) => {
  const key = ++id
  const timeout = setTimeout(() => reject(new Error(method + ' timed out')), 35_000)
  pending.set(key, message => {
    clearTimeout(timeout)
    pending.delete(key)
    if (message.error) reject(new Error(message.error.message))
    else resolve(message.result)
  })
  write({ id: key, method, params })
})
try {
  const initialized = await call('initialize', { protocolVersion: 1, clientCapabilities: {} })
  console.log(initialized.agentInfo.version, 'ACP', initialized.protocolVersion)
  const { sessionId } = await call('session/new', { cwd, mcpServers: [] })
  console.log('session created')
  const turn = await call('session/prompt', {
    sessionId, prompt: [{ type: 'text', text: 'Reply with exactly: Goonder ACP smoke test. Do not use any tools.' }],
  })
  if (turn.stopReason !== 'end_turn' || !answer.trim()) throw new Error('No complete response: ' + turn.stopReason)
  console.log(turn.stopReason, answer.trim())
} finally {
  child.kill()
  const kill = setTimeout(() => child.kill('SIGKILL'), 2000)
  await closed
  clearTimeout(kill)
  await rm(cwd, { recursive: true, force: true })
}
