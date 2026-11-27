# C4 — validación, revisión y límites

Informe de cierre verificado el 25 noviembre 2026. Wilfer aprobó C3 y autorizó C4. Se ejecutó primero el plan arquitectónico30, con revisión del mapa28 y código actual, y después cuatro unidades de bajo riesgo. Sin commits, merges, pushes, tags ni despliegues. DeepSeek/C1/C2/C3 y runners preservados. No se certifica seguridad integral ni escalabilidad por pasar pruebas.

## Equipos y archivos

Arquitectura definió fronteras y criterios; QA caracterizó antes de modificar; Desarrollo aplicó unidades; Seguridad comprobó datos/estado/colaboradores; DevOps ejecutó perfiles hospedables localmente; Documentación registró métricas/mapa/relevo; Revisión contrastó diff, contratos y reversa.

| Archivo | Cambio propio C4 |
| --- | --- |
| src/js/pos/customer-selection.js | Selección, consultas y presentación de clientes por pantalla, con colaboradores explícitos y dos limpiezas consolidadas. |
| src/js/pos/payment-modal-view.js | Constructor HTML sin DB/CFG/user/DOM/IO implícitos; datos y helpers proyectados. |
| src/js/pos/runtime.js | Propietario de búsqueda/totales de vista y composición de controladores. |
| src/js/pos.js | Fachadas compatibles, composición única y modelo del modal; cálculos, autorización y finalizarVenta intactos. |
| src/js/pos/catalog-view.js | Lee búsqueda y catálogo desde runtime. |
| src/index.html | Tres módulos C4 cargados antes de la entrada; runtime después de sus factories. |
| scripts/test-c4-pos.js | 24 escenarios originales más aislamiento de módulos/runtime y ausencia de mutación de vista. |
| scripts/fixtures/c4-pos-trace-hashes.json | Hashes permanentes de HTML/estado/callbacks originales; no depende de /tmp para validar. |
| scripts/test-c2-presentation.js / test-c3-pos.js | Adaptar únicamente setter/getter del estado de búsqueda; conservar assertions y golden C3. |
| package.json / scripts/velo-runner.cjs | Registrar test:c4-pos en test/readiness y quick, sin borrar suites. |
| scripts/test-runner-package.cjs | Exigir los tres nuevos módulos en ASAR. |
| Cloud apps/web/src/lib/pos-tickets.ts | Tipos, clave compatible, fábrica y helpers de contenido/captura/reconstrucción. |
| Cloud apps/web/src/app/(platform)/pos/page.tsx | Componer helpers; mantener hooks, efectos, API, setters y reglas existentes. |
| Cloud tests/c4-pos-tickets.test.ts | Ejecutar funciones/efectos reales extraídos del consumidor con setters de render simulados y storage sintético. |
| Cloud tests/fixtures/c4-ticket-trace-hashes.json | Nueve trazas del ciclo original, capturadas antes de cambiar la página. |
| docs/refactoring/30–33 y c4-results | Plan previo, métricas, mapa, resultados y parche exclusivo. |
| AI_HANDOFF.md / LESSONS.md | Estado actual y lecciones, conservando el historial anterior. |

No dependencia nueva; Cloud package/lock y configuración productiva intactos. Ningún cambio de C4 en database.js, main.js, data.js, versioning.js, preload.js, API/Prisma o contratos fiscales. Se comprobaron hashes respecto al estado recibido.

## Verificaciones reales

| Perfil/unidad | Componentes | Suma de tiempos | Temporal |
| --- | --- | --- | --- |
| U1-clientes-quick | 15/15 PASS | 10.118 s | `e03Yj4` |
| U2-modal-quick | 15/15 PASS | 8.917 s | `zAOITL` |
| U3-estado-quick | 15/15 PASS | 9.533 s | `NNB8CW` |
| desktop-quick-final | 15/15 PASS | 13.497 s | `vu4MiP` |
| cloud-quick | 5/5 PASS | 130.003 s | `mAciiI` |
| desktop-full | 95/95 PASS | 207.342 s | `ajBo8z` |
| cloud-full | 16/16 PASS | 586.349 s | `OfYWjH` |

Desktop: **95/95** componentes full; **15/15** quick tras unidades relevantes. Incluye contratos IPC/dinámicos, SQLite, transacciones, permisos, facturación sintética, impresión, Electron, upgrade y ASAR nativo macOS sin firma/publicación. No son 95 casos Vitest ni cuatro instaladores Windows. Los perfiles de cada worktree se ejecutaron secuencialmente; plataformas independientes pudieron coincidir.

Cloud: quick **659 PASS + 154 omitidas deliberadamente**; full **813/813 PASS, 0 fallidas, 0 omitidas** (804 anteriores + 9 nuevas). PostgreSQL16 temporal propio, rol no superuser/sin bypass, Unicode, migraciones, lint, typecheck, build y sandbox HTTP **6/6 PASS**. Postmaster.pid ausente tras pg-stop PASS. Se conserva la ejecución de las 154 PostgreSQL/RLS. Contrato cruzado Desktop opcional del sandbox sigue omitido para independencia.

Antes de extraer: Desktop24 escenarios del código original y Cloud9 del ciclo original aprobados. Después: mismos hashes, sin regenerarlos para acomodar extracciones. Se comprueban queries/representantes/sucursal, diferencias de precio preventa/POS/cobro, locks, HTML modal, callbacks, factory/runtime aislados. Cloud cubre captura, referencias, producto ausente, precio manual/0 fallback, limpieza de autorización, cambio/alta/límite20/cierre de pestañas, restauración v1/v2/corrupción, catálogo incompleto y persistencia/vaciado. Simula semántica de render/setters: **no equivale a ejecutar React concurrente ni un navegador comercial completo**.

Los tiempos suman pasos y dependen del host; no son benchmark. C4 reduce llamadas repetidas, pero no midió mejora de latencia ni capacidad.

## Fallos y correcciones, sin ocultarlos

- Fixture Desktop original: faltó svg y después esperaba recalcular precio en preventa (118 observado frente a100 esperado). Se completó el colaborador y se conservó la diferencia original, antes de modificar producción.
- Regresión propia U1: el reemplazo AST confundió el identificador DOM document con la propiedad contact.document, generando contact?.getDocument(). La caracterización se detuvo; se restauró la propiedad. Mismas24 trazas y todos los perfiles posteriores PASS. No se continuó con otra extracción mientras persistía.
- Fixture Cloud original: setters inmediatos mutaban activeTicket dentro del handler y producían un cierre incorrecto. Se modelaron valores del render y actualización al terminar la llamada; las nueve trazas se capturaron solo después de corregirlo, antes de modularizar. No se alteró el producto para aprobar el fixture.
- Ejecutores temporales: colisión de const module en CJS, reasignación de const edits y un SyntaxError de medición (else0). Fallaron antes de escribir cambios productivos de esa fase; se corrigieron y repitieron. No se contaron como validaciones aprobadas.

Sin regresiones conocidas pendientes dentro del alcance probado. Se preservan diferencias comerciales que no son equivalentes; no se unifica guardado de borrador remoto ni redondeo de descuento por semejanza de código.

## Revisión y cobertura

Se revisaron diffs propios, referencias dinámicas, orden de carga, namespace y fachadas: **124 nombres/aridades originales**. CalcTotals, finalizarVenta, autorización de precio/límite, confirmación con recuperación y selección fiscal conservan texto de función. El chequeo AST de módulos C4 no encuentra lecturas de DB/CFG/user/document/invoices/activeInvoice implícitas (excluye propiedades y literales HTML). El callback document de HTML permanece como contrato del navegador.

Cloud cobertura final configurada API/web/paquetes: líneas **54.73%**, funciones **94.01%**, ramas **78.34%**. Desktop V8 sigue parcial y no mide automáticamente todo el renderer en VM. No imponer umbrales ni presentar porcentajes como cobertura integral. Los resúmenes por archivo y resultados de pasos se conservan; logs, bases, env y estado crudo quedan solo en temporales privados.

El código anterior fuera del alcance se contrasta con baseline.json. git diff --check y comprobación inversa de c4-own.patch pasan; no se aplicó reversa. Whitespace preexistente fuera de hunks se conserva. Los ajustes de arnés C2/C3 no cambian sus resultados ni sus hashes de escenarios.

## Seguridad, límites y reversa

Datos sintéticos, entorno filtrado, guardas de red, perfiles Electron propios y PG desechable; sin bases/credenciales productivas, secuencias reales ni emisiones fiscales. Sin cambios de reglas de autorización/negocio. Los avisos de dependencias documentados en25 siguen pendientes. También autorización integral, carga/concurrencia/volumen/latencia/memoria, recuperación operativa, E2E comerciales, hardware, Actions remoto y cuatro instaladores Windows. Ninguno se declara completado por estas pruebas.

Reversa exclusiva C4: c4-results/c4-own.patch, verificar git apply --reverse --check antes de aplicar y contrastar trabajo posterior. Excluye su propio archivo. Respaldos /private/tmp/velo-c4; nunca reset/restore global. Las evidencias temporales pueden expirar; fixtures, resúmenes y documentos quedan en el worktree. C4 cierra su alcance, no la descomposición completa. Siguiente trabajo condicionado a criterios/familias de31, no al número de campaña.
