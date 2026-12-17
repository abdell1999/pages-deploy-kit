import { describe, expect, it } from 'vitest'
import { isIgnoredPath, localRepoChecks, remoteBranchExists } from '../src/checks'
import type { DeployConfig } from '../src/config'
import { gitAuthEnv } from '../src/redact'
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
  it('fails closed when git status fails', async () => {
    const deps = setup()
    deps.responses['git status --porcelain --untracked-files=no'] = { code: 128, stderr: 'fatal: not a git repository' }
    const r = await localRepoChecks(deps, '/r', config(), false)
    expect(r.problems.join('\n')).toContain('git status')
    const dry = await localRepoChecks(deps, '/r', config(), true)
    expect(dry.problems.join('\n')).toContain('git status')
  })
  it('fails closed when fetch fails, as a warning in dry-run', async () => {
    const deps = setup()
    deps.responses['git fetch'] = { code: 1, stderr: 'no network' }
    expect((await localRepoChecks(deps, '/r', config(), false)).problems.join('\n')).toContain('origin/main')
    const dry = await localRepoChecks(deps, '/r', config(), true)
    expect(dry.problems).toEqual([])
    expect(dry.warnings.join('\n')).toContain('origin/main')
  })
  for (const which of ['HEAD', 'origin/main']) {
    it(`fails closed when rev-parse ${which} fails, as a warning in dry-run`, async () => {
      const deps = setup()
      deps.responses[`git rev-parse ${which}`] = { code: 128, stdout: '', stderr: 'fatal: bad revision' }
      const real = await localRepoChecks(deps, '/r', config(), false)
      expect(real.problems.join('\n')).toContain('could not read HEAD/origin/main')
      const dry = await localRepoChecks(deps, '/r', config(), true)
      expect(dry.problems).toEqual([])
      expect(dry.warnings.join('\n')).toContain('could not read HEAD/origin/main')
    })
  }
  it('fails closed when both rev-parse print nothing', async () => {
    const deps = setup('', '', '')
    const real = await localRepoChecks(deps, '/r', config(), false)
    expect(real.problems.join('\n')).toContain('could not read HEAD/origin/main')
  })
})

describe('remoteBranchExists', () => {
  const LINE = 'git ls-remote --heads https://github.com/o/p.git refs/heads/prod'
  it('is exists when ls-remote prints exactly the branch ref', async () => {
    const deps = fakeDeps()
    deps.responses[LINE] = { stdout: 'abc\trefs/heads/prod\n' }
    expect(await remoteBranchExists(deps, 'o/p', 'prod')).toBe('exists')
  })
  it('is missing on empty output', async () => {
    expect(await remoteBranchExists(fakeDeps(), 'o/p', 'prod')).toBe('missing')
  })
  it('does not take a longer ref ending in the branch for the branch', async () => {
    const deps = fakeDeps()
    deps.responses[LINE] = { stdout: 'abc\trefs/heads/x/prod\n' }
    expect(await remoteBranchExists(deps, 'o/p', 'prod')).toBe('missing')
  })
  it('reports a git failure as an error with the token redacted, not as missing', async () => {
    const deps = fakeDeps()
    const b64 = Buffer.from('x-access-token:t0k').toString('base64')
    deps.responses[LINE] = { code: 128, stderr: `fatal: unable to access: 400 (Basic ${b64} t0k)\n` }
    const r = await remoteBranchExists(deps, 'o/p', 'prod', 't0k')
    expect(r).toEqual({ error: 'fatal: unable to access: 400 (Basic *** ***)' })
  })
  it('runs outside the source checkout, with the auth env when there is a token', async () => {
    const deps = fakeDeps()
    await remoteBranchExists(deps, 'o/p', 'prod', 't0k')
    expect(deps.calls[0].opts?.cwd).toBe(deps.neutralDir)
    expect(deps.calls[0].opts?.env).toEqual({ ...gitAuthEnv('t0k'), GIT_TERMINAL_PROMPT: '0' })
    const plain = fakeDeps()
    await remoteBranchExists(plain, 'o/p', 'prod')
    expect(plain.calls[0].opts?.cwd).toBe(plain.neutralDir)
    expect(plain.calls[0].opts?.env).toBeUndefined()
  })
})
