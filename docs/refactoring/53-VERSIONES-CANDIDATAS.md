# 53 — Versiones candidatas Desktop y Cloud (tras C1–C6)

27 noviembre 2026. Documento idéntico en `velo-pos` (refactor/arquitectura-1.66.6) y `velo-cloud`
(refactor/arquitectura-cloud). **Propuesta, no publicación.** Ningún número de aquí está en
`package.json`, ninguna etiqueta `v*` existe y nada se desplegó. C7 (aceptación operativa) sigue
pendiente y es compuerta obligatoria antes de cualquier publicación.

## 0. Commits y validación de esta candidata

Ejecutado el 27 nov 2026 en macOS 15.7.5 x64, antes de crear los commits; el árbol se comprobó
idéntico (estado, diff y contenido de archivos nuevos) entre la validación y el commit.

| Repo | Commits (sobre la base) | `npm run verify:full` |
| --- | --- | --- |
| Desktop `refactor/arquitectura-1.66.6` | `ecbd3e1` código · `c7f7293` pruebas · `b269ef4` documentación · `b873a66` AGENTS.md (descripción) | exit 0 · 106/106 PASS · 174 s |
| Cloud `refactor/arquitectura-cloud` | `b23e5a4` código · `a62ad54` pruebas · `decae3d` documentación | exit 0 · 16/16 pasos · Vitest 994/994, 0 fallidas, 0 omitidas · PostgreSQL temporal, build y sandbox API PASS · 626 s |
| Cloud tras integrar producción (aprobado por Wilfer) | `19492a6` merge de `7be4aea` (`codex/cloud-continuidad-migracion`) | exit 0 · 16/16 pasos · **Vitest 1027/1027**, 0 fallidas, 0 omitidas · 738 s |
| Sandbox VELO con contrato Desktop (sobre `19492a6`) | Desktop `a2e7e61` (1.66.6 publicado) y Desktop candidata (`refactor/arquitectura-1.66.6`) | Ambos en verde: 6/6 recorridos de humo + contrato «Pasar a VELO Cloud», sin 5xx |

El contrato Desktop no corre dentro de `verify:full`: el ejecutor no hereda `SANDBOX_DESKTOP_DIR`.
Se corrió aparte con `scripts/sandbox/run.sh <carpeta Desktop>` sobre PostgreSQL temporal (rol sin
privilegios, entorno limpio, guarda de red), igual que el ejecutor.

No ejecutado: Windows, CI remoto completo, instaladores, actualización instalada, hardware y E2E comercial.

## 1. Versiones reales hoy

| Producto | Publicado / en producción | Base del refactor | Diferencia |
| --- | --- | --- | --- |
| Desktop (Velo POS / VELO TECH POS, Terminal y Servidor) | `v1.66.6`, 22 nov 2026, `velo-pos-releases` | `a2e7e61` = `v1.66.6` | Ninguna: no hay commits remotos posteriores a 1.66.6 |
| Cloud web (`@velo/web`) | 0.2.8 en `codex/cloud-continuidad-migracion` (rama de `.do/app.yaml`) | `ec1ae9d` (web 0.2.8) | Los 8 commits de producción (e-CF: ITBIS por renglón, fecha del e-CF aceptado en notas, venta ficticia, nota aceptada imprimible, visitas del sitio) **ya están integrados** en `19492a6`. Si producción recibe commits nuevos, hay que volver a integrarlos antes de desplegar |
| Cloud API (`@velo/api`) | 0.1.0 (sin número propio por despliegue; se identifica por SHA) | 0.1.0 | — |
| VELO Bridge (`@velo/bridge`) | 0.6.1 | 0.6.1 con Electron 43.8.13 y updater 6.8.11 en el árbol | Cambio de runtime sin publicar |

## 2. Identificadores propuestos

| Producto | Candidata | Versión final si C7 aprueba sin cambios | Motivo del número |
| --- | --- | --- | --- |
| Desktop | `1.67.0-rc.1` | `1.67.0` | Minor: Electron 41→43, sesiones/autoridad C5 y protocolo terminal↔servidor incompatible con 1.66.x. No es solo un arreglo |
| Cloud web | `0.2.9-rc.1` | `0.2.9` | La página POS cambia internamente (workspace de tickets C6) |
| Cloud API | SHA del commit integrado | — | Sigue la convención actual (sin número) |
| Bridge | `0.6.2-rc.1` | `0.6.2` | Runtime Electron 43 + updater; publicación independiente de la web |

Reglas para estos identificadores:

- **Nunca** como etiqueta `v*`. `release.yml` se dispara con cualquier `v*` (incluido `v1.67.0-rc.1`)
  y publica los cuatro instaladores en `velo-pos-releases`; los clientes lo recibirían.
- **Nunca** con sufijo dentro de `package.json`. `versionAtLeast` (`src/main/terminal-handoff.js:75`)
  solo acepta `X.Y.Z`; con `1.67.0-rc.1` el traslado de terminales fallaría. El número limpio
  (`1.67.0`, `0.2.9`) se escribe en `package.json` solo en la rama de release, al aprobarse.
- Referencias locales: etiquetas anotadas `rc/desktop-1.67.0-rc.1` y `rc/cloud-0.2.9-rc.1` sobre los
  commits validados. No coinciden con `v*` y no se suben sin aprobación.

## 3. Changelog de la candidata

### Desktop 1.67.0-rc.1 (sobre 1.66.6)

Para el negocio (lo que puede notar):

- Mismo POS, mismas reglas: no cambian cálculos, ITBIS, NCF, caja, crédito ni contabilidad.
- Si una actualización de la base de datos falla, la app **se detiene con un aviso** en vez de seguir
  con la base a medias (antes registraba el error y seguía).
- El acceso de soporte con contraseña universal se retira; el soporte usa un acceso temporal por
  instalación (variables de entorno, máximo 24 h).
- Terminal y Servidor deben estar en la misma versión (ver §6).

Técnico:

- Electron 41.7.1 → 43.8.13 (fijo); electron-updater 6.8.3 → 6.8.11; brace-expansion 1.1.22.
- C5 seguridad: autoridad de usuario en main/worker (ya no se acepta `requestUserId` del renderer
  como autoridad), sesiones por ventana/terminal/negocio, token RPC privado, capacidades de consola
  de un solo uso, 459 canales protegidos negados antes del callback.
- C1–C4/C6 estructura: 12 repositorios y 10 grupos IPC extraídos de `database.js`/`main.js`;
  `pos.js` dividido en 13 módulos (`src/js/pos/`); contexto SQLite/UoW síncrona; dueño de documento
  y controlador del modal de cobro con guardas de respuestas tardías. Fachadas y aliases globales
  conservados por compatibilidad.
- Pruebas: perfiles `verify:quick` / `verify:full` (`scripts/velo-runner.cjs`) con guarda de red y
  bases temporales sintéticas; nuevas suites C2–C6.
- `MIGRATIONS` sin cambios. Lo que cambia en `versioning.js` es el orden: `app_version` se guarda
  después de migrar y un fallo detiene el arranque.

### Cloud 0.2.9-rc.1 (sobre ec1ae9d)

- API: límites de entrada antes de Zod (profundidad 24, 250 000 nodos, 1000 elementos, 10 000 claves;
  perfil Excel aparte), máximo 32 errores públicos de 240 caracteres, logs sin valores. Guardas de
  formato BigInt en secuencias fiscales (HTTP 400 en vez de 500, sin escrituras).
- Web: coordinación de tickets del POS extraída a `pos-tickets` / `pos-ticket-workspace` /
  `pos-catalog`; mismo payload y mismas transiciones (9 trazas C4 + 16 pruebas C6).
- Bridge en el árbol: Electron 43.8.13, updater 6.8.11 (publicación aparte, 0.6.2).
- Sin migraciones Prisma nuevas. Zod 3.25.76 sin migrar (DEP-01 mitigado).

## 4. Artefactos de prueba

| Artefacto | Cómo se obtiene | Estado |
| --- | --- | --- |
| 4 instaladores Windows sin publicar (Terminal, TECH, Server, TECH Server) | Actions → **Validación Windows de VELO Desktop** → Run workflow en la rama de la candidata con `buildPilot = true` (`electron-builder --publish never`, artefacto `piloto-traslado-server-<sha>` con SHA-256, 7 días) | Requiere la rama en GitHub y el bump a `1.67.0` en una rama de release (si no, los instaladores se llamarían 1.66.6) |
| Perfiles de refactor en Windows | Actions → **Perfiles de refactorización** (push a `refactor/**` corre quick; `workflow_dispatch` full) | Requiere push aprobado |
| Cloud CI + Sandbox VELO | `ci.yml` (push a `refactor/**`) y Sandbox VELO con `DESKTOP_DIR` apuntando a la candidata Desktop | Requiere push; el contrato Desktop↔Cloud nunca se ha corrido con el refactor |
| Paquete local macOS (solo inspección ASAR) | `node scripts/test-runner-package.cjs` | Útil para revisar el empaquetado; no sustituye Windows |

No usar `release.yml` con `workflow_dispatch`: también publica.

## 5. Instalación de la candidata (solo equipos de prueba)

1. Usar una PC Windows de prueba **sin datos de clientes** (o una copia de base anonimizada).
2. Descargar el artefacto `piloto-traslado-server-<sha>` de Actions y comprobar SHA-256 contra
   `pilot-checksums.txt`.
3. Instalar primero el **Servidor** y después las **Terminales**, siempre la misma candidata.
4. El equipo de prueba ya no se auto-actualizará a 1.67.0 cuando salga (misma versión): reinstalar.
5. Cloud: desplegar solo en el staging propuesto (`claude/staging-do`) o en el sandbox local
   (`scripts/sandbox/up.sh`), nunca en `api.velosuite.cloud`.

## 6. Registro de compatibilidad

| Combinación | Resultado esperado | Evidencia |
| --- | --- | --- |
| Terminal 1.67 ↔ Servidor 1.67 | Funciona | Pruebas C5 locales (45 escenarios de autorización, driver IPC Electron) |
| Terminal 1.66.x ↔ Servidor 1.67 | **Rechazado**: el cliente viejo no envía sesión | Informe 35 |
| Terminal 1.67 ↔ Servidor 1.66.x | **Rechazado**: el servidor viejo no emite token; no hay modo inseguro de compatibilidad | Informe 35, servidor HTTP antiguo sintético |
| Base 1.66.6 → 1.67 (migraciones) | Aplica migraciones; si una falla, se detiene sin avanzar `app_version` | Upgrade sintético en `verify:full`; nunca con bases reales |
| Copia de continuidad 1.66.x → 1.67 | Se acepta (versión menor o igual) | `compareVersions` en `lib/desktop-business-import.js` |
| «Pasar a VELO Cloud» Desktop 1.66.6 / candidata → Cloud refactor | Funciona: entrar, solicitar, aprobación y retiro desde el Center | Sandbox con contrato Desktop sobre `19492a6`. El contrato no sube un paquete real, así que el decoder de manifiesto con límites sigue cubierto solo por las pruebas de Vitest |
| Bridge 0.6.1 ↔ Desktop/Cloud | Sin cambios de protocolo | — |
| Soporte con contraseña universal | **Ya no funciona** | Informe 34/35 |
| macOS 12 | Configurado (`minimumSystemVersion`), no ejecutado | Solo macOS 15.7.5 x64 |
| Windows | **No ejecutado** con el refactor | Pendiente CI |
| Electron 43 | Fin de soporte tentativo 5 ene 2027 | Informe 49 |

Consecuencia operativa: `electron-updater` pregunta por equipo, así que un negocio con Servidor puede
quedar mezclado. Antes de publicar hace falta decidir cómo se coordina (por ejemplo, que el Servidor
se actualice primero y las terminales bloqueen la conexión con un aviso claro, o publicar Servidor y
Terminal con instrucciones). Es una decisión de Wilfer en C7.

## 7. Plan de reversión

| Momento | Reversa |
| --- | --- |
| Antes de publicar (hoy) | Nada que revertir en clientes. Las ramas `refactor/*` y los commits locales se descartan o se dejan; `main` y la producción no se tocaron. Respaldo completo: `~/.local/share/opencode/backups/pre-commit-20261127` (bundle + diff + tar, restauración verificada) |
| Desktop publicado y con fallo | No se puede "despublicar": publicar `1.67.1` con el arreglo, o `1.67.1` construido desde `v1.66.6` con número mayor (electron-updater no baja de versión). Las migraciones de 1.67 son las mismas de 1.66.6 (sin migraciones nuevas), así que una base actualizada sigue siendo legible por el código de 1.66.6 |
| Servidor/terminales mezclados | Instalar la misma versión en todos los equipos del negocio |
| Cloud desplegado y con fallo | Rollback de DigitalOcean al despliegue anterior, o `git revert` + Deploy. Sin migraciones Prisma que deshacer |
| Bridge | Mantener 0.6.1 publicado; 0.6.2 es independiente |

## 8. Compuertas antes de cualquier publicación (C7, no iniciada)

1. ~~Integrar los 8 commits de producción de Cloud y repetir `verify:full`~~ — hecho en `19492a6` (1027/1027).
2. Validación Windows de VELO Desktop en verde para el SHA candidato.
3. Sandbox VELO en verde **con** el contrato Desktop: hecho en local sobre `19492a6` (1.66.6 y candidata). Falta el Sandbox VELO de GitHub para el SHA que se despliegue.
4. Instaladores piloto probados: instalación limpia, actualización desde 1.66.6, Servidor + 2 terminales, impresión térmica/A4, escáner.
5. Decisión de Wilfer sobre la coordinación Servidor/Terminal y sobre el retiro de la contraseña universal de soporte.
6. Aprobación explícita del número y del tag (`docs/release-process.md`).
