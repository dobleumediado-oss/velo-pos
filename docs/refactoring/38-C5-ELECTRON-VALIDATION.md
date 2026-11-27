# C5 · DEP-01: Electron y validación local

25 noviembre 2026. Actualización autorizada **Desktop 41.7.1 → 42.11.16 exacta**. C5 continúa abierta; no C6/C7. Sin commits, merges, pushes, tags, firma, publicación ni despliegue. Electron del bridge Cloud permanece en 41.7.1.

## Arquitectura y alcance ejecutado
- `package.json`/`package-lock.json`: solo cambia la dependencia Electron y su árbol necesario. Se conservan better-sqlite312.11.1, electron-builder26.15.3 y electron-updater6.8.3. No se añade otro framework.
- `scripts/test-c5-runtime.cjs`: PDFs reales A4/58/80 mm, ancho físico con tolerancia inferior a1mm; raster del motor productivo en58/80mm a203/300DPI; renderer sin require y carga del updater. No imprime físicamente ni contacta feed.
- `scripts/test-c5-app-smoke.cjs`: copia positiva de fuente a temporal propio, perfil aislado y bloqueo de red; ejecuta main/preload/renderer reales,82migraciones sobre SQLite nuevo, login administrador/cajero, sesión confiable y suplantación denegada. Verifica marcador de finalización y código de salida. No usa datos/licencias de clientes ni emite facturas.
- `scripts/velo-runner.cjs` y test:tech-readiness incluyen ambas pruebas, conservando todas las anteriores.
- `prepare:electron` prepara explícitamente el binario. Los workflows refactor-profiles, windows-readiness y release lo ejecutan después de npm ci y antes de rebuild. Se conservan triggers, permisos y controles de publicación; no se ejecutó GitHub Actions.

## Línea base y continuidad
Antes del cambio se verificaron los hashes C5, estado Git y quick18/18; se respaldaron fuentes, manifiestos, lockfiles, Electron41 y SQLite en un temporal privado. Ese temporal y los primeros informes dejaron de estar disponibles al retomarse la sesión. **No se ofrecen como respaldo disponible ni evidencia durable.** Se conservaron los cambios de código y se repitieron los perfiles; los informes actuales están en `c5-dependency-results/`. La comparación histórica41/42 por software observó PDF con iguales dimensiones, raster con iguales anchos y diferencias de antialiasing/una fila; su informe original no está disponible. Las comprobaciones actuales de42 sí están conservadas.

## Compatibilidad comprobada y límites
Runtime observado42.11.16: Node24.19.0, Chromium148.0.7778.280, ABI146 (41 usaba ABI145). Host Node22.14.0 cumple el mínimo npm>=22.12.0; CI usa Node22/24. `rebuild` terminó correctamente y las suites SQLite se ejecutaron con Electron. El Info.plist del runtime declara macOS mínimo12.0: no equivale a haber probado cada versión de macOS. Solo se ejecutó macOS x64; Windows/ARM64/Linux no se validaron aquí.

Electron42 cambia el escalado offscreen y la preparación del binario; se reutilizaron los motores existentes y sus normalizaciones, sin alterar impresión productiva. Una repetición con GPU produjo `UnknownVizError`; se conservó como limitación y se estabilizó exclusivamente el test con software, como la suite PDF existente. No se cambió la configuración gráfica del producto. La impresión acelerada y el hardware físico requieren aceptación posterior.

El ZIP y DMG macOS x64 locales se generaron con `--publish never`, firma desactivada y sin credenciales. ZIP comprobado con testzip; DMG comprobado con hdiutil verify. El primer intento offline se detuvo al faltar un recurso público de electron-builder; se preparó el toolchain y se repitió. **No se instalaron ni distribuyeron los paquetes, no se verificó firma/notarización ni actualización real.** Los instaladores Windows y las cuatro ediciones requieren runners hospedados Windows y pruebas reales.

## QA ejecutada de nuevo y persistida
| Plataforma/perfil | Resultado | Tiempo sumado por el runner |
|---|---|---|
| Desktop quick |20/20 pasos PASS,0 fallos|28.649s|
| Desktop full |100/100 pasos PASS,0 fallos|249.573s|
| Cloud quick, Zod3 |659 PASS,161 omitidas deliberadamente; lint/typecheck PASS|149.541s|
| Cloud full, Zod3 |820/820 PASS,0 omitidas;16 pasos PASS, build/API/pg-stop|571.513s|

Son pasos del runner Desktop, no conteo de assertions. Cloudfull conserva las154pruebas PG/RLS anteriores y7negativas C5. PostgreSQL fue temporal, rol NOSUPERUSER/NOBYPASSRLS, migraciones únicamente en su cluster sintético y apagado confirmado. Suite de autorización Desktop mantiene45escenarios y459canales protegidos. No se intentaron cobros, correos externos ni emisión fiscal reales.

La instrumentación nativa V8 del runner es parcial: registra funciones observadas, excluye archivos no cargados y no ofrece porcentaje total de líneas/ramas. No se recalculó una cobertura global Vitest en esta unidad. El 54.73% de líneas / 94.01% de funciones / 78.35% de ramas pertenece a la ejecución histórica C5 del documento35, no a estos nuevos informes.

## Seguridad y revisión
`c5-dependency-results/preservation.json`:40archivos previos C5 Desktop y20Cloud conservan hash exacto. Además se actualizaron AI_HANDOFF/LESSONS como documentación; package.json y velo-runner cambiaron como estaba previsto; las protecciones main/RPC/tokens/permisos/migraciones no cambiaron. La revisión de los archivos propios y evidencia no detectó claves privadas ni tokens reales. No representa una auditoría total del producto.

La nueva auditoría npm arroja Desktop13avisos (6moderados,7altos) y Cloud27(17moderados,8altos,2críticos). No equivalen a13/27explotaciones confirmadas. Electron42.11.16 incluye el parche de certificados eMudhra; Electron ya no figura en los avisos Desktop de esta consulta. **La rama42 ya está fuera de soporte: este paso no cierra DEP-01.** Quedan avisos de updater/transitivas/herramientas; un aviso de filtración de credenciales por redirección exige condiciones específicas, y no se demostró aquí una filtración en el feed público actual. Las críticas Cloud de Vitest/tinypool corresponden a herramientas; no se demostró explotación de la API productiva. Zod y Electron41 del bridge permanecen pendientes. No se ejecutó audit fix ni se aceptaron recomendaciones de downgrade automático.

## Comandos reproducibles
Desde el worktree Desktop, entorno de desarrollo sin credenciales productivas:
```sh
npm ci
npm run prepare:electron
npm run rebuild
npm run verify:quick
npm run verify:full
```
La preparación del toolchain requiere red/cache; la operación POS y las pruebas aisladas conservan el modo offline. Para empaquetar: `electron-builder --mac dmg zip --x64 --publish never`, con CSC_IDENTITY_AUTO_DISCOVERY=false y salida temporal externa; usar el runtime local y npmRebuild=false únicamente tras rebuild correcto. Consultar `mac-package.json`/log para argumentos exactos. Nunca ejecutar ni publicar workflows de release por esta instrucción.

## Reversa y pendientes
No usar reset ni restaurar main/database/preload desde HEAD: perdería protecciones C5 y trabajo anterior. Para revertir únicamente Electron en una rama de trabajo, volver a41.7.1 y su manifiesto/lock revisados, reconstruir SQLite paraABI145 y repetir quick/full; no restaurar un binario SQLiteABI146 junto a Electron41. Esta reversa reabre el aviso TLS y requiere decisión consciente, no se ejecutó. No depende de los temporales antiguos perdidos. Los paquetes generados son desechables y no sustituyen respaldos de datos.

Pendientes: versión Electron con soporte vigente (nueva aprobación), Zod según39, bridge Cloud, avisos restantes, GPU/hardware, Windows, firma/notarización, update real, Actions remoto y E2E comercial completo. No se declara Velo completamente seguro/escalable ni C5 cerrada.

Fuentes: [cambios Electron42](https://www.electronjs.org/blog/electron-42-0), [fin de soporte42](https://www.electronjs.org/blog/electron-45-0), [parche eMudhra](https://github.com/advisories/GHSA-jr5w-w6x2-84p9).
