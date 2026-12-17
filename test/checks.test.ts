import { describe, expect, it } from 'vitest'
import { isIgnoredPath, localRepoChecks, remoteBranchExists } from '../src/checks'
import type { DeployConfig } from '../src/config'
import { fakeDeps } from './fakeDeps'

const config = (ignoreDirty: string[] = []): DeployConfig => ({
  publicRepo: 'o/p', branch: 'prod', out: 'dist', spa404: false, requiredFiles: [],
  env: {}, githubVariables: [], steps: [{ name: 'b', run: 'b', tests: false }], ignoreDirty, commitMessage: 'm',
})

describe('isIgnoredPath', () => {
  it('matches the prefix itself and its children only', () => {
    expect(isIgnoredPath('.impeccable/config.json', ['.impeccable'])).toBe(true)
    expect(isIgnoredPath('.impeccable', ['.impeccable'])).toBe(true)
    expect(isIgnoredPath('.impeccable-old/x', ['.impeccable'])).toBe(false)
    expect(isIgnoredPath('src/.impeccable', ['.impeccable'])).toBe(false)
  })
  it('normalizes Windows separators', () => {
    expect(isIgnoredPath('.impeccable\\a', ['.impeccable'])).toBe(true)
  })
})

describe('localRepoChecks', () => {
  const setup = (status = '', head = 'aaa', origin = 'aaa', branch = 'main') => {
    const deps = fakeDeps()
    deps.responses['git rev-parse --abbrev-ref HEAD'] = { stdout: branch + '\n' }
    deps.responses['git status --porcelain --untracked-files=no'] = { stdout: status }
    deps.responses['git rev-parse HEAD'] = { stdout: head + '\n' }
    deps.responses['git rev-parse origin/main'] = { stdout: origin + '\n' }
    return deps
  }

  it('is clean on main, in sync', async () => {
    const r = await localRepoChecks(setup(), '/r', config(), false)
    expect(r).toEqual({ problems: [], warnings: [] })
  })
  it('flags a branch other than main', async () => {
    const r = await localRepoChecks(setup('', 'aaa', 'aaa', 'dev'), '/r', config(), false)
    expect(r.problems.join('\n')).toContain('dev')
  })
  it('ignores dirty files under ignoreDirty', async () => {
    const r = await localRepoChecks(setup(' M .impeccable/config.json\n'), '/r', config(['.impeccable']), false)
    expect(r.problems).toEqual([])
  })
  it('lists dirty files', async () => {
    const r = await localRepoChecks(setup(' M src/a.ts\n'), '/r', config(), false)
    expect(r.problems.join('\n')).toContain('src/a.ts')
  })
  it('uses the new name of a rename', async () => {
    const r = await localRepoChecks(setup('R  old.ts -> new.ts\n'), '/r', config(), false)
    const text = r.problems.join('\n')
    expect(text).toContain('new.ts')
    expect(text).not.toContain('old.ts')
  })
  it('strips quotes from paths', async () => {
    const r = await localRepoChecks(setup(' M ".impeccable/a b.json"\n'), '/r', config(['.impeccable']), false)
    expect(r.problems).toEqual([])
  })
  it('flags HEAD differing from origin/main, as a warning in dry-run', async () => {
    const real = await localRepoChecks(setup('', 'aaa', 'bbb'), '/r', config(), false)
    expect(real.problems.length).toBe(1)
    const dry = await localRepoChecks(setup('', 'aaa', 'bbb'), '/r', config(), true)
    expect(dry.problems).toEqual([])
    expect(dry.warnings.length).toBe(1)
  })
})

describe('remoteBranchExists', () => {
  it('is true when ls-remote prints the branch', async () => {
    const deps = fakeDeps()
    deps.responses['git ls-remote --heads https://github.com/o/p.git prod'] = { stdout: 'abc\trefs/heads/prod\n' }
    expect(await remoteBranchExists(deps, 'o/p', 'prod')).toBe(true)
  })
  it('is false on empty output', async () => {
    expect(await remoteBranchExists(fakeDeps(), 'o/p', 'prod')).toBe(false)
  })
  it('passes env to run', async () => {
    const deps = fakeDeps()
    await remoteBranchExists(deps, 'o/p', 'prod', { A: 'b' })
    expect(deps.calls[0].opts?.env).toEqual({ A: 'b' })
  })
})
