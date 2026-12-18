# pages-deploy-kit — diseño

Fecha: 2026-12-18 · Estado: borrador para aprobar

## Qué es y por qué

Un CLI de libre uso (MIT), publicado en npm como `pages-deploy-kit` (nombre provisional, ver «Decisiones mías»), que despliega un sitio estático en la rama de un **repositorio público aparte** servido por GitHub Pages:

1. comprueba que el repositorio está en condiciones de desplegarse;
2. ejecuta los pasos de la app (tests, typecheck, build, comprobaciones propias);
3. copia la carpeta generada a la rama `prod` de `<owner>/<app>-public`, añade `CNAME`, `.nojekyll` y, si hace falta, `404.html`;
4. hace commit enlazando al commit de origen y push.

Funciona igual **en la máquina del autor y en GitHub Actions**. La razón es quitar código duplicado en dos sitios a la vez:

- 11 apps tienen su propio `scripts/deploy-manual.ps1` (95–123 líneas, 1152 en total), escritos cuando Actions quedó bloqueado por facturación. Comparten unas 60–70 líneas casi idénticas y cada copia ha ido cambiando por su lado.
- 17 apps tienen un `deploy.yml` que repite en YAML los mismos pasos, y 16 de ellos publican con la action de terceros `cpina/github-action-push-to-another-repository`, la mayoría fijada a `@main`, pasándole el `DEPLOY_TOKEN`. Quitarla elimina ese riesgo.

El autor quiere que, cuando Actions vuelva, los workflows usen esta misma herramienta, de modo que los pasos de cada app queden escritos en un único sitio.

## Punto de partida: lo que ya existe

Comparación hecha el 2026-12-18 (rutas bajo `Desktop/Proyectos`).

**Común a los 11 scripts** (`abr-liftlog, abrjson, awesome-editor, blog, dev-clicker, ebook-reader, image-tools, image-viewer, ocr-web, offline-converter, qr-studio`):

- parámetros `-DryRun` y `-SkipTests`;
- exige rama `main`, árbol sin cambios en ficheros con seguimiento (`git status --porcelain --untracked-files=no`), `git fetch origin main` y `HEAD == origin/main`;
- tras el build, falla si no existe `<salida>/index.html`;
- añade `.nojekyll`;
- `git -c core.longpaths=true clone -q --depth 1 --branch prod https://github.com/<owner>/<app>-public.git <tmp>` y `git config core.longpaths true` (los nombres de `_og/` del blog superan el límite de Windows);
- borra todo menos `.git`, copia la salida (robocopy), `git add -A`;
- si no hay cambios: «nada que desplegar» y sale con éxito;
- commit `Update from https://github.com/<owner>/<app>/commit/<sha>`;
- en `-DryRun` no hace push y deja el clon para revisarlo; si no, push a `prod` y borra el clon.

**Lo que cambia por app:**

| App | Gestor | Pasos antes del build | Build | Salida | Extra |
|---|---|---|---|---|---|
| blog | npm | `npx vitest run` | `npm run generate` | `.output/public` | env `NUXT_PUBLIC_SITE_URL`, `NODE_OPTIONS` 6144; después `node scripts/check-links.mjs <out>`; ignora cambios en `.impeccable/` |
| abr-liftlog | pnpm | `pnpm typecheck`, `pnpm lint`, `pnpm test` | `pnpm build` | `dist` | CNAME `liftlog.abdell.dev` |
| abrjson | pnpm | `pnpm test` | `pnpm --filter @abrjson/web generate` | de la app web | CNAME `json.abdell.dev`; copia `index.html` a `404.html` si falta |
| awesome-editor | pnpm | `pnpm -r --filter "./packages/**" run build` (antes de los tests), `pnpm test` | `pnpm --filter landing run generate` | de la landing | después `node scripts/check-landing-output.mjs <out>` |
| dev-clicker | npm | `npx vitest run` | `npm run build` | `dist` | exige `dist/sw.js`; después `python tools/package_release.py --dist <out> --check`; CNAME y `.nojekyll` se escriben **en el clon**, no en `dist` (para no colarse en el ZIP de itch ni en la caché del service worker); en `-DryRun` solo avisa si `main` no está subido; commit `chore(deploy): update from …` |
| ebook-reader | pnpm | `pnpm test` | `pnpm generate` | `.output/public` | `NODE_OPTIONS` 4096; antes de todo lee las variables de Google Drive del entorno o, si faltan, con `gh variable get <NOMBRE> --repo <owner>/<app>`; falla si falta `CNAME` en la salida |
| image-tools | npm | `npm run test`, `npm run typecheck` | `npm run generate` | `.output/public` | CNAME `imagetools.abdell.dev` |
| image-viewer | npm | `npm test -- --run` | `npm run generate` | `.output/public` | CNAME `imageviewer.abdell.dev` |
| ocr-web | pnpm | `pnpm vitest run` | `pnpm generate` | `.output/public` | después busca `__ocrEval` en la salida y falla si aparece; CNAME `ocr.abdell.dev` si falta |
| offline-converter | pnpm | `pnpm vitest run` | `pnpm generate` | `.output/public` | |
| qr-studio | pnpm | `pnpm vitest run` | `pnpm generate` | `.output/public` | `NODE_OPTIONS` 4096; CNAME `qr.abdell.dev` |

Casi todas las apps Nuxt fijan `NUXT_APP_BASE_URL=/` y la mayoría `NODE_OPTIONS=--max-old-space-size=6144`.

**Workflows:** la mayoría hacen checkout, Node (20, 22 o 24), install, tests, build y `cpina/...` con `API_TOKEN_GITHUB: secrets.DEPLOY_TOKEN` y `user-email: secrets.EMAIL`. `abr-liftlog` ya publica sin action de terceros: pasa el token como cabecera `Authorization: Basic` mediante `GIT_CONFIG_COUNT/KEY/VALUE`, así no queda en la URL, ni en `.git/config`, ni en los argumentos del proceso. El blog tiene además un job `check` con `cron` que solo despliega si hay un artículo con fecha de hoy: eso es lógica de la app y se queda en su YAML.

## Objetivos

1. Un comando (`pages-deploy-kit`) despliega de principio a fin con todas las protecciones de las 11 copias juntas.
2. El mismo comando sirve en local y en GitHub Actions; los pasos de cada app se escriben una sola vez, en su fichero de configuración.
3. Nada del autor dentro del paquete: ni dueños, ni repos, ni dominios.
4. Que sustituya a `cpina/...` sin exponer el token.
5. Probado con tests como `tauri-release-kit`, sin red ni repos reales.

## No objetivos

- Crear el repo público, su rama `prod` o configurar Pages: si la rama no existe, falla con un mensaje claro.
- Desplegar en otros sitios (Vercel, Netlify, el GitHub Pages «nativo» con `actions/deploy-pages`).
- Generar o editar workflows de CI (se da un ejemplo en el README).
- Lógica de cuándo desplegar (el `cron` del blog).
- Migrar las apps: es el paso siguiente, con su propio trabajo.

## Lo que no puede pasar (anti-objetivos)

- Que el token aparezca en un log, en un mensaje de error, en `.git/config`, en la URL de un remoto o en los argumentos de un proceso.
- Publicar si falla cualquier paso o comprobación.
- Publicar desde local algo que no es exactamente `origin/main` (salvo en `--dry-run`, que solo avisa).
- Que se cuele en el sitio publicado algo que no esté en la salida generada (más `CNAME`, `.nojekyll` y `404.html`).
- Borrar algo fuera del clon temporal.

## El diseño

### Configuración

Fichero `pages-deploy.config.json` en la raíz del repo (mismo estilo que `tauri-release.config.json`). Ejemplo, el del blog:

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
    { "name": "Generando el sitio", "run": "npm run generate" },
    { "name": "Enlaces internos", "run": "node scripts/check-links.mjs .output/public" }
  ],
  "ignoreDirty": [".impeccable"]
}
```

Campos:

- `publicRepo` (obligatorio): `owner/nombre` del repo público.
- `branch`: rama publicada. Por defecto `prod`.
- `out` (obligatorio): carpeta generada, relativa a la raíz.
- `domain`: si se da, se garantiza el `CNAME` (ver «Publicar»).
- `spa404`: si es `true` y falta `404.html`, se crea copiando `index.html`. Por defecto `false`.
- `requiredFiles`: rutas relativas a `out` que tienen que existir además de `index.html` (dev-clicker: `["sw.js"]`).
- `env`: variables para todos los pasos. Las que ya estén definidas en el entorno del proceso **ganan** a las del fichero, para poder cambiarlas al lanzar o desde el workflow.
- `githubVariables`: nombres de variables que, si no están en el entorno, se leen con `gh variable get <NOMBRE> --repo <repo de origen>` antes de los pasos (caso ebook-reader). En Actions no se usa `gh`: si falta alguna, falla diciendo que se pase con `vars.` en el workflow.
- `steps` (obligatorio, al menos uno): lista ordenada de `{ name, run, tests? }`. `run` se ejecuta con la shell del sistema (`shell: true`), con la raíz del repo como directorio y con `env` aplicado. Los marcados `tests: true` se saltan con `--skip-tests`. Cada paso puede usar los marcadores `{out}` (ruta absoluta de la salida) en `run`.
- `ignoreDirty`: rutas cuyos cambios no bloquean el despliegue local.
- `commitMessage`: plantilla del commit. Por defecto `Update from {sourceUrl}/commit/{sha}`. Marcadores `{sourceUrl}` (`https://github.com/<owner>/<repo>` del origen) y `{sha}`.
- `sourceRepo`: `owner/nombre` del repo de origen. Por defecto se deduce del remoto `origin` (o de `GITHUB_REPOSITORY` en Actions).

Un fichero con campos desconocidos o con tipos incorrectos se rechaza listando todos los problemas a la vez (como hace `parseConfig` en `tauri-release-kit`).

### Línea de comandos

- `pages-deploy-kit` — despliega.
- `--dry-run` — lo hace todo menos el push; deja el clon y dice dónde está.
- `--skip-tests` — salta los pasos `tests: true`.
- `--publish-only` — no ejecuta `steps`: publica una salida que ya existe. Es para workflows que compilan en un job y publican en otro con un artefacto, como el de `abr-liftlog` (`verify` sube `dist`, `publish` lo descarga y publica solo si `vars.PAGES_PUBLISH == 'true'`). Las comprobaciones de `index.html` y `requiredFiles` se hacen igual.
- `pages-deploy-kit check` — valida la configuración, el estado del repo y que la rama publicada existe en el repo público (`git ls-remote`), sin ejecutar pasos.

El fichero de configuración se busca siempre en el directorio desde el que se lanza (la raíz del repo, también en los monorepos `abrjson` y `awesome-editor`, cuyos pasos ya usan `--filter`). No hay `--config` ni `--cwd`.

En las apps, `package.json` queda con `"deploy:manual": "pages-deploy-kit"`, de modo que `npm run deploy:manual -- --dry-run` sigue funcionando.

### Modos local y CI

Se está en CI si `GITHUB_ACTIONS === "true"`.

**Local:**

- rama `main`; sin cambios en ficheros con seguimiento fuera de `ignoreDirty`; `git fetch origin main` y `HEAD == origin/main`. En `--dry-run`, si no coinciden, avisa y sigue.
- `sha` = `HEAD`. Push con las credenciales de git del usuario, con una URL `https://github.com/...` sin token.

**CI:**

- no se comprueba rama, árbol ni sincronía: el checkout ya es el commit que se despliega. `sha` = `GITHUB_SHA`.
- el token llega en `DEPLOY_TOKEN` (obligatorio en CI: si falta, falla antes de los pasos). Se pasa a git como cabecera `http.https://github.com/.extraheader: Authorization: Basic base64(x-access-token:<token>)` mediante `GIT_CONFIG_COUNT/KEY/VALUE` en el entorno del proceso git, igual que `abr-liftlog`.
- autor del commit: `DEPLOY_EMAIL` si está (sustituye a `secrets.EMAIL`), y si no, el usuario de `github-actions[bot]`.

Workflow resultante (ejemplo para el README):

```yaml
- uses: actions/checkout@v7
- uses: actions/setup-node@v7
  with: { node-version: "22" }
- run: npm ci
- run: npx pages-deploy-kit
  env:
    DEPLOY_TOKEN: ${{ secrets.DEPLOY_TOKEN }}
    DEPLOY_EMAIL: ${{ secrets.EMAIL }}
```

### Publicar

1. Tras los pasos, falla si falta `out/index.html` o algún `requiredFiles`.
2. Clona `branch` del repo público con `--depth 1` y `core.longpaths=true` en una carpeta temporal nueva del sistema; si la rama no existe, falla.
3. Borra todo menos `.git` y copia `out` dentro.
4. Añade, **en el clon** (nunca en `out`):
   - `.nojekyll`;
   - `CNAME` si hay `domain`: si `out` ya trae un `CNAME` con otro dominio, falla; si no trae, lo escribe;
   - `404.html` si `spa404` y falta.
5. `git add -A`. Sin cambios: «nada que desplegar», código 0.
6. Commit con `commitMessage`. En `--dry-run`, para aquí.
7. Push a `branch`. Borra el clon, también si algo falla. En `--dry-run` solo lo conserva cuando llega al commit (paso 6), para poder inspeccionarlo.
8. Mensaje final con la URL `https://<domain>` si hay `domain`.

### Mensajes y errores

- Mensajes en inglés, como `tauri-release-kit` (paquete público).
- Cada paso se anuncia con su `name`; si un paso falla, se para con su código de salida y su nombre.
- Todo texto que vaya a la consola pasa por una función que sustituye el token, y su versión en base64, por `***`.

### Paquete

- TypeScript, ESM, Node ≥ 20 (hay workflows en Node 20), `tsup`, `vitest`, `publint`, igual que `tauri-release-kit`.
- Sin dependencias de ejecución salvo que haga falta alguna para los argumentos; git, `gh` y la shell se llaman como procesos.
- Las llamadas a procesos y al sistema de ficheros pasan por una capa inyectable (`deps`) para probar sin red ni repos reales, como en `tauri-release-kit`.
- Repo `abdell1999/pages-deploy-kit`, MIT, README en inglés con la configuración, los dos modos y el workflow de ejemplo.

## Decisiones mías (revísalas)

- **Nombre** `pages-deploy-kit`: libre en npm el 2026-12-18 y emparejado con `tauri-release-kit`. Otros libres: `pages-release-kit`, `pages-ship`.
- Las variables del entorno ganan a las de `env` del fichero.
- `CNAME`, `.nojekyll` y `404.html` se escriben siempre en el clon, como hace dev-clicker, para no tocar `out`.
- El mensaje de commit por defecto es el de 10 de las 11 apps; dev-clicker puede pasar al por defecto o mantener el suyo con `commitMessage`.
- La comprobación de `__ocrEval` de ocr-web y la de `sw.js` de dev-clicker: la primera se queda como paso de la app (un script suyo); la segunda pasa a `requiredFiles`.

## Detalles cerrados tras la revisión

- **Rama publicada inexistente:** falla siempre; no se crea una rama huérfana (lo hace el workflow actual de `abr-liftlog`, pero todos los repos públicos ya tienen `prod`).
- **Push rechazado** (otro despliegue llegó antes): falla con un mensaje que dice que se vuelva a lanzar. Nunca `--force`, nunca reintento automático. El `concurrency` de cada workflow se queda en su YAML.
- **Autor del commit:**
  - en local, el `user.name` y `user.email` de la configuración global de git del usuario; si falta alguno, falla antes de los pasos, no al hacer commit;
  - en CI, email `DEPLOY_EMAIL` con el nombre del dueño de `publicRepo` (como hacía `cpina`, que usa `destination-github-username`); sin `DEPLOY_EMAIL`, `github-actions[bot]` y `41898282+github-actions[bot]@users.noreply.github.com`.
- **`ignoreDirty`:** prefijos de ruta relativos a la raíz (como el `:(exclude)` del script del blog), no globs. Solo cuentan los ficheros con seguimiento, igual que en los 11 scripts.
- **`{out}` en `run`:** se sustituye por la ruta absoluta **ya entre comillas dobles**. `run` va a `cmd.exe` en Windows y a `sh` en Linux, así que las variables se ponen en `env`, no en línea (`VAR=x cmd` no funciona en Windows); el README lo dice.
- **`CNAME` ya presente en `out`:** si coincide con `domain`, bien; si es otro, falla. ebook-reader pone `domain` y su comprobación actual sobra.
- **`githubVariables`:** un valor vacío cuenta como ausente. Si `gh` falla o devuelve vacío, falla nombrando la variable y diciendo que se defina en el entorno o se inicie sesión con `gh auth login`.

## Lo que queda para quien lo construya

- Cómo copiar (`fs.cp` recursivo o similar) y cómo borrar en Windows con rutas largas.
- Formato exacto de los mensajes y de la ayuda.
