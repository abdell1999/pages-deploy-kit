import { spawn } from 'node:child_process'
import { promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export interface RunResult { code: number; stdout: string; stderr: string }

/** Everything the tool needs from the outside world; tests swap it for an in-memory fake. */
export interface Deps {
  /** Runs a command without a shell; output is captured. `env` is merged over process.env. */
  run(cmd: string, args: string[], opts?: { cwd?: string; env?: Record<string, string> }): Promise<RunResult>
  /**
   * Runs a command line through the system shell (shell: true) with inherited stdio; returns the exit code.
   * `env` is merged over process.env; a key whose value is `undefined` is removed from the child's environment.
   */
  shell(command: string, opts: { cwd: string; env: Record<string, string | undefined> }): Promise<number>
  readFile(path: string): Promise<string>
  writeFile(path: string, data: string): Promise<void>
  exists(path: string): Promise<boolean>
  /** Names of the direct entries, hidden ones included. */
  listDir(path: string): Promise<string[]>
  /** A file or a folder, recursively; no error if it does not exist. */
  remove(path: string): Promise<void>
  /** Copies the contents of `from` into `to`, recursively (dot files included). */
  copyDir(from: string, to: string): Promise<void>
  copyFile(from: string, to: string): Promise<void>
  /** Creates a fresh empty folder in the OS temp dir, named after `prefix`. */
  makeTempDir(prefix: string): Promise<string>
  log(line: string): void
  /**
   * A folder outside any repository (the OS temp dir). Network git commands that need no repository run here,
   * so they do not read the local config of the checkout (where actions/checkout leaves its own auth header).
   */
  neutralDir: string
  env: Record<string, string | undefined>
  platform: NodeJS.Platform
}

export function realDeps(): Deps {
  return {
    run: (cmd, args, opts = {}) => new Promise((resolve, reject) => {
      const child = spawn(cmd, args, {
        cwd: opts.cwd,
        env: { ...process.env, ...opts.env },
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      })
      child.stdout.setEncoding('utf8')
      child.stderr.setEncoding('utf8')
      let stdout = ''
      let stderr = ''
      child.stdout.on('data', (d: string) => { stdout += d })
      child.stderr.on('data', (d: string) => { stderr += d })
      child.on('error', reject)
      child.on('close', (code) => resolve({ code: code ?? 1, stdout, stderr }))
    }),
    shell: (command, opts) => new Promise((resolve, reject) => {
      const child = spawn(command, {
        cwd: opts.cwd,
        env: { ...process.env, ...opts.env },
        shell: true,
        stdio: 'inherit',
      })
      child.on('error', reject)
      child.on('close', (code) => resolve(code ?? 1))
    }),
    readFile: (path) => fs.readFile(path, 'utf8'),
    writeFile: (path, data) => fs.writeFile(path, data, 'utf8'),
    exists: (path) => fs.access(path).then(() => true, () => false),
    listDir: (path) => fs.readdir(path),
    remove: (path) => fs.rm(path, { recursive: true, force: true, maxRetries: 3 }),
    copyDir: (from, to) => fs.cp(from, to, { recursive: true }),
    copyFile: (from, to) => fs.copyFile(from, to),
    makeTempDir: (prefix) => fs.mkdtemp(join(tmpdir(), prefix)),
    log: (line) => { console.log(line) },
    neutralDir: tmpdir(),
    env: process.env,
    platform: process.platform,
  }
}
