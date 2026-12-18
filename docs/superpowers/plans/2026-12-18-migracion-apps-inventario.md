# pages-deploy-kit migration inventory (11 apps)

Generated 2026-12-18, read-only. Base dir: `C:/Users/abdel/Desktop/Proyectos/<app>`.
CLI facts used (from `pages-deploy-kit/README.md` and `src/publish.ts`): the CLI writes `CNAME` in the clone only when `out` has none; if `out` has a CNAME it is compared after `.trim()` against `domain` (src/publish.ts:17-19), so the CRLF endings in the apps' `public/CNAME` files are tolerated. `.nojekyll` is always added by the CLI, so no step is needed for it. `commitMessage` placeholders: `{sourceUrl}` (= `https://github.com/<sourceRepo>`) and `{sha}`. Steps run through `cmd.exe` on Windows, so no `VAR=x cmd`.

Common to ALL 11 ps1 (not repeated below): requires branch `main` (git rev-parse), no tracked dirty files (`git status --porcelain --untracked-files=no`), `git fetch origin main` and HEAD == origin/main; `-DryRun` / `-SkipTests`; clone `--depth 1 --branch prod` with `core.longpaths=true`; wipe everything but `.git`; robocopy `out` into clone; `git add -A`; "no changes" exit 0; commit; push `origin prod`; cleanup of the temp dir. All of that is what the CLI does. Default commit message `Update from https://github.com/abdell1999/<app>/commit/<sha>` equals the CLI default (except dev-clicker). Default sourceRepo comes from `origin`, so no `sourceRepo` is needed anywhere (ebook-reader hardcodes it, same value).

Cross-cutting differences from the CLI worth knowing:
- Per-app dry-run relaxations in ps1 that the CLI does not replicate exactly: abrjson (ps1:36-62 relaxes branch, dirty and sync in DryRun), ocr-web (ps1:39-48 skips dirty/fetch/sync check entirely in DryRun), abr-liftlog (ps1:45-51 relaxes sync only), dev-clicker (ps1:43-46 relaxes sync only). CLI: "With --dry-run a mismatch is only a warning" (README:104); confirm that it also covers branch and dirty.
- Several ps1 start with a UTF-8 BOM (awesome-editor, image-viewer, ocr-web, offline-converter, qr-studio). Irrelevant once the ps1 is deleted.
- npm script today in every app: `"deploy:manual": "powershell -NoProfile -ExecutionPolicy Bypass -Command \"& ./scripts/deploy-manual.ps1 $args\""` (blog and dev-clicker use `-File scripts/deploy-manual.ps1` instead). Exact line numbers per app below.

---

## 1. abr-liftlog

### 1. Package manager
- pnpm `9.12.2` (`package.json:43` `"packageManager": "pnpm@9.12.2"`, `engines.node >=22.12`). Single package, root. No pnpm-workspace.yaml.
- CI install: `pnpm install --frozen-lockfile` (deploy.yml:24) after `pnpm/action-setup@v4` (no version, reads packageManager). Node 22, `cache: pnpm`.
- ps1: no install step; assumes `pnpm` on PATH.

### 2. Proposed `pages-deploy.config.json`
```json
{
  "publicRepo": "abdell1999/abr-liftlog-public",
  "out": "dist",
  "domain": "liftlog.abdell.dev",
  "steps": [
    { "name": "Typecheck", "run": "pnpm typecheck", "tests": true },
    { "name": "Lint", "run": "pnpm lint", "tests": true },
    { "name": "Tests", "run": "pnpm test", "tests": true },
    { "name": "Build", "run": "pnpm build" },
    { "name": "Drive client ID in the build", "run": "node scripts/check-drive-client.mjs {out}" }
  ]
}
```
`scripts/check-drive-client.mjs` does NOT exist yet (see 3). `public/CNAME` already exists (`liftlog.abdell.dev`, CRLF), Vite copies it to `dist`. Order in ps1: typecheck (ps1:56), lint (57), test (60), build (64).

### 3. Not expressible by the CLI
- Scan of the built JS for the Google Client ID, ps1:67-68:
  `$withClient = Get-ChildItem (Join-Path $out 'assets') -Filter *.js | Select-String -Pattern '[a-z0-9-]+\.apps\.googleusercontent\.com' -List`
  `if (-not $withClient) { Fail 'el build no contiene VITE_GOOGLE_DRIVE_CLIENT_ID; crea .env.production.local ...' }`
  Needs a small cross-platform script (the step above).
- The client ID comes from `.env.production.local` (gitignored, header ps1:13-15), loaded by Vite during `vite build`. Not a gh variable. In CI it comes from `secrets.GOOGLE_DRIVE_CLIENT_ID || vars.GOOGLE_DRIVE_CLIENT_ID` (deploy.yml:31,34) as env `VITE_GOOGLE_DRIVE_CLIENT_ID`; do NOT put it in `githubVariables` (it may be a secret, and local use has the .env file).
- CNAME forced with a trailing newline, ps1:70 `Set-Content ... -Value "liftlog.abdell.dev`n" -NoNewline`: cosmetic, CLI is fine.

### 4. Workflow: `.github/workflows/deploy.yml` ("Verify and publish Liftlog")
- Triggers: `pull_request`, `push` to main, `workflow_dispatch`. `permissions: contents: read`.
- Job `verify` (ubuntu-24.04): checkout@v6 (persist-credentials false), pnpm/action-setup@v4, setup-node@v6 node `'22'` cache pnpm, `pnpm install --frozen-lockfile`, `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm exec playwright install --with-deps chromium`, `pnpm test:e2e` (env VITE_GOOGLE_DRIVE_CLIENT_ID), `pnpm build` (same env), upload-artifact@v6 `liftlog-dist` path `dist/` include-hidden-files, if-no-files-found error.
- Job `publish` (needs verify; `if: github.ref == 'refs/heads/main' && github.event_name != 'pull_request' && vars.PAGES_PUBLISH == 'true'`; concurrency group `liftlog-public-prod`, cancel-in-progress false): download-artifact@v7 `liftlog-dist` into `dist`; NO checkout, NO node. Does NOT use cpina: inline script (deploy.yml:58-78) with `set -euo pipefail`, requires DEPLOY_TOKEN and DEPLOY_EMAIL, `GIT_CONFIG_*` extraheader with base64 token + `::add-mask::`, `git clone https://github.com/abdell1999/abr-liftlog-public.git published`, `git checkout -B prod origin/prod` or `git checkout --orphan prod` if the branch does not exist (deploy.yml:69-73), `rsync -a --delete --exclude=.git ../dist/ ./`, `git add -A`, exit 0 if nothing staged, commit `-c user.name='ABR Liftlog Deploy' -c user.email="$DEPLOY_EMAIL"` message `Deploy ${GITHUB_SHA}`, `git push origin HEAD:prod`.
- Secrets/vars (names): secrets `GOOGLE_DRIVE_CLIENT_ID`, `DEPLOY_TOKEN`, `EMAIL`; vars `GOOGLE_DRIVE_CLIENT_ID`, `PAGES_PUBLISH`.
- Migration implications: the publish job would need `actions/checkout` (to read the config), `setup-node` and the kit installed (or `npx`), then `pages-deploy-kit --publish-only` with the downloaded `dist/` (CNAME is in `public/` so it is in the artifact). The orphan-branch creation is not supported (README:58 "never creates it"); `prod` already exists so it is moot today. Commit name/message change (author `Deploy`-style name becomes owner name; message `Deploy <sha>` becomes `Update from ...`). The verify job (e2e, artifact) can stay as is.

### 5. npm script and docs
- `package.json:12` `"deploy:manual": "powershell -NoProfile -ExecutionPolicy Bypass -Command \"& ./scripts/deploy-manual.ps1 $args\""`
- Docs: `docs/DEPLOYMENT.md:29-31` (usage of deploy:manual, -DryRun, -SkipTests); `docs/DRIVE_SYNC.md:111` (deploy:manual builds locally without GitHub secrets); historical plan/spec only: `docs/superpowers/plans/2026-11-20-google-oauth-production.md:7,148,156,170,183,190`, `docs/superpowers/specs/2026-11-20-google-oauth-production-design.md:18`. No CLAUDE.md/README match.

### 6. git status
Clean (nothing).

---

## 2. abrjson

### 1. Package manager
- pnpm workspace monorepo, root `C:/.../abrjson`, root `package.json` has the deploy script (`package.json:25`), no `packageManager` field, no engines. `pnpm-workspace.yaml`: `packages: ["apps/*", "packages/*"]` plus `overrides` (tar, minimatch, glob). App lives in `apps/web` (package `@abrjson/web`).
- CI install: `pnpm install --frozen-lockfile` (deploy.yml:36), `pnpm/action-setup@v4` with `version: 10`, node `"20"`, `cache: pnpm`. ps1: no install.

### 2. Proposed config
```json
{
  "publicRepo": "abdell1999/abrjson-public",
  "out": "apps/web/.output/public",
  "domain": "json.abdell.dev",
  "spa404": true,
  "env": { "NUXT_APP_BASE_URL": "/" },
  "steps": [
    { "name": "Tests", "run": "pnpm test", "tests": true },
    { "name": "Generate the static site", "run": "pnpm --filter @abrjson/web generate" }
  ]
}
```
CNAME exists in `apps/web/public/CNAME` (`json.abdell.dev`, CRLF). ps1 only writes it if missing (ps1:78-80), same as CLI. 404.html: ps1:83-84 copies index.html only if missing = `spa404: true`.

### 3. Not expressible
Nothing beyond the dry-run relaxations (ps1:36-62).

### 4. Workflow: `.github/workflows/deploy.yml` ("Build and Deploy to Public Repo")
- Triggers: `pull_request`, `push` main. `permissions: contents: read`. Top-level env `REPO_PUBLICO: "abrjson-public"`.
- Job `verify` (ubuntu-24.04, env `E2E_BASE_PATH: /`): checkout@v4, pnpm/action-setup@v4 version 10, setup-node@v4 node 20 cache pnpm, `pnpm install --frozen-lockfile`, `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm --filter @abrjson/web exec playwright install --with-deps chromium`, `pnpm --filter @abrjson/web e2e:build` (differs from ps1's `generate`), touch `.nojekyll` and copy 404.html if missing, `pnpm --filter @abrjson/web test:e2e`, `pnpm --filter @abrjson/web test:perf` (env CI=true, timeout 30 min), upload-artifact@v4 `public-site` path `apps/web/.output/public` include-hidden-files.
- Job `deploy` (needs verify; `if: push && refs/heads/main`; concurrency group `deploy-prod`, no cancel): download-artifact@v4 `public-site` into `public-site`; cpina pinned `@55306faa4ed53b815ae49e564af8cfb359d32ae2` with `API_TOKEN_GITHUB: secrets.DEPLOY_TOKEN`, `source-directory: "public-site"`, `destination-github-username: "abdell1999"`, `destination-repository-name: ${{ env.REPO_PUBLICO }}` (abrjson-public), `user-email: secrets.EMAIL`, `target-branch: "prod"`.
- Secrets: DEPLOY_TOKEN, EMAIL. No vars. Fits the `--publish-only` pattern (artifact download then publish), but the deploy job would need checkout + kit.
- ps1 vs CI difference: ps1 runs only `pnpm test` + `generate`; CI also typecheck/lint/e2e/perf.

### 5. npm script and docs
- `package.json:25` `"deploy:manual": "powershell -NoProfile -ExecutionPolicy Bypass -Command \"& ./scripts/deploy-manual.ps1 $args\""`
- Docs: none (no CLAUDE.md/README/docs match).

### 6. git status
` M apps/web/.nuxtrc` (tracked modification: this WOULD block a local deploy; not ours).

---

## 3. awesome-editor

### 1. Package manager
- pnpm workspace monorepo, root; root `package.json:25` has deploy script; `engines.node >=18`; no `packageManager`. `pnpm-workspace.yaml`: `packages: ["packages/*", "apps/*"]`. Site app is `apps/landing` (package name `landing`).
- CI install: `pnpm install --frozen-lockfile` (deploy-landing.yml:27), pnpm/action-setup@v4 `version: 9`, node `'22'`, `cache: 'pnpm'`.

### 2. Proposed config
```json
{
  "publicRepo": "abdell1999/awesome-editor-public",
  "out": "apps/landing/.output/public",
  "domain": "awesomeeditor.com",
  "env": { "NUXT_APP_BASE_URL": "/" },
  "steps": [
    { "name": "Build workspace packages", "run": "pnpm -r --filter \"./packages/**\" run build" },
    { "name": "Tests", "run": "pnpm test", "tests": true },
    { "name": "Generate the landing", "run": "pnpm --filter landing run generate" },
    { "name": "Check the output", "run": "node scripts/check-landing-output.mjs {out}" }
  ]
}
```
Order from ps1: packages build (ps1:50), tests (54), generate (59), check (61). `apps/landing/public/CNAME` = `awesomeeditor.com` (LF) exists, copied by Nuxt.

### 3. Not expressible
- ps1:40-42, untracked-file guard:
  `$untracked = git status --porcelain --untracked-files=all -- apps/landing packages`
  `if ($untracked) { ...; Fail 'hay archivos sin seguimiento en apps/landing o packages; anadelos a git o borralos' }`
  The CLI ignores untracked files. Could be a first step (`git status --porcelain --untracked-files=all -- apps/landing packages` does not fail by exit code; would need a node script) or be dropped.
- ps1:46 requires sync even in DryRun (no relaxation), like the CLI strict mode.
- CI-only extra step not in ps1: `pnpm --filter landing exec nuxt prepare` before tests (deploy-landing.yml:32-33, "generates .nuxt/tsconfig.json for its tests"). The ps1 does not run it; add as a step before Tests if tests need it locally on a fresh clone.

### 4. Workflow: `.github/workflows/deploy-landing.yml` ("Deploy landing to awesomeeditor.com")
- Trigger: `workflow_dispatch` only (comment lines 3-4: no spare Actions minutes). Also exists `e2e.yml` (not a deploy).
- Single job `build-and-deploy` ubuntu-24.04: checkout@v4, pnpm@9, node 22 cache pnpm, `pnpm install --frozen-lockfile`, `pnpm -r --filter "./packages/**" run build`, `pnpm --filter landing exec nuxt prepare`, `pnpm test`, generate with env `NUXT_APP_BASE_URL: /` `pnpm --filter landing run generate`, `node scripts/check-landing-output.mjs apps/landing/.output/public`, `touch apps/landing/.output/public/.nojekyll`, cpina `@main` with `API_TOKEN_GITHUB: secrets.DEPLOY_TOKEN`, `source-directory: 'apps/landing/.output/public'`, `destination-github-username: 'abdell1999'`, `destination-repository-name: 'awesome-editor-public'`, `user-email: secrets.EMAIL`, `target-branch: 'prod'`.
- Secrets: DEPLOY_TOKEN, EMAIL.

### 5. npm script and docs
- `package.json:25` `"deploy:manual": "powershell -NoProfile -ExecutionPolicy Bypass -Command \"& ./scripts/deploy-manual.ps1 $args\""`
- Docs: `README.md:117` (describes deploy:manual and its flags); historical: `docs/superpowers/plans/2026-11-18-landing-and-manual-deploy.md:5,7,129,132,150,153,156,160`; `docs/superpowers/specs/2026-11-18-landing-and-manual-deploy-design.md:13,22,43,86,88,89`. Workflow comment lines 3-4 mention `pnpm deploy:manual`.

### 6. git status
`?? .impeccable/`, `?? artifacts/` (untracked, harmless for the dirty check; `artifacts/` is outside `apps/landing`/`packages`).

---

## 4. blog

### 1. Package manager
- npm. `package-lock.json` only; no `packageManager`/engines. Root single package, deploy script at root.
- CI: node `"22"`, `npm install -g npm@11.12.1`, then `npm install` (NOT `npm ci`) (deploy.yml:55-59). ps1: no install.

### 2. Proposed config
```json
{
  "publicRepo": "abdell1999/blog-public",
  "out": ".output/public",
  "domain": "abdell.dev",
  "env": {
    "NUXT_APP_BASE_URL": "/",
    "NUXT_PUBLIC_SITE_URL": "https://abdell.dev",
    "NODE_OPTIONS": "--max-old-space-size=6144"
  },
  "steps": [
    { "name": "Tests", "run": "npx vitest run", "tests": true },
    { "name": "Generating the site", "run": "npm run generate" },
    { "name": "Internal links", "run": "node scripts/check-links.mjs {out}" }
  ],
  "ignoreDirty": [".impeccable"]
}
```
`public/CNAME` = `abdell.dev` (CRLF) exists. (This is the README example almost verbatim.)

### 3. Not expressible
- ps1:33 dirty check excludes `.impeccable`: `git status --porcelain --untracked-files=no -- . ':(exclude).impeccable'` = `ignoreDirty`.
- ps1 has no `$ExtraArgs` handling (uses plain `[switch]` params; script defined with `-File`).
- Workflow-only (not in ps1/CLI): the `check` job + daily `schedule`, see 4.

### 4. Workflow: `.github/workflows/deploy.yml` ("Build and Deploy to Public Repo")
- Triggers: `push` main, `workflow_dispatch`, `schedule: cron "5 23 * * *"` (00:05/01:05 Madrid, to publish scheduled posts).
- Env `REPO_PUBLICO: "blog-public"`.
- Job `check` (ubuntu-24.04): checkout@v7 only on schedule; step `check` sets output `deploy`: always true unless schedule, in which case `grep -rlE "^date:[[:space:]]*['\"]?$today" content/posts --include='*.md'` with `today=$(TZ=Europe/Madrid date +%F)` decides (deploy.yml:29-40).
- Job `build-and-deploy` (needs check; `if: needs.check.outputs.deploy == 'true'`): checkout@v7, setup-node@v7 node 22, `npm install -g npm@11.12.1`, `npm install`, `npx vitest run`, generate with env `NUXT_APP_BASE_URL: /`, `NUXT_PUBLIC_SITE_URL: https://abdell.dev`, `NODE_OPTIONS: --max-old-space-size=6144` `npm run generate`, `node scripts/check-links.mjs .output/public`, `touch .output/public/.nojekyll`, cpina `@main` `source-directory: ".output/public"`, `destination-repository-name: ${{ env.REPO_PUBLICO }}`, `user-email: secrets.EMAIL`, `target-branch: "prod"`, token `secrets.DEPLOY_TOKEN`. No concurrency.
- The `check` job and cron stay as workflow logic; the kit would replace only the last steps.

### 5. npm script and docs
- `package.json:13` `"deploy:manual": "powershell -NoProfile -ExecutionPolicy Bypass -File scripts/deploy-manual.ps1"`
- Docs: `CLAUDE.md:30` (the "Atajo" line, plus steps 2-7 at CLAUDE.md:~28-41 and Deploy section ~20-45); `README.md:10,13`; `docs/local-assistant/README.md:8`. Historical plans/specs (many): `docs/superpowers/plans/2026-11-18-abrjson-articles-refresh.md:152`, `2026-11-18-awesome-editor.md:119`, `2026-11-18-ocr-web-rehacer.md:94`, `2026-11-20-devextractor-renovacion.md:139`, `2026-11-20-menucreator.md:112`, `2026-11-21-articulo-asistente-local.md:15,197`, `2026-11-21-ctrlk-respuesta.md:294`, `2026-11-22-gba-article-update.md:24`; specs `2026-11-18-awesome-editor-design.md:91`, `2026-11-18-ocr-web-rehacer-design.md:92`, `2026-11-20-menucreator-design.md:92`, `2026-11-21-articulo-asistente-local-design.md:11`, `2026-11-21-gba-article-demo-design.md:51`.

### 6. git status
` M .impeccable/config.json` (covered by `ignoreDirty`), `?? .claude/launch.json`, `?? 4c24cdbd01cc55c806ecc637d892f7e3f523e10f`, `?? d4611952a820906f043c9e1d828c3932dca873ad` (two stray hash-named files).

---

## 5. dev-clicker

### 1. Package manager
- npm, `package-lock.json`, no packageManager/engines. Root single package.
- CI: node `"22"`, `npm ci` (deploy.yml:21-22). ps1: no install.

### 2. Proposed config
```json
{
  "publicRepo": "abdell1999/dev-clicker-public",
  "out": "dist",
  "domain": "clicker.abdell.dev",
  "requiredFiles": ["sw.js"],
  "commitMessage": "chore(deploy): update from {sourceUrl}/commit/{sha}",
  "steps": [
    { "name": "Tests", "run": "npx vitest run", "tests": true },
    { "name": "Build (includes the typecheck)", "run": "npm run build" },
    { "name": "Validate the build", "run": "python tools/package_release.py --dist {out} --check" }
  ]
}
```
No `public/CNAME` here on purpose (ps1:76-77 comment: CNAME and .nojekyll only in the published copy, so they do not enter the itch ZIP or the service worker cache). The CLI writes CNAME in the clone only: matches.
Portability flag: ps1:61 uses `python`, CI (deploy.yml:31) uses `python3`. Pick the one that works in both, or wrap it (e.g. an npm script).

### 3. Not expressible
- ps1:57-58 `Test-Path dist\index.html` and `dist\sw.js` => CLI checks index.html itself and `requiredFiles` covers sw.js.
- ps1:78 `Set-Content CNAME ... -Encoding Ascii` => CLI's own CNAME writing.
- ps1 header requires Python on PATH (ps1:12-14).
- Commit message prefix differs from the CLI default => `commitMessage` above.

### 4. Workflow: `.github/workflows/deploy.yml` ("Deploy")
- Trigger: `workflow_dispatch` only (comments lines 1-3).
- Job `build-and-deploy` (ubuntu-24.04): checkout@v7, setup-node@v7 node 22, `npm ci`, `npx vitest run`, `npm run build`, `python3 tools/package_release.py --dist dist --check`, `printf 'clicker.abdell.dev' > dist/CNAME` + `touch dist/.nojekyll`, cpina `@main` with `API_TOKEN_GITHUB: secrets.DEPLOY_TOKEN`, `source-directory: "dist"`, `destination-github-username: "abdell1999"`, `destination-repository-name: "dev-clicker-public"`, `user-email: secrets.EMAIL`, `target-branch: "prod"`, `commit-message: "chore(deploy): update from ORIGIN_COMMIT"`.
- Secrets: DEPLOY_TOKEN, EMAIL.

### 5. npm script and docs
- `package.json:14` `"deploy:manual": "powershell -NoProfile -ExecutionPolicy Bypass -File scripts/deploy-manual.ps1"`
- Docs: `docs/12-release.md:32,35,37` (usage, and line 37 "sigue el mismo esquema que el del blog"). Workflow comment lines 1-3.

### 6. git status
Clean.

---

## 6. ebook-reader

### 1. Package manager
- pnpm (`pnpm-lock.yaml`; no `packageManager` field, no engines). Root single package (also a Tauri app; the `release` script is `tauri-release-kit release`, unrelated).
- CI install: `pnpm install --frozen-lockfile` (deploy.yml:31), `pnpm/action-setup@v4` `version: 9`, node `'22'`, cache pnpm; runner `ubuntu-latest`. `postinstall` runs `node scripts/patch-nuxt-ui.mjs`.

### 2. Proposed config
```json
{
  "publicRepo": "abdell1999/ebook-reader-public",
  "out": ".output/public",
  "domain": "reader.abdell.dev",
  "requiredFiles": ["CNAME"],
  "env": {
    "NUXT_APP_BASE_URL": "/",
    "NODE_OPTIONS": "--max-old-space-size=4096"
  },
  "githubVariables": [
    "VITE_GOOGLE_DRIVE_CLIENT_ID",
    "VITE_GOOGLE_PICKER_API_KEY",
    "VITE_GOOGLE_DRIVE_APP_ID"
  ],
  "steps": [
    { "name": "Tests", "run": "pnpm test", "tests": true },
    { "name": "Generate the site", "run": "pnpm generate" }
  ]
}
```
`public/CNAME` = `reader.abdell.dev` (CRLF) exists. `requiredFiles: ["CNAME"]` reproduces ps1:82 (fails if CNAME missing); keeping `domain` as well adds a content check. In ps1 the `gh variable get` happens BEFORE tests (ps1:56-69), the CLI also reads them "before the steps" (README:63). Note ps1:57-69 skips names already in the environment, same as CLI. `gh` repo for the variables is `abdell1999/ebook-reader` (ps1:37,63) = origin.
CI-only extra: `pnpm exec nuxi prepare` before tests (deploy.yml:33-34), not in ps1.

### 3. Not expressible
Nothing; the `gh variable get` flow is exactly `githubVariables`. In CI the workflow must pass them as `VITE_...: ${{ vars.VITE_... }}` (deploy.yml:42-44 already does for generate only; they would have to move to the kit step env).

### 4. Workflow: `.github/workflows/deploy.yml` ("Build and Deploy to Public Repo")
- Trigger: `push` main only. Env `REPO_PUBLICO: 'ebook-reader-public'`. Other workflow `ci.yml` is CI, no deploy.
- Job `build-and-deploy` (ubuntu-latest): checkout@v4, pnpm@9, node 22 cache pnpm, `pnpm install --frozen-lockfile`, `pnpm exec nuxi prepare`, `pnpm test`, generate (env `NODE_OPTIONS: --max-old-space-size=4096`, `VITE_GOOGLE_DRIVE_CLIENT_ID/VITE_GOOGLE_PICKER_API_KEY/VITE_GOOGLE_DRIVE_APP_ID` from `vars.*`) `pnpm run generate`, `ls -R .output/public`, cpina `@main` `source-directory: '.output/public'`, `destination-repository-name: ${{ env.REPO_PUBLICO }}`, `user-email: secrets.EMAIL`, `target-branch: 'prod'`, token `secrets.DEPLOY_TOKEN`. No `NUXT_APP_BASE_URL` in CI (ps1 sets it to `/`).
- Secrets: DEPLOY_TOKEN, EMAIL. Vars: VITE_GOOGLE_DRIVE_CLIENT_ID, VITE_GOOGLE_PICKER_API_KEY, VITE_GOOGLE_DRIVE_APP_ID.

### 5. npm script and docs
- `package.json:18` `"deploy:manual": "powershell -NoProfile -ExecutionPolicy Bypass -Command \"& ./scripts/deploy-manual.ps1 $args\""`
- Docs: `docs/superpowers/plans/2026-11-28-drive-appdata.md:108` only.

### 6. git status
`?? .claude/launch.json`, `?? notas.md`.

---

## 7. image-tools

### 1. Package manager
- npm for deploy (workflow `npm install`, ps1 uses `npm run ...`). Repo has `package-lock.json` AND untracked `pnpm-lock.yaml` + `pnpm-workspace.yaml` (the latter only contains `minimumReleaseAgeExclude: - ai-model-fetch@0.1.2`). No packageManager/engines. Root single package.
- CI: node `"22"`, `npm install -g npm@11.12.1`, `npm install` (deploy.yml:23-27). ps1: no install.

### 2. Proposed config
```json
{
  "publicRepo": "abdell1999/image-tools-public",
  "out": ".output/public",
  "domain": "imagetools.abdell.dev",
  "env": {
    "NUXT_APP_BASE_URL": "/",
    "NODE_OPTIONS": "--max-old-space-size=6144"
  },
  "steps": [
    { "name": "Tests", "run": "npm run test", "tests": true },
    { "name": "Typecheck", "run": "npm run typecheck", "tests": true },
    { "name": "Generate the site", "run": "npm run generate" }
  ]
}
```
`public/CNAME` = `imagetools.abdell.dev` (no newline) exists.

### 3. Not expressible
Nothing. Note typecheck is inside the `-not $SkipTests` block (ps1:45-51) so it is `tests: true`.

### 4. Workflow: `.github/workflows/deploy.yml` ("Build and Deploy to Public Repo")
- Trigger: `push` main only. Env `REPO_PUBLICO: "image-tools-public"`.
- Job `build-and-deploy` (ubuntu-24.04): checkout@v7, setup-node@v7 node 22, `npm install -g npm@11.12.1`, `npm install`, `npm test`, `npm run typecheck`, generate with env `NUXT_APP_BASE_URL: /`, `NODE_OPTIONS: --max-old-space-size=6144`, `touch .output/public/.nojekyll`, cpina `@main` `source-directory: ".output/public"`, `destination-repository-name: ${{ env.REPO_PUBLICO }}`, `user-email: secrets.EMAIL`, `target-branch: "prod"`, token `secrets.DEPLOY_TOKEN`.
- Other workflows (`e2e.yml`, `smart-censor.yml`, `watermark-removal.yml`) are test-only, no deploy.
- Secrets: DEPLOY_TOKEN, EMAIL.

### 5. npm script and docs
- `package.json:15` `"deploy:manual": "powershell -NoProfile -ExecutionPolicy Bypass -Command \"& ./scripts/deploy-manual.ps1 $args\""`
- Docs: `docs/superpowers/plans/2026-12-07-no-third-party-requests.md:58` (mentions `npm run deploy:manual`); `docs/superpowers/plans/2026-12-07-ppocr-smart-censor-engine.md:189` matched only incidentally (test command line, no deploy mention verified).

### 6. git status
`?? .impeccable/`, `?? pnpm-lock.yaml`, `?? pnpm-workspace.yaml` (the pnpm files are not tied to this task; do not commit).

---

## 8. image-viewer

### 1. Package manager
- npm, `package.json` has `"packageManager": "npm@11.11.0"` (line 20), `package-lock.json`. Root single package (also Tauri; `release` = `tauri-release-kit release`).
- CI: node `"22"` with `package-manager-cache: false`, then `npm install` (deploy.yml:22-29); runner ubuntu-latest, `permissions: contents: read`. ps1: no install.

### 2. Proposed config
```json
{
  "publicRepo": "abdell1999/image-viewer-public",
  "out": ".output/public",
  "domain": "imageviewer.abdell.dev",
  "env": {
    "NUXT_APP_BASE_URL": "/",
    "NODE_OPTIONS": "--max-old-space-size=6144"
  },
  "steps": [
    { "name": "Tests", "run": "npm test -- --run", "tests": true },
    { "name": "Generate the site", "run": "npm run generate" }
  ]
}
```
`public/CNAME` = `imageviewer.abdell.dev` (CRLF) exists. CI does not set NODE_OPTIONS; ps1 does (ps1:52).

### 3. Not expressible
Nothing. Minor: ps1:57 writes CNAME WITH a trailing newline (no `-NoNewline`).

### 4. Workflow: `.github/workflows/deploy.yml`
- Trigger: `push` main. Env `REPO_PUBLICO: "image-viewer-public"`. `permissions: contents: read`.
- Job `build-and-deploy` (ubuntu-latest): checkout@v7, setup-node@v7 node 22 (`package-manager-cache: false`), `npm install`, `npm test`, generate with env `NUXT_APP_BASE_URL: /` `npm run generate`, `touch .output/public/.nojekyll`, cpina pinned `@55306faa4ed53b815ae49e564af8cfb359d32ae2 # main`, `API_TOKEN_GITHUB: secrets.DEPLOY_TOKEN`, `source-directory: ".output/public"`, `destination-repository-name: ${{ env.REPO_PUBLICO }}`, `user-email: secrets.EMAIL`, `target-branch: "prod"`.
- Secrets: DEPLOY_TOKEN, EMAIL. Note: CI `npm test` is `vitest` (watch) which exits in CI because `CI=true`; ps1 passes `-- --run` explicitly.

### 5. npm script and docs
- `package.json:11` `"deploy:manual": "powershell -NoProfile -ExecutionPolicy Bypass -Command \"& ./scripts/deploy-manual.ps1 $args\""`
- Docs: `docs/superpowers/plans/2026-12-05-release-signing-multi-pc.md:20` ("scripts/deploy-manual.ps1 no entra en ningún commit"); `docs/superpowers/specs/2026-12-05-release-signing-multi-pc-design.md:45` (mentions an uncommitted change to the ps1, only removing the BOM). Possible old note that the ps1 had an uncommitted change; current status shows it clean.

### 6. git status
`?? .claude/`, `?? docs/audits/`.

---

## 9. ocr-web

### 1. Package manager
- pnpm `9.12.2` (`package.json:4`), `pnpm-lock.yaml`, no workspace file. Root single package.
- CI: `pnpm/action-setup@v6` `version: 9.12.2`, node `"24"`, `cache: "pnpm"`, `pnpm install --frozen-lockfile` (deploy.yml:20-32). ps1: no install.

### 2. Proposed config
```json
{
  "publicRepo": "abdell1999/ocr-web-public",
  "out": ".output/public",
  "domain": "ocr.abdell.dev",
  "env": {
    "NUXT_APP_BASE_URL": "/",
    "NODE_OPTIONS": "--max-old-space-size=6144"
  },
  "steps": [
    { "name": "Tests", "run": "pnpm vitest run", "tests": true },
    { "name": "Generate the site", "run": "pnpm generate" },
    { "name": "No evaluation hook in production", "run": "node scripts/check-no-eval-hook.mjs {out}" }
  ]
}
```
`scripts/check-no-eval-hook.mjs` does NOT exist yet (see 3). `public/CNAME` = `ocr.abdell.dev` (CRLF) exists.

### 3. Not expressible
- Anti-leak scan, ps1:62-66:
  `$evalMatches = Get-ChildItem -Path $out -Recurse -File | Select-String -Pattern '__ocrEval' -SimpleMatch`
  `if ($evalMatches) { Fail "se detecto __ocrEval en los archivos de produccion en $out" }`
  CI equivalent (deploy.yml:42-43): `"! grep -rq __ocrEval .output/public"`. A step with `!` or `grep` will not run in cmd.exe; needs a node script (or `findstr`-based hack). Exits non-zero when found.
- DryRun skips the whole git state check (ps1:39-48).
- CI-only extra not in ps1: Playwright Chromium install + `pnpm check:a11y --skip-build` (WCAG 2.2 AA gate, deploy.yml:45-56, comment "Blocks the deploy"). Not part of the local deploy today; could be a `tests: true` step if wanted locally, but the ps1 never ran it.

### 4. Workflow: `.github/workflows/deploy.yml`
- Trigger: `push` main. Env `REPO_PUBLICO: "ocr-web-public"`. Job `permissions: contents: read`.
- Job `build-and-deploy` (ubuntu-latest): checkout@v7, pnpm/action-setup@v6 9.12.2, setup-node@v7 node 24 cache pnpm, `pnpm install --frozen-lockfile`, `pnpm test`, generate env `NUXT_APP_BASE_URL: /` `pnpm generate`, `! grep -rq __ocrEval .output/public`, `actions/cache@v6` for `~/.cache/ms-playwright` (key `playwright-${{ runner.os }}-${{ hashFiles('pnpm-lock.yaml') }}`), `pnpm exec playwright install --with-deps chromium`, `pnpm check:a11y --skip-build`, `touch .output/public/.nojekyll`, cpina `@main`, `source-directory: ".output/public"`, `destination-repository-name: ${{ env.REPO_PUBLICO }}`, `user-email: secrets.EMAIL`, `target-branch: "prod"`, token `secrets.DEPLOY_TOKEN`.
- Other workflow `benchmark.yml` (push + cron `0 6 * * 1`): not a deploy.
- Secrets: DEPLOY_TOKEN, EMAIL.

### 5. npm script and docs
- `package.json:21` `"deploy:manual": "powershell -NoProfile -ExecutionPolicy Bypass -Command \"& ./scripts/deploy-manual.ps1 $args\""`
- Docs: `CLAUDE.md:165` (`pnpm deploy:manual # Despliegue manual a ocr-web-public (rama prod) para ocr.abdell.dev`).

### 6. git status
Clean.

---

## 10. offline-converter

### 1. Package manager
- pnpm `10.32.1` (`package.json:5`), `pnpm-lock.yaml`, no workspace file. Root single package.
- CI: `pnpm/action-setup@v4` with no version (reads packageManager) placed AFTER setup-node, node `"22"`, `pnpm install` (NOT frozen explicitly; CI env makes pnpm frozen by default) (deploy.yml:18-27). Runner ubuntu-latest, checkout@v4. ps1: no install.

### 2. Proposed config
```json
{
  "publicRepo": "abdell1999/offline-converter-public",
  "out": ".output/public",
  "domain": "convert.abdell.dev",
  "env": {
    "NUXT_APP_BASE_URL": "/",
    "NODE_OPTIONS": "--max-old-space-size=6144"
  },
  "steps": [
    { "name": "Tests", "run": "pnpm vitest run", "tests": true },
    { "name": "Generate the site", "run": "pnpm generate" }
  ]
}
```
`public/CNAME` = `convert.abdell.dev` (CRLF) exists. `pnpm generate` triggers the `pregenerate` hook (`node scripts/build-libreoffice-assets.mjs`) and the `postgenerate` hook (`node scripts/check-deploy.mjs`) automatically (package.json scripts); the kit does not need to repeat them.

### 3. Not expressible
Nothing. CI does not set NODE_OPTIONS (ps1:52 does). `scripts/check-deploy.mjs` runs as `postgenerate`, so a failing check fails the `pnpm generate` step.

### 4. Workflow: `.github/workflows/deploy.yml`
- Trigger: `push` main. Env `REPO_PUBLICO: "offline-converter-public"`.
- Job `build-and-deploy` (ubuntu-latest): checkout@v4, setup-node@v4 node 22, pnpm/action-setup@v4, `pnpm install`, `pnpm vitest run`, generate env `NUXT_APP_BASE_URL: /` `pnpm generate`, `touch .output/public/.nojekyll`, cpina `@main` `source-directory: ".output/public"`, `destination-repository-name: ${{ env.REPO_PUBLICO }}`, `user-email: secrets.EMAIL`, `target-branch: "prod"`, token `secrets.DEPLOY_TOKEN`.
- Secrets: DEPLOY_TOKEN, EMAIL.

### 5. npm script and docs
- `package.json:17` `"deploy:manual": "powershell -NoProfile -ExecutionPolicy Bypass -Command \"& ./scripts/deploy-manual.ps1 $args\""`
- Docs: `docs/superpowers/plans/2026-11-17-book-cover-designer.md:587` (`pnpm deploy:manual -DryRun -SkipTests`). Cross-repo: `awesome-editor/docs/superpowers/specs/2026-11-18-landing-and-manual-deploy-design.md:13,43,89` cite this ps1 as the reference. Header of ps1 also mentions the `pregenerate`/`postgenerate` hooks (ps1:4).

### 6. git status
Clean.

---

## 11. qr-studio

### 1. Package manager
- pnpm `9.12.1` (`package.json:5`), `pnpm-lock.yaml`, no workspace file. Root single package.
- CI: node `"20"`, `pnpm/action-setup@v4` (no version, from packageManager), `pnpm install --frozen-lockfile` (deploy.yml:22-31). ps1: no install.

### 2. Proposed config
```json
{
  "publicRepo": "abdell1999/qr-studio-public",
  "out": ".output/public",
  "domain": "qr.abdell.dev",
  "env": {
    "NUXT_APP_BASE_URL": "/",
    "NODE_OPTIONS": "--max-old-space-size=4096"
  },
  "steps": [
    { "name": "Tests", "run": "pnpm vitest run", "tests": true },
    { "name": "Generate the site", "run": "pnpm generate" }
  ]
}
```
No `public/CNAME` in the repo (ps1:57 and the workflow write it into `out`); the CLI writes it into the clone from `domain`: equivalent. NODE_OPTIONS is 4096 here (not 6144). CI sets no NODE_OPTIONS.

### 3. Not expressible
Nothing.

### 4. Workflow: `.github/workflows/deploy.yml`
- Trigger: `push` main. Env `REPO_PUBLICO: "qr-studio-public"`. Top-level `concurrency: group deploy-public, cancel-in-progress: true`.
- Job `build-and-deploy` (ubuntu-latest): checkout@v4, setup-node@v4 node 20, pnpm/action-setup@v4, `pnpm install --frozen-lockfile`, `pnpm vitest run`, generate env `NUXT_APP_BASE_URL: /` `pnpm generate`, step "Add .nojekyll and CNAME": `touch .output/public/.nojekyll` and `echo "qr.abdell.dev" > .output/public/CNAME`, cpina `@v1.7.3` (the only one on a tag) `source-directory: ".output/public"`, `destination-repository-name: ${{ env.REPO_PUBLICO }}`, `user-email: secrets.EMAIL`, `target-branch: "prod"`, token `secrets.DEPLOY_TOKEN`.
- Secrets: DEPLOY_TOKEN, EMAIL.

### 5. npm script and docs
- `package.json:15` `"deploy:manual": "powershell -NoProfile -ExecutionPolicy Bypass -Command \"& ./scripts/deploy-manual.ps1 $args\""`
- Docs: none found (no README/CLAUDE.md/docs mention).

### 6. git status
Clean.

---

## Other repos under `Proyectos/*/.github/workflows/*.yml` using cpina (NOT in the 11)

| Repo | Workflow file |
|---|---|
| abr-image-viewer | `.github/workflows/deploy.yml` |
| bluedrop | `.github/workflows/deploy-landing.yml` |
| cipher | `.github/workflows/deploy.yml` (also has `release-cipher-shred.yml`, no cpina) |
| pdf-tools | `.github/workflows/deploy.yml` |
| simpletts | `.github/workflows/deploy-landing.yml` |
| transcribe-local | `.github/workflows/deploy.yml` |
| vado | `.github/workflows/demo.yml` |

(Not in the list because it does not use cpina: abr-liftlog, which deploys with an inline git script. All other cpina users in the 11 are covered above: abrjson, awesome-editor, blog, dev-clicker, ebook-reader, image-tools, image-viewer, ocr-web, offline-converter, qr-studio.)

## Summary table

| App | PM | install in CI | out | env needed | extras |
|---|---|---|---|---|---|
| abr-liftlog | pnpm 9.12.2 | `pnpm install --frozen-lockfile` | dist | none (client ID from `.env.production.local`) | scan script; verify/publish jobs; no cpina |
| abrjson | pnpm (ws, CI v10) | `pnpm install --frozen-lockfile` | apps/web/.output/public | NUXT_APP_BASE_URL | spa404 |
| awesome-editor | pnpm (ws, CI v9) | `pnpm install --frozen-lockfile` | apps/landing/.output/public | NUXT_APP_BASE_URL | untracked guard |
| blog | npm 11.12.1 | `npm install` | .output/public | 3 vars | ignoreDirty, cron/check job |
| dev-clicker | npm | `npm ci` | dist | none | requiredFiles sw.js, python, commitMessage |
| ebook-reader | pnpm (CI v9) | `pnpm install --frozen-lockfile` | .output/public | 2 vars + 3 gh vars | CNAME required |
| image-tools | npm 11.12.1 | `npm install` | .output/public | 2 vars | stray pnpm files |
| image-viewer | npm 11.11.0 | `npm install` | .output/public | 2 vars | none |
| ocr-web | pnpm 9.12.2 | `pnpm install --frozen-lockfile` | .output/public | 2 vars | `__ocrEval` scan; CI a11y gate |
| offline-converter | pnpm 10.32.1 | `pnpm install` | .output/public | 2 vars | pre/postgenerate hooks |
| qr-studio | pnpm 9.12.1 | `pnpm install --frozen-lockfile` | .output/public | 2 vars (4096) | none |
