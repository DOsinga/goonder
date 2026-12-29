import { existsSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import type { Worktree } from '../shared/types'
import { run } from './shell'

export class Worktrees {
  private operations = Promise.resolve()
  constructor(private root: string, private repoUrl = (repo: string) => 'https://github.com/' + repo + '.git') {}

  prepare(repo: string, number: number, fresh: boolean, signal: AbortSignal) {
    const next = this.operations.then(() => this.ensure(repo, number, fresh, signal))
    this.operations = next.then(() => {}, () => {})
    return next
  }

  private async ensure(repo: string, number: number, fresh: boolean, signal: AbortSignal): Promise<Worktree & { cwd: string }> {
    const dir = join(this.root, 'repos', repo.toLowerCase())
    const clone = join(dir, 'clone')
    const cwd = join(dir, 'worktrees', String(number))
    const remote = this.repoUrl(repo)
    const git = (args: string[], cwd: string) => run('git', ['-c', 'credential.helper=', '-c',
      'credential.helper=!gh auth git-credential', ...args], { cwd, signal })
    signal.throwIfAborted()
    await mkdir(join(dir, 'worktrees'), { recursive: true })
    if (!existsSync(join(clone, '.git'))) {
      await git(['clone', '--no-checkout', '--single-branch', '--', remote, clone], dir)
    }
    const exists = existsSync(join(cwd, '.git'))
    let note: string | undefined
    if (fresh || !exists) {
      try {
        const refs = await git(['ls-remote', '--symref', 'origin', 'HEAD'], clone)
        const ref = /^ref: (refs\/heads\/[^\t\n]+)\tHEAD/m.exec(refs)?.[1]
        if (!ref) throw new Error('The remote has no default branch.')
        await git(['fetch', '--no-tags', 'origin', ref], clone)
        const target = await git(['rev-parse', 'FETCH_HEAD'], clone)
        if (!exists) {
          await git(['worktree', 'add', '-b', 'goonder/issue-' + number, cwd, target], clone)
        } else {
          const head = await git(['rev-parse', 'HEAD'], cwd)
          const dirty = Boolean(await git(['status', '--porcelain'], cwd))
          if (dirty) note = 'Kept this worktree’s uncommitted changes.'
          else if (head !== target) {
            const base = await git(['merge-base', head, target], cwd).catch(error => {
              if (error.code === 1) return ''
              throw error
            })
            if (base === head) await git(['merge', '--ff-only', target], cwd)
            else note = 'Kept this worktree’s commits instead of moving it to the default branch.'
          }
        }
      } catch (error) {
        throw new Error('Could not prepare the issue worktree: ' + (error as Error).message)
      }
    }
    return {
      cwd, note,
      commit: await git(['rev-parse', 'HEAD'], cwd),
      branch: await git(['rev-parse', '--abbrev-ref', 'HEAD'], cwd),
      dirty: Boolean(await git(['status', '--porcelain'], cwd)),
    }
  }
}
