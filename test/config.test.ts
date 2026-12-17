import { describe, expect, it } from 'vitest'
import { CONFIG_FILE, loadConfig, parseConfig } from '../src/config'
import { DeployError } from '../src/errors'

const minimal = { publicRepo: 'o/site-public', out: 'dist', steps: [{ name: 'Build', run: 'npm run build' }] }

describe('parseConfig', () => {
  it('applies defaults to a minimal config', () => {
    const { config, problems } = parseConfig(minimal)
    expect(problems).toEqual([])
    expect(config).toMatchObject({
      publicRepo: 'o/site-public', branch: 'prod', out: 'dist', spa404: false, requiredFiles: [],
      env: {}, githubVariables: [], ignoreDirty: [], commitMessage: 'Update from {sourceUrl}/commit/{sha}',
    })
    expect(config?.steps).toEqual([{ name: 'Build', run: 'npm run build', tests: false }])
    expect(config?.domain).toBeUndefined()
    expect(config?.sourceRepo).toBeUndefined()
  })

  it('keeps every field when given', () => {
    const full = {
      publicRepo: 'o/site-public', branch: 'gh-pages', out: '.output/public', domain: 'example.com', spa404: true,
      requiredFiles: ['sw.js'], env: { A: 'b' }, githubVariables: ['TOKEN_X'],
      steps: [{ name: 'Tests', run: 'npx vitest run', tests: true }, { name: 'Build', run: 'npm run build' }],
      ignoreDirty: ['.impeccable'], commitMessage: 'deploy {sha}', sourceRepo: 'o/site',
    }
    const { config, problems } = parseConfig(full)
    expect(problems).toEqual([])
    expect(config).toEqual({ ...full, steps: [{ name: 'Tests', run: 'npx vitest run', tests: true }, { name: 'Build', run: 'npm run build', tests: false }] })
  })

  it('lists all missing required fields at once', () => {
    const { config, problems } = parseConfig({})
    expect(config).toBeUndefined()
    const text = problems.join('\n')
    expect(text).toContain('publicRepo')
    expect(text).toContain('out')
    expect(text).toContain('steps')
  })

  it('rejects a non-object', () => {
    expect(parseConfig([]).problems.join()).toContain(CONFIG_FILE)
  })

  it('rejects repos without owner/name form', () => {
    expect(parseConfig({ ...minimal, publicRepo: 'site-public' }).problems.join()).toContain('publicRepo')
    expect(parseConfig({ ...minimal, sourceRepo: 'a/b/c' }).problems.join()).toContain('sourceRepo')
  })

  it('rejects empty steps and steps without run', () => {
    expect(parseConfig({ ...minimal, steps: [] }).problems.join()).toContain('steps')
    expect(parseConfig({ ...minimal, steps: [{ name: 'x' }] }).problems.join()).toContain('steps[0].run')
    expect(parseConfig({ ...minimal, steps: [{ name: 'ok', run: 'a' }, { name: 'x', run: '  ' }] }).problems.join()).toContain('steps[1].run')
  })

  it('rejects a branch git could misread', () => {
    for (const branch of ['-f', '--force', 'a..b', 'a b', 'prod;rm', 'x:y', '~1']) {
      expect(parseConfig({ ...minimal, branch }).problems.join()).toContain('branch')
    }
    for (const branch of ['prod', 'gh-pages', 'release/v1.2', 'a_b']) {
      expect(parseConfig({ ...minimal, branch }).problems).toEqual([])
    }
  })

  it('rejects unknown fields at top level and inside steps', () => {
    expect(parseConfig({ ...minimal, outDir: 'x' }).problems).toContain('unknown field "outDir"')
    const inStep = parseConfig({ ...minimal, steps: [{ name: 'a', run: 'b', cmd: 'c' }] }).problems.join()
    expect(inStep).toContain('unknown field "steps[0].cmd"')
  })

  it('rejects non-string env values and a non-array ignoreDirty', () => {
    expect(parseConfig({ ...minimal, env: { A: 1 } }).problems.join()).toContain('env')
    expect(parseConfig({ ...minimal, ignoreDirty: 'x' }).problems.join()).toContain('ignoreDirty')
  })

  it('rejects an out that is the repository root', () => {
    for (const out of ['.', './', '.\\', 'a/..', './.']) expect(parseConfig({ ...minimal, out }).problems.join()).toContain('out')
  })
  it('rejects absolute or escaping out paths', () => {
    expect(parseConfig({ ...minimal, out: '/abs' }).problems.join()).toContain('out')
    expect(parseConfig({ ...minimal, out: '../x' }).problems.join()).toContain('out')
    expect(parseConfig({ ...minimal, out: 'C:\\abs' }).problems.join()).toContain('out')
  })
})

function deps(files: Record<string, string>) {
  return {
    readFile: async (p: string) => {
      if (!(p in files)) throw new Error('ENOENT')
      return files[p]
    },
    exists: async (p: string) => p in files,
  }
}

describe('loadConfig', () => {
  const path = '/repo/' + CONFIG_FILE

  it('reports a missing file naming file and directory', async () => {
    const { config, problems } = await loadConfig(deps({}), '/repo')
    expect(config).toBeUndefined()
    expect(problems.join()).toContain(CONFIG_FILE)
    expect(problems.join()).toContain('/repo')
  })

  it('reports broken JSON with the file name', async () => {
    const { problems } = await loadConfig(deps({ [path]: '{ nope' }), '/repo')
    expect(problems.join()).toContain(CONFIG_FILE)
  })

  it('reads a file with a UTF-8 BOM', async () => {
    const { config, problems } = await loadConfig(deps({ [path]: '\uFEFF' + JSON.stringify(minimal) }), '/repo')
    expect(problems).toEqual([])
    expect(config?.publicRepo).toBe('o/site-public')
  })
})

describe('DeployError', () => {
  it('is an Error with its message', () => {
    const e = new DeployError('boom')
    expect(e).toBeInstanceOf(Error)
    expect(e.message).toBe('boom')
  })
})
