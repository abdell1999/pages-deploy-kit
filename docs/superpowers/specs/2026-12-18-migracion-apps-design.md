# Migración de las 11 apps a pages-deploy-kit

Fecha: 2026-12-18. Estado: pendiente de aprobación.

## Por qué

Once apps despliegan a GitHub Pages con su propio `scripts/deploy-manual.ps1` (unas 1150 líneas casi iguales) y un workflow con `cpina/github-action-push-to-another-repository`. pages-deploy-kit 0.1.0 (npm) hace lo mismo desde una configuración por app. Migrar quita el código repetido y deja un solo sitio donde arreglar el despliegue.

Apps: abr-liftlog, abrjson, awesome-editor, blog, dev-clicker, ebook-reader, image-tools, image-viewer, ocr-web, offline-converter, qr-studio.

## Objetivos

- Cada app tiene `pages-deploy.config.json` con los mismos pasos, variables y comprobaciones que su `.ps1`.
- `deploy:manual` llama a `pages-deploy-kit` y el `.ps1` desaparece.
- El workflow publica con `pages-deploy-kit --publish-only` en lugar de cpina (o del script en línea de abr-liftlog).
- `LIBRERIAS.md` del blog gana la columna pages-deploy-kit (regla de CLAUDE.md).

## Fuera de alcance

- Las 7 apps que usan cpina sin `.ps1` (abr-image-viewer, bluedrop, cipher, pdf-tools, simpletts, transcribe-local, vado): segunda tanda.
- La ficha del blog y la tarjeta de `github.md`.
- Cambiar qué comprueba cada app en CI (e2e, a11y, rendimiento).

## Enfoques

- **Cómo traen la herramienta (decidido por el autor): A.** `devDependency` con versión exacta `0.1.0` (`-E`), fijada en el lockfile con su hash. Se instala con el gestor y la versión de cada app. Si alguna app impone una espera de versiones nuevas, se espera; no se añade a ninguna exclusión.
- **Qué hace la herramienta en CI (mi propuesta): solo publicar.** El workflow conserva sus pasos de instalación, tests y build (incluidos los que solo existen en CI: `nuxi prepare`, e2e, a11y de ocr-web, rendimiento de abrjson) y cambia el último paso por `pages-deploy-kit --publish-only`. La alternativa era que en CI la herramienta ejecutara también los pasos de la configuración; la descarto porque perdería esas comprobaciones de CI o las metería en el despliegue local, y ahora mismo Actions no se puede probar por la facturación: cuanto menos cambie el workflow, menos riesgo.

## Diseño

**Configuración.** La de cada app sale del inventario del 18-12 (fuera del repo). Casos con algo propio:

| App | Qué lleva |
|---|---|
| abr-liftlog | paso nuevo `node scripts/check-drive-client.mjs {out}` (sustituye la búsqueda del Client ID de Google, ps1:67-68) |
| abrjson | monorepo, `out: apps/web/.output/public`, `spa404: true` |
| awesome-editor | monorepo; paso nuevo `node scripts/check-untracked.mjs apps/landing packages` al principio (sustituye ps1:40-42) |
| blog | `ignoreDirty: [".impeccable"]`; el cron y el job `check` se quedan en el workflow |
| dev-clicker | `requiredFiles: ["sw.js"]`, `commitMessage` propio, `python` en local |
| ebook-reader | `githubVariables` con las 3 claves de Google, `requiredFiles: ["CNAME"]` |
| ocr-web | paso nuevo `node scripts/check-no-eval-hook.mjs {out}` (sustituye ps1:62-66) |

Los tres scripts nuevos son Node sin dependencias, salen con 1 si encuentran el problema y llevan su test o una prueba manual descrita en el plan.

**Workflow.** `actions/checkout` con `persist-credentials: false`; se quitan los pasos `touch .nojekyll` y el de `CNAME` de qr-studio (los hace la herramienta); el paso final:

```yaml
- run: npx pages-deploy-kit --publish-only
  env:
    DEPLOY_TOKEN: ${{ secrets.DEPLOY_TOKEN }}
    DEPLOY_EMAIL: ${{ secrets.EMAIL }}
```

abrjson y abr-liftlog publican en un job aparte a partir de un artefacto: ese job gana checkout, Node, la instalación con lockfile congelado y descarga el artefacto en la ruta `out` de la configuración. abr-liftlog conserva la condición `vars.PAGES_PUBLISH` y su `concurrency`; su commit en el repo público pasa de `Deploy <sha>` (autor «ABR Liftlog Deploy») al formato de la herramienta.

**Local.** `"deploy:manual": "pages-deploy-kit"`. Las opciones cambian de `-DryRun`/`-SkipTests` a `--dry-run`/`--skip-tests`. Se actualizan los documentos vivos que lo explican: `CLAUDE.md` del blog (sección Deploy), `README.md:117` de awesome-editor, `docs/DEPLOYMENT.md` y `docs/DRIVE_SYNC.md:111` de abr-liftlog, `docs/12-release.md` de dev-clicker y `CLAUDE.md:165` de ocr-web. Los planes y specs antiguos no se tocan.

**Lo que se pierde.** Cuatro `.ps1` relajaban la rama o el árbol limpio en `-DryRun` (abrjson, ocr-web, abr-liftlog, dev-clicker); con la herramienta, `--dry-run` solo relaja la sincronía con `origin/main`.

## Comprobación y despliegue

- Por app: tests de los scripts nuevos, y `npm run deploy:manual -- --dry-run` (o `pnpm`) tras el commit local, que construye todo y prepara el commit del repo público sin push. abrjson tiene `apps/web/.nuxtrc` modificado por otra sesión, así que su ensayo se hace en un clon temporal.
- Los workflows no se pueden ejecutar mientras Actions siga bloqueado: se revisan a mano y con `actionlint` si está disponible.
- Un commit por app, sin coautores. El push, con OK del autor. El blog va primero: su despliegue de hoy (artículo de ai-model-fetch) es la primera publicación real con la herramienta.

## Para quien lo construya

El orden dentro de cada app, la redacción de los scripts nuevos y de los textos de documentación, y cómo agrupar las apps en tareas.
