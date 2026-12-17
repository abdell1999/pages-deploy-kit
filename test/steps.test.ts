import { describe, expect, it } from 'vitest'
import type { DeployConfig } from '../src/config'
import type { Context } from '../src/context'
import { DeployError } from '../src/errors'
import { buildStepEnv, expandOut, runSteps } from '../src/steps'
import { fakeDeps } from './fakeDeps'

const config = (over: Partial<DeployConfig> = {}): DeployConfig => ({
  publicRepo: 'o/p', branch: 'prod', out: 'dist', spa404: false, requiredFiles: [],
  env: {}, githubVariables: [], steps: [{ name: 'b', run: 'b', tests: false }], ignoreDirty: [], commitMessage: 'm',
  ...over,
})
const local: Context = { ci: false, sha: 'abc', sourceRepo: 'o/app' }
const ci: Context = { ci: true, sha: 'abc', sourceRepo: 'o/app', token: 't' }

describe('buildStepEnv', () => {
  it('config env does not override variables already set', async () => {
    const deps = fakeDeps({ env: { NODE_OPTIONS: 'x' } })
    expect(await buildStepEnv(deps, config({ env: { NODE_OPTIONS: 'a', B: 'b' } }), local)).toEqual({ B: 'b' })
  })
  it('fetches a missing GitHub variable with gh locally', async () => {
    const deps = fakeDeps()
    deps.responses['gh variable get G'] = { stdout: 'v\n' }
    expect(await buildStepEnv(deps, config({ githubVariables: ['G'] }), local)).toEqual({ G: 'v' })
    expect(deps.calls.map((c) => [c.cmd, ...c.args].join(' '))).toEqual(['gh variable get G --repo o/app'])
  })
  it('fails when gh fails', async () => {
    const deps = fakeDeps()
    deps.responses['gh variable get G'] = { code: 1 }
    const p = buildStepEnv(deps, config({ githubVariables: ['G'] }), local)
    await expect(p).rejects.toBeInstanceOf(DeployError)
    await expect(p).rejects.toThrow(/G.*gh auth login|gh auth login.*G/s)
  })
  it('turns a missing gh into a DeployError that names the variable', async () => {
    const deps = fakeDeps()
    deps.run = async () => { throw Object.assign(new Error('spawn gh ENOENT'), { code: 'ENOENT' }) }
    const p = buildStepEnv(deps, config({ githubVariables: ['G'] }), local)
    await expect(p).rejects.toBeInstanceOf(DeployError)
    await expect(p).rejects.toThrow(/G/)
    await expect(p).rejects.toThrow(/install.*gh|gh.*install/is)
    await expect(p).rejects.toThrow(/gh auth login/)
  })
  it('includes the gh error output when gh fails', async () => {
    const deps = fakeDeps()
    deps.responses['gh variable get G'] = { code: 1, stderr: 'HTTP 404: variable G was not found\n' }
    await expect(buildStepEnv(deps, config({ githubVariables: ['G'] }), local)).rejects.toThrow(/HTTP 404: variable G was not found/)
  })
  it('fails when gh prints nothing', async () => {
    const deps = fakeDeps()
    deps.responses['gh variable get G'] = { stdout: '  \n' }
    await expect(buildStepEnv(deps, config({ githubVariables: ['G'] }), local)).rejects.toThrow(/G/)
  })
  it('does not call gh when the variable is in the environment', async () => {
    const deps = fakeDeps({ env: { G: 'z' } })
    expect(await buildStepEnv(deps, config({ githubVariables: ['G'] }), local)).toEqual({})
    expect(deps.calls).toEqual([])
  })
  it('treats an empty value as absent', async () => {
    const deps = fakeDeps({ env: { G: '' } })
    deps.responses['gh variable get G'] = { stdout: 'v' }
    expect(await buildStepEnv(deps, config({ githubVariables: ['G'] }), local)).toEqual({ G: 'v' })
  })
  it('in CI asks for vars. mapping', async () => {
    const deps = fakeDeps()
    const p = buildStepEnv(deps, config({ githubVariables: ['G'] }), ci)
    await expect(p).rejects.toBeInstanceOf(DeployError)
    await expect(p).rejects.toThrow(/vars\./)
    expect(deps.calls).toEqual([])
  })
})

describe('expandOut', () => {
  it('quotes the absolute path', () => {
    expect(expandOut('node check.mjs {out}', 'C:\\Users\\Juan Pérez\\site\\out'))
      .toBe('node check.mjs "C:\\Users\\Juan Pérez\\site\\out"')
  })
  it('replaces every occurrence', () => {
    expect(expandOut('a {out} {out}', '/o')).toBe('a "/o" "/o"')
  })
})

describe('runSteps', () => {
  const steps = [
    { name: 'A', run: 'a', tests: false },
    { name: 'B', run: 'b {out}', tests: false },
    { name: 'C', run: 'c', tests: false },
  ]
  it('stops at the first failing step', async () => {
    const deps = fakeDeps()
    deps.shellCodes['b "/o"'] = 2
    const p = runSteps(deps, '/root', steps, { X: '1' }, { skipTests: false, outAbs: '/o' })
    await expect(p).rejects.toBeInstanceOf(DeployError)
    await expect(p).rejects.toThrow('step "B" failed (exit 2)')
    expect(deps.shellCalls).toHaveLength(2)
    expect(deps.logs).toEqual(['==> A', '==> B'])
  })
  it('passes cwd and env', async () => {
    const deps = fakeDeps()
    await runSteps(deps, '/root', steps.slice(0, 1), { X: '1' }, { skipTests: false, outAbs: '/o' })
    expect(deps.shellCalls[0]).toEqual({ command: 'a', cwd: '/root', env: { X: '1' } })
  })
  it('skips test steps with skipTests', async () => {
    const deps = fakeDeps()
    await runSteps(deps, '/root', [{ name: 'T', run: 't', tests: true }, steps[0]], {}, { skipTests: true, outAbs: '/o' })
    expect(deps.shellCalls.map((c) => c.command)).toEqual(['a'])
    expect(deps.logs).toEqual(['skipped: T', '==> A'])
  })
})
