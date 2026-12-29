import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { Worktrees } from '../src/main/worktrees'
import { run } from '../src/main/shell'

it('isolates each issue from the user checkout and refreshes only clean research worktrees', async () => {
  const root = await mkdtemp(join(tmpdir(), 'goonder-worktrees-'))
  try {
    const remote = join(root, 'remote')
    const user = join(root, 'user')
    const git = (cwd: string, ...args: string[]) => run('git', args, { cwd })
    await git(root, 'init', '-b', 'main', remote)
    const commit = async (cwd: string, body: string) => {
      await writeFile(join(cwd, 'sample.txt'), body)
      await git(cwd, 'add', 'sample.txt')
      await git(cwd, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', 'commit', '-m', body)
      return git(cwd, 'rev-parse', 'HEAD')
    }
    const base = await commit(remote, 'base')
    await git(root, 'clone', remote, user)
    await git(user, 'switch', '-c', 'active-feature')
    await writeFile(join(user, 'sample.txt'), 'user changes')
    const worktrees = new Worktrees(join(root, 'app'), () => remote)
    const signal = new AbortController().signal
    const [first, second] = await Promise.all([worktrees.prepare('test/repo', 1, true, signal),
      worktrees.prepare('test/repo', 2, true, signal)])
    expect(first.commit).toBe(base)
    expect(second.commit).toBe(base)
    expect(first.cwd).not.toBe(second.cwd)
    await writeFile(join(first.cwd, 'sample.txt'), 'issue-only changes')
    const latest = await commit(remote, 'upstream')
    expect((await worktrees.prepare('test/repo', 2, false, signal)).commit).toBe(base)
    expect((await worktrees.prepare('test/repo', 2, true, signal)).commit).toBe(latest)
    expect(await worktrees.prepare('test/repo', 1, true, signal)).toMatchObject({ commit: base, dirty: true })
    expect(await readFile(join(first.cwd, 'sample.txt'), 'utf8')).toBe('issue-only changes')
    expect(await readFile(join(user, 'sample.txt'), 'utf8')).toBe('user changes')
    expect(await git(user, 'branch', '--show-current')).toBe('active-feature')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}, 20_000)
