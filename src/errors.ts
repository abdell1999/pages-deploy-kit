/** Expected failure: the CLI prints its message without a stack trace. */
export class DeployError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'DeployError'
  }
}
