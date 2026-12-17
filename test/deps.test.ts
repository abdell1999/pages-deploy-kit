import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { realDeps } from '../src/deps'

let base: string
const deps = realDeps()

beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), 'pdk-test-'))
})
afterEach(async () => {
  await rm(base, { recursive: true, force: true })
})

describe('realDeps filesystem', () => {
  it('copyDir copies subfolders and dot files', async () => {
    const from = join(base, 'from')
    const to = join(base, 'to')
    await mkdir(join(from, 'sub', 'deep'), { recursive: true })
    await mkdir(to)
    await writeFile(join(from, '.nojekyll'), '')
    await writeFile(join(from, 'index.html'), 'hi')
    await writeFile(join(from, 'sub', 'deep', 'a.txt'), 'a')
    await deps.copyDir(from, to)
    expect(await readFile(join(to, 'sub', 'deep', 'a.txt'), 'utf8')).toBe('a')
    expect(await deps.exists(join(to, '.nojekyll'))).toBe(true)
    expect(await readFile(join(to, 'index.html'), 'utf8')).toBe('hi')
  })

  it('listDir returns hidden entries too', async () => {
    await mkdir(join(base, '.git'))
    await writeFile(join(base, 'index.html'), 'x')
    expect((await deps.listDir(base)).sort()).toEqual(['.git', 'index.html'])
  })

  it('remove deletes a folder with content and tolerates missing paths', async () => {
    const dir = join(base, 'd')
    await mkdir(join(dir, 'x'), { recursive: true })
    await writeFile(join(dir, 'x', 'f'), '1')
    await deps.remove(dir)
    expect(await deps.exists(dir)).toBe(false)
    await expect(deps.remove(join(base, 'nope'))).resolves.toBeUndefined()
  })

  it('writeFile, readFile and copyFile round-trip', async () => {
    const a = join(base, 'a.txt')
    const b = join(base, 'b.txt')
    await deps.writeFile(a, 'data')
    await deps.copyFile(a, b)
    expect(await deps.readFile(b)).toBe('data')
  })

  it('makeTempDir creates an empty folder with the prefix', async () => {
    const dir = await deps.makeTempDir('pdk-')
    try {
      expect(basename(dir).startsWith('pdk-')).toBe(true)
      expect(await deps.listDir(dir)).toEqual([])
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})

describe('realDeps processes', () => {
  it('run captures stdout and merges env', async () => {
    const r = await deps.run('node', ['-e', 'process.stdout.write(process.env.X)'], { env: { X: 'ok' } })
    expect(r).toEqual({ code: 0, stdout: 'ok', stderr: '' })
  })

  it('run reports a non-zero exit code', async () => {
    const r = await deps.run('node', ['-e', 'process.stderr.write("bad");process.exit(4)'])
    expect(r.code).toBe(4)
    expect(r.stderr).toBe('bad')
  })

  it('shell returns the exit code', async () => {
    expect(await deps.shell('node -e "process.exit(3)"', { cwd: base, env: {} })).toBe(3)
  })

  it('shell removes variables whose value is undefined', async () => {
    process.env.PDK_SECRET_TEST = 'shh'
    try {
      const code = await deps.shell('node -e "process.exit(process.env.PDK_SECRET_TEST === undefined ? 0 : 5)"', {
        cwd: base, env: { PDK_SECRET_TEST: undefined },
      })
      expect(code).toBe(0)
    } finally {
      delete process.env.PDK_SECRET_TEST
    }
  })
})
