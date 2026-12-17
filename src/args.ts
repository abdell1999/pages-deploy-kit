export interface Flags {
  dryRun: boolean
  skipTests: boolean
  publishOnly: boolean
}

export type Command = 'deploy' | 'check' | 'help' | 'version'

const FLAGS: Record<string, keyof Flags> = {
  '--dry-run': 'dryRun',
  '--skip-tests': 'skipTests',
  '--publish-only': 'publishOnly',
}

/**
 * No command word means `deploy`. `--help`/`-h` and `--version` win over any command.
 * Unknown options, unknown commands and extra words are returned as problems.
 */
export function parseArgs(argv: string[]): { command: Command; flags: Flags; problems: string[] } {
  const flags: Flags = { dryRun: false, skipTests: false, publishOnly: false }
  const problems: string[] = []
  const words: string[] = []
  let help = false
  let version = false

  for (const arg of argv) {
    if (arg === '--help' || arg === '-h') help = true
    else if (arg === '--version') version = true
    else if (Object.hasOwn(FLAGS, arg)) flags[FLAGS[arg]!] = true
    else if (arg.startsWith('-') && arg !== '-') problems.push(`unknown option ${arg}`)
    else words.push(arg)
  }

  let command: Command = 'deploy'
  if (words.length > 0) {
    const first = words[0]!
    if (first === 'deploy' || first === 'check') command = first
    else problems.push(`unknown command ${first}`)
    for (const extra of words.slice(1)) problems.push(`unexpected argument ${extra}`)
  }
  if (help) command = 'help'
  else if (version) command = 'version'
  return { command, flags, problems }
}
