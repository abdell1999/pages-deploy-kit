import { describe, expect, it } from 'vitest'
import { gitAuthEnv, makeRedactor } from '../src/redact'

describe('gitAuthEnv', () => {
  it('builds the three git config variables', () => {
    expect(gitAuthEnv('abc')).toEqual({
      GIT_CONFIG_COUNT: '1',
      GIT_CONFIG_KEY_0: 'http.https://github.com/.extraheader',
      GIT_CONFIG_VALUE_0: 'Authorization: Basic ' + Buffer.from('x-access-token:abc').toString('base64'),
    })
  })
})

describe('makeRedactor', () => {
  it('hides the token and its base64 form', () => {
    const b64 = Buffer.from('x-access-token:s3cr3t').toString('base64')
    const out = makeRedactor('s3cr3t')(`fatal: s3cr3t and Authorization: Basic ${b64} failed; s3cr3t`)
    expect(out).not.toContain('s3cr3t')
    expect(out).not.toContain(b64)
    expect(out).toContain('***')
  })
  it('leaves text alone without a token', () => {
    expect(makeRedactor()('hello s3cr3t')).toBe('hello s3cr3t')
    expect(makeRedactor('')('hello')).toBe('hello')
  })
})
