# 20 — Campaña C1: estado verificado (24 noviembre 2026)

> Corte histórico C1 conservado. Estado actual: [cierre C2](23-C2-PROGRESS.md) y [métricas C2](22-C2-METRICS.md).

## Resultado de esta campaña
**C1 completada y validada; la desmonolitización integral NO está terminada.** Se ejecutaron seis extracciones de repositorio, seis grupos IPC y dos bloques POS. La fachada de BD, nombres de canales, globals de renderer y reglas comerciales se conservan.

## Unidades ejecutadas y dependencias
| Unidad | Archivos / responsabilidad | Caracterización y resultado |
|---|---|---|
| Conciliación | repos/bank-recon-repo.js, database | Importar, deduplicar, conciliar, vínculo manual, ignorar/desvincular/borrar lote y signos en SQLite temporal; PASS antes/después |
| Reportes | repos/reports-repo.js, database | Resúmenes/segmentos/rangos/fechas inválidas, precio, crédito, stock, pagos y tendencias; comparación antes/después PASS; financial PASS |
| Vehículos | repos/vehicles-repo.js, database | Combustible y eléctrico; desvinculación de entregas y borrado transaccional; PASS antes/después |
| Mantenimiento | repos/maintenance-repo.js, database | Historial, pendientes y vínculo de gasto sin mover dinero; PASS antes/después |
| Proveedores | repos/suppliers-repo.js, database | Alta, edición y baja lógica; PASS antes/después |
| Settings | repos/settings-repo.js, database | Lectura/escritura con la misma fachada y conversión a string; PASS antes/después |
| IPC | handlers reports/crm/suppliers/branches/vehicles/techDescriptions, main | 35 canales ejecutados y comparados después de cada extracción; respuestas, errores, defaults y permisos; PASS |
| Arneses POS | scripts/helpers/pos-sources.js, test-pos-interactions, test-printer-profiles, test-ipc-contract | Fuente según orden de index.html y detección recursiva de módulos; pruebas preparadas antes de mover |
| Carrito | src/js/pos/cart-layout.js, pos/index | Límites, teclado, puntero, almacenamiento denegado y persistencia; PASS antes/después |
| Opciones impresión | src/js/pos/printing-options.js, pos/index | Plantillas, exclusión etiquetadoras, salida none/print, captura y refresco por evento; mismo resultado antes/después; estado no consumido eliminado |
| Registro y revisión | package, scripts, docs, AI_HANDOFF | Seis suites agregadas a npm test y tech-readiness; revisión de bloques y rutas PASS |

## Pruebas completas
**85/85 PASS**: se mantienen los 79 componentes anteriores y se agregan seis suites. Se ejecutaron los componentes únicos de npm test y tech-readiness, más empaquetado, CRM y upgrade sintético; no se afirma haber ejecutado literalmente ambos agregadores completos en esta ronda. El upgrade sintético verifica repetición del esquema actual con integridad y agregados, no cada versión histórica.

| Comando `npm run <suite>` salvo upgrade sintético | Resultado | Segundos |
|---|---|---:|
| `test:url` | PASS | 0.4 |
| `test:input-normalization` | PASS | 0.4 |
| `test:text-case` | PASS | 1.4 |
| `test:business-dates` | PASS | 0.4 |
| `test:user-permissions` | PASS | 1.3 |
| `test:login` | PASS | 0.3 |
| `test:ipc-contract` | PASS | 0.3 |
| `test:banking-handlers` | PASS | 0.4 |
| `test:campaign-bank` | PASS | 1.2 |
| `test:campaign-reports` | PASS | 1.4 |
| `test:campaign-fleet` | PASS | 1.4 |
| `test:campaign-directory` | PASS | 1.4 |
| `test:campaign-ipc` | PASS | 0.4 |
| `test:pos-modules` | PASS | 0.4 |
| `test:deliveries-repo` | PASS | 1.3 |
| `test:sidebar` | PASS | 0.4 |
| `test:pos` | PASS | 0.5 |
| `test:pos-policy` | PASS | 0.4 |
| `test:data-loader` | PASS | 0.4 |
| `test:checkout` | PASS | 1.3 |
| `test:customer-companies` | PASS | 1.5 |
| `test:client-account` | PASS | 0.4 |
| `test:business` | PASS | 2.0 |
| `test:import` | PASS | 0.7 |
| `test:all-in-one` | PASS | 0.7 |
| `test:all-in-one-integration` | PASS | 2.2 |
| `test:financial` | PASS | 1.8 |
| `test:fixed-assets` | PASS | 1.6 |
| `test:conduce-repo` | PASS | 1.6 |
| `test:external-expenses` | PASS | 1.6 |
| `test:payment-ui` | PASS | 0.5 |
| `test:cash-ui` | PASS | 0.5 |
| `test:cash-policy` | PASS | 0.4 |
| `test:cash-income` | PASS | 1.7 |
| `test:cash-expense` | PASS | 1.7 |
| `test:icons` | PASS | 0.5 |
| `test:printing` | PASS | 1.3 |
| `test:excel` | PASS | 1.2 |
| `test:excel-ui` | PASS | 2.4 |
| `test:report-export-ui` | PASS | 2.7 |
| `test:pdf-compatibility` | PASS | 12.2 |
| `test:pending-invoices` | PASS | 1.0 |
| `test:sqlite-runtime` | PASS | 1.9 |
| `test:salespeople` | PASS | 2.1 |
| `test:payroll-documents` | PASS | 0.5 |
| `test:documents` | PASS | 2.2 |
| `test:sales-workflow` | PASS | 2.1 |
| `test:sale-corrections` | PASS | 3.0 |
| `test:additional-charges` | PASS | 2.3 |
| `test:sales-history-performance` | PASS | 3.1 |
| `test:system-doctor` | PASS | 2.3 |
| `test:ncf` | PASS | 2.6 |
| `test:server-service` | PASS | 7.6 |
| `test:experience` | PASS | 0.6 |
| `test:product-units` | PASS | 2.3 |
| `test:serialized-sale` | PASS | 2.2 |
| `test:service-orders` | PASS | 2.2 |
| `test:service-portal` | PASS | 2.2 |
| `test:trade-in-warranty` | PASS | 1.9 |
| `test:suite-license` | PASS | 0.8 |
| `test:tech-lifecycle` | PASS | 1.9 |
| `test:cloud-migration-package` | PASS | 4.1 |
| `test:cloud-cutover` | PASS | 2.6 |
| `test:tech-test-data` | PASS | 1.8 |
| `test:cloud-direct` | PASS | 0.5 |
| `release:check` | PASS | 15.4 |
| `test:suite-invariants` | PASS | 0.4 |
| `test:global-search` | PASS | 2.9 |
| `test:walk-in-credit` | PASS | 1.6 |
| `test:sale-cancellation-payments` | PASS | 1.7 |
| `test:sale-offers` | PASS | 1.6 |
| `test:desktop-ecf` | PASS | 1.8 |
| `test:imei-consistency` | PASS | 1.5 |
| `test:inventory-count` | PASS | 1.8 |
| `test:inventory-count-ui` | PASS | 2.3 |
| `test:manual-backup` | PASS | 0.9 |
| `test:desktop-business-import` | PASS | 1.8 |
| `test:consignment-physical` | PASS | 1.9 |
| `test:continuity-picker` | PASS | 0.5 |
| `test:control-report` | PASS | 1.8 |
| `test:terminal-handoff` | PASS | 0.8 |
| `test:tech-premium` | PASS | 3.1 |
| `verify:packaging` | PASS | 0.5 |
| `test:crm` | PASS | 1.8 |
| `upgrade:synthetic` | PASS | 2.0 |

upgrade:synthetic usa el fixture reproducible documentado en 17, siempre con ruta temporal explícita. Las nuevas pruebas de repositorios se ejecutan con el Node de Electron. Las pruebas IPC y POS usan los handlers/scripts reales con colaboradores y DOM sintéticos; no acreditan hardware o QA visual de toda la aplicación.

## Incidencias encontradas y resueltas
1. Fixture de reportes sin sale_items.product_code: SQLITE_CONSTRAINT_NOTNULL antes de modificar reportes. Se corrigió el dato sintético. No fue regresión de producto.
2. La corrección inicial del fixture tuvo comillas anidadas inválidas (SyntaxError: missing ) after argument list). El ejecutor se detuvo antes del cambio productivo; se corrigió y se verificó sintaxis.
3. El ejecutor reutilizó un identificador de respaldo al pasar de vehículos a mantenimiento porque un argumento por defecto capturaba la fase inicial. La protección impidió sobrescribir el respaldo. Vehículos estaba validado; mantenimiento se reanudó por separado con respaldo propio. No se descartaron cambios.
4. En la revisión final se retiró una variable de prueba que quedó sin uso al reemplazar assertions textuales por comportamiento; test:printing se volvió a ejecutar y pasó.

5. El primer parche de reversa no representó un JSON sin salto final. Se corrigió el generador para emitir el marcador de Git; la comprobación de reversa pasó sin aplicar cambios.

6. El verificador auxiliar de formato produjo un falso positivo al interpretar plantillas con un escáner sin contexto. Se usó el parser para comprobar tokens y literales; se limpiaron espacios de líneas vacías en los módulos nuevos sin cambios funcionales y se comprobó su sintaxis.

Sin regresiones de producto conocidas introducidas en C1 con el alcance probado. 85/85 no es cobertura funcional completa.

## Cloud
No se modificó Cloud en esta campaña. Se conserva su línea base anterior: lint/typecheck/build/paridad PASS, 644 tests PASS y 154 omitidos por PostgreSQL. Esas 154 pruebas siguen NO EJECUTADAS; no se reclasifican ni se declara RLS validado.

## Revisión y reversa
Comparación de bloques: seis repositorios y 35 handlers equivalentes textualmente al normalizar la indentación y aplicar solo las simplificaciones listadas y getDb/getActiveVertical. Se conservaron incluso los dos reportes que devuelven arrays sin envolver. Se comprobaron IPC sin duplicados y empaquetado sin imports locales sin resolver.

Respaldos de cada unidad y logs: /private/tmp/velo-decompose-campaign. El parche propio de C1 se genera desde los respaldos recibidos y su reversa pasó git apply --reverse --check sin aplicarlo. Nunca usar reset/restore global ni revertir el avance previo de DeepSeek o la estabilización anterior.

## Próxima campaña
El plan completo 18 sigue vigente. C2 debe profundizar en bloques de lectura de catálogo y presentación POS con sus arneses; antes de migrar cash/accounting/sales o fiscalidad, preparar caracterizaciones transaccionales y revisar la aprobación de riesgo de esa unidad. El esquema/migraciones y la autenticación quedan separados de la campaña de bajo riesgo. No repetir la auditoría general ni las extracciones realizadas.
