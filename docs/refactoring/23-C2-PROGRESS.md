# 23 — Cierre verificado C2, 24 noviembre 2026

**C2 completada; refactorización integral pendiente.** Desktop refactor/arquitectura-1.66.6, base a2e7e61, sin commits nuevos. Plan 21 y métricas 22. Se conservan C1, estabilización y cambios de DeepSeek. No se modificó el checkout principal ni Cloud en C2.

## Unidades, equipos y compatibilidad
| Unidad | Responsable | Resultado |
|---|---|---|
| Lectores de catálogo | Arquitectura/Desarrollo/QA | Cuatro métodos extraídos; nombres y orden público originales, conexión vigente; SQLite antes/después PASS |
| Lecturas IPC | Desarrollo/Seguridad/QA | Ocho callbacks; arrays directos, errores y campos legacy unit/product conservados; comparación antes/después PASS |
| Grilla POS | Desarrollo/QA | Tres funciones, mismo filtro, stock, precio y lotes de 60; HTML y scroll antes/después PASS |
| Etiquetas y pestañas | Desarrollo/QA | Cuatro funciones; diccionario compartido y conversión repetida simplificados; HTML, títulos y selección PASS |
| Vista de carrito | Desarrollo/QA | renderCart separado, recorrido inverso sin map/reverse; montos, estado e índices antes/después PASS |
| Registro y revisión | QA/DevOps/Documentación/Revisión | Tres suites incorporadas en ambas cadenas principales; revisión de bloques, contratos, empaquetado y batería PASS |

Cambios por archivo: database.js conserva fachada y compone product-catalog-read-repo; main.js compone catalog-read; pos.js conserva coordinación y lógica comercial; index.html carga las tres vistas antes de pos.js. Los cinco módulos nuevos contienen las responsabilidades anteriores. test-c2-catalog.js y test-c2-presentation.js caracterizan ejecución real con SQLite/DOM sintéticos. test-imei-consistency.js y test-sale-offers.js usan el lector POS según index.html. package.json registra tres suites; LESSONS documenta los incidentes del fixture. Documentos 19/20 enlazan al corte actual sin reemplazar resultados de C1; AI_HANDOFF conserva el historial.

## Caracterización previa y por unidad
Se ejecutaron los lectores originales antes de extraer, se guardaron resultados y se compararon con las nuevas ubicaciones. IPC se comparó ejecutando los ocho callbacks originales capturados, no suponiendo equivalencia por nombre. POS se cargó en el orden real de index.html y comparó HTML, títulos, estado y totales.

Comandos: `node scripts/run-electron-node.js scripts/test-c2-catalog.js catalog`, el mismo con `ipc`, y `node scripts/test-c2-presentation.js`. VELO_C2_BASELINE identifica el JSON de comparación; VELO_C2_RECORD=1 captura el anterior; VELO_C2_IPC_ORIGINAL identifica los callbacks anteriores solo al capturar IPC. Sin estas variables, las tres suites registradas ejecutan las assertions persistentes sobre datos sintéticos. Snapshots antes/después y eventos de cada ejecución en /private/tmp/velo-c2; los temporales pueden desaparecer.

Tras cada unidad se corrieron las suites relacionadas: financial/product-units/inventory-count/checkout/imei-consistency para lectores; IPC/empaquetado/unidades para handlers; pos/pos-modules/additional-charges/imei-consistency/payment-ui/ipc-contract/experience para cada vista. No se continuó con diferencias sin resolver.

## Batería completa Desktop
**88/88 PASS finales**, incluyendo las 85 comprobaciones anteriores y tres suites C2. La primera batería dio 87 PASS y 1 FAIL (sale-offers, lectura de ubicación anterior); tras corregir el arnés se repitieron sale-offers y presentación, ambas PASS. Se ejecutó la unión de componentes únicos de `npm test` y `npm run test:tech-readiness`, más verificaciones adicionales, CRM y upgrade sintético; no se ejecutaron literalmente ambos agregadores de nuevo ni se cuentan duplicados. Cada fila es `npm run <suite>`, salvo upgrade:synthetic. La tabla recoge el último resultado comprobado por suite.

| Comando | Resultado | Segundos |
|---|---|---:|
| `test:url` | PASS | 0.8 |
| `test:input-normalization` | PASS | 0.8 |
| `test:text-case` | PASS | 4.8 |
| `test:business-dates` | PASS | 1.0 |
| `test:user-permissions` | PASS | 3.9 |
| `test:login` | PASS | 1.1 |
| `test:ipc-contract` | PASS | 1.3 |
| `test:banking-handlers` | PASS | 0.8 |
| `test:c2-catalog` | PASS | 5.0 |
| `test:c2-catalog-ipc` | PASS | 3.2 |
| `test:c2-presentation` | PASS | 1.0 |
| `test:campaign-bank` | PASS | 3.0 |
| `test:campaign-reports` | PASS | 2.7 |
| `test:campaign-fleet` | PASS | 3.1 |
| `test:campaign-directory` | PASS | 3.4 |
| `test:campaign-ipc` | PASS | 0.8 |
| `test:pos-modules` | PASS | 0.7 |
| `test:deliveries-repo` | PASS | 2.6 |
| `test:sidebar` | PASS | 0.7 |
| `test:pos` | PASS | 0.9 |
| `test:pos-policy` | PASS | 0.6 |
| `test:data-loader` | PASS | 0.7 |
| `test:checkout` | PASS | 2.1 |
| `test:customer-companies` | PASS | 2.7 |
| `test:client-account` | PASS | 0.7 |
| `test:business` | PASS | 4.7 |
| `test:import` | PASS | 1.2 |
| `test:all-in-one` | PASS | 1.0 |
| `test:all-in-one-integration` | PASS | 3.0 |
| `test:financial` | PASS | 2.6 |
| `test:fixed-assets` | PASS | 2.4 |
| `test:conduce-repo` | PASS | 2.4 |
| `test:external-expenses` | PASS | 2.4 |
| `test:payment-ui` | PASS | 0.7 |
| `test:cash-ui` | PASS | 0.7 |
| `test:cash-policy` | PASS | 0.5 |
| `test:cash-income` | PASS | 2.3 |
| `test:cash-expense` | PASS | 2.3 |
| `test:icons` | PASS | 0.7 |
| `test:printing` | PASS | 1.6 |
| `test:excel` | PASS | 1.5 |
| `test:excel-ui` | PASS | 2.8 |
| `test:report-export-ui` | PASS | 3.3 |
| `test:pdf-compatibility` | PASS | 14.0 |
| `test:pending-invoices` | PASS | 0.9 |
| `test:sqlite-runtime` | PASS | 1.9 |
| `test:salespeople` | PASS | 2.4 |
| `test:payroll-documents` | PASS | 0.8 |
| `test:documents` | PASS | 3.7 |
| `test:sales-workflow` | PASS | 2.7 |
| `test:sale-corrections` | PASS | 5.9 |
| `test:additional-charges` | PASS | 4.2 |
| `test:sales-history-performance` | PASS | 5.6 |
| `test:system-doctor` | PASS | 3.1 |
| `test:ncf` | PASS | 4.3 |
| `test:server-service` | PASS | 7.9 |
| `test:experience` | PASS | 0.8 |
| `test:product-units` | PASS | 2.6 |
| `test:serialized-sale` | PASS | 2.6 |
| `test:service-orders` | PASS | 2.8 |
| `test:service-portal` | PASS | 3.0 |
| `test:trade-in-warranty` | PASS | 3.0 |
| `test:suite-license` | PASS | 1.1 |
| `test:tech-lifecycle` | PASS | 2.7 |
| `test:cloud-migration-package` | PASS | 6.0 |
| `test:cloud-cutover` | PASS | 3.7 |
| `test:tech-test-data` | PASS | 2.4 |
| `test:cloud-direct` | PASS | 0.8 |
| `release:check` | PASS | 24.1 |
| `test:suite-invariants` | PASS | 0.9 |
| `test:global-search` | PASS | 4.6 |
| `test:walk-in-credit` | PASS | 2.7 |
| `test:sale-cancellation-payments` | PASS | 3.1 |
| `test:sale-offers` | PASS | 3.1 |
| `test:desktop-ecf` | PASS | 3.1 |
| `test:imei-consistency` | PASS | 2.2 |
| `test:inventory-count` | PASS | 3.3 |
| `test:inventory-count-ui` | PASS | 4.0 |
| `test:manual-backup` | PASS | 1.8 |
| `test:desktop-business-import` | PASS | 2.4 |
| `test:consignment-physical` | PASS | 2.4 |
| `test:continuity-picker` | PASS | 0.6 |
| `test:control-report` | PASS | 2.4 |
| `test:terminal-handoff` | PASS | 1.1 |
| `test:tech-premium` | PASS | 3.9 |
| `verify:packaging` | PASS | 0.7 |
| `test:crm` | PASS | 2.8 |
| `upgrade:synthetic` | PASS | 2.9 |

upgrade:synthetic: `node scripts/run-electron-node.js /private/tmp/velo-refactor-upgrade-fixture.cjs`; fixture reproducible en documento 17, rutas temporales y datos sintéticos. Comprueba repetición del esquema actual/integridad/agregados, no cada versión histórica.

Ejecución completa: /private/tmp/velo-c2/full-qa.py; tabla original y logs individuales en full-validation/results.json y full-validation/*.log. El ejecutor continúa para recopilar todos los fallos; se inspeccionaron las 88 entradas, no solo su código de salida. Se conserva el fallo inicial; repetición en offers-review-results.json y logs/*offers*.log, consolidación de resultados finales en final-results.json. No se sobreescribieron los logs iniciales.

## Regresiones e incidencias
Sin regresiones de producto conocidas introducidas por C2 dentro del alcance probado. Se resolvieron tres incidencias del arnés:
1. El modelo persistido se normaliza a mayúsculas: se corrigió la expectativa sintética antes de cambiar producción.
2. El botón de conduce tiene contrato distinto al de cobro: se corrigió la expectativa por tipo documental antes de extraer.
3. received_at variaba entre ejecuciones por reloj real: se fijó la fecha sintética y se volvieron a comparar callbacks originales y nuevos, conservando ese campo.
4. La batería completa detectó una regresión del arnés de ofertas introducida al cambiar la ubicación de renderCart: test-sale-offers.js buscaba tres textos en el archivo plano pos.js. Se adaptó a readPosSource, conservando las tres assertions. Además, se ejecutó el renderer anterior y el nuevo con una oferta real (1050 regalado, 2950 cobrado), total 2950, regalo visual en cero y precios/cart sin mutación: ambos PASS. La suite repetida pasó 23 verificaciones. Fue un fallo introducido de prueba, no un cambio demostrado del comportamiento comercial; se conserva como incidencia resuelta.

No se callaron diferencias de negocio ni se cambiaron assertions para aceptar una salida nueva incompatible. No quedan fallos de suites sin resolver en esta batería. Se mantiene la excepción histórica verify:marker descrita en AGENTS; no fue parte de estos 88 ni se modificó para silenciarla.

## Revisión, seguridad y límites
Revisión del cambio propio frente al contenido recibido: fuera de las sustituciones previstas, database.js es idéntico (incluidas mutaciones); main.js es idéntico (incluidos guards/escrituras); pos.js es idéntico (incluidos impuestos, descuentos y cobro). Los cuatro lectores solo cambian getter/indicador compartido/indentación; los ocho IPC solo inyectan getter. Las vistas mantienen los cuerpos originales excepto las simplificaciones de 22. git diff --check PASS; contratos y empaquetado PASS.

No se agregaron dependencias ni se alteraron migraciones, permisos, licencias o datos reales. Las pruebas no acreditan hardware, revisión visual completa, todas las versiones históricas ni equivalencia formal del sistema. El caso de carrito con huecos aísla totales: protege recorrido e índices de presentación, no validez fiscal de ese arreglo.

## Cloud: comprobación separada pendiente
Cloud refactor/arquitectura-cloud / ec1ae9d permanece sin cambios de esta campaña. Se conserva la línea base histórica: lint/typecheck/build/paridad PASS, 644 tests PASS y **154 pruebas PostgreSQL/RLS NO EJECUTADAS**. No se repitieron ni se declaran aprobadas en C2. La plataforma no está completamente validada; requiere PostgreSQL desechable con fixtures y aislamiento adecuados antes de intervenir las páginas grandes o certificar RLS.

## Reversa
Contenido recibido por archivo en /private/tmp/velo-c2/baseline; checkpoints por unidad y logs conservados. c2-own.patch incluye exclusivamente diferencias de C2, generado desde esos respaldos, con marcadores de archivos sin salto final. `git apply --reverse --check /private/tmp/velo-c2/c2-own.patch` PASS sin aplicar el parche. Antes de revertir, revisar el diff del momento y resguardar cambios posteriores. No usar reset/restore global. No commits, merges, pushes, tags ni despliegues.

## Siguiente conjunto recomendado, sin ejecutar
1. POS: búsqueda/escáner (_posResolveScan, _posHandleScan) y borradores/pestañas (posSaveCurrentDraft, posRestoreDraft, posSetTab, posRemoveTab), separando interacción de persistencia. Caracterizar duplicados de código, seriales, recuperación y almacenamiento denegado antes de extraer.
2. Catálogo: revisar las escrituras restantes de productsRepo junto a recordProductPriceHistory, normalización y unidades; preparar caracterización transaccional de rollback/historial/stock primero. No mover mutaciones ni guards por una meta de líneas.
3. main: continuar por consultas de dominio coherentes del mapa 18, manteniendo composición/getters, contratos y error por canal. Autenticación, pagos e importación masiva requieren campaña de riesgo propia.
4. Cloud: resolver primero las 154 pruebas pendientes en entorno de pruebas aislado; después seleccionar una página grande por responsabilidad de presentación con baseline comprobada.

Las metas orientativas siguen siendo database ~1000, main/POS ~800 cuando sea razonable. No se declaran alcanzadas ni se fuerza su cumplimiento. No repetir auditoría general: partir del mapa 18 y de este corte.

## Bitácora de unidades (histórica)

Estado histórico durante ejecución; el cierre de arriba prevalece.

- Preparación completa PASS; fixtures corregidos antes de cualquier cambio productivo.

- Catálogo BD: cuatro lectores extraídos; caracterización e integración PASS. Escrituras intactas y métodos públicos en el mismo orden.

- Ocho lectores IPC PASS tras fijar received_at del fixture y comparar de nuevo los callbacks originales y extraídos.

- grid: vista extraída y simplificaciones previstas caracterizadas antes/después; HTML, índices, estado y suites relacionadas PASS.

- tabs: vista extraída y simplificaciones previstas caracterizadas antes/después; HTML, índices, estado y suites relacionadas PASS.

- cart: vista extraída y simplificaciones previstas caracterizadas antes/después; HTML, índices, estado y suites relacionadas PASS.

- Tres suites C2 registradas y aprobadas en ambas cadenas principales; pendiente validación completa.

- Revisión: comentarios acompañan sus módulos e indentación consistente; las tres caracterizaciones, IPC y empaquetado PASS.
