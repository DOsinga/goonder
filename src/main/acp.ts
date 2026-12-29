import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { loginEnv } from './shell'

type Rpc = { id?: number | string; method?: string; params?: unknown; result?: unknown; error?: { message: string } }
export type Permission = {
  title: string
  options: { optionId: string; name: string; kind: string }[]
}
type TurnUpdate = { text?: string; tool?: string }
type SessionSetup = {
  modes?: { currentModeId: string; availableModes: { id: string }[] }
  configOptions?: { id: string; category?: string; type: string; currentValue?: string; options?: { value?: string }[] }[]
}

export function gooseBinary(executable: string, env: NodeJS.ProcessEnv): string {
  if (executable !== 'goose') return executable
  const macApp = process.platform === 'darwin' ? [
    '/Applications/Goose.app/Contents/Resources/bin/goose',
    join(homedir(), 'Applications/Goose.app/Contents/Resources/bin/goose'),
  ].find(existsSync) : undefined
  return env.GOOSE_BIN || macApp || executable
}

export class Acp {
  private seq = 0
  private child: ChildProcessWithoutNullStreams
  private pending = new Map<number, (message: Rpc) => void>()
  private session?: string
  private setup?: SessionSetup
  private prompting = false
  private stderr = ''
  private closed: Promise<void>
  private exited = false
  private stopTimer?: NodeJS.Timeout
  private killTimer?: NodeJS.Timeout

  private constructor(
    executable: string, cwd: string, env: NodeJS.ProcessEnv,
    update: (update: TurnUpdate) => void, permission: (request: Permission) => Promise<string | undefined>,
  ) {
    this.child = spawn(executable, ['acp'], { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] })
    this.child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
      this.stderr = (this.stderr + chunk).slice(-1800)
    })
    this.child.stdin.on('error', () => {})
    this.child.on('error', (error) => { this.stderr = error.message })
    this.closed = new Promise(resolve => {
      this.child.once('close', (code, signal) => {
        this.exited = true
        clearTimeout(this.stopTimer)
        clearTimeout(this.killTimer)
        const message = this.stderr.trim().split('\n').at(-1)
        for (const pending of this.pending.values()) {
          pending({ error: { message: 'Goose stopped (' + (signal ?? code) + ')' + (message ? ': ' + message : '') } })
        }
        this.pending.clear()
        resolve()
      })
    })
    createInterface({ input: this.child.stdout }).on('line', (line) => {
      let message: Rpc
      try { message = JSON.parse(line) } catch { return }
      if (message.id !== undefined && !message.method) {
        this.pending.get(Number(message.id))?.(message)
      } else if (message.id !== undefined) {
        if (message.method !== 'session/request_permission' || !this.prompting) {
          this.write({ id: message.id, error: { code: -32601, message: 'Method not available' } })
          return
        }
        const request = message.params as { options: Permission['options']; toolCall?: { title?: string } }
        void permission({ title: request.toolCall?.title || 'Goose requests permission', options: request.options })
          .catch(() => undefined)
          .then(optionId => this.write({ id: message.id, result: {
            outcome: optionId ? { outcome: 'selected', optionId } : { outcome: 'cancelled' },
          } }))
      } else if (message.method === 'session/update' && this.prompting) {
        const event = message.params as { sessionId: string; update: {
          sessionUpdate: string; content?: { type: string; text: string }; title?: string
        } }
        if (event.sessionId !== this.session) return
        const delta = event.update
        if (delta.sessionUpdate === 'agent_message_chunk' && delta.content?.type === 'text') {
          update({ text: delta.content.text })
        } else if (delta.sessionUpdate === 'tool_call' && delta.title) update({ tool: delta.title })
      }
    })
  }

  static async connect(
    executable: string, cwd: string, signal: AbortSignal,
    update: (update: TurnUpdate) => void, permission: (request: Permission) => Promise<string | undefined>,
  ) {
    const env = await loginEnv()
    signal.throwIfAborted()
    const client = new Acp(gooseBinary(executable, env), cwd, env, update, permission)
    const cancel = () => client.cancel()
    signal.addEventListener('abort', cancel, { once: true })
    void client.closed.then(() => signal.removeEventListener('abort', cancel))
    try {
      const initialized = await client.request<{ protocolVersion: number; agentCapabilities?: { loadSession?: boolean } }>(
        'initialize', { protocolVersion: 1, clientCapabilities: {}, clientInfo: { name: 'goonder', version: '0.1.0' } },
      )
      if (initialized.protocolVersion !== 1) throw new Error('Goose does not support ACP v1.')
      if (!initialized.agentCapabilities?.loadSession) throw new Error('This Goose version cannot resume ACP sessions.')
      return client
    } catch (error) {
      await client.stop()
      throw error
    }
  }

  async open(cwd: string, previous?: string) {
    if (previous) {
      this.setup = await this.request<SessionSetup>('session/load', { sessionId: previous, cwd, mcpServers: [] })
      this.session = previous
    } else {
      const result = await this.request<SessionSetup & { sessionId: string }>('session/new', { cwd, mcpServers: [] })
      this.setup = result
      this.session = result.sessionId
    }
    return this.session
  }

  async useAutoMode() {
    const config = this.setup?.configOptions?.find(option =>
      option.type === 'select' && (option.id === 'mode' || option.category === 'mode'))
    const legacy = this.setup?.modes
    const available = config ? config.options?.map(option => option.value) : legacy?.availableModes.map(option => option.id)
    if (!available?.includes('auto')) throw new Error('Goose does not offer Auto tool approval for this session.')
    if ((config ? config.currentValue : legacy?.currentModeId) === 'auto') return
    if (config) {
      await this.request('session/set_config_option', { sessionId: this.session, configId: config.id, value: 'auto' })
    } else {
      await this.request('session/set_mode', { sessionId: this.session, modeId: 'auto' })
    }
  }

  async prompt(text: string) {
    this.prompting = true
    try {
      const result = await this.request<{ stopReason: string }>('session/prompt',
        { sessionId: this.session, prompt: [{ type: 'text', text }] }, 0)
      return result.stopReason
    } finally {
      this.prompting = false
    }
  }

  private write(message: object) {
    if (!this.exited && !this.child.stdin.destroyed) this.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n')
  }

  private request<T = unknown>(method: string, params: object, timeout = 60_000): Promise<T> {
    if (this.exited) return Promise.reject(new Error('Goose is not running.'))
    const id = ++this.seq
    return new Promise<T>((resolve, reject) => {
      const timer = timeout ? setTimeout(() => {
        this.pending.delete(id)
        const detail = this.stderr.trim().split('\n').at(-1)
        reject(new Error('Goose did not answer ' + method + '. Check the Goose executable and provider in Settings.' +
          (detail ? '\n' + detail : '')))
      }, timeout) : undefined
      this.pending.set(id, (message) => {
        clearTimeout(timer)
        this.pending.delete(id)
        if (message.error) reject(new Error(message.error.message))
        else resolve(message.result as T)
      })
      this.write({ id, method, params })
    })
  }

  private cancel() {
    if (!this.prompting) { void this.stop(); return }
    this.write({ method: 'session/cancel', params: { sessionId: this.session } })
    this.stopTimer = setTimeout(() => { void this.stop() }, 5000)
  }

  stop() {
    if (!this.exited && !this.killTimer) {
      this.child.kill('SIGTERM')
      this.killTimer = setTimeout(() => this.child.kill('SIGKILL'), 2000)
    }
    return this.closed
  }
}
