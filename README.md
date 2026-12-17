# pages-deploy-kit

Deploy a static site to a branch of a **separate GitHub Pages repository**, from your machine or from GitHub Actions, with one command.

It is for projects that keep their source in one repo (`my-app`) and publish the generated site from another, usually public, one (`my-app-public`). One run:

1. checks that the repository is in a state that can be deployed;
2. runs your steps (tests, typecheck, build, your own checks);
3. clones the publish branch of the public repo, replaces its content with your output folder, and adds `CNAME`, `.nojekyll` and, if you ask for it, `404.html`;
4. commits with a link to the source commit and pushes.

Your steps are written once, in a config file, and the same file serves your machine and your workflow.

## Install

```sh
npm install --save-dev pages-deploy-kit
```

Node 20 or newer, and `git` 2.31 or newer on the PATH (the token is passed with `GIT_CONFIG_COUNT`, which older versions ignore). `gh` is only needed if you use `githubVariables` locally. The package has no runtime dependencies.

It is convenient to add a script:

```json
{ "scripts": { "deploy:manual": "pages-deploy-kit" } }
```

and then `npm run deploy:manual -- --dry-run`.

## Configuration

Create `pages-deploy.config.json` in the root of the repository and run the command from there. There is no `--config` or `--cwd` option.

```json
{
  "publicRepo": "my-user/my-blog-public",
  "out": ".output/public",
  "domain": "example.dev",
  "env": {
    "NUXT_APP_BASE_URL": "/",
    "NUXT_PUBLIC_SITE_URL": "https://example.dev",
    "NODE_OPTIONS": "--max-old-space-size=6144"
  },
  "steps": [
    { "name": "Tests", "run": "npx vitest run", "tests": true },
    { "name": "Generating the site", "run": "npm run generate" },
    { "name": "Internal links", "run": "node scripts/check-links.mjs {out}" }
  ],
  "ignoreDirty": [".scratch"]
}
```

| Field | Required | Meaning |
|---|---|---|
| `publicRepo` | yes | `owner/name` of the repository that serves the site. |
| `out` | yes | Folder with the generated site, relative to the repository root. It must contain `index.html`. |
| `steps` | yes | Ordered list of `{ "name", "run", "tests"? }`. At least one. |
| `branch` | no | Branch to publish. Default `prod`. It must already exist; the tool never creates it. |
| `domain` | no | Custom domain. A `CNAME` file is written in the clone. If `out` already has a `CNAME` with another value, the deploy fails. |
| `spa404` | no | If `true` and there is no `404.html`, `index.html` is copied to it. Default `false`. |
| `requiredFiles` | no | Paths inside `out` that must exist besides `index.html` (for example `["sw.js"]`). |
| `env` | no | Variables for every step. Variables already set in the process environment win. |
| `githubVariables` | no | Names of GitHub repository variables. If one is not in the environment, it is read with `gh variable get` before the steps. In CI `gh` is not used: pass them with `vars.` in the workflow. |
| `ignoreDirty` | no | Path prefixes (relative to the root, no globs) whose tracked changes do not block a local deploy. |
| `commitMessage` | no | Commit template. Default `Update from {sourceUrl}/commit/{sha}`. |
| `sourceRepo` | no | `owner/name` of the source repository. Default: taken from the `origin` remote, or from `GITHUB_REPOSITORY` in CI. |

A file with unknown fields or wrong types is rejected, and every problem is listed at once. A UTF-8 BOM at the start of the file is accepted.

### Steps

- Each step is announced by its `name`. If one fails, the deploy stops, nothing is published and it exits with code 1; the message shows the step's name and its exit code.
- Steps marked `"tests": true` are skipped with `--skip-tests`.
- `{out}` in `run` is replaced by the absolute path of `out`, already wrapped in double quotes, so paths with spaces arrive as one argument.
- `run` goes through the system shell: `cmd.exe` on Windows, `sh` elsewhere. Do not write `VAR=value command`, which does not work in `cmd.exe`; put variables in `env` instead.
- Steps run with the repository root as working directory and with `env` applied.
- `DEPLOY_TOKEN` is removed from the environment of the steps.

## Usage

```sh
pages-deploy-kit [deploy] [--dry-run] [--skip-tests] [--publish-only]
pages-deploy-kit check
```

| Command or option | What it does |
|---|---|
| `deploy` (default) | Checks, runs the steps, publishes. |
| `check` | Validates the config, the repository state and that the publish branch exists in the public repo (`git ls-remote`). Runs no step and publishes nothing. |
| `--dry-run` | Does everything except the push. The clone is kept and its path is printed, so you can inspect the commit. If there is nothing to commit, the clone is removed. |
| `--skip-tests` | Skips the steps marked `tests: true`. |
| `--publish-only` | Does not run the steps; publishes an output that already exists. For workflows that build in one job and publish in another. The checks on `index.html` and `requiredFiles` still apply. |
| `--help`, `-h` | Shows the help. |
| `--version` | Shows the version. |

Exit codes: `0` success (also "nothing to deploy"), `1` failure, `2` wrong usage.

## Local and CI modes

CI is detected with `GITHUB_ACTIONS=true`.

**Local**

- You must be on `main`, with no uncommitted changes in tracked files (outside `ignoreDirty`), and `HEAD` must equal `origin/main` after a fetch. With `--dry-run` a mismatch is only a warning.
- git `user.name` and `user.email` must be set; otherwise it fails before running anything.
- The push uses your own git credentials, against a plain `https://github.com/...` URL.

**CI**

- Branch, tree and sync are not checked: the checkout is the commit being deployed (`GITHUB_SHA`).
- `DEPLOY_TOKEN` is required. If it is missing, the run fails before the first step.
- The commit author is `DEPLOY_EMAIL` with the owner of `publicRepo` as name, or `github-actions[bot]` if `DEPLOY_EMAIL` is not set.

### Example workflow

```yaml
- uses: actions/checkout@v7
  with: { persist-credentials: false }
- uses: actions/setup-node@v7
  with: { node-version: "22" }
- run: npm ci
- run: npx pages-deploy-kit
  env:
    DEPLOY_TOKEN: ${{ secrets.DEPLOY_TOKEN }}
    DEPLOY_EMAIL: ${{ secrets.EMAIL }}
    # One line per name in "githubVariables":
    SITE_URL: ${{ vars.SITE_URL }}
```

`persist-credentials: false` keeps `actions/checkout` from saving its own authorization header in the checkout's git config; the tool sends its own, and git would otherwise send both.

`DEPLOY_TOKEN` must be a token with write access to the public repository. Concurrency (`concurrency:` in the workflow) is up to you. A rejected push fails with a message telling you to run again; it never uses `--force` and never retries.

## What it does with the token

- It is passed to git only as an `http.https://github.com/.extraheader` setting (`GIT_CONFIG_COUNT`, `GIT_CONFIG_KEY_0`, `GIT_CONFIG_VALUE_0`) in the environment of the git process. It is never in a URL, a command-line argument, `.git/config` or a file.
- Everything the tool prints passes through a filter that replaces the token and its base64 form with `***`, including git error output.
- It is not given to your steps. Their output goes straight to the console and is not filtered, which is safe because they never receive the token.

## Safety

- Nothing is published if any check or step fails.
- Everything is deleted only inside the temporary clone, never outside it. An `out` that is the repository root, or contains `.git`, is rejected.
- Nothing is added to `out`: `CNAME`, `.nojekyll` and `404.html` are written in the clone.
- On Windows the clone is made with `core.longpaths=true`, so very long file names in the published site do not break the deploy.

## License

MIT
