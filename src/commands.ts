import { createRequire } from 'node:module'
import type { Flags } from './args'
import { localRepoChecks, remoteBranchExists } from './checks'
import { loadConfig, type DeployConfig } from './config'
import { resolveContext, type Context } from './context'
import type { Deps } from './deps'
import { DeployError } from './errors'
import { publish } from './publish'
import { makeRedactor } from './redact'
import { buildStepEnv, runSteps } from './steps'

export const USAGE = [
  'Usage: pages-deploy-kit [command] [options]',
  '',
  'Deploys a static site to a branch of a separate GitHub Pages repository.',
  'Reads pages-deploy.config.json from the current directory.',
  '',
  'Commands:',
  '  deploy (default)    run the steps, then publish the output',
  '  check               validate the config, the repo state and the published branch; change nothing',
  '',
  'Options:',
  '  --dry-run           do everything except the push; keep the clone and say where it is',
  '  --skip-tests        skip the steps marked "tests": true',
  '  --publish-only      do not run the steps; publish an output that already exists',
  '  --help, -h          show this help',
  '  --version           show the version of pages-deploy-kit',
].join('\n')

function packageVersion(): string {
  const pkg = createRequire(import.meta.url)('../package.json') as { version: string }
  return pkg.version
}

function outPath(root: string, config: DeployConfig): string {
  return /^(?:[A-Za-z]:|[\\/])/.test(config.out) ? config.out : `${root.replace(/[\\/]+$/, '')}/${config.out}`
}

export async function runCommand(
  command: 'deploy' | 'check' | 'help' | 'version', flags: Flags, deps: Deps, cwd: string,
): Promise<number> {
  if (command === 'help') {
    deps.log(USAGE)
    return 0
  }
  if (command === 'version') {
    deps.log(packageVersion())
    return 0
  }

  let redact = makeRedactor()
  const say = (line: string) => deps.log(redact(line))
  // Everything the other modules log goes through the redactor too.
  const safe: Deps = { ...deps, log: say }
  const fail = (problems: string[]): number => {
    for (const p of problems) say(`✗ ${p}`)
    return 1
  }

  try {
    const loaded = await loadConfig(deps, cwd)
    if (!loaded.config) return fail(loaded.problems)
    const config = loaded.config

    const resolved = await resolveContext(deps, cwd, config)
    if (!resolved.context) return fail(resolved.problems)
    const context: Context = resolved.context
    redact = makeRedactor(context.token)

    if (!context.ci) {
      const checks = await localRepoChecks(safe, cwd, config, flags.dryRun)
      for (const w of checks.warnings) say(`! ${w}`)
      if (checks.problems.length > 0) return fail(checks.problems)
    }

    if (command === 'check') {
      const remote = await remoteBranchExists(safe, config.publicRepo, config.branch, context.ci ? context.token : undefined)
      if (remote === 'missing') {
        return fail([`branch ${config.branch} does not exist in ${config.publicRepo} (create it first)`])
      }
      if (remote !== 'exists') {
        return fail([`could not check branch ${config.branch} of ${config.publicRepo}:\n${remote.error}`])
      }
      say('All checks passed')
      return 0
    }

    if (!flags.publishOnly) {
      const stepEnv: Record<string, string | undefined> = await buildStepEnv(safe, config, context)
      // The build steps never need the deploy token; do not hand it to code that runs in them.
      stepEnv.DEPLOY_TOKEN = undefined
      await runSteps(safe, cwd, config.steps, stepEnv, { skipTests: flags.skipTests, outAbs: outPath(cwd, config) })
    }

    const result = await publish(safe, { root: cwd, config, context, dryRun: flags.dryRun })
    if (result.status === 'pushed') {
      say(`Deployed. GitHub Pages takes 1–5 minutes to serve it${config.domain ? ` at https://${config.domain}` : ''}`)
    }
    return 0
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e)
    say(e instanceof DeployError ? `✗ ${message}` : `✗ Unexpected error: ${message}`)
    return 1
  }
}
