import type { Deps } from './deps'

export const CONFIG_FILE = 'pages-deploy.config.json'

export interface Step {
  name: string
  run: string
  tests: boolean
}

export interface DeployConfig {
  publicRepo: string
  branch: string
  out: string
  domain?: string
  spa404: boolean
  requiredFiles: string[]
  env: Record<string, string>
  githubVariables: string[]
  steps: Step[]
  ignoreDirty: string[]
  commitMessage: string
  sourceRepo?: string
}

type Obj = Record<string, unknown>
type Result = { config?: DeployConfig; problems: string[] }

const TOP_KEYS = [
  'publicRepo', 'branch', 'out', 'domain', 'spa404', 'requiredFiles', 'env', 'githubVariables',
  'steps', 'ignoreDirty', 'commitMessage', 'sourceRepo',
]
const STEP_KEYS = ['name', 'run', 'tests']
const REPO_RE = /^[\w.-]+\/[\w.-]+$/
const BRANCH_RE = /^[A-Za-z0-9._/-]+$/

function isObj(v: unknown): v is Obj {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function checkUnknown(obj: Obj, allowed: string[], prefix: string, problems: string[]): void {
  for (const key of Object.keys(obj)) {
    if (!allowed.includes(key)) problems.push(`unknown field "${prefix}${key}"`)
  }
}

function optString(obj: Obj, key: string, problems: string[]): string | undefined {
  const v = obj[key]
  if (v === undefined) return undefined
  if (typeof v !== 'string' || v.trim() === '') {
    problems.push(`"${key}" must be a non-empty string`)
    return undefined
  }
  return v
}

function optRepo(obj: Obj, key: string, problems: string[]): string | undefined {
  const v = optString(obj, key, problems)
  if (v !== undefined && !REPO_RE.test(v)) {
    problems.push(`"${key}" must be in the form owner/name`)
    return undefined
  }
  return v
}

function strList(obj: Obj, key: string, problems: string[]): string[] {
  const v = obj[key]
  if (v === undefined) return []
  if (!Array.isArray(v) || v.some((x) => typeof x !== 'string')) {
    problems.push(`"${key}" must be an array of strings`)
    return []
  }
  return v as string[]
}

function isInsideRepo(p: string): boolean {
  if (p.startsWith('/') || p.startsWith('\\') || /^[A-Za-z]:/.test(p)) return false
  const parts = p.split(/[\\/]+/)
  if (parts.includes('..')) return false
  return parts.some((x) => x !== '' && x !== '.') // '.', './' would be the repo root
}

function parseSteps(raw: unknown, problems: string[]): Step[] {
  if (raw === undefined) {
    problems.push('"steps" is required (at least one step)')
    return []
  }
  if (!Array.isArray(raw) || raw.length === 0) {
    problems.push('"steps" must be a non-empty array')
    return []
  }
  const steps: Step[] = []
  raw.forEach((s, i) => {
    const at = `steps[${i}]`
    if (!isObj(s)) {
      problems.push(`"${at}" must be an object`)
      return
    }
    checkUnknown(s, STEP_KEYS, `${at}.`, problems)
    if (typeof s.run !== 'string' || s.run.trim() === '') problems.push(`"${at}.run" must be a non-empty string`)
    if (s.name !== undefined && (typeof s.name !== 'string' || s.name.trim() === '')) {
      problems.push(`"${at}.name" must be a non-empty string`)
    }
    if (s.tests !== undefined && typeof s.tests !== 'boolean') problems.push(`"${at}.tests" must be true or false`)
    const run = typeof s.run === 'string' ? s.run : ''
    steps.push({
      name: typeof s.name === 'string' && s.name.trim() !== '' ? s.name : run,
      run,
      tests: s.tests === true,
    })
  })
  return steps
}

export function parseConfig(raw: unknown): Result {
  const problems: string[] = []
  if (!isObj(raw)) return { problems: [`${CONFIG_FILE} must contain a JSON object`] }
  checkUnknown(raw, TOP_KEYS, '', problems)

  let publicRepo = ''
  if (raw.publicRepo === undefined) problems.push('"publicRepo" is required (owner/name)')
  else publicRepo = optRepo(raw, 'publicRepo', problems) ?? ''

  let out = ''
  if (raw.out === undefined) problems.push('"out" is required (the generated folder)')
  else {
    const o = optString(raw, 'out', problems)
    if (o !== undefined) {
      if (!isInsideRepo(o)) problems.push('"out" must be a relative path inside the repository')
      else out = o
    }
  }

  let branch = 'prod'
  const b = optString(raw, 'branch', problems)
  if (b !== undefined) {
    if (!BRANCH_RE.test(b) || b.startsWith('-') || b.includes('..')) {
      problems.push('"branch" may only contain letters, digits, ".", "_", "/" and "-", must not start with "-" and must not contain ".."')
    } else branch = b
  }
  const domain = optString(raw, 'domain', problems)
  const commitMessage = optString(raw, 'commitMessage', problems) ?? 'Update from {sourceUrl}/commit/{sha}'
  const sourceRepo = optRepo(raw, 'sourceRepo', problems)

  let spa404 = false
  if (raw.spa404 !== undefined) {
    if (typeof raw.spa404 !== 'boolean') problems.push('"spa404" must be true or false')
    else spa404 = raw.spa404
  }

  let env: Record<string, string> = {}
  if (raw.env !== undefined) {
    if (!isObj(raw.env) || Object.values(raw.env).some((v) => typeof v !== 'string')) {
      problems.push('"env" must be an object of string values')
    } else env = raw.env as Record<string, string>
  }

  const requiredFiles = strList(raw, 'requiredFiles', problems)
  const githubVariables = strList(raw, 'githubVariables', problems)
  const ignoreDirty = strList(raw, 'ignoreDirty', problems)
  const steps = parseSteps(raw.steps, problems)

  if (problems.length > 0) return { problems }

  const config: DeployConfig = {
    publicRepo, branch, out, spa404, requiredFiles, env, githubVariables, steps, ignoreDirty, commitMessage,
  }
  if (domain !== undefined) config.domain = domain
  if (sourceRepo !== undefined) config.sourceRepo = sourceRepo
  return { config, problems }
}

export async function loadConfig(deps: Pick<Deps, 'readFile' | 'exists'>, root: string): Promise<Result> {
  const path = root.replace(/[\\/]+$/, '') + '/' + CONFIG_FILE
  if (!(await deps.exists(path))) {
    return { problems: [`${CONFIG_FILE} not found in ${root}. Run the command from the repository root.`] }
  }
  let text: string
  try {
    text = await deps.readFile(path)
  } catch (e) {
    return { problems: [`Could not read ${CONFIG_FILE}: ${(e as Error).message}`] }
  }
  let raw: unknown
  try {
    raw = JSON.parse(text.replace(/^\uFEFF/, ''))
  } catch (e) {
    return { problems: [`${CONFIG_FILE} is not valid JSON: ${(e as Error).message}`] }
  }
  return parseConfig(raw)
}
