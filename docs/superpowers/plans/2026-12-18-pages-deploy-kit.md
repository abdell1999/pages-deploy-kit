# pages-deploy-kit 0.1.0 — plan de implementación

> **Para agentes:** SUB-SKILL OBLIGATORIA: usar superpowers:subagent-driven-development (recomendado) o superpowers:executing-plans para ejecutar este plan tarea a tarea. Los pasos usan casillas (`- [ ]`).

**Objetivo:** un CLI npm, `pages-deploy-kit`, que comprueba el repo, ejecuta los pasos de la app y publica la carpeta generada en la rama `prod` de un repo público de GitHub Pages, igual en local y en GitHub Actions.

**Arquitectura:** TypeScript ESM con el mismo esqueleto que `tauri-release-kit` (`Desktop/Proyectos/tauri-release-kit`): todo el mundo exterior (procesos, ficheros, entorno, consola) pasa por una interfaz `Deps` que los tests sustituyen por un falso en memoria. Un módulo por responsabilidad: configuración, argumentos, ocultar el token, contexto local/CI, comprobaciones del repo, entorno y pasos, publicación y orquestación.

**Stack:** Node ≥ 20, TypeScript ~5.8, tsup 9, vitest 4, publint, @arethetypeswrong/cli. Sin dependencias de ejecución. pnpm se usa con `npx -y pnpm@10`.

**Spec:** `docs/superpowers/specs/2026-12-18-pages-deploy-kit-design.md` (léelo entero antes de cada tarea; manda sobre este plan).

## Restricciones globales

- Repo: `C:\Users\abdel\Desktop\Proyectos\pages-deploy-kit`, rama `main`. Sin ramas ni worktrees.
- Commits sin `Co-Authored-By` ni ninguna línea de atribución.
- Nunca `git push`, crear el repo en GitHub ni `npm publish`: eso va tras el ALTO final, con OK del autor (el publish lo ejecuta él).
- Fichero de configuración: `pages-deploy.config.json`, en el directorio desde el que se lanza.
- Rama publicada por defecto `prod`; mensaje de commit por defecto `Update from {sourceUrl}/commit/{sha}`; `sourceUrl` = `https://github.com/<sourceRepo>`.
- CI ⇔ `GITHUB_ACTIONS === "true"`. Token en `DEPLOY_TOKEN`, email en `DEPLOY_EMAIL`.
- El token se pasa a git **solo** como `GIT_CONFIG_COUNT=1`, `GIT_CONFIG_KEY_0=http.https://github.com/.extraheader`, `GIT_CONFIG_VALUE_0=Authorization: Basic <base64("x-access-token:" + token)>`, en el `env` del proceso git. Nunca en URL, argumentos ni ficheros.
- Autor en CI sin `DEPLOY_EMAIL`: `github-actions[bot]` / `41898282+github-actions[bot]@users.noreply.github.com`. Con `DEPLOY_EMAIL`: nombre = dueño de `publicRepo`.
- Mensajes de consola y README en inglés.
- Códigos de salida: 0 éxito (también «nothing to deploy»), 1 fallo, 2 uso incorrecto.
- Tests: `npx -y pnpm@10 test`; tipos: `npx -y pnpm@10 typecheck`. Ambos limpios al cerrar cada tarea.

## Foco de revisión

Casos que la spec implica y que es fácil que muerdan a quien lo use (cada uno tiene su test en la tarea indicada):

1. `pages-deploy.config.json` guardado desde PowerShell 5.1 con BOM UTF-8: se tiene que leer igual (Tarea 1).
2. Un error de git en CI (clone o push) cuyo stderr incluya la cabecera o el token: el mensaje que se imprime no lo contiene (Tareas 2 y 6).
3. Ruta de salida con espacios (`C:\Users\Juan Pérez\...`) en un paso con `{out}`: llega como un solo argumento (Tarea 5).
4. `ignoreDirty: [".impeccable"]` no debe ignorar `.impeccable-old/x` ni `src/.impeccable` (Tarea 4).
5. Borrar el contenido del clon del blog-public con nombres de `_og/` largos en Windows: se comprueba con el ensayo real de la Tarea 7.

## Estructura de ficheros

```
package.json, tsconfig.json, tsup.config.ts, vitest.config.ts, LICENSE, README.md, .gitignore
src/
  deps.ts      interfaz Deps + realDeps()
  config.ts    CONFIG_FILE, DeployConfig, parseConfig, loadConfig
  args.ts      parseArgs
  redact.ts    gitAuthEnv, makeRedactor
  context.ts   parseGitHubRemote, resolveContext
  checks.ts    isIgnoredPath, localRepoChecks, remoteBranchExists
  steps.ts     buildStepEnv, expandOut, runSteps
  publish.ts   verifyOutput, renderCommitMessage, publish
  errors.ts    DeployError
  commands.ts  USAGE, runCommand
  cli.ts       punto de entrada
test/
  fakeDeps.ts + un *.test.ts por módulo de src
```

---

### Task 1 (Tarea 1): Esqueleto del paquete y configuración

**Ficheros:**
- Crear: `package.json`, `tsconfig.json`, `tsup.config.ts`, `vitest.config.ts`, `LICENSE` (MIT, «Abdellah (abdell1999)», 2026), `.gitignore` (`node_modules`, `dist`), `src/errors.ts`, `src/config.ts`
- Test: `test/config.test.ts`

**Interfaces:**
- Produce:
  - `class DeployError extends Error` (en `src/errors.ts`; error esperado, se imprime sin pila).
  - `CONFIG_FILE = 'pages-deploy.config.json'`
  - ```ts
    interface Step { name: string; run: string; tests: boolean }
    interface DeployConfig {
      publicRepo: string; branch: string; out: string; domain?: string; spa404: boolean
      requiredFiles: string[]; env: Record<string, string>; githubVariables: string[]
      steps: Step[]; ignoreDirty: string[]; commitMessage: string; sourceRepo?: string
    }
    ```
  - `parseConfig(raw: unknown): { config?: DeployConfig; problems: string[] }`
  - `loadConfig(deps: Pick<Deps,'readFile'|'exists'>, root: string): Promise<{ config?: DeployConfig; problems: string[] }>` (la interfaz `Deps` llega en la Tarea 3; aquí declara un tipo local mínimo `{ readFile(p): Promise<string>; exists(p): Promise<boolean> }` y en la Tarea 3 se cambia por `Pick<Deps, ...>`).

- [ ] **Paso 1: esqueleto.** `package.json` copiando la forma de `tauri-release-kit/package.json`: `name` `pages-deploy-kit`, `version` `0.1.0`, `description` «Deploy a static site to a GitHub Pages repository, from your machine or from GitHub Actions.», `type: module`, `bin: { "pages-deploy-kit": "dist/cli.js" }`, `files: ["dist"]`, `engines.node >=20`, `repository/homepage/bugs` apuntando a `abdell1999/pages-deploy-kit`, mismos scripts (`build`, `test`, `typecheck`, `lint:pkg`, `prepublishOnly`) y mismas devDependencies. `tsconfig`, `tsup.config.ts` y `vitest.config.ts` idénticos a los de `tauri-release-kit`. `npx -y pnpm@10 install`.
- [ ] **Paso 2: tests de `parseConfig` que fallan**, en `test/config.test.ts`:
  - mínimo válido `{publicRepo:'o/site-public', out:'dist', steps:[{name:'Build', run:'npm run build'}]}` → `branch 'prod'`, `spa404 false`, `requiredFiles []`, `env {}`, `githubVariables []`, `ignoreDirty []`, `commitMessage 'Update from {sourceUrl}/commit/{sha}'`, `steps[0].tests false`, `domain` y `sourceRepo` `undefined`.
  - todos los campos de la spec con valores, incluido `{ "tests": true }`, se conservan.
  - `{}` → `problems` contiene a la vez `publicRepo`, `out` y `steps` (cada problema nombra su campo).
  - `publicRepo: 'site-public'` (sin barra) → problema; igual `sourceRepo: 'a/b/c'`.
  - `steps: []` → problema; paso sin `run` o con `run` vacío → problema que nombra el índice (`steps[0].run`).
  - campo desconocido `"outDir"` → problema `unknown field "outDir"`; campo desconocido dentro de un paso también.
  - `env: { A: 1 }` → problema (los valores tienen que ser texto); `ignoreDirty: 'x'` → problema.
  - `out: '/abs'` o `out: '../x'` → problema (tiene que ser relativa y dentro del repo).
- [ ] **Paso 3: tests de `loadConfig` que fallan:** fichero ausente → problema que menciona `pages-deploy.config.json` y el directorio; JSON roto → problema con el nombre del fichero; contenido con BOM (`'\uFEFF{...}'`) → se lee bien (foco 1).
- [ ] **Paso 4:** `npx -y pnpm@10 test` → fallan por falta de implementación.
- [ ] **Paso 5:** implementar `src/errors.ts` y `src/config.ts`.
- [ ] **Paso 6:** `npx -y pnpm@10 test` y `typecheck` → pasan.
- [ ] **Paso 7:** commit `feat: esqueleto y configuración` (incluye `pnpm-lock.yaml`).

### Task 2 (Tarea 2): Argumentos y ocultar el token

**Ficheros:**
- Crear: `src/args.ts`, `src/redact.ts`
- Test: `test/args.test.ts`, `test/redact.test.ts`

**Interfaces:**
- Produce:
  - ```ts
    interface Flags { dryRun: boolean; skipTests: boolean; publishOnly: boolean }
    parseArgs(argv: string[]): { command: 'deploy' | 'check' | 'help' | 'version'; flags: Flags; problems: string[] }
    ```
  - `gitAuthEnv(token: string): Record<string, string>` (las tres variables de las restricciones globales).
  - `makeRedactor(token?: string): (text: string) => string` (cambia el token y su `base64("x-access-token:" + token)` por `***`; sin token, devuelve el texto igual).

- [ ] **Paso 1: tests que fallan.**
  - `[]` → `deploy`, flags a `false`.
  - `['check']` → `check`.
  - `['--dry-run','--skip-tests','--publish-only']` → las tres a `true`.
  - `['--help']` y `['-h']` → `help`; `['--version']` → `version`.
  - `['--nope']` → problema `unknown option --nope`; `['deploy','x']` y `['frob']` → problema.
  - `gitAuthEnv('abc')`:
    - `GIT_CONFIG_COUNT` es `'1'`;
    - `GIT_CONFIG_KEY_0` es `'http.https://github.com/.extraheader'`;
    - `GIT_CONFIG_VALUE_0` es `'Authorization: Basic ' + Buffer.from('x-access-token:abc').toString('base64')`.
  - `makeRedactor('s3cr3t')`, aplicado a un texto con el token y con su base64 dentro, devuelve un texto sin ninguno de los dos y con `***`. `makeRedactor()` deja el texto igual (foco 2).
- [ ] **Paso 2:** `npx -y pnpm@10 test` → fallan.
- [ ] **Paso 3:** implementar `src/args.ts` y `src/redact.ts`.
- [ ] **Paso 4:** test y typecheck → pasan.
- [ ] **Paso 5:** commit `feat: argumentos y ocultar el token`.

### Task 3 (Tarea 3): Deps reales y falsos

**Ficheros:**
- Crear: `src/deps.ts`, `test/fakeDeps.ts`
- Modificar: `src/config.ts` (usa `Pick<Deps, 'readFile' | 'exists'>`)
- Test: `test/deps.test.ts`

**Interfaces:**
- Produce:
  - ```ts
    interface RunResult { code: number; stdout: string; stderr: string }
    interface Deps {
      /** Sin shell; salida capturada. `env` se mezcla por encima de process.env. */
      run(cmd: string, args: string[], opts?: { cwd?: string; env?: Record<string, string> }): Promise<RunResult>
      /** Con la shell del sistema (shell: true) y stdio heredado; devuelve el código de salida. */
      shell(command: string, opts: { cwd: string; env: Record<string, string> }): Promise<number>
      readFile(path: string): Promise<string>
      writeFile(path: string, data: string): Promise<void>
      exists(path: string): Promise<boolean>
      /** Nombres de las entradas directas, incluidas las ocultas. */
      listDir(path: string): Promise<string[]>
      /** Fichero o carpeta, recursivo; sin error si no existe. */
      remove(path: string): Promise<void>
      /** Copia el contenido de `from` dentro de `to`, recursivo. */
      copyDir(from: string, to: string): Promise<void>
      copyFile(from: string, to: string): Promise<void>
      /** Carpeta nueva y vacía en el temporal del sistema, con nombre que empieza por `prefix`. */
      makeTempDir(prefix: string): Promise<string>
      log(line: string): void
      env: Record<string, string | undefined>
      platform: NodeJS.Platform
    }
    realDeps(): Deps
    ```
  - `test/fakeDeps.ts`: `fakeDeps(overrides?: Partial<FakeDeps>): FakeDeps`, con la misma idea que `tauri-release-kit/test/fakeDeps.ts`:
    - `files: Map<string,string>` con rutas con `/`; `exists` y `listDir` deducen las carpetas a partir de las claves; `copyDir`, `copyFile` y `remove` operan sobre el mapa;
    - `calls` y `responses` para `run`: la clave es un prefijo `"cmd arg0 arg1"`, gana la más larga y lo que no coincide devuelve código 0;
    - `shellCalls: {command, cwd, env}[]` y `shellCodes: Record<string, number>` (por comando exacto, 0 por defecto);
    - `logs`, `tempDirs` (`/tmp/<prefix><n>`) y `removed`.

- [ ] **Paso 1: tests que fallan, con `realDeps()` sobre una carpeta de `os.tmpdir()`:**
  - `copyDir` copia subcarpetas y ficheros que empiezan por punto;
  - `listDir` devuelve `.git` y `index.html`;
  - `remove` de una carpeta con contenido la borra y `exists` da `false`; `remove` de algo que no existe no lanza;
  - `run('node', ['-e', 'process.stdout.write(process.env.X)'], { env: { X: 'ok' } })` devuelve `stdout 'ok'` y `code 0`;
  - `shell('node -e "process.exit(3)"', { cwd, env: {} })` devuelve 3;
  - `makeTempDir('pdk-')` crea una carpeta vacía cuyo nombre empieza por `pdk-`.
- [ ] **Paso 2:** test → fallan.
- [ ] **Paso 3:** implementar `src/deps.ts` con `node:child_process.spawn` (`run`: sin shell y con `windowsHide`; `shell`: `shell: true, stdio: 'inherit'`) y `node:fs/promises` (`cp` recursivo, `rm` con `recursive` y `force`, `readdir`, `mkdtemp`). Escribir `test/fakeDeps.ts`. Cambiar el tipo en `config.ts`.
- [ ] **Paso 4:** test y typecheck → pasan.
- [ ] **Paso 5:** commit `feat: deps reales y falsos para tests`.

### Task 4 (Tarea 4): Contexto local/CI y comprobaciones del repo

**Ficheros:**
- Crear: `src/context.ts`, `src/checks.ts`
- Test: `test/context.test.ts`, `test/checks.test.ts`

**Interfaces:**
- Consume: `Deps`, `DeployConfig`, `DeployError`.
- Produce:
  - `parseGitHubRemote(url: string): string | undefined` (`https://github.com/o/r(.git)` y `git@github.com:o/r(.git)` → `'o/r'`; otro host → `undefined`).
  - ```ts
    interface Author { name: string; email: string }
    interface Context { ci: boolean; sha: string; sourceRepo: string; token?: string; author?: Author }
    resolveContext(deps: Deps, root: string, config: DeployConfig): Promise<{ context?: Context; problems: string[] }>
    ```
    - CI: `sha` = `GITHUB_SHA`, `sourceRepo` = `config.sourceRepo ?? GITHUB_REPOSITORY`, `token` = `DEPLOY_TOKEN` (si falta, problema), `author` según las restricciones globales.
    - Local: `sha` = `git rev-parse HEAD`, `sourceRepo` = `config.sourceRepo ?? parseGitHubRemote(git remote get-url origin)` (si no se puede, problema que sugiere `sourceRepo`), `token` y `author` `undefined`. Problema si `git config user.name` o `git config user.email` sale vacío.
  - `isIgnoredPath(path: string, prefixes: string[]): boolean` (igual al prefijo o empieza por `prefijo + '/'`; las barras de Windows se normalizan).
  - `localRepoChecks(deps: Deps, root: string, config: DeployConfig, dryRun: boolean): Promise<{ problems: string[]; warnings: string[] }>`. Rama = `main` (`git rev-parse --abbrev-ref HEAD`). Analiza `git status --porcelain --untracked-files=no`: ruta = la línea desde el carácter 3; en renombres, lo que va tras ` -> `; se quitan las comillas. `git fetch -q origin main` y comparación `HEAD` / `origin/main`: si no coinciden, es problema, salvo en `dryRun`, que es aviso.
  - `remoteBranchExists(deps: Deps, publicRepo: string, branch: string, env?: Record<string,string>): Promise<boolean>` (`git ls-remote --heads https://github.com/<publicRepo>.git <branch>` con salida no vacía).

- [ ] **Paso 1: tests que fallan** (con `fakeDeps` y `responses`):
  - `parseGitHubRemote`: los cuatro formatos y `https://gitlab.com/o/r.git` → `undefined`.
  - CI completo:
    - con `GITHUB_ACTIONS='true'`, `GITHUB_SHA='abc'`, `GITHUB_REPOSITORY='o/app'`, `DEPLOY_TOKEN='t'` y sin `DEPLOY_EMAIL`, devuelve el autor bot exacto;
    - con `DEPLOY_EMAIL='me@x.dev'` y `publicRepo 'abdell1999/app-public'`, el autor es `{ name: 'abdell1999', email: 'me@x.dev' }`;
    - sin `DEPLOY_TOKEN`, hay un problema que nombra `DEPLOY_TOKEN`.
  - Local: el origin `git@github.com:o/app.git` da `sourceRepo 'o/app'`. Con `user.email` vacío hay un problema que lo nombra. Con `config.sourceRepo` presente gana a lo que diga el origin.
  - `isIgnoredPath`:
    - `'.impeccable/config.json'` con `['.impeccable']` → `true`;
    - `'.impeccable-old/x'` → `false`;
    - `'src/.impeccable'` → `false`;
    - `'.impeccable\\a'` → `true` (foco 4).
  - `localRepoChecks`:
    - rama `dev` → problema que nombra `dev`;
    - ` M .impeccable/config.json` con `ignoreDirty ['.impeccable']` y nada más → sin problemas;
    - ` M src/a.ts` → problema que lista `src/a.ts`;
    - `R  old.ts -> new.ts` → lista `new.ts`;
    - HEAD distinto de origin/main → problema; con `dryRun`, aviso y sin problema.
  - `remoteBranchExists`: con salida `'<sha>\trefs/heads/prod'` → `true`; con salida vacía → `false`. Además, las env que se le pasan llegan a la llamada `run`.
- [ ] **Paso 2:** test → fallan.
- [ ] **Paso 3:** implementar `src/context.ts` y `src/checks.ts`.
- [ ] **Paso 4:** test y typecheck → pasan.
- [ ] **Paso 5:** commit `feat: contexto local/CI y comprobaciones del repo`.

### Task 5 (Tarea 5): Entorno y pasos de la app

**Ficheros:**
- Crear: `src/steps.ts`
- Test: `test/steps.test.ts`

**Interfaces:**
- Consume: `Deps`, `DeployConfig`, `Step`, `Context`, `DeployError`.
- Produce:
  - `buildStepEnv(deps: Deps, config: DeployConfig, context: Context): Promise<Record<string, string>>`. Devuelve las variables que hay que añadir al entorno del proceso:
    - las de `config.env`, salvo las que ya tienen valor no vacío en `deps.env`;
    - las de `githubVariables` que falten (valor vacío o ausente):
      - en CI, `DeployError` que nombra la variable y dice que se pase con `vars.` en el workflow;
      - en local, `gh variable get <NOMBRE> --repo <sourceRepo>`; si el código no es 0 o la salida queda vacía tras `trim`, `DeployError` que nombra la variable y sugiere definirla en el entorno o `gh auth login`.
  - `expandOut(run: string, outAbs: string): string` (cada `{out}` → `"<outAbs>"` entre comillas dobles).
  - `runSteps(deps: Deps, root: string, steps: Step[], env: Record<string,string>, opts: { skipTests: boolean; outAbs: string }): Promise<void>`:
    - registra `==> <name>` antes de cada paso;
    - los pasos con `tests: true` se saltan si `skipTests` y registran `skipped: <name>`;
    - si un paso sale con código distinto de 0, `DeployError` `step "<name>" failed (exit <code>)` y los siguientes no se ejecutan.

- [ ] **Paso 1: tests que fallan:**
  - `config.env { NODE_OPTIONS:'a', B:'b' }` con `deps.env.NODE_OPTIONS='x'` → `{ B: 'b' }`.
  - `githubVariables ['G']` en local:
    - con `gh` respondiendo `'v\n'` → `{ G: 'v' }`, y la llamada fue `gh variable get G --repo o/app`;
    - con `gh` en código 1 → `DeployError` que contiene `G` y `gh auth login`;
    - si ya está en `deps.env`, no se llama a `gh`.
  - `githubVariables ['G']` en CI sin `G` → `DeployError` que contiene `vars.`.
  - `expandOut('node check.mjs {out}', 'C:\\Users\\Juan Pérez\\site\\out')` → `'node check.mjs "C:\\Users\\Juan Pérez\\site\\out"'` (foco 3).
  - `runSteps`:
    - con tres pasos y el segundo en código 2, la llamada a `shell` ocurre dos veces y el error es `step "B" failed (exit 2)`;
    - con `skipTests` el paso de tests no llega a `shell`;
    - `cwd` es `root` y `env` es el que se pasa.
- [ ] **Paso 2:** test → fallan.
- [ ] **Paso 3:** implementar `src/steps.ts`.
- [ ] **Paso 4:** test y typecheck → pasan.
- [ ] **Paso 5:** commit `feat: entorno y pasos de la app`.

### Task 6 (Tarea 6): Publicar

**Ficheros:**
- Crear: `src/publish.ts`
- Test: `test/publish.test.ts`

**Interfaces:**
- Consume: `Deps`, `DeployConfig`, `Context`, `gitAuthEnv`, `makeRedactor`, `DeployError`.
- Produce:
  - `verifyOutput(deps: Deps, outAbs: string, config: DeployConfig): Promise<string[]>`. Devuelve un problema por cada caso:
    - falta `index.html`;
    - falta un fichero de `requiredFiles`;
    - `out/CNAME` existe y, tras `trim`, no coincide con `domain`.
  - `renderCommitMessage(template: string, sourceRepo: string, sha: string): string`.
  - ```ts
    interface PublishResult { status: 'pushed' | 'no-changes' | 'dry-run'; dir: string }
    publish(deps: Deps, input: { root: string; config: DeployConfig; context: Context; dryRun: boolean }): Promise<PublishResult>
    ```
    Orden exacto:
    1. Llama a `verifyOutput`; si hay problemas, lanza `DeployError` con todos y no clona.
    2. Crea la carpeta con `makeTempDir('<nombre del repo público>-')`.
    3. Clona con `git -c core.longpaths=true clone -q --depth 1 --branch <branch> https://github.com/<publicRepo>.git <dir>`. En CI, el `env` lleva `gitAuthEnv(token)` y `GIT_TERMINAL_PROMPT=0`. Si falla, lanza `DeployError`: `could not clone branch <branch> of <publicRepo>` + el stderr pasado por el redactor.
    4. Ejecuta `git config core.longpaths true` en `<dir>`.
    5. Hace `remove` de cada entrada de `listDir(dir)` salvo `.git`, y luego `copyDir(outAbs, dir)`.
    6. Escribe en `<dir>`:
       - `.nojekyll` vacío;
       - `CNAME` con `domain` sin salto de línea, solo si hay `domain` y `<dir>/CNAME` no existe;
       - `404.html`, como copia de `index.html`, solo si `spa404` y falta.
    7. Ejecuta `git add -A` y `git status --porcelain`. Si la salida está vacía, registra `Nothing to deploy: …` y devuelve `no-changes`.
    8. Ejecuta `git commit -q -m <mensaje>`. En CI, el `env` lleva además `GIT_AUTHOR_NAME/EMAIL` y `GIT_COMMITTER_NAME/EMAIL` del `author`.
    9. Con `dryRun`, registra la ruta del clon y devuelve `dry-run` sin borrar la carpeta.
    10. Ejecuta `git push -q origin <branch>`, con la misma `env` de CI. Si falla, lanza `DeployError` con `push to <branch> was rejected; another deploy may have landed first, run it again` + el stderr redactado. Nunca usa `--force` ni reintenta.
    11. Borra la carpeta en un `finally`, salvo en `dryRun`. Si todo fue bien, devuelve `pushed`.

- [ ] **Paso 1: tests que fallan** (con `fakeDeps`; `out` y clon como claves de `files`):
  - `verifyOutput`:
    - sin `index.html` → problema;
    - con `requiredFiles ['sw.js']` ausente → problema que lo nombra;
    - `CNAME` `'other.dev\n'` con `domain 'a.dev'` → problema;
    - `CNAME` `'a.dev\n'` → ninguno.
  - Feliz en local (`clone`, `add`, `status` con salida `' M index.html'`, `commit`, `push`):
    - el orden de las llamadas `git` es exactamente el de arriba;
    - la URL de clonado es `https://github.com/o/app-public.git`;
    - el commit lleva `Update from https://github.com/o/app/commit/abc`;
    - el clon termina con `.git`, los ficheros de `out`, `.nojekyll` y `CNAME` = `'a.dev'`;
    - un fichero viejo del clon (`old.js`) ya no está;
    - `removed` contiene la carpeta;
    - el estado es `pushed`;
    - ninguna llamada lleva `GIT_CONFIG_*`.
  - En CI con token `'t0k'`:
    - `clone` y `push` llevan `gitAuthEnv('t0k')` y `GIT_TERMINAL_PROMPT '0'`;
    - ningún argumento de ninguna llamada contiene `t0k`;
    - el `commit` lleva el autor en `GIT_AUTHOR_*` y `GIT_COMMITTER_*`.
  - Clone falla con `stderr` `'fatal: ... Authorization: Basic ' + base64('x-access-token:t0k')` → el mensaje de `DeployError` contiene `could not clone`, no contiene ni `t0k` ni su base64 (foco 2).
  - `status` vacío → `no-changes`, sin `commit` ni `push`, y la carpeta se borra.
  - `dryRun` → `commit` sí, `push` no; la carpeta no está en `removed`; el log menciona su ruta.
  - `push` en código 1 → `DeployError` que contiene `run it again`; la carpeta se borra; no hay una segunda llamada `push`.
  - `spa404 true` sin `404.html` en `out` → el clon tiene `404.html` igual a `index.html`.
  - `verifyOutput` con problemas → no hay ninguna llamada `git`.
- [ ] **Paso 2:** test → fallan.
- [ ] **Paso 3:** implementar `src/publish.ts`.
- [ ] **Paso 4:** test y typecheck → pasan.
- [ ] **Paso 5:** commit `feat: publicar en el repo público`.

### Task 7 (Tarea 7): Comandos, CLI, README y ensayo real

**Ficheros:**
- Crear: `src/commands.ts`, `src/cli.ts`, `README.md`
- Test: `test/commands.test.ts`

**Interfaces:**
- Consume: todo lo anterior.
- Produce:
  - `USAGE: string`.
  - `runCommand(command: 'deploy' | 'check' | 'help' | 'version', flags: Flags, deps: Deps, cwd: string): Promise<number>`.
    - Todo lo que registra pasa por `makeRedactor(context?.token)`. Las `DeployError` se imprimen como `✗ <mensaje>` y devuelven 1. Cualquier otro error se imprime con su mensaje redactado y también devuelve 1.
    - `help` → `USAGE` y devuelve 0.
    - `version` → la versión de `package.json` (leída con `import.meta.url`) y devuelve 0.
    - `deploy`:
      1. `loadConfig` y `resolveContext`; si hay problemas, los lista y devuelve 1.
      2. Si no es CI, `localRepoChecks`, que registra los avisos y devuelve 1 si hay problemas.
      3. Salvo con `publishOnly`, `buildStepEnv` y `runSteps`.
      4. `publish`. Al final registra `Deployed. GitHub Pages takes 1–5 minutes to serve it at https://<domain>`, o sin la URL si no hay `domain`, y devuelve 0. Con `no-changes` o `dry-run` también devuelve 0.
    - `check`: hace lo mismo que `deploy` hasta el punto 2, más `remoteBranchExists`, y no ejecuta pasos ni publica. Si todo está bien, registra `All checks passed` y devuelve 0; si la rama no existe, devuelve 1.
  - `src/cli.ts`: como el de `tauri-release-kit`. Si hay problemas de argumentos, los imprime con `USAGE` y sale con 2.

- [ ] **Paso 1: tests que fallan:**
  - sin fichero de configuración → 1, y el log menciona `pages-deploy.config.json`;
  - `deploy` feliz en local con `fakeDeps` → 0; los pasos se ejecutan antes del `clone`;
  - `--publish-only` → ninguna llamada `shell` y 0;
  - un paso que falla → 1 y ninguna llamada `git clone`;
  - CI sin `DEPLOY_TOKEN` → 1 antes de cualquier paso;
  - `check` con la rama remota ausente → 1 y ninguna llamada `shell` ni `clone`;
  - `help` → 0 y el log contiene `--publish-only`.
- [ ] **Paso 2:** test → fallan.
- [ ] **Paso 3:** implementar `src/commands.ts` y `src/cli.ts`.
- [ ] **Paso 4:** README en inglés con:
  - qué hace y para quién (sitios estáticos publicados en un repo `*-public` aparte);
  - instalación;
  - todos los campos de la configuración, con el ejemplo del blog de la spec;
  - los comandos y las opciones;
  - los modos local y CI;
  - el workflow de ejemplo de la spec;
  - la nota de que `run` va a `cmd.exe` en Windows y las variables se ponen en `env`;
  - qué hace con el token.
  Sin datos personales salvo el autor del paquete.
- [ ] **Paso 5:** test, typecheck, `npx -y pnpm@10 build` y `npx -y pnpm@10 lint:pkg` → limpios.
- [ ] **Paso 6: ensayo real en Windows (foco 5).**
  - Preparación:
    - clona `https://github.com/abdell1999/blog` en el scratchpad (no en `Proyectos/blog`);
    - escribe allí un `pages-deploy.config.json` con `publicRepo abdell1999/blog-public`, `out .output/public`, `domain abdell.dev` y un único paso que crea `.output/public/index.html` con `node -e`. El fichero queda sin seguimiento, así que no ensucia el árbol.
  - Ejecuta `node <ruta>/dist/cli.js --dry-run` desde ese clon.
  - Resultado esperado:
    - código 0;
    - el clon de `blog-public` se ha creado;
    - se ha borrado su contenido (incluidos los `_og/` largos), con solo `.git`, `index.html`, `.nojekyll` y `CNAME`;
    - hay un commit preparado y no se ha hecho push;
    - `git -C <clon> log -1 --format=%s` da `Update from https://github.com/abdell1999/blog/commit/<sha>`.
  - Al terminar, borra el clon de prueba y el clon del blog del scratchpad.
- [ ] **Paso 7:** commit `feat: comandos, CLI y README`.

---

## ALTO

Tras la Tarea 7 y la revisión final, parar y preguntar al autor. Cada paso necesita su OK:

1. Crear el repo público `abdell1999/pages-deploy-kit` en GitHub y hacer push de `main`.
2. Publicar en npm: lo ejecuta el autor (`npm publish`). Nunca se republica una versión ya publicada.

Lo que viene después, cada cosa como trabajo aparte:
- migrar las 11 apps y sus workflows;
- añadir la columna en `LIBRERIAS.md`;
- crear la ficha en el blog;
- añadir la tarjeta en `github.md`.
