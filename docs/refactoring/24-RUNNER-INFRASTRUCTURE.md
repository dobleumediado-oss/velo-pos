# Infraestructura de runners antes de C3

24 noviembre 2026. Plan aprobado por Wilfer. C3 NO iniciada. Resultados efectivos y limitaciones: [25-RUNNER-VALIDATION.md](25-RUNNER-VALIDATION.md).

## Arquitectura y comandos

Se reutilizan los scripts Electron/SQLite y contratos IPC de Desktop, Vitest/ESLint/TypeScript/Prisma de Cloud y el sandbox HTTP existente. No se sustituyó ningún framework ni se eliminó ninguna prueba. Los runners son independientes y se ejecutan desde su worktree:

```sh
npm ci
# Solo Desktop: reconstruir better-sqlite3 para el ABI Electron cuando corresponda.
npm run rebuild
npm run verify:quick
npm run verify:full
```

Cloud no necesita `rebuild`. En Desktop, antes del primer perfil completo, preparar los recursos públicos que electron-builder ya necesita:

```sh
node scripts/test-runner-package.cjs --prepare-cache
```

La preparación permite descargas del toolchain con entorno filtrado, sin ejecutar la aplicación, firmar ni publicar. El perfil completo vuelve a activar el bloqueo de red Node y usa Electron instalado. No equivale a una prueba de aislamiento físico sin Internet: ejecutables nativos quedan fuera de esa guarda. No usar `db:reset`, scripts de release ni `--publish always` para validar.

Ejecutar un perfil por vez dentro del mismo worktree: Prisma, TypeScript y build generan salidas compartidas. Desktop y Cloud pueden ejecutarse independientemente. Cada ejecución imprime su directorio temporal `velo-runner-*`, conserva resultados JSON, logs privados y cobertura. Fallo o timeout detiene los pasos dependientes; no continuar C3 sobre una regresión. El timeout se registra como tal, nunca como PASS.

## Desktop: rápido y completo

Rápido: guarda de red, sintaxis V8 de JS raíz/src/lib sin ejecutar, contratos IPC, banca, lectura/presentación C2, IPC de campaña, POS, permisos, fechas y empaquetado estático. Son 13 componentes; no son 13 casos individuales. Desktop no tiene ESLint ni TypeScript propios: el parser comprueba sintaxis, no tipos ni lint semántico. No se impuso un framework nuevo al código comercial.

Completo: unión sin duplicados de `npm test` y `test:tech-readiness`, CRM/contratos/empaquetado, upgrade SQLite sintético, pruebas GUI existentes y paquete nativo desempaquetado sin publicar. Incluye repositorios, transacciones, permisos, ventas/facturación sintéticas, impresión y controles de salida Electron. `test-runner-upgrade.cjs` crea y elimina exclusivamente su SQLite temporal; comprueba esquema y repetición, no todas las versiones históricas. Nunca toma `data/velo.db` como fixture.

Las cuatro suites GUI reciben un perfil Electron temporal y bloqueo de solicitudes Chromium externas. Un control positivo comprueba loopback/perfil/bloqueo; otro inyecta fallos únicamente en memoria para exigir código de salida 1 en PDF, Excel, conteo, reporte y seguridad. El PDF recibido terminaba con código 0 al fallar: se corrigió su propagación de error y se preservó su limpieza de temporales.

`test-runner-package.cjs` usa `electron-builder --dir --publish never`, desactiva descubrimiento de firma y revisa el ASAR: módulos extraídos presentes y ausencia de `.env`/datos operativos. La validación local fue macOS x64 sin firma. Los cuatro instaladores Windows continúan en el workflow existente mediante `buildPilot`; NO se construyeron aquí ni se certifica Windows a partir de macOS.

## Cloud: rápido y completo

Rápido: Prisma generate, lint, typecheck y los 644 casos siempre activos de Vitest; 154 casos PostgreSQL se omiten explícitamente. Se conservan 18 casos unitarios que viven en archivos llamados integration.test: no se filtran por nombre. Usa hasta dos workers y una URL loopback deliberadamente inoperante, sin RUN_DB_TESTS. No recoge cobertura Vitest para limitar sobrecarga. No se demostró mejora total de velocidad en este host.

Completo: mismos preparativos; PostgreSQL 16 desechable; rol de aplicación NOSUPERUSER/NOCREATEDB/NOCREATEROLE/NOBYPASSRLS; verificación SQL del rol y minúsculas Unicode; migraciones únicamente en ese clúster; Vitest serial con RUN_DB_TESTS=1 y cobertura; compuerta contra omisiones; build con NODE_ENV=production; sandbox HTTP existente en una segunda base nueva con datos sintéticos. El modo de compilación producción no conecta con producción ni despliega.

Requiere `initdb`, `pg_ctl`, `psql` y locale `en_US.UTF-8`. macOS usa `/usr/local/bin`; para otra ubicación exportar `VELO_PG_BIN`. Ubuntu hospedado prepara `/usr/lib/postgresql/16/bin`. Cloud completo local Windows se rechaza expresamente: usar Linux hospedado. No se acepta DATABASE_URL del operador ni se reutiliza un servidor PostgreSQL existente. UTF8 con locale C no equivale a casefold Unicode; el runner prueba esa condición antes de migrar.

Se crea directorio/puerto propios, escucha solo loopback y usa trust para este entorno sintético en una máquina confiable. No es aislamiento frente a otros usuarios hostiles de la misma máquina. Se apaga el clúster al terminar normalmente o fallar; fallo del apagado devuelve error. Si se fuerza SIGKILL o se cancela el sistema, comprobar y apagar exclusivamente el clúster propio impreso con `pg_ctl -D <directorio>/postgres stop`. Nunca usar un data-dir ajeno.

El sandbox usa SANDBOX_DIR/SANDBOX_STATE_FILE dentro del temporal, puerto propio y ECF_WATCHER=off; confirma que la API lanzada sigue viva y publicó su puerto antes de enviar credenciales ficticias. Cualquier 5xx falla la suite. El contrato cruzado opcional con Desktop se omite para mantener el runner Cloud independiente; no se da por probado.

## Cobertura: alcance y dependencia justificada

Desktop reutiliza NODE_V8_COVERAGE sin dependencias: unión de rangos de funciones observados en scripts cargados de raíz/src/lib, excluyendo vendor/generados. No es porcentaje global, líneas ni ramas. Archivos nunca cargados no forman parte del denominador.

La cobertura nativa de procesos no registra el TypeScript ejecutado en las máquinas virtuales de Vitest; sus primeros resúmenes Cloud vacíos NO son cobertura de 0% del producto. Se añadió únicamente `@vitest/coverage-v8@3.2.7`, proveedor oficial opcional de la versión 3.2.7 fijada por el lockfile, sin actualizar Vitest. Justificación: medición de líneas/ramas/funciones TypeScript con remapeo AST que la instrumentación anterior no ofrece. Alternativas: duplicar runner con Istanbul o inventar un recolector; se descartaron. [Documentación oficial](https://v3.vitest.dev/guide/coverage).

Cloud completo activa el proveedor, incluye explícitamente apps/api/src, apps/web/src y packages/*/src; incluye archivos sin cargar, excluye .d.ts y salidas generadas; exporta text-summary/json-summary al temporal. No hay umbrales artificiales. No equivale a cobertura E2E del navegador ni del servidor compilado del sandbox. La dependencia y su lockfile quedan reproducibles con npm ci. Las limitaciones y avisos de dependencias constan en 25.

## DevOps: workflows locales

Windows existente reconoce `refactor/**`, conservando sus triggers y opción buildPilot. Cloud CI conserva PR/manual y agrega push refactor, permisos contents:read, timeout y Vitest serial. El nuevo refactor-profiles.yml usa Windows hospedado para Desktop y Ubuntu24.04 para Cloud, permisos contents:read y cancelación por ref/evento. Ejecuta quick en PR/push refactor; manual permite quick o full (full hace quick primero). Los workflows anteriores conservan sus controles completos automáticos; el nuevo no duplica otro full automático.

Artefactos: solo results.json y resúmenes de Vitest/cobertura, retención 7 días, publicación condicionada a que exista el directorio de salida. No adjuntar .env, clúster, SQLite, estado de login, logs crudos ni cobertura V8 cruda. Ningún workflow nuevo publica instaladores, despliega o usa runners autohospedados. YAML parseado localmente; GitHub Actions NO ejecutado en esta tarea, sin push autorizado. No confundir configuración con validación remota.

## Playwright y flujos sin protección

Playwright aportaría navegación/autenticación/POS en navegador, capacidad que falta actualmente. Se evaluó y no se instaló: primero hace falta diseñar fixtures estables de login/roles/POS y un web server de prueba completamente aislado; las pruebas GUI específicas de Electron y API existentes se reutilizaron ahora. [Electron es experimental](https://playwright.dev/docs/api/class-electron); [instalación oficial](https://playwright.dev/docs/intro). La brecha de E2E comercial en navegador queda ABIERTA, no cubierta por DOM simulado/API ni por screenshots. Tampoco se validó hardware real de impresión, emisión fiscal o actualización instalada en clientes.

## Inventario de cambios por archivo

| Archivo(s) | Responsabilidad del cambio |
| --- | --- |
| scripts/velo-runner.cjs (ambos) | Coordinar perfiles, entorno, temporales, tiempos, fallo/timeout e informes. |
| scripts/runner-network-guard.cjs (ambos) | Limitar conexiones Node a loopback en las pruebas. |
| scripts/test-runner-safety.cjs (ambos) | Comprobar entorno y rechazo externo/conexión local. |
| scripts/runner-coverage.cjs (ambos) | Resumir rangos V8 nativos; no sustituye cobertura Vitest. |
| package.json (ambos) | Entradas verify:quick/full; Cloud añade proveedor oficial V8. |
| package-lock.json (Cloud) | Fijar proveedor/transitivas para npm ci; Vitest mantiene 3.2.7. |
| vitest.config.ts (Cloud) | Alcance explícito de cobertura y reporteros, apagada salvo petición del perfil. |
| scripts/sandbox/env.sh (Cloud) | Directorio/estado externos configurables y watcher fiscal apagado. |
| scripts/sandbox/run.sh (Cloud) | Logs/estado por ejecución y confirmar la API propia antes de usarla. |
| scripts/test-runner-syntax.cjs (Desktop) | Sintaxis sin ejecutar producción ni alterar vendor. |
| scripts/test-runner-upgrade.cjs (Desktop) | SQLite sintética reproducible para la suite existente. |
| scripts/test-runner-package.cjs (Desktop) | Paquete temporal sin firma/publicación y revisión de ASAR. |
| scripts/runner-electron-profile.cjs (Desktop) | userData temporal y bloqueo de red Chromium. |
| scripts/test-runner-electron-safety.cjs (Desktop) | Prueba positiva de perfil/loopback/bloqueo. |
| scripts/test-runner-electron-exit.cjs (Desktop) | Probar códigos de salida y fuente correcta con fallos en memoria. |
| scripts/test-pdf-compatibility.js (Desktop) | Usar perfil temporal, limpiar temporales y propagar fallo con salida 1. |
| scripts/test-inventory-count-ui.js (Desktop) | Adoptar aislamiento del perfil GUI; conservar aserciones. |
| scripts/test-excel-ui.js (Desktop) | Adoptar aislamiento del perfil GUI; conservar aserciones. |
| scripts/test-report-export-ecf-ui.js (Desktop) | Adoptar aislamiento del perfil GUI; conservar fixture C2 recibido. |
| .github/workflows/refactor-profiles.yml (ambos) | Quick automático y full manual, hospedados, resúmenes como artifacts. |
| .github/workflows/windows-readiness.yml (Desktop) | Añadir refactor/** sin cambiar el control de instaladores. |
| .github/workflows/ci.yml (Cloud) | Añadir refactor/**, permisos mínimos, timeout y pruebas seriales. |
| docs/refactoring/24-RUNNER-INFRASTRUCTURE.md | Comandos, arquitectura, seguridad y límites reproducibles. |
| docs/refactoring/25-RUNNER-VALIDATION.md y runner-results/*.json | Resultados reales, tiempos, cobertura y clasificación de fallos. |
| docs/refactoring/runner-results/runner-infrastructure.patch | Reversa exclusiva de esta tarea, excluye el propio parche. |
| AI_HANDOFF.md (ambos) | Estado actual y siguiente paso, conservando el historial previo. |
| LESSONS.md (ambos) | Evitar falsos éxitos, fixtures efímeros y mediciones engañosas. |

El lockfile actualiza la metainformación apps/web de 0.2.7 a la versión 0.2.8 que ya tenía su manifiesto recibido, sin editar ese manifiesto ni su código. js-tokens10 es requerido por ast-v8-to-istanbul del proveedor, mientras strip-literal conserva js-tokens9 anidado; tinyspy pasa de 4.0.4 a 4.0.6 al resolver la cadena de desarrollo existente. No se actualizó una versión mayor del framework ni dependencias comerciales para esta tarea.

## Seguridad, revisión y reversa

Entorno de hijos por allowlist, VELO_ENV_FILE sintético existente, proveedores externos apagados, guarda fetch/http/https/Socket en Node y guarda Chromium en las suites GUI; el autotest prueba rechazo externo y loopback operativo. No es sandbox frente a código hostil que quite la guarda, otros ejecutables nativos, UDP o todas las APIs del SO. No se usaron secretos, bases reales ni datos de clientes, no se alteró lógica comercial, migraciones o secuencias fiscales.

La revisión compara código de producción contra los hashes del ZIP de auditoría C2, preserva DeepSeek/C1/C2 y comprueba un parche inverso solo de esta tarea. Respaldos recibidos: /private/tmp/velo-runners-backups. Nunca reset/restore global: contienen cambios previos ajenos. Comprobar el parche propio con `git apply --reverse --check` antes de cualquier reversa y revisar hunks si hubo trabajo posterior. La documentación y resúmenes se conservan dentro de docs/refactoring; las evidencias temporales pueden expirar.
