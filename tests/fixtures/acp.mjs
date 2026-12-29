import { createInterface } from 'node:readline'

const send = msg => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...msg }) + '\n')
let pending
let mode = 'approve'
const modeOption = () => ({
  id: 'mode', category: 'mode', type: 'select', currentValue: mode,
  options: ['approve', 'smart_approve', 'auto'].map(value => ({ value })),
})
for await (const line of createInterface({ input: process.stdin })) {
  const { method, id, params } = JSON.parse(line)
  const result = value => send({ id, result: value })
  const chunk = (sessionId, text) => send({
    method: 'session/update',
    params: { sessionId, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } } },
  })
  if (method === 'initialize') result({ protocolVersion: 1, agentCapabilities: { loadSession: true } })
  if (method === 'session/new') result({ sessionId: 'issue-test', configOptions: [modeOption()] })
  if (method === 'session/load') {
    chunk(params.sessionId, 'replayed, not live')
    result({ modes: { currentModeId: mode, availableModes: ['approve', 'smart_approve', 'auto'].map(id => ({ id })) } })
  }
  if (method === 'session/set_config_option' && params.sessionId === 'issue-test' && params.configId === 'mode') {
    mode = params.value
    result({ configOptions: [modeOption()] })
  }
  if (method === 'session/set_mode' && params.sessionId === 'issue-test') {
    mode = params.modeId
    result({})
  }
  if (method === 'session/prompt') {
    if (params.prompt[0].text === 'read-mode') {
      chunk(params.sessionId, mode)
      result({ stopReason: 'end_turn' })
      continue
    }
    chunk('other-issue', 'wrong issue')
    chunk(params.sessionId, 'first')
    if (params.prompt[0].text === 'wait') pending = id
    else { chunk(params.sessionId, ' second'); result({ stopReason: 'end_turn' }) }
  }
  if (method === 'session/cancel' && pending) send({ id: pending, result: { stopReason: 'cancelled' } })
}
