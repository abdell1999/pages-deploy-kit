import type { DeployConfig, Step } from './config'
import type { Context } from './context'
import type { Deps, RunResult } from './deps'
import { DeployError } from './errors'
import { makeRedactor } from './redact'

const present = (deps: Deps, name: string): boolean => (deps.env[name] ?? '') !== ''

/** Variables to add to the process env for the steps: config `env` plus missing GitHub variables. */
export async function buildStepEnv(deps: Deps, config: DeployConfig, context: Context): Promise<Record<string, string>> {
  const env: Record<string, string> = {}
  for (const [name, value] of Object.entries(config.env)) {
    if (!present(deps, name)) env[name] = value
  }
  for (const name of config.githubVariables) {
    if (present(deps, name)) continue
    if (context.ci) {
      throw new DeployError(`GitHub variable ${name} is not set. In CI pass it with vars.${name} in the workflow (env: ${name}: \${{ vars.${name} }}).`)
    }
    const cannot = `Could not read the GitHub variable ${name} from ${context.sourceRepo}.`
    let r: RunResult
    try {
      r = await deps.run('gh', ['variable', 'get', name, '--repo', context.sourceRepo])
    } catch (e) {
      throw new DeployError(`${cannot} Could not run gh (${e instanceof Error ? e.message : String(e)}). Define ${name} in your environment, or install the GitHub CLI (https://cli.github.com) and run: gh auth login`)
    }
    const value = r.stdout.trim()
    if (r.code !== 0 || value === '') {
      const stderr = makeRedactor(context.token)(r.stderr.trim())
      throw new DeployError(`${cannot} Define ${name} in your environment or run: gh auth login${stderr ? `\n${stderr}` : ''}`)
    }
    env[name] = value
  }
  return env
}

/** Replaces every `{out}` with the absolute out path wrapped in double quotes. */
export function expandOut(run: string, outAbs: string): string {
  return run.split('{out}').join(`"${outAbs}"`)
}

export async function runSteps(
  deps: Deps, root: string, steps: Step[], env: Record<string, string | undefined>,
  opts: { skipTests: boolean; outAbs: string },
): Promise<void> {
  for (const step of steps) {
    if (step.tests && opts.skipTests) {
      deps.log(`skipped: ${step.name}`)
      continue
    }
    deps.log(`==> ${step.name}`)
    const code = await deps.shell(expandOut(step.run, opts.outAbs), { cwd: root, env })
    if (code !== 0) throw new DeployError(`step "${step.name}" failed (exit ${code})`)
  }
}
