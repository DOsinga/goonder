import { execFile } from 'node:child_process'
import { userInfo } from 'node:os'
import { promisify } from 'node:util'

const exec = promisify(execFile)
let shellPath: Promise<string> | undefined

export async function loginEnv(): Promise<NodeJS.ProcessEnv> {
  shellPath ??= exec(process.env.SHELL || userInfo().shell || '/bin/zsh',
    ['-ilc', 'printenv PATH'], { timeout: 5000 })
    .then(({ stdout }) => stdout.trim().split('\n').at(-1) ?? '')
    .catch(() => '')
  return { ...process.env, PATH: [await shellPath, process.env.PATH].filter(Boolean).join(':') }
}

export async function run(command: string, args: string[], options: { cwd?: string; signal?: AbortSignal; timeout?: number } = {}) {
  const { stdout } = await exec(command, args, { ...options, env: await loginEnv(), maxBuffer: 16 * 1024 * 1024 })
  return stdout.trim()
}
