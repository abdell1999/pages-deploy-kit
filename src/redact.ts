/** Environment for a git process that authenticates to github.com without putting the token in URLs or arguments. */
export function gitAuthEnv(token: string): Record<string, string> {
  return {
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: 'http.https://github.com/.extraheader',
    GIT_CONFIG_VALUE_0: 'Authorization: Basic ' + Buffer.from(`x-access-token:${token}`).toString('base64'),
  }
}

/** Returns a function that replaces the token and its base64 header form with `***`. */
export function makeRedactor(token?: string): (text: string) => string {
  if (!token) return (text) => text
  const secrets = [Buffer.from(`x-access-token:${token}`).toString('base64'), token]
  return (text) => secrets.reduce((t, s) => t.split(s).join('***'), text)
}
