import type { DeployConfig } from './config'
import type { Deps } from './deps'
import { gitAuthEnv, makeRedactor } from './redact'

/** True if `path` equals a prefix or lies under it. Windows separators are normalized. */
export function isIgnoredPath(path: string, prefixes: string[]): boolean {
  const p = path.replace(/\\/g, '/')
  return prefixes.some((raw) => {
    const prefix = raw.replace(/\\/g, '/').replace(/\/+$/, '')
    return p === prefix || p.startsWith(prefix + '/')
  })
}

function statusPath(line: string): string {
  let p = line.slice(3)
  const arrow = p.indexOf(' -> ')
  if (arrow !== -1) p = p.slice(arrow + 4)
  return p.replace(/^"|"$/g, '')
}

export async function localRepoChecks(
  deps: Deps, root: string, config: DeployConfig, dryRun: boolean,
): Promise<{ problems: string[]; warnings: string[] }> {
  const problems: string[] = []
  const warnings: string[] = []
  const git = async (args: string[]) => {
    const r = await deps.run('git', args, { cwd: root })
    return { ...r, out: r.stdout.trim() }
  }

  const branch = (await git(['rev-parse', '--abbrev-ref', 'HEAD'])).out
  if (branch !== 'main') problems.push(`You are on branch "${branch}"; deploy from "main".`)

  const status = await git(['status', '--porcelain', '--untracked-files=no'])
  if (status.code !== 0) {
    problems.push(`Could not read the state of the working tree (git status failed)${status.stderr.trim() ? `: ${status.stderr.trim()}` : ''}`)
  } else {
    const dirty = status.stdout.split(/\r?\n/).filter((l) => l.trim() !== '').map(statusPath)
      .filter((p) => !isIgnoredPath(p, config.ignoreDirty))
    if (dirty.length > 0) problems.push(`Uncommitted changes in tracked files:\n${dirty.map((p) => `  ${p}`).join('\n')}`)
  }

  const fetch = await git(['fetch', '-q', 'origin', 'main'])
  let mismatch: string | undefined
  if (fetch.code !== 0) mismatch = 'Could not fetch origin/main; cannot check that main is in sync.'
  else {
    const head = await git(['rev-parse', 'HEAD'])
    const origin = await git(['rev-parse', 'origin/main'])
    if (head.code !== 0 || origin.code !== 0 || head.out === '' || origin.out === '') {
      mismatch = 'Git could not read HEAD/origin/main; cannot check that main is in sync.'
    } else if (head.out !== origin.out) mismatch = 'Local main is not in sync with origin/main. Pull or push first.'
  }
  if (mismatch) (dryRun ? warnings : problems).push(mismatch)
  return { problems, warnings }
}

export type RemoteBranch = 'exists' | 'missing' | { error: string }

/**
 * Asks the public repo whether `branch` exists. Runs in `deps.neutralDir`, outside the checkout, so that a local
 * auth header (actions/checkout persists one) is not sent next to ours. A git failure is an error, not "missing".
 */
export async function remoteBranchExists(
  deps: Deps, publicRepo: string, branch: string, token?: string,
): Promise<RemoteBranch> {
  const ref = `refs/heads/${branch}`
  const env = token ? { ...gitAuthEnv(token), GIT_TERMINAL_PROMPT: '0' } : undefined
  const r = await deps.run(
    'git', ['ls-remote', '--heads', `https://github.com/${publicRepo}.git`, ref],
    { cwd: deps.neutralDir, ...(env ? { env } : {}) },
  )
  if (r.code !== 0) return { error: makeRedactor(token)(r.stderr.trim()) || `git ls-remote exited with code ${r.code}` }
  const found = r.stdout.split(/\r?\n/).some((line) => line.split('\t')[1]?.trim() === ref)
  return found ? 'exists' : 'missing'
}
