# 17 — Progreso verificado y regresiones

> Corte posterior: la campaña C1 está documentada en [20-CAMPAIGN-PROGRESS.md](20-CAMPAIGN-PROGRESS.md), con métricas en [19-CAMPAIGN-METRICS.md](19-CAMPAIGN-METRICS.md). Este archivo conserva el corte anterior.

Recuperación iniciada el 23 noviembre 2026; cierre de esta unidad el 24 noviembre 2026. Fuente Desktop: `refactor/arquitectura-1.66.6` / `a2e7e61`; Cloud: `refactor/arquitectura-cloud` / `ec1ae9d`. Sin commits ni publicaciones.

## Estado de estabilización
- Desktop después de Envíos: **79/79 PASS**, incluidos todos los componentes de las cadenas principales, empaquetado, CRM y upgrade sintético.
- Desktop: primera ronda **76/76 PASS**, todos los componentes de npm test y tech-readiness más empaquetado. CRM adicional: 48 comprobaciones PASS. Upgrade con fixture sintético explícito: PASS, con el alcance indicado en 13.
- Resumen financiero: FAIL antes del arreglo, PASS después; prueba incluida en las dos cadenas principales.
- Cloud: npm ci desde package-lock, db:generate, lint, typecheck, tests y build ejecutados. El typecheck y los tests finales pasan después de preparar Prisma. Paridad pasa usando VELO_DESKTOP_ROOT.
- Integración Cloud con PostgreSQL/RLS: **NO EJECUTADA**. RUN_DB_TESTS=0 y conexión local deshabilitada en la corrida estándar. No se presenta una suite omitida como aprobada.

Resultado final de Vitest:
```text
Test Files  96 passed | 67 skipped (163)
Tests  644 passed | 154 skipped (798)
Duration  114.45s (transform 6.04s, setup 0ms, collect 116.13s, tests 20.22s, environment 69ms, prepare 26.47s)
```

## Unidad posterior
**Envíos ejecutada:** caracterización antes/después, extracción a deliveries-repo y resumen de cuatro consultas a una. Sin cambios de estados, validaciones, campos o export público. La nueva prueba quedó en npm test y tech-readiness y también comprueba cambio de negocio activo. Después de la unidad se volvieron a ejecutar las suites completas por componentes; resultados abajo.

## Comandos y resultados Desktop
Las cadenas npm se descompusieron en suites únicas para no repetir componentes compartidos y registrar todos los errores. No se afirma haber invocado literalmente ambos agregadores completos. Cada fila representa `npm run <suite>`, excepto `upgrade:synthetic`, que usa `node scripts/run-electron-node.js /private/tmp/velo-refactor-upgrade-fixture.cjs` con una base sintética explícita. `release:check` no publica nada.

| Suite | Resultado | Segundos |
|---|---|---:|
| `test:url` | PASS | 0.7 |
| `test:input-normalization` | PASS | 0.7 |
| `test:text-case` | PASS | 2.4 |
| `test:business-dates` | PASS | 0.7 |
| `test:user-permissions` | PASS | 2.8 |
| `test:login` | PASS | 0.7 |
| `test:ipc-contract` | PASS | 0.8 |
| `test:banking-handlers` | PASS | 0.7 |
| `test:deliveries-repo` | PASS | 2.5 |
| `test:sidebar` | PASS | 0.8 |
| `test:pos` | PASS | 1.3 |
| `test:pos-policy` | PASS | 1.0 |
| `test:data-loader` | PASS | 1.0 |
| `test:checkout` | PASS | 3.2 |
| `test:customer-companies` | PASS | 3.7 |
| `test:client-account` | PASS | 1.0 |
| `test:business` | PASS | 5.9 |
| `test:import` | PASS | 2.0 |
| `test:all-in-one` | PASS | 1.7 |
| `test:all-in-one-integration` | PASS | 5.5 |
| `test:financial` | PASS | 4.3 |
| `test:fixed-assets` | PASS | 4.0 |
| `test:conduce-repo` | PASS | 3.2 |
| `test:external-expenses` | PASS | 3.0 |
| `test:payment-ui` | PASS | 0.9 |
| `test:cash-ui` | PASS | 0.8 |
| `test:cash-policy` | PASS | 0.7 |
| `test:cash-income` | PASS | 3.1 |
| `test:cash-expense` | PASS | 3.0 |
| `test:icons` | PASS | 0.8 |
| `test:printing` | PASS | 2.0 |
| `test:excel` | PASS | 1.8 |
| `test:excel-ui` | PASS | 3.3 |
| `test:report-export-ui` | PASS | 3.9 |
| `test:pdf-compatibility` | PASS | 16.3 |
| `test:pending-invoices` | PASS | 1.3 |
| `test:sqlite-runtime` | PASS | 2.4 |
| `test:salespeople` | PASS | 2.8 |
| `test:payroll-documents` | PASS | 0.7 |
| `test:documents` | PASS | 2.9 |
| `test:sales-workflow` | PASS | 2.7 |
| `test:sale-corrections` | PASS | 3.7 |
| `test:additional-charges` | PASS | 2.6 |
| `test:sales-history-performance` | PASS | 3.0 |
| `test:system-doctor` | PASS | 2.1 |
| `test:ncf` | PASS | 2.5 |
| `test:server-service` | PASS | 7.5 |
| `test:experience` | PASS | 0.6 |
| `test:product-units` | PASS | 2.3 |
| `test:serialized-sale` | PASS | 2.2 |
| `test:service-orders` | PASS | 2.4 |
| `test:service-portal` | PASS | 2.6 |
| `test:trade-in-warranty` | PASS | 2.2 |
| `test:suite-license` | PASS | 0.9 |
| `test:tech-lifecycle` | PASS | 2.2 |
| `test:cloud-migration-package` | PASS | 5.0 |
| `test:cloud-cutover` | PASS | 3.2 |
| `test:tech-test-data` | PASS | 2.2 |
| `test:cloud-direct` | PASS | 0.6 |
| `release:check` | PASS | 19.3 |
| `test:suite-invariants` | PASS | 0.5 |
| `test:global-search` | PASS | 3.8 |
| `test:walk-in-credit` | PASS | 2.1 |
| `test:sale-cancellation-payments` | PASS | 2.2 |
| `test:sale-offers` | PASS | 2.1 |
| `test:desktop-ecf` | PASS | 2.2 |
| `test:imei-consistency` | PASS | 1.8 |
| `test:inventory-count` | PASS | 2.2 |
| `test:inventory-count-ui` | PASS | 2.9 |
| `test:manual-backup` | PASS | 1.1 |
| `test:desktop-business-import` | PASS | 2.3 |
| `test:consignment-physical` | PASS | 2.4 |
| `test:continuity-picker` | PASS | 0.7 |
| `test:control-report` | PASS | 2.4 |
| `test:terminal-handoff` | PASS | 1.1 |
| `test:tech-premium` | PASS | 4.0 |
| `verify:packaging` | PASS | 0.7 |
| `test:crm` | PASS | 2.4 |
| `upgrade:synthetic` | PASS | 2.5 |

## Comandos y resultados Cloud
- `npm ci --no-audit --no-fund`: PASS, 723 paquetes, lockfile sin cambios. Avisos de dependencias deprecadas no corregidos en esta tarea.
- `npm run db:generate`: PASS. Generación local de cliente, no migración ni acceso a PostgreSQL.
- `npm run lint`: PASS.
- `npm run typecheck`: PASS en repetición preparada; fallo inicial de cliente ausente conservado en logs.
- `npm test -- --maxWorkers=2`: resultado final arriba; primer intento con cliente ausente tuvo 10 suites que no cargaron.
- `npm run build`: PASS (contracts, API y web).
- `VELO_DESKTOP_ROOT=<worktree Desktop> npm run parity:check`: PASS, 27 áreas y 26/26 fuentes con modales cubiertas. Esto valida el inventario, no que todas las áreas estén implementadas.

## Matriz de módulos
El inventario 00 sigue siendo la lista de 26 módulos y submódulos. Ningún módulo se declara COMPLETADO por estas pruebas transversales. Bancos tiene una regresión de handler corregida; Envíos tiene la unidad descrita arriba; el resto conserva el estado previo de auditoría y pruebas generales. POS, Caja, Fiscal y Contabilidad no reciben cambios de reglas.


| Módulo | Unidad Desktop de esta sesión | Cloud |
|---|---|---|
| Dashboard | Sin cambios nuevos; refactor pendiente | Sin refactor de dominio nuevo |
| Punto de Venta | Sin cambios nuevos; refactor pendiente | Sin refactor de dominio nuevo |
| Preventa y Despacho | Sin cambios nuevos; refactor pendiente | Sin refactor de dominio nuevo |
| Inventario | Sin cambios nuevos; refactor pendiente | Sin refactor de dominio nuevo |
| Servicio técnico | Sin cambios nuevos; refactor pendiente | Sin refactor de dominio nuevo |
| Compras | Sin cambios nuevos; refactor pendiente | Sin refactor de dominio nuevo |
| Clientes | Sin cambios nuevos; refactor pendiente | Sin refactor de dominio nuevo |
| CRM Cerebro | Sin cambios nuevos; refactor pendiente | Sin refactor de dominio nuevo |
| Ventas | Sin cambios nuevos; refactor pendiente | Sin refactor de dominio nuevo |
| Devoluciones | Sin cambios nuevos; refactor pendiente | Sin refactor de dominio nuevo |
| Colaboradores | Sin cambios nuevos; refactor pendiente | Sin refactor de dominio nuevo |
| Comisiones | Sin cambios nuevos; refactor pendiente | Sin refactor de dominio nuevo |
| Caja | Sin cambios nuevos; refactor pendiente | Sin refactor de dominio nuevo |
| Gastos | Sin cambios nuevos; refactor pendiente | Sin refactor de dominio nuevo |
| Nómina | Sin cambios nuevos; refactor pendiente | Sin refactor de dominio nuevo |
| Bancos y Cuentas | Resumen IPC corregido; refactor de dominio pendiente | Sin refactor de dominio nuevo |
| Contabilidad | Sin cambios nuevos; refactor pendiente | Sin refactor de dominio nuevo |
| Sucursales | Sin cambios nuevos; refactor pendiente | Sin refactor de dominio nuevo |
| Vehículos | Sin cambios nuevos; refactor pendiente | Sin refactor de dominio nuevo |
| Envíos | Repositorio extraído y resumen optimizado; QA por unidad | Sin refactor de dominio nuevo |
| Conduces | Sin cambios nuevos; refactor pendiente | Sin refactor de dominio nuevo |
| Reportes | Sin cambios nuevos; refactor pendiente | Sin refactor de dominio nuevo |
| Centro de impresión | Sin cambios nuevos; refactor pendiente | Sin refactor de dominio nuevo |
| Configuración | Sin cambios nuevos; refactor pendiente | Sin refactor de dominio nuevo |
| Auditoría | Sin cambios nuevos; refactor pendiente | Sin refactor de dominio nuevo |
| Panel Dev | Sin cambios nuevos; refactor pendiente | Sin refactor de dominio nuevo |

## Evidencia local
Logs: `/private/tmp/velo-refactor-desktop-qa`, `/private/tmp/velo-refactor-desktop-qa-post`, `/private/tmp/velo-refactor-cloud-qa`, `/private/tmp/velo-refactor-cloud-qa-prepared`. El resumen de resultados queda aquí para continuar aunque se limpie /private/tmp.

## Autorizaciones y límites
Wilfer aprobó corregir la regresión, revisar las extracciones, estabilizar ambas plataformas y continuar con la siguiente unidad segura. Sin autorización para commits, merges, push, tags, migraciones productivas ni despliegues. Sin datos reales. El permiso para ejecutar tests no acredita RLS si no se ejecuta con base de prueba.

## Reproducir el fixture sintético de upgrade

Desde la raíz del worktree Desktop, guardar este código como `/private/tmp/velo-refactor-upgrade-fixture.cjs` y ejecutar `node scripts/run-electron-node.js /private/tmp/velo-refactor-upgrade-fixture.cjs`. Usa solo una base recién creada.

```js
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const root = process.cwd();
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'velo_refactor_upgrade_fixture_'));
const DB = require(path.join(root, 'database'));
try {
  DB.initDB(dir);
  require(path.join(root, 'versioning')).initVersioning(DB.getDB(), dir);
  const db = DB.getDB();
  db.prepare('INSERT INTO customers(name) VALUES (?)').run('Cliente sintético de regresión');
  db.prepare('INSERT INTO products(code,name,cost,price,stock) VALUES (?,?,?,?,?)')
    .run('REF-QA', 'Producto sintético de regresión', 100, 118, 7);
  db.close();
  const result = spawnSync(process.execPath, [path.join(root, 'scripts/test-suite-upgrade-safety.js'), path.join(dir, 'velo.db')], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, stdio: 'inherit',
  });
  process.exitCode = result.status ?? 1;
} finally {
  try { DB.getDB().close(); } catch {}
  fs.rmSync(dir, { recursive: true, force: true });
}
```
