# C5 · DEP-01: ejecución autorizada (2026-11-25)

## Alcance y responsables
Arquitectura/Seguridad: comparar APIs y dependencias antes del cambio; Desarrollo: fijar Electron Desktop 42.11.16 y adaptar únicamente incompatibilidades demostradas; QA: quick por unidad, full final y casos negativos C5; DevOps: paquete local sin publicar; Revisión: diff y hashes de protecciones; Documentación: resultados reales y relevo.

No se actualiza Electron del bridge Cloud. Zod permanece en 3.25.76: 4.6.7 se usa exclusivamente en un laboratorio temporal, sin migración definitiva. No C6/C7, commits, tags, publicación ni producción.

## Línea base protegida
Desktop: rama refactor/arquitectura-1.66.6, HEAD a2e7e61babb4ec47922766cae2198c371ac6194d. Cloud: refactor/arquitectura-cloud, HEAD ec1ae9d42f340ecf6d1740c2682ac04520e34d06. Se preservaron modificaciones pendientes y se contrastaron los hashes del cierre anterior C5. Respaldo privado: /private/tmp/velo-c5-dep-2q6jh9aw (fuentes, manifiestos, lockfiles, estado Git y paquetes Electron 41.7.1 / better-sqlite3 12.11.1 para reversa). No contiene bases de clientes.

Desktop quick previo: 18/18 pasos PASS, informe temporal velo-runner-AFiVQM. Node anfitrión 22.14.0, macOS x64. Metadata npm confirma target y requiere Node >=22.12.0. electron-builder 26.15.3 y electron-updater 6.8.3 existentes se conservan.

## Riesgos y pruebas
Electron 42 conserva require('electron') como ruta y dist local, pero descarga el binario al primer uso; prepararlo explícitamente antes de pruebas offline. Reconstruir y comprobar ABI SQLite. Caracterizar impresión offscreen (nuevo scaleFactor 1), PDF y preload con Electron real y datos sintéticos. No enviar trabajos a impresoras ni buscar actualizaciones reales.

La rama 42 ya está fuera de soporte según https://www.electronjs.org/blog/electron-45-0 . Esta actualización exacta autorizada no demuestra cierre integral de DEP-01. Windows, instaladores ejecutados, hardware de impresión, actualización real y CI remoto permanecen pendientes hasta pruebas reales.

Zod: inventario de consumidores, compilación comparada, casos válidos/inválidos/límites, errores públicos y defaults. Los fallos del laboratorio v4 se registran sin modificar reglas comerciales. No afirmar caracterización completa si quedan esquemas o flujos sin ejecutar.

## Reversa
Conservar cambios C1-C5; restaurar únicamente manifiesto/lock Desktop desde el respaldo previo a DEP-01 y reinstalar reproduciblemente, o restaurar los paquetes nativos respaldados para recuperación local. No git reset. El laboratorio Zod es descartable y no modifica dependencias Cloud.


## Continuidad y evidencia durable
El respaldo temporal inicial dejó de estar disponible al retomar la sesión. No usar su ruta como respaldo vigente. Los perfiles se repitieron y sus informes quedaron en c5-dependency-results; resultados y reversa sin depender del temporal en38, caracterización sin migración en39.
