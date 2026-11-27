# C5 · Runtime soportado y validación de continuidad

Estado de entrega:26 noviembre2026. Trabajo realizado exclusivamente en `refactor/arquitectura-1.66.6` y `refactor/arquitectura-cloud`, conservando sus HEAD y cambios anteriores. No commits, merges, push, tags, publicación, producción ni C6/C7.

## Decisión de versión y soporte
Wilfer autorizó evaluar45.5.0; es estable oficial. El análisis previo encontró que desde44se elimina macOS12. Al consultarlo, Wilfer indicó **mantener macOS12 y evaluar43** y autorizó incluir el bridge Cloud. Por ello45no se instaló ni se forzó: ambos worktrees quedan en **Electron43.8.13 exacto**. Es una rama soportada al revisar; su fin de soporte oficial es tentativamente5enero2027. No es una solución perpetua: decidir un camino de macOS antes de esa fecha.

El binario43declara macOSmínimo12.0. Pruebas ejecutadas en macOS15.7.5/x64: esto **no acredita ejecutar la app en macOS12** ni en Windows. Electron45podría ser opción cuando se apruebe elevar el mínimo; no lo recomendar como compatible con12.

Runtime observado: Node24.22.3, Chromium150.0.7871.250, ABI148, Undici7.30.2. Node anfitrión22.14.0 satisface npm>=22.12.0. better-sqlite3 sigue12.11.1, reconstruido paraABI148; builder26.15.3 y updater6.8.3 se conservan. Desktoplock solo cambia versión Electron; Cloudlock cambia Electron y su árbol de descarga/extracción necesario. No se actualizaron Zod, API/web ni todas las dependencias.

## Arquitectura, Seguridad y Desarrollo
Se revisaron cambios42→43→44→45: mínimo de OS, shims/globals de preload sandbox, EventEmitter nativo, atribución de frames/permisos, subframes, ASAR/descriptores y APIs de captura. El preload propio requiere solo electron; no usa los shims retirados. No se aplicaron cambios de45que no corresponden a43. Se conservaron los módulos nativos y se comprobaron sus suites, sin reescribir migraciones ni reglas fiscales.

`preservation.json` contrasta hashes con el respaldo de esta unidad: main/preload/database/versioning, autoridad IPC/RPC, políticas, transporte, soporte, contratos/API fiscal/parties y main/preload/motores/updater bridge **intactos**. Las nuevas adaptaciones Zod viven exclusivamente en laboratorios temporales.

Cambios propios:
- Desktop package/lock: Electron43.8.13; nuevo `test:c5-supported-runtime` dentro de quick/full/readiness. Preload productivo con sandbox y50IPC concurrentes; updater real con feed local, versión sin actualización/disponible y dos consultas concurrentes coalescidas, sin descargar ni instalar. La compuerta de exit codes inyecta una falla en el nuevo test y exige salida no-cero.
- Cloud bridge package/rootlock: Electron43.8.13. `verify:bridge` ejecuta main/preload/UI reales con perfil sintético, sin credenciales/emparejamiento, puerto local comprobado, red externa bloqueada y50IPC concurrentes. Prueba PDF A4/58/80 y raster de58/80mm a203/300DPI, sin trabajos físicos.
- `verify:bridge-package` comprueba ASAR y ausencia de .env, config operativa o cola.job. Job Windows hospedado preparado en el workflow refactor, solo full manual; permisos contents:read. No se lanzó Actions ni runner autohospedado.
- Pruebas Cloud:26casos de contratos (incluidas las23observaciones) y4de impacto BigInt. Las4últimas caracterizan un defecto todavía existente, no acreditan su corrección.

## QA realmente ejecutada
| Plataforma/perfil | Resultado | Tiempo del runner |
|---|---|---|
| Desktop baseline42quick |20/20PASS|27.540s|
| Desktop43unidad Electron quick |20/20PASS|28.981s|
| Desktop43quick con nueva prueba |21/21PASS|34.085s|
| Desktop43full |101/101PASS|205.355s|
| Cloudquick |685PASS,165omitidas deliberadamente (PG)|148.635s|
| Cloudfull |850/850PASS,0omitidas,16pasos|561.683s|

Cloudfull conserva154PG/RLS previas+7negativasC5 y ahora4de impactoBigInt; lint/typecheck/build y sandbox API6/6PASS, PostgreSQL propio apagado. Desktop incluye45escenarios de autoridad,459canales protegidos,5de migración/arranque y suites de sesiones/terminales/RPC. Concurrencia cubierta por IPC, coalescencia del updater y carreras heartbeat/logout de las suites; no se hizo prueba de carga multi-sucursal.

No fallos pendientes de las suites de producto ejecutadas. Fallos del laboratorio Zod son resultados de incompatibilidad, no PASS. Fallos iniciales de harness se corrigieron: ventana de soporte para evitar salida del default-app antes del updater; selector bridge actualizado al actual pairForm (el smoke histórico usaba pairing). No se modificó UI para adaptar el test. Advertencias macOS task_policy_set no invalidaron las aserciones; no son prueba de Windows.

Cobertura: V8 nativa parcial, únicamente funciones cargadas/instrumentadas. No porcentaje global nuevo ni certificación de flujos no probados. Impresión física, DPAPI Windows, instaladores Windows ejecutados, updater real firmado, macOS12real, GPU física, E2E comercial completo, carga y CI remoto permanecen pendientes.

## Build y empaquetado
Desktop: --mac dmg zip --x64 --publish never, runtime local43y reconstrucción nativa previa. DMG yZIP generados sin firma, verificados con hdiutil/testzip; hashes y tamaños en mac-package.json. Tiempo de construcción48.242s. No instalados ni publicados.

Bridge: paquete unpacked macOSx64PASS yASAR verificado. No se construyó ni ejecutó NSIS/Windows desde esta Mac. No presentar ese paquete macOS como un instalador Windows validado.

Los feeds/canales/productName/appId/rutas de datos existentes no cambiaron. El protocolo seguro RPC requiere actualizar de forma coordinada cliente/servidor; un servidor antiguo sin token seguirá siendo rechazado. No volver a confiar en requestUserId para permitir una actualización escalonada. Planificar ensayo aislado y corte/reversa coherentes del par antes de cualquier publicación autorizada.

## Línea base recuperable y reversa
Respaldo **duradero**, fuera de los repositorios: `/Users/mac/.local/share/opencode/backups/c5-supported-20261125-k8tcpp4m`. Contiene fuentes/manifiestos/lock previos y Electron42+SQLite Desktop, Electron41bridge; sin .env, datos ni claves de clientes. ManifestSHA256 y rollback-probe.json:715archivos de runtimes/nativo verificados, par42/SQLiteABI146 ejecutado con lectura/escritura sintéticaPASS. No depende de antiguos /tmp perdidos.

Reversa de esta unidad: restaurar solo versiones/manifiestos/lock de dependencia revisados y sus paquetes desde ese respaldo, mantener los nuevos tests si siguen compatibles, recuperar Desktop42con SQLiteABI146 como par, reinstalar el árbol de acuerdo con su lock en un entorno sin secretos si se necesita reconstruir el toolchain y repetir quick/full. Bridge retorna a41.7.1solo si se decide revertir; reabriría avisos/fin de soporte. Nunca restaurar todo el árbol ni HEAD: se perderían avances y protecciones C5. No se ejecutó reversión del worktree porque43pasó.

## Recomendación de cierre
**DEP-01 NO puede cerrarse todavía.** Se resolvió la versión fuera de soporte del bridge/Desktop preservando el mínimo macOS12, con límite temporal explícito. Permanecen Zod3vulnerable y decisiones42, avisos runtime43, el falloBigInt y aceptación operativa pendiente. No iniciar C6/C7 automáticamente.

Fuentes oficiales: [45.5.0](https://releases.electronjs.org/release/v45.5.0), [versiones estables](https://releases.electronjs.org/), [soporte y EOL](https://releases.electronjs.org/schedule), [breaking changes](https://www.electronjs.org/docs/latest/breaking-changes/). El resto de este informe describe observaciones del código y pruebas propias.
