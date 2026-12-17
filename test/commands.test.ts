import { describe, expect, it } from 'vitest'
import { runCommand, USAGE } from '../src/commands'
import type { Flags } from '../src/args'
import { CONFIG_FILE } from '../src/config'
import { fakeDeps, type FakeDeps } from './fakeDeps'

const flags = (over: Partial<Flags> = {}): Flags => ({ dryRun: false, skipTests: false, publishOnly: false, ...over })
const ROOT = '/repo'
const CONFIG = JSON.stringify({
  publicRepo: 'o/site-public', out: 'dist', domain: 'example.dev',
  steps: [{ name: 'Build', run: 'build it' }],
})

function localDeps(over: Partial<FakeDeps> = {}): FakeDeps {
  const deps = fakeDeps({ files: new Map([[`${ROOT}/${CONFIG_FILE}`, CONFIG]]), ...over })
  deps.files.set(`${ROOT}/dist/index.html`, 'x')
  Object.assign(deps.responses, {
    'git rev-parse --abbrev-ref HEAD': { stdout: 'main\n' },
    'git rev-parse HEAD': { stdout: 'abc123\n' },
    'git rev-parse origin/main': { stdout: 'abc123\n' },
    'git remote get-url origin': { stdout: 'https://github.com/o/app.git\n' },
    'git config user.name': { stdout: 'Me\n' },
    'git config user.email': { stdout: 'me@example.com\n' },
    'git status --porcelain --untracked-files=no': { stdout: '' },
    'git ls-remote': { stdout: 'abc\trefs/heads/prod\n' },
    'git status --porcelain': { stdout: 'M index.html\n' },
  })
  return deps
}
// 'git status --porcelain' also prefixes 'git status --porcelain --untracked-files=no'; the longer key wins there.

const cloned = (d: FakeDeps) => d.calls.some((c) => c.cmd === 'git' && c.args.includes('clone'))

describe('runCommand', () => {
  it('help prints the usage and exits 0', async () => {
    const deps = fakeDeps()
    expect(await runCommand('help', flags(), deps, ROOT)).toBe(0)
    expect(deps.logs.join('\n')).toContain('--publish-only')
    expect(USAGE).toContain('--dry-run')
  })

  it('version prints the package version', async () => {
    const deps = fakeDeps()
    expect(await runCommand('version', flags(), deps, ROOT)).toBe(0)
    expect(deps.logs[0]).toMatch(/^\d+\.\d+\.\d+/)
  })

  it('fails with a message naming the config file when it is missing', async () => {
    const deps = fakeDeps()
    expect(await runCommand('deploy', flags(), deps, ROOT)).toBe(1)
    expect(deps.logs.join('\n')).toContain('pages-deploy.config.json')
  })

  it('local deploy runs the steps before cloning and exits 0', async () => {
    const deps = localDeps()
    const order: string[] = []
    const run = deps.run.bind(deps)
    const shell = deps.shell.bind(deps)
    deps.run = async (cmd, args, opts) => { if (args.includes('clone')) order.push('clone'); return run(cmd, args, opts) }
    deps.shell = async (c, o) => { order.push('shell'); return shell(c, o) }
    expect(await runCommand('deploy', flags(), deps, ROOT)).toBe(0)
    expect(order).toEqual(['shell', 'clone'])
    expect(deps.logs.join('\n')).toContain('Deployed. GitHub Pages takes 1–5 minutes to serve it at https://example.dev')
  })

  it('--publish-only makes no shell call', async () => {
    const deps = localDeps()
    expect(await runCommand('deploy', flags({ publishOnly: true }), deps, ROOT)).toBe(0)
    expect(deps.shellCalls).toHaveLength(0)
    expect(cloned(deps)).toBe(true)
  })

  it('a failing step exits 1 without cloning', async () => {
    const deps = localDeps()
    deps.shellCodes['build it'] = 2
    expect(await runCommand('deploy', flags(), deps, ROOT)).toBe(1)
    expect(deps.logs.join('\n')).toContain('✗')
    expect(cloned(deps)).toBe(false)
  })

  it('CI without DEPLOY_TOKEN fails before any step', async () => {
    const deps = localDeps({ env: { GITHUB_ACTIONS: 'true', GITHUB_SHA: 'abc', GITHUB_REPOSITORY: 'o/app' } })
    expect(await runCommand('deploy', flags(), deps, ROOT)).toBe(1)
    expect(deps.logs.join('\n')).toContain('DEPLOY_TOKEN')
    expect(deps.shellCalls).toHaveLength(0)
  })

  it('steps do not see DEPLOY_TOKEN, and the token never reaches the log', async () => {
    const deps = localDeps({ env: { GITHUB_ACTIONS: 'true', GITHUB_SHA: 'abc', GITHUB_REPOSITORY: 'o/app', DEPLOY_TOKEN: 'sekret-token' } })
    deps.responses['git -c'] = { code: 128, stderr: 'fatal: header sekret-token' }
    expect(await runCommand('deploy', flags(), deps, ROOT)).toBe(1)
    expect(deps.shellCalls).toHaveLength(1)
    expect(deps.shellCalls[0]!.env).toHaveProperty('DEPLOY_TOKEN', undefined)
    const log = deps.logs.join('\n')
    expect(log).not.toContain('sekret-token')
    expect(log).toContain('***')
  })

  it('check with a missing remote branch exits 1 without steps or clone', async () => {
    const deps = localDeps()
    deps.responses['git ls-remote'] = { stdout: '' }
    expect(await runCommand('check', flags(), deps, ROOT)).toBe(1)
    expect(deps.shellCalls).toHaveLength(0)
    expect(cloned(deps)).toBe(false)
  })

  it('check reports a failing ls-remote with its stderr, not as a missing branch', async () => {
    const deps = localDeps()
    deps.responses['git ls-remote'] = { code: 128, stderr: 'fatal: unable to access: The requested URL returned error: 400\n' }
    expect(await runCommand('check', flags(), deps, ROOT)).toBe(1)
    const log = deps.logs.join('\n')
    expect(log).toContain('error: 400')
    expect(log).not.toContain('does not exist')
  })

  it('check in CI runs ls-remote outside the checkout with the token, and never logs it', async () => {
    const deps = localDeps({ env: { GITHUB_ACTIONS: 'true', GITHUB_SHA: 'abc', GITHUB_REPOSITORY: 'o/app', DEPLOY_TOKEN: 'sekret-token' } })
    deps.responses['git ls-remote'] = { code: 128, stderr: 'fatal: sekret-token' }
    expect(await runCommand('check', flags(), deps, ROOT)).toBe(1)
    const call = deps.calls.find((c) => c.args[0] === 'ls-remote')!
    expect(call.opts?.cwd).toBe(deps.neutralDir)
    expect(call.opts?.env).toHaveProperty('GIT_CONFIG_COUNT', '1')
    expect(deps.logs.join('\n')).not.toContain('sekret-token')
  })

  it('check passes when everything is fine', async () => {
    const deps = localDeps()
    expect(await runCommand('check', flags(), deps, ROOT)).toBe(0)
    expect(deps.logs.join('\n')).toContain('All checks passed')
    expect(deps.shellCalls).toHaveLength(0)
  })
})
