import { describe, expect, it } from 'vitest'
import type { DeployConfig } from '../src/config'
import type { Context } from '../src/context'
import { DeployError } from '../src/errors'
import { publish, renderCommitMessage, verifyOutput } from '../src/publish'
import { gitAuthEnv } from '../src/redact'
import { fakeDeps, type FakeDeps } from './fakeDeps'

const config = (over: Partial<DeployConfig> = {}): DeployConfig => ({
  publicRepo: 'o/app-public', branch: 'prod', out: 'dist', domain: 'a.dev', spa404: false, requiredFiles: [],
  env: {}, githubVariables: [], steps: [], ignoreDirty: [], commitMessage: 'Update from {sourceUrl}/commit/{sha}',
  ...over,
})
const local: Context = { ci: false, sha: 'abc', sourceRepo: 'o/app' }
const ci: Context = {
  ci: true, sha: 'abc', sourceRepo: 'o/app', token: 't0k', author: { name: 'bot', email: 'bot@x.dev' },
}
const OUT = '/root/dist'

function setup(over: Partial<FakeDeps> = {}) {
  const deps = fakeDeps(over)
  deps.files.set(`${OUT}/index.html`, '<h1>hi</h1>')
  deps.files.set(`${OUT}/app.js`, 'js')
  deps.responses['git status'] = { stdout: ' M index.html\n' }
  return deps
}
const gitLines = (d: FakeDeps) => d.calls.map((c) => ['git', ...c.args].join(' '))
const run = (d: FakeDeps, context: Context = local, cfg = config(), dryRun = false) =>
  publish(d, { root: '/root', config: cfg, context, dryRun })

describe('verifyOutput', () => {
  it('reports a missing index.html', async () => {
    const deps = fakeDeps()
    const p = await verifyOutput(deps, OUT, config())
    expect(p.join('\n')).toContain('index.html')
  })
  it('reports a missing required file by name', async () => {
    const deps = setup()
    const p = await verifyOutput(deps, OUT, config({ requiredFiles: ['sw.js'] }))
    expect(p.join('\n')).toContain('sw.js')
  })
  it('reports a CNAME that does not match the domain', async () => {
    const deps = setup()
    deps.files.set(`${OUT}/CNAME`, 'other.dev\n')
    expect((await verifyOutput(deps, OUT, config())).join('\n')).toContain('CNAME')
  })
  it('accepts a matching CNAME', async () => {
    const deps = setup()
    deps.files.set(`${OUT}/CNAME`, 'a.dev\n')
    expect(await verifyOutput(deps, OUT, config())).toEqual([])
  })
})

describe('renderCommitMessage', () => {
  it('fills sourceUrl and sha', () => {
    expect(renderCommitMessage('Update from {sourceUrl}/commit/{sha}', 'o/app', 'abc'))
      .toBe('Update from https://github.com/o/app/commit/abc')
  })
})

describe('publish', () => {
  it('happy path locally', async () => {
    const deps = setup()
    deps.files.set('/tmp/app-public-1/clone/old.js', 'old')
    deps.files.set('/tmp/app-public-1/clone/.git/HEAD', 'ref')
    let snap = new Map<string, string>()
    const orig = deps.run.bind(deps)
    deps.run = async (cmd, args, opts) => {
      if (args.includes('push')) snap = new Map(deps.files)
      return orig(cmd, args, opts)
    }
    const r = await run(deps)
    expect(r.status).toBe('pushed')
    expect(gitLines(deps)).toEqual([
      'git -c core.longpaths=true clone -q --depth 1 --branch prod https://github.com/o/app-public.git ' + r.dir,
      'git config core.longpaths true',
      'git add -A',
      'git status --porcelain',
      'git commit -q -m Update from https://github.com/o/app/commit/abc',
      'git push -q origin HEAD:refs/heads/prod',
    ])
    expect(snap.has(`${r.dir}/old.js`)).toBe(false)
    expect(snap.has(`${r.dir}/.git/HEAD`)).toBe(true)
    expect(snap.get(`${r.dir}/index.html`)).toBe('<h1>hi</h1>')
    expect(snap.get(`${r.dir}/.nojekyll`)).toBe('')
    expect(snap.get(`${r.dir}/CNAME`)).toBe('a.dev')
    expect(deps.removed).toContain(deps.tempDirs[0])
    for (const c of deps.calls) expect(Object.keys(c.opts?.env ?? {}).some((k) => k.startsWith('GIT_CONFIG_'))).toBe(false)
  })

  it('in CI uses the auth env and never puts the token in arguments', async () => {
    const deps = setup()
    await run(deps, ci)
    const by = (n: string) => deps.calls.find((c) => c.args.includes(n))!
    for (const n of ['clone', 'push']) {
      expect(by(n).opts?.env).toMatchObject({ ...gitAuthEnv('t0k'), GIT_TERMINAL_PROMPT: '0' })
    }
    expect(deps.calls.some((c) => c.args.some((a) => a.includes('t0k')))).toBe(false)
    expect(by('commit').opts?.env).toMatchObject({
      GIT_AUTHOR_NAME: 'bot', GIT_AUTHOR_EMAIL: 'bot@x.dev', GIT_COMMITTER_NAME: 'bot', GIT_COMMITTER_EMAIL: 'bot@x.dev',
    })
  })

  it('redacts the token and its base64 from a clone failure', async () => {
    const deps = setup()
    deps.files.set('/tmp/app-public-1/seed', 'x')
    deps.responses['git -c'] = {
      code: 128, stderr: 'fatal: ... Authorization: Basic ' + Buffer.from('x-access-token:t0k').toString('base64') + ' t0k',
    }
    const err = await run(deps, ci).catch((e) => e)
    expect(err).toBeInstanceOf(DeployError)
    expect(err.message).toContain('could not clone')
    expect(err.message).not.toContain('t0k')
    expect(err.message).not.toContain(Buffer.from('x-access-token:t0k').toString('base64'))
    expect(deps.tempDirs).toEqual(['/tmp/app-public-1'])
    expect(deps.removed).toContain('/tmp/app-public-1')
  })

  it('redacts the token and its base64 from a push failure in CI', async () => {
    const deps = setup()
    const b64 = Buffer.from('x-access-token:t0k').toString('base64')
    deps.responses['git push'] = { code: 1, stderr: `remote: denied, header Authorization: Basic ${b64} (t0k)` }
    const err = await run(deps, ci).catch((e) => e)
    expect(err).toBeInstanceOf(DeployError)
    expect(err.message).toContain('run it again')
    expect(err.message).toContain('remote: denied')
    expect(err.message).not.toContain('t0k')
    expect(err.message).not.toContain(b64)
  })

  it('returns no-changes without commit or push and removes the folder', async () => {
    const deps = setup()
    deps.responses['git status'] = { stdout: '' }
    const r = await run(deps)
    expect(r.status).toBe('no-changes')
    expect(gitLines(deps).some((l) => l.includes('commit') || l.includes('push'))).toBe(false)
    expect(deps.removed).toContain(deps.tempDirs[0])
    expect(deps.logs.join('\n')).toContain('Nothing to deploy')
  })

  it('dry run commits but does not push and keeps the folder', async () => {
    const deps = setup()
    const r = await run(deps, local, config(), true)
    expect(r.status).toBe('dry-run')
    const lines = gitLines(deps)
    expect(lines.some((l) => l.includes(' commit '))).toBe(true)
    expect(lines.some((l) => l.includes(' push '))).toBe(false)
    expect(deps.removed).not.toContain(deps.tempDirs[0])
    expect(deps.logs.join('\n')).toContain(deps.tempDirs[0])
  })

  it('dry run with no changes removes the folder', async () => {
    const deps = setup()
    deps.responses['git status'] = { stdout: '' }
    const r = await run(deps, local, config(), true)
    expect(r.status).toBe('no-changes')
    expect(deps.removed).toContain(deps.tempDirs[0])
  })

  it('a cleanup error after a push is logged and the result is still pushed', async () => {
    const deps = setup()
    deps.remove = async (path) => {
      if (path === deps.tempDirs[0]) throw new Error('EBUSY: resource busy')
    }
    const r = await run(deps)
    expect(r.status).toBe('pushed')
    expect(deps.logs.join('\n')).toContain(`! Could not remove the temporary clone ${deps.tempDirs[0]}: EBUSY: resource busy`)
  })

  it('a cleanup error after a git failure keeps the original error', async () => {
    const deps = setup()
    deps.responses['git push'] = { code: 1, stderr: 'rejected' }
    deps.remove = async (path) => {
      if (path === deps.tempDirs[0]) throw new Error('EBUSY: resource busy')
    }
    const err = await run(deps).catch((e) => e)
    expect(err).toBeInstanceOf(DeployError)
    expect(err.message).toContain('run it again')
    expect(deps.logs.join('\n')).toContain('Could not remove the temporary clone')
  })

  it('a rejected push fails, cleans up and is not retried', async () => {
    const deps = setup()
    deps.responses['git push'] = { code: 1, stderr: 'rejected' }
    const err = await run(deps).catch((e) => e)
    expect(err).toBeInstanceOf(DeployError)
    expect(err.message).toContain('run it again')
    expect(deps.removed).toContain(deps.tempDirs[0])
    expect(gitLines(deps).filter((l) => l.includes(' push ')).length).toBe(1)
    expect(gitLines(deps).some((l) => l.includes('--force'))).toBe(false)
  })

  it('creates 404.html from index.html when spa404 and missing', async () => {
    const deps = setup()
    const r = await run(deps, local, config({ spa404: true }), true)
    expect(deps.files.get(`${r.dir}/404.html`)).toBe('<h1>hi</h1>')
  })

  it('refuses an output that contains .git and runs no git', async () => {
    const deps = setup()
    deps.files.set(`${OUT}/.git/config`, 'x')
    const err = await run(deps).catch((e) => e)
    expect(err).toBeInstanceOf(DeployError)
    expect(err.message).toContain('.git')
    expect(deps.calls).toEqual([])
  })

  it('does not clone when the output has problems', async () => {
    const deps = fakeDeps()
    await expect(run(deps)).rejects.toBeInstanceOf(DeployError)
    expect(deps.calls).toEqual([])
  })
})
