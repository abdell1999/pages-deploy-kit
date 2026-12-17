import { describe, expect, it } from 'vitest'
import { parseArgs } from '../src/args'

const off = { dryRun: false, skipTests: false, publishOnly: false }

describe('parseArgs', () => {
  it('defaults to deploy with all flags off', () => {
    expect(parseArgs([])).toEqual({ command: 'deploy', flags: off, problems: [] })
  })
  it('accepts deploy as an explicit command', () => {
    expect(parseArgs(['deploy']).command).toBe('deploy')
    expect(parseArgs(['deploy']).problems).toEqual([])
  })
  it('parses check', () => {
    expect(parseArgs(['check']).command).toBe('check')
  })
  it('parses the three flags', () => {
    const r = parseArgs(['--dry-run', '--skip-tests', '--publish-only'])
    expect(r.flags).toEqual({ dryRun: true, skipTests: true, publishOnly: true })
    expect(r.problems).toEqual([])
  })
  it('parses help and version', () => {
    expect(parseArgs(['--help']).command).toBe('help')
    expect(parseArgs(['-h']).command).toBe('help')
    expect(parseArgs(['--version']).command).toBe('version')
  })
  it('reports unknown options', () => {
    expect(parseArgs(['--nope']).problems).toEqual(['unknown option --nope'])
  })
  it('reports extra or unknown words', () => {
    expect(parseArgs(['deploy', 'x']).problems.length).toBe(1)
    expect(parseArgs(['frob']).problems.length).toBe(1)
  })
  it('does not treat Object.prototype keys as flags', () => {
    for (const word of ['toString', 'constructor', '__proto__']) {
      const r = parseArgs([word])
      expect(r.problems).toEqual([`unknown command ${word}`])
      expect(r.flags).toEqual(off)
    }
  })
})
