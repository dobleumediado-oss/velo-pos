# C6 — Cierre estructural prioritario: evidencia y límites

27 noviembre 2026. La clasificación C5 aprobada se conserva: **COMPLETADA LOCALMENTE — DEP-01 MITIGADO CON RIESGO RESIDUAL DOCUMENTADO.** Este informe sustituye los estados históricos de criterios21 solo donde aporta evidencia actual. No declara la aplicación lista para producción ni ejecuta C7.

## Alcance y roles

Arquitectura: plan51 conforme20/21; cinco unidades pequeñas: contexto/UoW, lector clientes/IPC, dueño documento, efectos modal, coordinación tickets Cloud. Desarrollo implementó sin nuevos paquetes ni reglas fiscales. QA caracterizó antes y probó después. Seguridad contrastó autoridad/C5 y aislamiento; DevOps ejecutó perfiles existentes sin publicación; Documentación registra resultados/reversa; Revisión contrastó diff contra respaldo sin commit, no contra HEAD. Roles secuenciales, sin agentes concurrentes. C5 se confirmó antes de comenzar: Desktopfull102PASS nuevo; Cloudfull978 vigente por hashes; véase50.

## Arquitectura y problemas P1 tratados

| Frontera | Antes | Después / contrato | Evidencia |
| --- | --- | --- | --- |
| ARC-01 conexión/negocio | repos lectores recuperaban `db` mutable; restauración detached manual | contexto capturado e inmutable por conexión/ruta, metadatos por WeakMap; fallo/reentrada restaura conexión y caché. UoW síncrona fija contexto, transacción y restauración `finally`; prohíbe cambiar negocio o usar callback async | test:c6-context: dos bases temporales, nested detached, fallo, cierre, rollback clientes+settings y SAVEPOINT anidado |
| ARC-01 consumidor real | SQL de clientes y tres handlers en fachadas | customer-read-repo ligado al contexto; contactos/sucursales/teléfonos en lote; adaptador IPC inyectado después del interceptor C5. Fachadas públicas conservadas | fixture anterior sin regenerar; tablas opcionales/null/orden; test:c6-ipc sesión, lectura, ID administrativo falso y expiración antes de tocar repo |
| ARC-02 Desktop documento | tres almacenes globales en data.js; totales del modal compartidos por runtime | dueño privado por workspace; documento actual/alta/cierre/reset/restore; totales por objeto en WeakMap. `invoices`, `activeInvoice`, `invCounter` siguen como aliases por compatibilidad | siete trazas previas, dos instancias, clientes/contactos/sucursales y tokens aislados; C3/C4 y firmas existentes |
| ARC-02 Desktop efectos | openCobroModal mezclaba vista, globals y peticiones tardías | controlador recibe puertos/configuración/etiquetas explícitos; vista C4 separada; generación+documento activo protegen respuestas de tasas/NCF/número e inicializadores | test:c6-modal, C4 positivo. No nuevas consultas de emisión ni cambios a finalizarVenta |
| ARC-02 Cloud | coordinación dispersa; setters asumidos al persistir, IDs de borrador/cierre ligados a closures/índices | workspace por montaje con puertos vivos y snapshot pendiente hasta render; transiciones explícitas, clave estable para respuestas remotas; lease síncrono impide cambiar identidad durante completar venta/checkout/cotización y se libera aun con fallo | nueve trazas C4 intactas,16 pruebas C6: setters diferidos, doble reanudación, límite20, fallos, tardíos, instancias, render inicial React real sin IO |

No se crean transacciones por repositorio ni se dividen ventas/caja/contabilidad. La UoW nueva es un contrato optativo main para coordinación futura; el piloto productivo es la lectura explícita, no una conversión general de todas las escrituras. Cloud conserva `withTenant`/Prisma, locks y autoridad API sin cambios. Los cuerpos de payload comercial no se reescriben. SQLite continúa offline; no acceso renderer a SQL.

## Tabla de transiciones Cloud

- Cambiar/agregar: capturar documento vivo, sustituir solo el activo, fijar siguiente snapshot antes de setters/aplicar formulario; máximo20.
- Cerrar: detectar contenido y confirmar como antes; eliminar por clave estable tras guardar/borrar remoto; cierre vacío inmediato. Cerrar otra pestaña conserva formulario actual.
- Restaurar/persistir: formatos1/2 y política de catálogo faltante iguales; snapshot pendiente impide que el efecto de persistencia borre una restauración antes del render. Errores de almacenamiento mantienen el catch previo.
- Guardar: API/payload previo; resultado tardío vincula heldId a la clave original si existe; nunca al formulario de otra pestaña. Borrado remoto limpia referencias actuales.
- Retomar: índice/límite/detección de borrador abierto proceden del dueño, incluso dos acciones antes del render; precios de catálogo y productos ausentes conservados.
- Vender/orden/cotización: API fiscal/comercial conserva autoridad y transacción. Lease local impide cambiar/cerrar/agregar/retomar/limpiar el documento mientras su operación actualiza el formulario; libera en `finally`, incluso validación temprana/error. No es un lock de servidor ni una prueba de capacidad.
- Limpiar: se conserva que clearDocument no reinicia explícitamente requestedByContactId/customerBranchId. No decidir otra regla comercial en C6. Prueba explícita conserva esa observación.

## Dependencias y responsabilidades restantes

Módulos nuevos de contexto/lector/adaptador no importan database.js/main.js para recuperar estado. Dueño y controlador Desktop no leen DB/CFG/user ni etiquetas fiscales globales; composición los entrega. Drafts consume el dueño directamente. Tres almacenes se encapsulan; tres nombres globales de compatibilidad **no se eliminan**. Fachadas legadas siguen siendo mutables por compatibilidad.

Mapa vigente complementa19/32:

| Legado / dueño | Responsabilidades que permanecen | Decisión |
| --- | --- | --- |
| database.js / Arquitectura de datos | bootstrap y repos de escritura; ventas, caja, NCF, crédito, stock, contabilidad, imports y auditoría | conservar atomicidad y suites; extracción total P2, solo con nueva necesidad caracterizada |
| main.js / Arquitectura Desktop | composición/arranque, identidad y transporte C5, handlers legados, dispositivos y ciclo app | nuevas unidades inyectadas; no reescribir masivamente handlers sensibles |
| pos.js / Desarrollo Desktop | composición, carrito, comandos comerciales/finalizarVenta, formularios y callbacks HTML compatibles, parte de impresión y autorizaciones UI | dueño y efectos separados en frontera prioritaria; aliases/callbacks legados explícitos, sin proclamar monolitos eliminados |
| data.js / Desarrollo Desktop | caché/carga, CFG/DB, persistencia/borradores y fachadas | almacenamiento de documentos privado; persistencia conserva claves/contratos |
| Cloud page / Desarrollo web | formulario React, render, captura/aplicación, payloads y efectos de catálogo/documentos | coordinación extraída, estados de campos React continúan; no migración a otro framework/store |
| Cloud API / Arquitectura/Security | servicios comerciales y withTenant conservan autoridad/UoW | no modificación en C6; full con PG/RLS verifica regresiones |

No exige más campañas por conteo de líneas. Pilotos explícitos y contratos permiten ampliar con módulos cohesionados; deuda P2 no autoriza descomposición indiscriminada.

## Verificaciones ejecutadas

- desktop `entry-full`: exit0, 102 pasos, 147.502s; PASS.
- desktop `u1-context-quick`: exit0, 23 pasos, 26.373s; PASS.
- desktop `u2-customer-quick`: exit0, 23 pasos, 26.165s; PASS.
- desktop `u3-document-quick`: exit0, 24 pasos, 26.636s; PASS.
- desktop `u4-modal-corrected-quick`: exit0, 25 pasos, 27.069s; PASS.
- desktop `final-quick`: exit0, 26 pasos, 50.23s; PASS.
- desktop `final-accepted-full`: exit0, 106 pasos, 245.638s; PASS.
- cloud `final-quick`: exit0, 5 pasos, 157.823s; PASS.
  Vitest: 822 aprobadas / 0 fallidas / 172 omitidas de 994.
- cloud `verified-full`: exit0, 16 pasos, 606.27s; PASS.
  Vitest: 994 aprobadas / 0 fallidas / 0 omitidas de 994.

Caracterización previa Desktop clientes/rollback/detached y siete trazas documento; Cloud nueve trazas C4 antes del traslado. Fixtures históricos C3/C4 y C6 iniciales conservados; nunca regenerados para ocultar diferencias. Pruebas focalizadas finales Cloud25PASS (9C4+16C6). Cada perfil conserva comando, pasos, segundos, códigos y cobertura en `c6-results/`. `review.json` contiene fuentes/ramas/hashes y comprobación de reversa.

Ejecuciones no aprobadas conservadas: Desktop u4-modal-quick falló por aserción de ubicación del código; final-full falló por dependencia del nuevo dueño omitida en arnés; corrected-full por import path olvidado en ese ajuste. Ambas suites aisladas se corrigieron con el dueño real y pasaron. Cloud u5-workspace-quick falló lint por wrapper sin consumo; u5-corrected-quick typecheck por hasTicketContent omitido. El primer full Cloud se interrumpió deliberadamente tras revisión de reanudación; pg-stopPASS, no se cuenta como aprobado. El nuevo test render tuvo un doble svgHtml con forma incorrecta, corregido al contrato {__html}; no cambió producción por ese fallo. Hubo una invocación de script npm inexistente, corregida usando test:payment-ui/directo (18PASS). No regresiones funcionales conocidas pendientes de esas unidades.

## Cobertura y límites de evidencia

- desktop: V8 nativo 83 archivos cargados, 2095/2387 funciones observadas ejecutadas. Excluye scripts no cargados y VM sin URL de archivo; no cobertura total/branches.
- cloud: V8 nativo 10 archivos cargados, 39/66 funciones observadas ejecutadas. Excluye scripts no cargados y VM sin URL de archivo; no cobertura total/branches.
- Cloud Vitest/V8 instrumentado total: lines 55.07%, statements 55.07%, functions 93.99%, branches 78.61%. Incluye mocks/unidades; no certifica cobertura operacional de todos los flujos.

Setters diferidos y render inicial React no equivalen a interacción completa en navegador. No se ejecutaron Windows real, macOS12 real, CI remoto, instaladores/upgrade instalados, hardware térmico/A4/escáner, carga/SLO o E2E comercial completo. El contrato opcional Desktop contra sandbox Cloud sigue omitido si DESKTOP_DIR no está configurado; no confundir con skips de Vitest. Packaging local/verificaciones ASAR no prueban instaladores Windows. Fallos de UI ajenos a ticket (por ejemplo peticiones de crédito/impresión internas) no reciben una promesa general de cancelación por esta unidad.

## Preservación de C5 y riesgos residuales

Locks y versiones intactos: Electron43.8.13, Zod3.25.76. Hashes protegidos de identidad, RPC, sesiones, permisos, migraciones, BigInt y límites se contrastaron con C5. Interceptor/autoridad de main conservados; los únicos cambios de main son composición y tres handlers de lectura. Tests negativos C5 permanecen en perfiles. No datos productivos, secretos, emisión fiscal, instalaciones o publicación.

DEP-01 permanece **mitigado**, no corregido upstream. Responsable de seguimiento: Wilfer Castillo, con revisión técnica Seguridad/DevOps. Revisión herramientas3diciembre2026; Zod/UUID/Electron/capacidad10diciembre2026. Electron43 tiene EOL tentativo documentado5enero2027: confirmar calendario oficial y decidir compatibilidad OS/runtime antes. Reabrir ante nuevo consumidor/refinamiento/unión masiva, cambio de errorMap/contexto, aumento de límites, exposición alcanzable nueva, fallo de contratos/seguridad o vencimiento sin alternativa soportada. Avisos moderados y toolchain siguen49/50; no se aceptan automáticamente avisos altos alcanzables nuevos. No se exige Zod4 para cerrar C5 mitigada.

Límites restantes: UoW solo síncrona/trusted main; no programar tareas async desde su callback ni guardar fachada para usarla luego. Estado legado mutable y firmas globales permanecen deliberadamente. Escalabilidad operacional y seguridad de todo el sistema no certificadas por tests.

## Revisión, reversa y criterio de cierre

Revisión de diff propio frente a respaldo pre-C6; hashes C5/locks/golden y canal único/orden scripts verificados. Parches Desktop/Cloud de reversa pasaron `git apply --reverse --check`; **no aplicados**. Backup durable `/Users/mac/.local/share/opencode/backups/c6-20261127-5o5f2siz`, manifest de fuentes recibidas, snapshot C6, c6-review.json y parches; no restaurar HEAD ni todo el árbol. Reversa solo tras detener app/tests y comprobar ausencia de trabajo posterior, retirar/restaurar archivos de esa unidad por hash; ningún esquema de BD nuevo que revertir. Documentos históricos/DeepSeek conservados.

ARC-01/ARC-02 del plan acotado20/21/51 satisfechos localmente por pilotos y pruebas anteriores. C6 recomendada como COMPLETADA LOCALMENTE en este alcance estructural prioritario; no equivale a eliminar todos los monolitos. Recomendar C7 como campaña de aceptación operacional pendiente de aprobación de Wilfer, sin iniciarla. No P0/P1 nuevos conocidos sin mitigación en el alcance revisado.


## Métricas físicas frente a entrada C6

| Archivo | Antes | Ahora | Delta |
| --- | ---: | ---: | ---: |
| desktop database.js | 13451 | 13406 | -45 |
| desktop main.js | 10374 | 10369 | -5 |
| desktop src/js/pos.js | 3510 | 3437 | -73 |
| desktop src/js/data.js | 1150 | 1091 | -59 |
| cloud apps/web/src/app/(platform)/pos/page.tsx | 1194 | 1195 | +1 |

Los cuatro archivos Desktop de esta tabla disminuyen182 líneas netas; la página Cloud conserva su tamaño. En fuentes productivas Desktop se retiraron268 líneas y se añadieron421 (neto+153,331 en nuevos módulos); Cloud retiró50/añadió155 (neto+105,104 en módulo nuevo). Son líneas físicas, incluidas composición/guardas/comentarios, no ahorro total.207 líneas Desktop y10 Cloud coinciden literalmente tras normalizar espacios entre retiradas/añadidas: indicio de traslado, no prueba de equivalencia ni conteo de lógica eliminada. Cero funciones comerciales se declaran eliminadas por redundancia; no hubo duplicación demostrada que justificara borrarlas. Simplificación: fachadas delegadas, relaciones de cliente en un lector, transiciones y propietario únicos, guards explícitos. No usar estos números para prometer reducción global del sistema.


## Inventario de archivos de la unidad

| Archivo | Cambio y motivo |
| --- | --- |
| desktop `database.js` | Componer contexto/UoW y delegar lectura de clientes sin extraer escrituras. |
| desktop `main.js` | Inyectar tres canales de lectura de clientes después de la autoridad C5. |
| desktop `package.json` | Registrar cuatro suites C6 y mantenerlas en tech-readiness; dependencias intactas. |
| desktop `src/js/pos.js` | Componer puertos explícitos del dueño/controlador; conservar fachada openCobroModal. |
| desktop `src/js/data.js` | Delegar almacenamiento/documentos al dueño privado, conservar aliases y recuperación. |
| desktop `src/js/pos/runtime.js` | Componer controlador y usar totales asociados al documento. |
| desktop `src/index.html` | Cargar dueño antes de data y controlador antes de runtime/pos. |
| desktop `scripts/test-c4-pos.js` | Arnés aislado carga el dueño real/orden de scripts; comprobaciones siguen al módulo sin cambiar golden. |
| desktop `scripts/test-pos-interactions.js` | Arnés aislado carga el dueño real/orden de scripts; comprobaciones siguen al módulo sin cambiar golden. |
| desktop `scripts/test-input-normalization.js` | Arnés aislado carga el dueño real/orden de scripts; comprobaciones siguen al módulo sin cambiar golden. |
| desktop `scripts/test-payment-ui-resilience.js` | Arnés aislado carga el dueño real/orden de scripts; comprobaciones siguen al módulo sin cambiar golden. |
| desktop `scripts/test-c2-presentation.js` | Arnés aislado carga el dueño real/orden de scripts; comprobaciones siguen al módulo sin cambiar golden. |
| desktop `scripts/test-pos-modules.js` | Arnés aislado carga el dueño real/orden de scripts; comprobaciones siguen al módulo sin cambiar golden. |
| desktop `scripts/test-data-loader-resilience.js` | Arnés aislado carga el dueño real/orden de scripts; comprobaciones siguen al módulo sin cambiar golden. |
| desktop `scripts/test-global-search.js` | Arnés aislado carga el dueño real/orden de scripts; comprobaciones siguen al módulo sin cambiar golden. |
| desktop `scripts/test-c3-pos.js` | Arnés aislado carga el dueño real/orden de scripts; comprobaciones siguen al módulo sin cambiar golden. |
| desktop `scripts/velo-runner.cjs` | Agregar suites C6 al perfil rápido existente. |
| desktop `src/main/database-context.js` | Capturar/restaurar conexión y coordinar UoW síncrona/guard de cambio. |
| desktop `src/main/repos/customer-read-repo.js` | Lectura por contexto y relaciones en lote, sin import inverso de fachada. |
| desktop `src/main/ipc/handlers/customer-read.js` | Adaptador de lectura con IPC/repositorio inyectados. |
| desktop `src/js/pos/document-state.js` | Propiedad de workspace, ciclo documento y totales WeakMap por instancia. |
| desktop `src/js/pos/payment-modal-controller.js` | Efectos por puertos y generaciones; rechazar respuestas de modal anterior. |
| desktop `scripts/test-c6-context.js` | Caracterización previa/fixtures y aislamiento, reentrada, rollback, SAVEPOINT y conexión cerrada. |
| desktop `scripts/test-c6-pos.js` | Siete trazas de contrato y aislamiento de dos dueños/documentos. |
| desktop `scripts/test-c6-modal.js` | Casos positivos/tardíos y guardas de dependencia de módulos nuevos. |
| desktop `scripts/test-c6-ipc.cjs` | Tres canales reales bajo autoridad C5; sesión, suplantación, expiración y cero consultas rechazadas. |
| desktop `scripts/fixtures/c6-customer-read.json` | Referencia sintética congelada antes de extracción; no regenerar con fuente extraída. |
| desktop `scripts/fixtures/c6-document-state.json` | Referencia sintética congelada antes de extracción; no regenerar con fuente extraída. |
| cloud `apps/web/src/app/(platform)/pos/page.tsx` | Delegar coordinación/persistencia pendiente y usar claves; leases de operación sin cambiar payloads. |
| cloud `tests/c4-pos-tickets.test.ts` | Cargar el coordinador real en arnés existente; nueve hashes históricos intactos. |
| cloud `apps/web/src/lib/pos-ticket-workspace.ts` | Propietario de transiciones pendientes, lectura viva y respuestas por identidad. |
| cloud `tests/c6-pos-workspace.test.ts` | 16 pruebas de render inicial real, setters diferidos, tardíos, límites y fallo comercial. |

Documentación por plataforma:50 formaliza C5/responsable y corrige ruta de evidencia;51 delimita plan aprobado;52 contiene cierre/arquitectura/pruebas/este inventario;21 agrega actualización sin reescribir evaluación histórica;AI_HANDOFF antepone relevo;LESSONS agrega lección de arneses y estado diferido; c6-results conserva informes, cobertura, hashes y fallos corregidos. No cambios de AGENTS/CLAUDE ni documentación DeepSeek histórica.
