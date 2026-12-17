import { describe, expect, it } from 'vitest'
import { parseGitHubRemote, resolveContext } from '../src/context'
import type { DeployConfig } from '../src/config'
import { fakeDeps } from './fakeDeps'

const config = (extra: Partial<DeployConfig> = {}): DeployConfig => ({
  publicRepo: 'abdell1999/app-public', branch: 'prod', out: 'dist', spa404: false, requiredFiles: [],
  env: {}, githubVariables: [], steps: [{ name: 'b', run: 'b', tests: false }], ignoreDirty: [],
  commitMessage: 'm', ...extra,
})

describe('parseGitHubRemote', () => {
  it('parses the four GitHub formats', () => {
    expect(parseGitHubRemote('https://github.com/o/r')).toBe('o/r')
    expect(parseGitHubRemote('https://github.com/o/r.git')).toBe('o/r')
    expect(parseGitHubRemote('git@github.com:o/r')).toBe('o/r')
    expect(parseGitHubRemote('git@github.com:o/r.git')).toBe('o/r')
  })
  it('returns undefined for other hosts', () => {
    expect(parseGitHubRemote('https://gitlab.com/o/r.git')).toBeUndefined()
  })
})

describe('resolveContext in CI', () => {
  const ciEnv = { GITHUB_ACTIONS: 'true', GITHUB_SHA: 'abc', GITHUB_REPOSITORY: 'o/app', DEPLOY_TOKEN: 't' }

  it('uses the bot author without DEPLOY_EMAIL', async () => {
    const deps = fakeDeps({ env: ciEnv })
    const r = await resolveContext(deps, '/r', config())
    expect(r.problems).toEqual([])
    expect(r.context).toEqual({
      ci: true, sha: 'abc', sourceRepo: 'o/app', token: 't',
      author: { name: 'github-actions[bot]', email: '41898282+github-actions[bot]@users.noreply.github.com' },
    })
  })
  it('uses the owner of publicRepo with DEPLOY_EMAIL', async () => {
    const deps = fakeDeps({ env: { ...ciEnv, DEPLOY_EMAIL: 'me@x.dev' } })
    const r = await resolveContext(deps, '/r', config())
    expect(r.context?.author).toEqual({ name: 'abdell1999', email: 'me@x.dev' })
  })
  it('config.sourceRepo wins over GITHUB_REPOSITORY', async () => {
    const r = await resolveContext(fakeDeps({ env: ciEnv }), '/r', config({ sourceRepo: 'x/y' }))
    expect(r.context?.sourceRepo).toBe('x/y')
  })
  it('reports a missing DEPLOY_TOKEN', async () => {
    const { DEPLOY_TOKEN: _t, ...env } = ciEnv
    const r = await resolveContext(fakeDeps({ env }), '/r', config())
    expect(r.problems.join('\n')).toContain('DEPLOY_TOKEN')
  })
  it('reports a missing GITHUB_SHA', async () => {
    const { GITHUB_SHA: _s, ...env } = ciEnv
    const r = await resolveContext(fakeDeps({ env }), '/r', config())
    expect(r.context).toBeUndefined()
    expect(r.problems.join('\n')).toContain('GITHUB_SHA')
  })
  it('trims the token and treats a blank one as absent', async () => {
    const ok = await resolveContext(fakeDeps({ env: { ...ciEnv, DEPLOY_TOKEN: ' t\n' } }), '/r', config())
    expect(ok.context?.token).toBe('t')
    const bad = await resolveContext(fakeDeps({ env: { ...ciEnv, DEPLOY_TOKEN: '  ' } }), '/r', config())
    expect(bad.problems.join('\n')).toContain('DEPLOY_TOKEN')
  })
})

describe('resolveContext locally', () => {
  const localDeps = () => {
    const deps = fakeDeps({ env: {} })
    deps.responses['git rev-parse HEAD'] = { stdout: 'deadbeef\n' }
    deps.responses['git remote get-url origin'] = { stdout: 'git@github.com:o/app.git\n' }
    deps.responses['git config user.name'] = { stdout: 'Me\n' }
    deps.responses['git config user.email'] = { stdout: 'me@x.dev\n' }
    return deps
  }

  it('reads sha and sourceRepo from git', async () => {
    const r = await resolveContext(localDeps(), '/r', config())
    expect(r.problems).toEqual([])
    expect(r.context).toEqual({ ci: false, sha: 'deadbeef', sourceRepo: 'o/app' })
  })
  it('reports an empty user.email', async () => {
    const deps = localDeps()
    deps.responses['git config user.email'] = { stdout: '\n' }
    const r = await resolveContext(deps, '/r', config())
    expect(r.problems.join('\n')).toContain('user.email')
  })
  it('config.sourceRepo wins over origin', async () => {
    const r = await resolveContext(localDeps(), '/r', config({ sourceRepo: 'x/y' }))
    expect(r.context?.sourceRepo).toBe('x/y')
  })
  it('suggests sourceRepo when origin is not GitHub', async () => {
    const deps = localDeps()
    deps.responses['git remote get-url origin'] = { stdout: 'https://gitlab.com/o/r.git\n' }
    const r = await resolveContext(deps, '/r', config())
    expect(r.problems.join('\n')).toContain('sourceRepo')
  })
})
