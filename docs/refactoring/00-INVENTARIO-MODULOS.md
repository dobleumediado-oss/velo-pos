# 00 — Inventario de módulos (Cloud + Desktop)

> Fuente Desktop: tag **v1.66.6** (`a2e7e61`), worktree
> `/Users/mac/.local/share/opencode/worktree/eeddcb/velo-1666`.
> Fuente Cloud: monorepo `velo-cloud.git`, rama de referencia **pendiente de confirmar**
> (`origin/codex/cloud-continuidad-migracion` = `ec1ae9d`, 2026-11-23, la más reciente publicada).
> Estado: **inventario inicial**. Las rutas Cloud marcadas “parcial” o “pendiente” provienen de
> `docs/velo-cloud-parity.md` y del árbol real; no se ejecutó la app.

## 1. Las 26 entradas del sidebar Desktop

| # | Módulo | Ruta | Archivo principal Desktop | Cloud: página / módulo | Estado Cloud | Condición |
|---:|---|---|---|---|---|---|
| 1 | Dashboard | `dash` | `dashboard.js` (1.252) | `/dashboard` · `dashboard` | Réplica funcional | Siempre |
| 2 | Punto de Venta | `pos` | `pos.js` (5.348) | `/pos` · `sales`, `credit_sales`, `quotes` | Venta/crédito/cotización funcionales | Siempre |
| 3 | Preventa y Despacho | `preventa` | `preventa.js` (432) | `/checkout` · `checkout` | Base transaccional | `module_preventa` |
| 4 | Inventario | `inventario` | `inventario.js` (2.849) | `/catalog` + API `inventory` · `catalog`, `inventory` | Base funcional ampliada | Siempre |
| 5 | Servicio técnico | `servicio` | `servicio.js` (653) | `/service` · `service_orders` | Funcional TECH | Vertical TECH |
| 6 | Compras | `compras` | `compras.js` (1.241) | `/purchases` · `purchases` | Base transaccional | Siempre |
| 7 | Clientes | `clientes` | `clientes.js` (3.104) | `/customers`, `/receivables` · `customers`, `receivables` | Funcional | Siempre |
| 8 | CRM Cerebro | `crm` | `crm.js` (750) | Sin página propia; ficha 360° en `/customers` · `crm` | Parcial | `module_crm` |
| 9 | Ventas | `ventas` | `ventas.js` (4.699) | `/sales` · `sales` | Historial/detalle/impresión | Siempre |
| 10 | Devoluciones | `devoluciones` | `ventas.js` (`renderDevoluciones`, 4.374) | `/returns` · `returns` | Parcial | Permiso |
| 11 | Colaboradores | `vendedores` | `vendedores.js` (510) | `/salespeople` · `salespeople` | Funcional | `module_vendedores` |
| 12 | Comisiones | `comisiones` | `comisiones.js` (68) + `nomina.js` | `/commissions` · `commissions` | Base funcional | `module_vendedores` |
| 13 | Caja | `caja` | `caja.js` (2.352), `cash-close-policy.js` | `/cash` · `cash` | Funcional | Siempre |
| 14 | Gastos | `gastos` | `gastos.js` (1.247) | `/expenses` · `expenses` | Pendiente libros/contabilidad | `module_gastos` |
| 15 | Nómina | `nomina` | `nomina.js` (491) | `/payroll` · `payroll` | Base funcional | `module_vendedores` |
| 16 | Bancos y Cuentas | `bancos` | `bancos.js` (883) | Sin página · `banks` | **Pendiente** | `module_contabilidad` |
| 17 | Contabilidad | `contabilidad` | `contabilidad.js` (1.857) | Sin página · `accounting` | **Pendiente** | `module_contabilidad` |
| 18 | Sucursales | `sucursales` | `sucursales.js` (1.219) | `/organization` · `branches` | Funcional | `module_sucursales` |
| 19 | Vehículos | `vehiculos` | `vehiculos.js` (1.090) | Sin página · `vehicles`, `maintenance` | **Pendiente (POS)** | `module_vehiculos` / `module_mantenimiento` |
| 20 | Envíos | `envios` | `envios.js` (1.066) | Parcial vía `/checkout` y `/delivery-notes` · `deliveries` | Parcial | `module_envios` |
| 21 | Conduces | `conduce` | `conduce.js` (914) | `/delivery-notes` · `delivery_notes` | Funcional | `module_conduce`, no TECH |
| 22 | Reportes | `reportes` | `reportes.js` (1.887) | `/reports` · `reports` | Ejecutivo + documental parcial | Siempre |
| 23 | Centro de impresión | `impresion` | `printing-center.js` (1.336), `print.js` (2.441), `plantillas.js` (2.145), `printer-profiles.js`, `barcode.js` (1.829), `barcode-designer.js` | `/printing` · `printing` | Cinco áreas; hardware vía Bridge pendiente | `barcode_enabled` para etiquetas |
| 24 | Configuración | `configuracion` | `config.js` (3.170) | `/settings`, `/access`, `/organization`, `/devices`, `/fiscal`, `/desktop-migration` · `users_roles`, `branches` | Réplica funcional | Rol admin |
| 25 | Auditoría | `auditoria` | `wizard.js` (¡`renderAuditoria` vive ahí!) | `/history`, `/access` · `audit` | Funcional | Solo superadmin en Desktop |
| 26 | Panel Dev | `superadmin` | `superadmin.js` (1.394) | `/control/*` (13 pantallas) · plataforma | Separado del tenant | Solo superadmin |

## 2. Módulos del inventario Cloud que no son entradas del sidebar Desktop

| Módulo Cloud (`moduleKeys`) | Dónde vive | Nota |
|---|---|---|
| `suppliers` | `/purchases`, API `parties` | En Desktop vive dentro de Compras |
| `credit_sales` | `/pos`, `/receivables` | En Desktop es una forma de pago del POS |
| `quotes` | `/pos`, `/sales` | En Desktop es un tipo de documento del POS/Ventas |
| `payables` | CxP (API incompleta) | Desktop lo tiene en Gastos/Compras |
| `serialized_inventory` | `/catalog`, `/service` | Equivale al inventario TECH por IMEI |
| `trade_in` | `/pos` | Parte de pago TECH |
| `warranties` | `/service` | Garantías/retrabajos TECH |
| `tax_documents` | `/fiscal` | NCF y secuencias |
| `electronic_invoicing` | `/fiscal` | e-CF 31/32 base; faltan 33/34/41/43/44/45… |
| `users_roles` | `/access`, `/organization` | Usuarios, roles y alcance por sucursal |
| `audit` | `/history`, `/control/auditoria` | Tenant vs plataforma |
| `branches` | `/organization` | Sucursales y almacenes |
| `delivery_notes` | `/delivery-notes` | Conduces |

## 3. Rutas y pantallas no visibles en el sidebar

### Desktop (1.66.6)

- `etiquetas` → `barcode.js` (se abre desde Inventario/Centro de impresión).
- `sin-acceso` → pantalla de bloqueo por permisos.
- Subpantallas dentro de módulos: kardex, conteo físico, precios, entradas de mercancía, auditoría
  de precios, estado de cuenta, representantes, sucursales del cliente, contratos, etc.

### Cloud (`ec1ae9d`, páginas reales)

- Tenant: `access`, `cash`, `catalog`, `checkout`, `commissions`, `customers`, `dashboard`,
  `delivery-notes`, `desktop-migration`, `devices`, `expenses`, `fiscal`, `goals`, `history`,
  `organization`, `payroll`, `pos`, `printing`, `purchases`, `receivables`, `reports`, `returns`,
  `sales`, `salespeople`, `service`, `settings`.
- Plataforma (`/control`): auditoría, avisos, cobros, desktop, e-CF, empresas, registros, soporte.
- Público: login, registro, onboarding, recuperación, `[slug]`.

## 4. Verificación del inventario

- [x] Rutas del sidebar 1.66.6 leídas de `src/js/app.js` (`adminNavItems` / `cajeroNavItems`).
- [x] Archivos principales localizados y medidos.
- [x] Páginas Cloud listadas del árbol real (`ec1ae9d`).
- [x] Catálogo de módulos Cloud leído de `packages/contracts/src/index.ts` (36 claves).
- [x] Estados Cloud contrastados con `docs/velo-cloud-parity.md`.
- [ ] Confirmar rama autorizada de Cloud (bloqueo B-1).
- [ ] Medir operaciones por módulo (handlers → repos → tablas) en Desktop.
- [ ] Medir endpoints por módulo en Cloud.
- [ ] Confirmar diferencias de permisos entre plataformas en ejecución.

## 5. Cobertura por plataforma (resumen)

| Plataforma | Entradas sidebar | Módulos de contrato | Pantallas operativas | Estado |
|---|---:|---:|---:|---|
| Desktop VELO POS | 26 (24 admin / 23 cajero) | 14 flags de configuración + vertical | 46 archivos JS | Auditando |
| Cloud tenant | ~22 rutas visibles | 36 `moduleKeys` | 26 páginas de tenant | Auditando |
| Cloud plataforma | — | — | 13 páginas `/control` | Auditando |

> La numeración del sidebar no es universal: depende de rol, vertical y flags. Ver
> `02-AUDITORIA-DESKTOP.md` §3 y `01-AUDITORIA-CLOUD.md` §4.
