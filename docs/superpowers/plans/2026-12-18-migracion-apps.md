# Migración de las 11 apps a pages-deploy-kit: plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Objetivo:** que las 11 apps desplieguen con `pages-deploy-kit` 0.1.0 (en local y en Actions) y desaparezcan sus `scripts/deploy-manual.ps1` y el paso de cpina.

**Arquitectura:** cada app gana `pages-deploy.config.json` y la `devDependency` exacta; `deploy:manual` llama a la herramienta; el workflow conserva su build y cambia solo la publicación por `--publish-only`. Tres apps ganan un script de comprobación en Node.

**Tecnología:** pages-deploy-kit 0.1.0, npm/pnpm (la versión de cada app), GitHub Actions, Node ≥ 20.

**Spec:** `docs/superpowers/specs/2026-12-18-migracion-apps-design.md`. **Inventario** (configuraciones propuestas, líneas exactas de cada `.ps1` y workflow): `docs/superpowers/plans/2026-12-18-migracion-apps-inventario.md`, sección de cada app. Donde este plan y el inventario difieran, manda el plan.

## Restricciones globales

- Proyectos en `C:/Users/abdel/Desktop/Proyectos/<app>`. Trabajar en `main`, sin ramas ni worktrees. Antes de tocar una app: `git fetch` y `git status -sb`; debe estar al día con `origin/main`.
- Un commit por app, mensaje `deploy: pages-deploy-kit en lugar del script manual y de cpina`. **Sin `Co-Authored-By` ni otra atribución.** Nunca `push`: lo hace el controlador con OK del autor.
- Instalar con versión exacta: npm `npm install -D -E pages-deploy-kit@0.1.0`; pnpm `npx -y pnpm@<versión de la app> add -D -E pages-deploy-kit@0.1.0` (añadir `-w` en los monorepos). El lockfile solo puede cambiar por pages-deploy-kit; si cambia más, parar e informar. Si el gestor rechaza la versión por antigüedad mínima, parar e informar: nunca tocar `minimumReleaseAge` ni sus exclusiones.
- Node 26 en local: si los tests de jsdom fallan por `localStorage`, `NODE_OPTIONS=--no-experimental-webstorage` (combinado con lo que ya lleve `NODE_OPTIONS`).
- Script npm: `"deploy:manual": "pages-deploy-kit"`. Se borra `scripts/deploy-manual.ps1` (y `scripts/` si queda vacío).
- Workflow: el `actions/checkout` del job que publica lleva `with: { persist-credentials: false }` (fusionar con lo que ya tenga). Se quitan los pasos `touch …/.nojekyll`, el de `CNAME` de qr-studio y el de cpina, que se sustituye por:
  ```yaml
  - name: Publish to the public repo
    run: <npx | pnpm exec> pages-deploy-kit --publish-only
    env:
      DEPLOY_TOKEN: ${{ secrets.DEPLOY_TOKEN }}
      DEPLOY_EMAIL: ${{ secrets.EMAIL }}
  ```
  `npx` en apps npm, `pnpm exec` en apps pnpm. Las variables `REPO_PUBLICO` que queden sin uso se borran. Todo lo demás del workflow queda igual.
- Validar cada workflow editado con `npx -y js-yaml <fichero> > /dev/null` (no hay actionlint).
- Ensayo por app tras el commit: `npm run deploy:manual -- --dry-run` (o `pnpm deploy:manual --dry-run` / `npx -y pnpm@<v> run deploy:manual --dry-run`). Pasa si termina con 0 y el resumen dice que preparó el commit sin push; el aviso «HEAD no coincide con origin/main» es esperado. Las rutas temporales que cree la herramienta se borran solas.
- Generate del blog solo desde PowerShell, no Git Bash.
- No tocar ficheros ajenos: blog (`.impeccable/config.json`, `.claude/launch.json`, los dos ficheros con nombre de sha), ebook-reader (`.claude/launch.json`, `notas.md`, stashes), image-tools (`.impeccable/`, `pnpm-lock.yaml` y `pnpm-workspace.yaml` sin seguimiento), image-viewer (`.claude/`, `docs/audits/`), ocr-web (stashes), awesome-editor (`.impeccable/`, `artifacts/`), abrjson (`apps/web/.nuxtrc`). `git add` siempre con rutas explícitas.
- Documentos: solo los vivos que cita la spec; los planes y specs antiguos no se tocan. En los textos, las opciones son `--dry-run` y `--skip-tests`.

## Foco de revisión

1. Un paso de la configuración que use sintaxis de shell POSIX (`!`, `VAR=x cmd`, `grep`) se rompe en `cmd.exe`: todos los `run` deben funcionar en Windows y Linux.
2. El artefacto de abrjson y abr-liftlog debe descargarse exactamente en la ruta `out` de la configuración, o `--publish-only` no encuentra `index.html`.
3. Que el lockfile congelado de CI acepte el lockfile nuevo (`--frozen-lockfile`, `npm ci` en dev-clicker): instalar con la misma versión del gestor que usa CI.
4. Que `requiredFiles`, `domain` y `spa404` reproduzcan lo que comprobaba o escribía cada `.ps1` (CNAME con CRLF se tolera; la herramienta compara tras `trim`).
5. Los scripts nuevos deben salir con 1 cuando encuentran el problema y con 0 cuando no, también si la carpeta no existe (debe ser 1: el build no está).

---

### Task 1 (Tarea 1): blog (piloto)

**Ficheros:** crear `blog/pages-deploy.config.json`; modificar `package.json`, `package-lock.json`, `.github/workflows/deploy.yml`, `CLAUDE.md` (sección Deploy), `README.md:10,13`, `docs/local-assistant/README.md:8`, `LIBRERIAS.md`; borrar `scripts/deploy-manual.ps1`.

- [ ] **Paso 1:** configuración = la del inventario (sección 4. blog), sin cambios.
- [ ] **Paso 2:** instalar con npm y cambiar `deploy:manual`.
- [ ] **Paso 3:** workflow: en `build-and-deploy`, checkout con `persist-credentials: false`, quitar `touch .output/public/.nojekyll` y cpina, añadir el paso de publicación con `npx`. El job `check`, el cron y los pasos de build quedan igual.
- [ ] **Paso 4:** `CLAUDE.md`: la sección «Deploy» describe que el workflow publica con `pages-deploy-kit --publish-only`; «Despliegue manual» pasa a: `npm run deploy:manual` (opciones `-- --dry-run`, `-- --skip-tests`), configuración en `pages-deploy.config.json`, y un bloque corto de respaldo si la herramienta falla (clonar `prod` con `core.longpaths`, copiar `.output/public`, commit `Update from https://github.com/abdell1999/blog/commit/<sha>`, push), conservando el aviso de generar desde PowerShell y el de confirmación antes de escribir en el repo público. Ajustar las dos referencias de README y la de `docs/local-assistant/README.md`.
- [ ] **Paso 5:** `LIBRERIAS.md`: nueva columna «pages-deploy-kit» con `0.1.0` en blog y «pendiente» en las otras 10 apps de este plan, «—» en las que no la usarán aún; añadir la librería a la lista de pendientes y actualizar la fecha de revisión a 2026-12-18. Seguir el formato de las columnas existentes.
- [ ] **Paso 6:** `npx -y js-yaml .github/workflows/deploy.yml > /dev/null`; `npx vitest run` pasa.
- [ ] **Paso 7:** commit con rutas explícitas.
- [ ] **Paso 8:** ensayo desde PowerShell: `npm run deploy:manual -- --dry-run`. Esperado: tests, generate y enlaces en verde; commit preparado en el clon de `blog-public`; sin push.

**ALTO tras la Tarea 1:** el controlador pide OK para subir el blog y desplegar con `npm run deploy:manual` (primera publicación real) y lo comprueba (200 del artículo de ai-model-fetch, sitemap, RSS, sin `noindex`).

### Task 2 (Tarea 2): apps npm sencillas (dev-clicker, image-tools, image-viewer)

**Ficheros por app:** crear `pages-deploy.config.json`; modificar `package.json`, `package-lock.json`, `.github/workflows/deploy.yml`; borrar `scripts/deploy-manual.ps1`. Además `dev-clicker/docs/12-release.md:32-37`.

- [ ] **Paso 1:** configuraciones del inventario (secciones 5, 7 y 8). dev-clicker conserva `python` en local (CI no ejecuta los pasos).
- [ ] **Paso 2:** instalar con npm en cada una; en dev-clicker comprobar después que `npm ci` funciona (`npm ci --dry-run`).
- [ ] **Paso 3:** workflows con `npx`. En dev-clicker se quita el paso que escribe `CNAME` y `.nojekyll` en `dist` (la herramienta los escribe en el clon y el commit sale con `commitMessage`).
- [ ] **Paso 4:** `docs/12-release.md` de dev-clicker: uso con `--dry-run`/`--skip-tests` y mención de `pages-deploy.config.json` en lugar de «el mismo esquema que el del blog».
- [ ] **Paso 5:** validar YAML, tests de cada app en verde, un commit por app.
- [ ] **Paso 6:** ensayo `--dry-run` en cada app.

### Task 3 (Tarea 3): apps pnpm sencillas (offline-converter, qr-studio, ebook-reader)

Versiones de pnpm: offline-converter `10.32.1`, qr-studio `9.12.1`, ebook-reader `9`.

- [ ] **Paso 1:** configuraciones del inventario (secciones 10, 11 y 6). qr-studio no tiene `public/CNAME`: `domain` basta.
- [ ] **Paso 2:** instalar con el pnpm de cada app; `npx -y pnpm@<v> install --frozen-lockfile` debe pasar después.
- [ ] **Paso 3:** workflows con `pnpm exec`. En qr-studio se quita el paso «Add .nojekyll and CNAME». En ebook-reader las `vars.` siguen en el paso de generate.
- [ ] **Paso 4:** validar YAML, tests en verde, un commit por app, ensayo `--dry-run` en cada una (ebook-reader lee las tres variables con `gh variable get`).

### Task 4 (Tarea 4): ocr-web

**Ficheros:** crear `scripts/check-no-eval-hook.mjs` y `pages-deploy.config.json`; modificar `package.json`, `pnpm-lock.yaml`, `.github/workflows/deploy.yml`, `CLAUDE.md:165`; borrar `scripts/deploy-manual.ps1`.

- [ ] **Paso 1: script** `node scripts/check-no-eval-hook.mjs <dir>`: recorre `<dir>` y sale con 1 (mensaje con los ficheros) si algún fichero contiene `__ocrEval`, con 1 si `<dir>` no existe o falta el argumento, con 0 si no hay coincidencias. Solo módulos de Node.
- [ ] **Paso 2: prueba manual** en el scratchpad: carpeta con `a.js` sin la cadena → 0; añadir `b.js` con `__ocrEval` → 1; carpeta inexistente → 1.
- [ ] **Paso 3:** configuración del inventario (sección 9). El workflow puede usar el script en lugar de `! grep -rq` o dejarlo: se deja como está.
- [ ] **Paso 4:** instalar con `pnpm@9.12.2`; workflow con `pnpm exec` (la puerta a11y sigue antes de publicar); `CLAUDE.md:165` con el nuevo uso.
- [ ] **Paso 5:** YAML, tests, commit, ensayo `--dry-run`.

### Task 5 (Tarea 5): awesome-editor

**Ficheros:** crear `scripts/check-untracked.mjs` y `pages-deploy.config.json`; modificar `package.json`, `pnpm-lock.yaml`, `.github/workflows/deploy-landing.yml`, `README.md:117`; borrar `scripts/deploy-manual.ps1`.

- [ ] **Paso 1: script** `node scripts/check-untracked.mjs <ruta>...`: ejecuta `git ls-files --others --exclude-standard -- <rutas>`; si la salida no está vacía, la imprime y sale con 1; si git falla, 1; si no, 0.
- [ ] **Paso 2: prueba manual:** sin ficheros nuevos → 0; crear `apps/landing/tmp-check.txt` → 1; borrarlo.
- [ ] **Paso 3:** configuración del inventario (sección 3) con un primer paso `{ "name": "No untracked files in the landing", "run": "node scripts/check-untracked.mjs apps/landing packages" }`.
- [ ] **Paso 4:** instalar con `npx -y pnpm@9 add -D -E -w`; workflow con `pnpm exec`; ajustar el comentario de las líneas 3-4 y `README.md:117`.
- [ ] **Paso 5:** YAML, tests, commit, ensayo `--dry-run`.

### Task 6 (Tarea 6): abrjson

**Ficheros:** crear `pages-deploy.config.json`; modificar `package.json`, `pnpm-lock.yaml`, `.github/workflows/deploy.yml`; borrar `scripts/deploy-manual.ps1`. No tocar `apps/web/.nuxtrc`.

- [ ] **Paso 1:** configuración del inventario (sección 2).
- [ ] **Paso 2:** instalar con `npx -y pnpm@10 add -D -E -w`.
- [ ] **Paso 3:** job `deploy`: `actions/checkout` con `persist-credentials: false`, `pnpm/action-setup` versión 10, `setup-node` 20 con caché pnpm, `pnpm install --frozen-lockfile`, `download-artifact` `public-site` con `path: apps/web/.output/public`, publicación con `pnpm exec`. Se mantienen `if`, `needs` y `concurrency`; `REPO_PUBLICO` se borra si queda sin uso.
- [ ] **Paso 4:** YAML, tests, commit (solo rutas propias).
- [ ] **Paso 5:** ensayo en un clon: `git clone` local del repo en el scratchpad, `npx -y pnpm@10 install --frozen-lockfile`, `pnpm deploy:manual --dry-run`; borrar el clon al terminar.

### Task 7 (Tarea 7): abr-liftlog

**Ficheros:** crear `scripts/check-drive-client.mjs` y `pages-deploy.config.json`; modificar `package.json`, `pnpm-lock.yaml`, `.github/workflows/deploy.yml`, `docs/DEPLOYMENT.md:29-31`, `docs/DRIVE_SYNC.md:111`; borrar `scripts/deploy-manual.ps1`.

- [ ] **Paso 1: script** `node scripts/check-drive-client.mjs <out>`: busca en `<out>/assets/*.js` la expresión `/[a-z0-9-]+\.apps\.googleusercontent\.com/`; 0 si algún fichero la contiene; 1 con el mensaje «el build no contiene VITE_GOOGLE_DRIVE_CLIENT_ID; crea .env.production.local» si ninguno, o si falta la carpeta o el argumento.
- [ ] **Paso 2: prueba manual:** carpeta con `assets/a.js` que contiene `123-abc.apps.googleusercontent.com` → 0; sin él → 1; inexistente → 1.
- [ ] **Paso 3:** configuración del inventario (sección 1).
- [ ] **Paso 4:** instalar con `pnpm@9.12.2`.
- [ ] **Paso 5:** job `publish`: sustituir el script en línea por `actions/checkout` (`persist-credentials: false`), `pnpm/action-setup@v4`, `setup-node` 22 con caché pnpm, `pnpm install --frozen-lockfile`, `download-artifact` `liftlog-dist` en `dist` y la publicación con `pnpm exec`. Se mantienen `if` (incluido `vars.PAGES_PUBLISH`), `needs`, `concurrency` y `permissions`. El job `verify` no cambia.
- [ ] **Paso 6:** documentos: uso con `--dry-run`/`--skip-tests`; en `DEPLOYMENT.md`, que el commit publicado tiene el formato `Update from …/commit/<sha>`.
- [ ] **Paso 7:** YAML, tests (`pnpm typecheck`, `pnpm lint`, `pnpm test`), commit, ensayo `--dry-run` (necesita `.env.production.local`; si no está, informar en lugar de crearlo).

### Task 8 (Tarea 8): cierre

- [ ] **Paso 1:** `LIBRERIAS.md` del blog: `0.1.0` en las 10 apps migradas, quitar la librería de pendientes salvo la segunda tanda (las 7 apps con cpina sin `.ps1`), fecha 2026-12-18. Commit en el blog.
- [ ] **Paso 2:** en la spec de pages-deploy-kit (`2026-12-18-pages-deploy-kit-design.md`), corregir la línea que dice que un `--dry-run` fallido conserva el clon (ahora se borra). Commit en pages-deploy-kit junto con esta spec, el plan y el inventario.
- [ ] **Paso 3:** comprobar que ninguna de las 11 apps conserva `deploy-manual.ps1` ni `cpina` en sus workflows de despliegue (`grep -rl`).

**ALTO final:** el controlador pide OK para subir las 10 apps restantes y pages-deploy-kit. Los workflows se verán en Actions cuando vuelva a funcionar.
