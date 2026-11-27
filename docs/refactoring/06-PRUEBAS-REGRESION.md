# 06 — Pruebas de regresión

> Actualización Codex: este documento conserva cortes históricos y contradicciones conocidas. Para el estado real recuperado, comandos y resultados posteriores, consultar [17-MODULE-PROGRESS.md](17-MODULE-PROGRESS.md). No interpretar sus PASS históricos como pruebas nuevas.

> Toda afirmación de “pasa” debe apuntar a un comando ejecutado y su fecha.
> Estados: VERIFICADO · FALLÓ · PENDIENTE · BLOQUEADO · NO EJECUTADO.

---

## 1. Reglas de seguridad para probar

1. Nunca abrir `data/velo.db` ni datos reales de clientes.
2. Usar bases temporales creadas por las suites (se borran al terminar).
3. No enviar documentos fiscales reales.
4. No ejecutar `push`, tags ni deploy.
5. Cloud: usar PostgreSQL local/contenedor con datos sintéticos; nunca producción.

## 2. Desktop 1.66.6 — F0

Entorno: worktree `velo-1666`, `npm ci` (411 paquetes), `npm run rebuild` (Electron 41.7.1).

| Validación | Comando | Resultado | Estado |
|---|---|---|---|
| Sintaxis + archivos críticos + secretos | `npm run release:check` | OK, 59 módulos del main cubiertos | VERIFICADO |
| Empaquetado | `npm run verify:packaging` | OK | VERIFICADO |
| Marcador histórico | `npm run verify:marker` | Drift en prosa de `clientes.js` (falso positivo conocido) | VERIFICADO (preexistente) |
| Suite funcional completa | `npm test` (57 suites con las nuevas) | **57 PASS · 0 FAIL** | VERIFICADO |
| Suites extra de la compuerta | 16 suites fuera de `npm test` + `release:check` | **17 PASS · 0 FAIL** | VERIFICADO |
| Compuerta completa por componentes | todas las suites de `test:tech-readiness` | **74/74 PASS** | VERIFICADO |
| Contrato IPC | `npm run test:ipc-contract` | 458 canales, 461 handlers, 46 módulos | VERIFICADO |
| Sidebar | `npm run test:sidebar` | 26 admin / 23 cajero, rutas y guards | VERIFICADO |

### Fallos nocturnos resueltos por F2

`test:desktop-ecf` y `test:control-report` fallaban a las 21:20 AST con:

```
actual:   '2026-11-23'   (fecha local del documento)
expected: '2026-11-24'   (todayStr() → UTC)
```

Tras el motor de fecha de negocio, `todayStr()` devuelve `2026-11-23` y ambas pruebas pasan. No se
cambió ninguna expectativa para ocultar el defecto: se corrigió la fuente. La corrida final de
las 72 validaciones quedó **en verde**.

## 3. Mapa módulo → suite Desktop

| Módulo | Suites principales |
|---|---|
| POS | `test:pos`, `test:pos-policy`, `test:sale-offers`, `test:serialized-sale`, `test:walk-in-credit` |
| Preventa | `test:checkout` |
| Inventario | `test:product-units`, `test:inventory-count`, `test:inventory-count-ui` |
| Servicio | `test:service-orders`, `test:service-portal`, `test:trade-in-warranty`, `test:tech-lifecycle`, `test:tech-premium` |
| Compras | `test:all-in-one`, `test:all-in-one-integration`, `test:import` |
| Clientes/CxC | `test:customer-companies`, `test:client-account`, `test:pending-invoices` |
| Ventas | `test:sales-workflow`, `test:sales-history-performance`, `test:sale-corrections`, `test:sale-cancellation-payments`, `test:documents` |
| Caja | `test:cash-policy`, `test:cash-ui`, `test:cash-income` |
| Gastos/Nómina | `test:external-expenses`, `test:payroll-documents`, `test:salespeople` |
| Contabilidad/Bancos | `test:financial`, `test:system-doctor`, `test:fixed-assets` |
| Reportes | `test:excel`, `test:excel-ui`, `test:ncf`, `test:global-search` |
| Impresión | `test:printing`, `test:pdf-compatibility` |
| Configuración/permisos | `test:user-permissions`, `test:login`, `test:data-loader` |
| Multi-negocio | `test:business` |
| Tech general | `test:suite-license`, `test:suite-invariants`, `test:sqlite-runtime` |

## 4. Cloud — F0 (pendiente de B-1 y PostgreSQL)

```bash
cd cloud
npm ci
npm run lint
npm run typecheck
npm test
RUN_DB_TESTS=1 npm test
npm run build
npm run parity:check
```

| Validación | Estado |
|---|---|
| Lint / typecheck | NO EJECUTADO |
| Vitest sin BD | NO EJECUTADO |
| Integración + RLS | BLOQUEADO (requiere PostgreSQL y rama) |
| Build | NO EJECUTADO |
| Paridad | NO EJECUTADO |

## 5. Matriz módulo → prueba Cloud

| Módulo | Pruebas / API |
|---|---|
| POS / ventas | `tests/basic-sale.integration.test.ts`, `services/sales.ts` |
| Caja | `tests/cash*.ts` (según rama), `routes/cash.ts` |
| Preventa | `tests/checkout.integration.test.ts` |
| Catálogo/Inventario | `tests/catalog-*.ts`, `routes/inventory.ts` |
| Clientes/CxC | `tests/aging.test.ts`, `routes/parties.ts`, `routes/receivables.ts` |
| Servicio | pruebas TECH de la rama móvil + `routes/service.ts` |
| Impresión/Bridge | `tests/bridge-*.ts` |
| Acceso/permisos | `tests/access*.ts`, `tests/access-scope.integration.test.ts` |
| Auditoría | `tests/audit-append-only.integration.test.ts` |
| Fiscal | `routes/fiscal.ts`, `services/electronic-invoicing.ts` |

## 6. Prueba manual mínima antes de cerrar un módulo crítico

Con datos sintéticos, en una base temporal:

1. Abrir caja y registrar un movimiento.
2. Vender un producto con ITBIS, descuento y pago mixto.
3. Verificar total, stock, NCF, caja, CxC y asiento contable.
4. Anular o devolver según el flujo del módulo.
5. Imprimir ticket/PDF y verificar datos fiscales.
6. Cerrar caja y comprobar el cuadre.
7. Consultar el reporte del día y comparar con lo registrado.

En Cloud: repetir el flujo equivalente con tenant de prueba y comprobar aislamiento entre dos
empresas.

## 7. Criterio de cierre

Un módulo pasa a **COMPLETADO** solo si:

- Sus suites específicas pasan.
- El flujo de integración relacionado pasa.
- No hay regresiones en la suite general.
- Las pruebas se ejecutaron en la plataforma correspondiente.
- La documentación de progreso y pruebas está actualizada.

Si falta una plataforma o una prueba, el estado es **PENDIENTE DE VALIDACIÓN**.
