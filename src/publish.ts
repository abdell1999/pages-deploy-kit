import type { DeployConfig } from './config'
import type { Context } from './context'
import type { Deps } from './deps'
import { DeployError } from './errors'
import { gitAuthEnv, makeRedactor } from './redact'

export interface PublishResult { status: 'pushed' | 'no-changes' | 'dry-run'; dir: string }

/** One problem per missing or inconsistent piece of the built output. */
export async function verifyOutput(deps: Deps, outAbs: string, config: DeployConfig): Promise<string[]> {
  const problems: string[] = []
  if (!(await deps.exists(`${outAbs}/index.html`))) problems.push(`${outAbs}/index.html is missing`)
  if (await deps.exists(`${outAbs}/.git`)) problems.push(`${outAbs}/.git exists; the output must not contain a git repository`)
  for (const file of config.requiredFiles) {
    if (!(await deps.exists(`${outAbs}/${file}`))) problems.push(`required file ${file} is missing from ${outAbs}`)
  }
  if (config.domain && (await deps.exists(`${outAbs}/CNAME`))) {
    const found = (await deps.readFile(`${outAbs}/CNAME`)).trim()
    if (found !== config.domain) problems.push(`CNAME in the output is "${found}" but the configured domain is "${config.domain}"`)
  }
  return problems
}

export function renderCommitMessage(template: string, sourceRepo: string, sha: string): string {
  return template.split('{sourceUrl}').join(`https://github.com/${sourceRepo}`).split('{sha}').join(sha)
}

export async function publish(
  deps: Deps,
  input: { root: string; config: DeployConfig; context: Context; dryRun: boolean },
): Promise<PublishResult> {
  const { root, config, context, dryRun } = input
  const outAbs = /^(?:[A-Za-z]:|[\\/])/.test(config.out) ? config.out : `${root.replace(/[\\/]+$/, '')}/${config.out}`

  const problems = await verifyOutput(deps, outAbs, config)
  if (problems.length > 0) {
    throw new DeployError(`the output is not ready to publish:\n${problems.map((p) => `  ${p}`).join('\n')}`)
  }

  const redact = makeRedactor(context.ci ? context.token : undefined)
  const netEnv: Record<string, string> | undefined = context.ci && context.token
    ? { ...gitAuthEnv(context.token), GIT_TERMINAL_PROMPT: '0' }
    : undefined
  const commitEnv: Record<string, string> | undefined = context.ci && context.author
    ? {
        GIT_AUTHOR_NAME: context.author.name, GIT_AUTHOR_EMAIL: context.author.email,
        GIT_COMMITTER_NAME: context.author.name, GIT_COMMITTER_EMAIL: context.author.email,
      }
    : undefined
  const git = (args: string[], cwd?: string, env?: Record<string, string>) =>
    deps.run('git', args, { ...(cwd ? { cwd } : {}), ...(env ? { env } : {}) })
  const fail = (message: string, stderr: string): DeployError =>
    new DeployError(`${message}${stderr.trim() ? `\n${redact(stderr.trim())}` : ''}`)

  const repoName = config.publicRepo.split('/')[1]
  const tmp = await deps.makeTempDir(`${repoName}-`)
  const dir = `${tmp}/clone`
  let keep = false
  try {
    const clone = await git([
      '-c', 'core.longpaths=true', 'clone', '-q', '--depth', '1', '--branch', config.branch,
      `https://github.com/${config.publicRepo}.git`, dir,
    ], undefined, netEnv)
    if (clone.code !== 0) throw fail(`could not clone branch ${config.branch} of ${config.publicRepo}`, clone.stderr)

    const longpaths = await git(['config', 'core.longpaths', 'true'], dir)
    if (longpaths.code !== 0) throw fail('git config core.longpaths failed', longpaths.stderr)

    for (const name of await deps.listDir(dir)) {
      if (name !== '.git') await deps.remove(`${dir}/${name}`)
    }
    await deps.copyDir(outAbs, dir)

    await deps.writeFile(`${dir}/.nojekyll`, '')
    if (config.domain && !(await deps.exists(`${dir}/CNAME`))) await deps.writeFile(`${dir}/CNAME`, config.domain)
    if (config.spa404 && !(await deps.exists(`${dir}/404.html`))) await deps.copyFile(`${dir}/index.html`, `${dir}/404.html`)

    const add = await git(['add', '-A'], dir)
    if (add.code !== 0) throw fail('git add failed', add.stderr)
    const status = await git(['status', '--porcelain'], dir)
    if (status.code !== 0) throw fail('git status failed', status.stderr)
    if (status.stdout.trim() === '') {
      deps.log(`Nothing to deploy: ${config.publicRepo}@${config.branch} already matches the output.`)
      return { status: 'no-changes', dir }
    }

    const commit = await git(['commit', '-q', '-m', renderCommitMessage(config.commitMessage, context.sourceRepo, context.sha)], dir, commitEnv)
    if (commit.code !== 0) throw fail('git commit failed', commit.stderr)

    if (dryRun) {
      keep = true
      deps.log(`Dry run: committed but not pushed. The clone is kept at ${dir}`)
      return { status: 'dry-run', dir }
    }

    const push = await git(['push', '-q', 'origin', `HEAD:refs/heads/${config.branch}`], dir, netEnv)
    if (push.code !== 0) {
      throw fail(`push to ${config.branch} was rejected; another deploy may have landed first, run it again`, push.stderr)
    }
    return { status: 'pushed', dir }
  } finally {
    // A failed cleanup must not hide the result (or the error) of the deploy itself.
    if (!keep) {
      try {
        await deps.remove(tmp)
      } catch (e) {
        deps.log(`! Could not remove the temporary clone ${tmp}: ${e instanceof Error ? e.message : String(e)}`)
      }
    }
  }
}
