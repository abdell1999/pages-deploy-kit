import type { DeployConfig } from './config'
import type { Deps } from './deps'

export interface Author { name: string; email: string }
export interface Context { ci: boolean; sha: string; sourceRepo: string; token?: string; author?: Author }

const BOT: Author = { name: 'github-actions[bot]', email: '41898282+github-actions[bot]@users.noreply.github.com' }

/** `https://github.com/o/r(.git)` or `git@github.com:o/r(.git)` -> `o/r`; any other host -> undefined. */
export function parseGitHubRemote(url: string): string | undefined {
  const m = /^(?:https:\/\/github\.com\/|git@github\.com:)([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(url.trim())
  return m ? m[1] : undefined
}

async function gitOut(deps: Deps, root: string, args: string[]): Promise<string> {
  const r = await deps.run('git', args, { cwd: root })
  return r.code === 0 ? r.stdout.trim() : ''
}

export async function resolveContext(
  deps: Deps, root: string, config: DeployConfig,
): Promise<{ context?: Context; problems: string[] }> {
  const problems: string[] = []

  if (deps.env.GITHUB_ACTIONS === 'true') {
    const sha = (deps.env.GITHUB_SHA ?? '').trim()
    const sourceRepo = config.sourceRepo ?? (deps.env.GITHUB_REPOSITORY ?? '').trim()
    const token = (deps.env.DEPLOY_TOKEN ?? '').trim()
    if (!token) problems.push('DEPLOY_TOKEN is not set. In CI it is required: pass it as an environment variable.')
    if (!sha) problems.push('GITHUB_SHA is not set.')
    if (!sourceRepo) problems.push('Could not determine the source repository: GITHUB_REPOSITORY is not set. Set "sourceRepo" in the config.')
    if (problems.length > 0) return { problems }
    const email = (deps.env.DEPLOY_EMAIL ?? '').trim()
    const author = email ? { name: config.publicRepo.split('/')[0], email } : BOT
    return { context: { ci: true, sha, sourceRepo, token, author }, problems }
  }

  const sha = await gitOut(deps, root, ['rev-parse', 'HEAD'])
  if (!sha) problems.push('Could not read HEAD (git rev-parse HEAD failed). Is this a git repository with a commit?')
  let sourceRepo = config.sourceRepo
  if (!sourceRepo) {
    sourceRepo = parseGitHubRemote(await gitOut(deps, root, ['remote', 'get-url', 'origin']))
    if (!sourceRepo) problems.push('Could not determine the source repository from the "origin" remote. Set "sourceRepo" (owner/name) in the config.')
  }
  if (!(await gitOut(deps, root, ['config', 'user.name']))) problems.push('git user.name is not set. Run: git config --global user.name "Your Name"')
  if (!(await gitOut(deps, root, ['config', 'user.email']))) problems.push('git user.email is not set. Run: git config --global user.email "you@example.com"')
  if (problems.length > 0) return { problems }
  return { context: { ci: false, sha, sourceRepo: sourceRepo as string }, problems }
}
