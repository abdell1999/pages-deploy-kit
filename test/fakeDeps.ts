import type { Deps, RunResult } from '../src/deps'

export interface RunCall { cmd: string; args: string[]; opts?: { cwd?: string; env?: Record<string, string> } }
export interface ShellCall { command: string; cwd: string; env: Record<string, string | undefined> }

/**
 * In-memory Deps for tests.
 * - `files`: path ('/' separators) -> content. Folders are not stored: `exists` and `listDir` derive them from the keys.
 * - `calls`: every `run` call, in order.
 * - `responses`: answers for `run`, keyed by a "cmd arg0 arg1" prefix; the longest matching key wins.
 *   Unmatched commands answer { code: 0, stdout: '', stderr: '' }.
 * - `shellCalls` / `shellCodes`: every `shell` call, and the exit code per exact command (0 by default).
 * - `logs`: every `log` line.
 * - `tempDirs`: folders handed out by makeTempDir (`/tmp/<prefix><n>`, n from 1).
 * - `removed`: paths passed to `remove` that were folders (a file removal only deletes the key).
 * - `neutralDir`: '/neutral'.
 */
export interface FakeDeps extends Deps {
  files: Map<string, string>
  calls: RunCall[]
  responses: Record<string, Partial<RunResult>>
  shellCalls: ShellCall[]
  shellCodes: Record<string, number>
  logs: string[]
  tempDirs: string[]
  removed: string[]
}

const dirPrefix = (dir: string) => (dir.endsWith('/') ? dir : dir + '/')

export function fakeDeps(overrides: Partial<FakeDeps> = {}): FakeDeps {
  const files = overrides.files ?? new Map<string, string>()
  const calls = overrides.calls ?? []
  const shellCalls = overrides.shellCalls ?? []
  const logs = overrides.logs ?? []
  const keysUnder = (dir: string) => [...files.keys()].filter((p) => p.startsWith(dirPrefix(dir)))
  const fake: FakeDeps = {
    files,
    calls,
    responses: {},
    shellCalls,
    shellCodes: {},
    logs,
    tempDirs: [],
    removed: [],
    async run(cmd, args, opts) {
      calls.push({ cmd, args, opts })
      const line = [cmd, ...args].join(' ')
      const key = Object.keys(fake.responses)
        .filter((k) => line === k || line.startsWith(k + ' '))
        .sort((a, b) => b.length - a.length)[0]
      return { code: 0, stdout: '', stderr: '', ...(key ? fake.responses[key] : {}) }
    },
    async shell(command, opts) {
      shellCalls.push({ command, cwd: opts.cwd, env: opts.env })
      return fake.shellCodes[command] ?? 0
    },
    async readFile(path) {
      const data = files.get(path)
      if (data === undefined) throw new Error(`ENOENT: ${path}`)
      return data
    },
    async writeFile(path, data) { files.set(path, data) },
    async exists(path) { return files.has(path) || keysUnder(path).length > 0 },
    async listDir(path) {
      const prefix = dirPrefix(path)
      const names = new Set<string>()
      for (const key of keysUnder(path)) names.add(key.slice(prefix.length).split('/')[0])
      return [...names]
    },
    async remove(path) {
      const under = keysUnder(path)
      files.delete(path)
      for (const key of under) files.delete(key)
      if (under.length > 0) fake.removed.push(path)
    },
    async copyDir(from, to) {
      const prefix = dirPrefix(from)
      for (const key of keysUnder(from)) files.set(dirPrefix(to) + key.slice(prefix.length), files.get(key) as string)
    },
    async copyFile(from, to) { files.set(to, await fake.readFile(from)) },
    async makeTempDir(prefix) {
      const dir = `/tmp/${prefix}${fake.tempDirs.length + 1}`
      fake.tempDirs.push(dir)
      return dir
    },
    log(line) { logs.push(line) },
    neutralDir: '/neutral',
    env: {},
    platform: 'linux',
    ...overrides,
  }
  return fake
}
