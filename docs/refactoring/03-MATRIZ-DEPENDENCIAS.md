# 03 — Matriz de dependencias y riesgos de cambio

> Base: inventario `00`, auditorías `01` (Cloud, rama provisional) y `02` (Desktop v1.66.6).
> Objetivo: saber qué se rompe si se toca un módulo y en qué orden conviene intervenir.

---

## 1. Grafo de dependencias Desktop

Lectura: “depende de” = necesita su contrato para funcionar; “impacta a” = un cambio suyo puede
alterar su comportamiento.

| Módulo | Depende de | Impacta a |
|---|---|---|
| Dashboard | Ventas, Caja, CxC, Inventario, NCF, Reportes | — |
| POS | Inventario, Clientes/Crédito, Caja, NCF/e-CF, Documentos, Impresión, Preventa, Ofertas, Precios | Ventas, Caja, Inventario, CxC, Contabilidad, Reportes |
| Preventa | POS, Inventario, Caja, Clientes, Documentos, Impresión | POS, Caja, Ventas, Inventario |
| Inventario | Catálogo/Productos, Compras, Ventas, Devoluciones, Conteo, Unidades IMEI | POS, Compras, Reportes, Contabilidad |
| Servicio (TECH) | Inventario/IMEI, POS, Caja, Clientes, Garantías, Trade-in, Impresión | POS, Ventas, Caja, Inventario |
| Compras | Proveedores, Inventario, Caja/Bancos, Contabilidad | Inventario, Costos, Contabilidad, CxP |
| Clientes | CxC, Ventas, Abonos, Representantes/Sucursales, Documentos | POS, Ventas, Caja, Reportes, CRM |
| CRM | Clientes, Ventas, CxC, Inventario | Dashboard, Clientes |
| Ventas | POS, Caja, Clientes, NCF, Devoluciones, Correcciones, Impresión | Caja, CxC, Contabilidad, Reportes, Dashboard |
| Devoluciones | Ventas, Caja, Inventario, CxC, NCF/e-CF | Ventas, Caja, Inventario, Reportes |
| Colaboradores | Usuarios, Ventas, Comisiones, Nómina | Comisiones, Nómina, Reportes |
| Comisiones | Ventas, Colaboradores, Nómina | Nómina, Reportes |
| Nómina | Colaboradores, Comisiones, Caja/Gastos, Contabilidad | Caja, Gastos, Contabilidad |
| Caja | Ventas, POS, Gastos, Nómina, Bancos, Política de cierre | Ventas, Reportes, Contabilidad, Dashboard |
| Gastos | Caja/Bancos, Proveedores, Contabilidad, CxP | Caja, Bancos, Contabilidad, Reportes |
| Bancos | Caja, Gastos, Contabilidad, Conciliación | Contabilidad, Reportes, Caja |
| Contabilidad | Ventas, Compras, Caja, Gastos, Nómina, Bancos, Activos | Reportes, Dashboard, Cierre |
| Sucursales | Configuración, NCF avanzado, Usuarios | POS, Ventas, Compras, Caja |
| Vehículos | Clientes, Inventario, Servicio | Dashboard, Reportes |
| Envíos | POS/Preventa, Clientes, Vehículos, Caja | POS, Preventa, Reportes |
| Conduces | Preventa, Clientes, Inventario, Impresión | POS, Preventa, Ventas |
| Reportes | Todos los transaccionales | Dashboard, Dirección |
| Centro de impresión | Plantillas, Perfiles, Documentos, NCF, Configuración | Todos los que imprimen |
| Configuración | Usuarios/roles, Módulos, Sucursales, Impresión, Conexión | Todos |
| Auditoría | Todas las mutaciones | — (solo lectura) |
| Panel Dev | Configuración, Licencia, Negocios, Actualizador | Todos (activación de módulos) |

### Camino crítico (no romper el orden)

```
Configuración/Permisos → Impresión/Plantillas → Inventario → Clientes/Crédito
        → POS → Ventas/Documentos → Caja → Contabilidad → Reportes
```

- **POS** no se toca sin haber validado antes Caja, Inventario, Ventas, Impresión y NCF.
- **Contabilidad** no se toca sin pruebas de asientos y cierres; depende de casi todo.
- **Configuración/Panel Dev** cambia qué módulos existen para el negocio: cualquier error aquí
  “desaparece” pantallas o habilita funciones indebidas.

## 2. Grafo de dependencias Cloud

| Módulo Cloud | API / servicio | Depende de |
|---|---|---|
| Dashboard | `dashboard`, SSE `events` | sales, cash, receivables, inventory |
| POS | `sales`, `quotes`, `pos-drafts` | catalog, inventory, customers, cash, fiscal, printing |
| Preventa | `checkout` | sales, inventory, cash, customers |
| Catálogo/Inventario | `catalog`, `inventory`, `serialized` | organization (almacenes), purchases |
| Ventas | `sales`, `exports`, `search` | POS, cash, customers, fiscal, returns |
| Devoluciones | `returns` | sales, cash, inventory, credit, fiscal |
| Caja | `cash` | sales, expenses, receivables |
| Clientes/CxC | `parties`, `receivables`, `customer-tags` | sales, cash |
| Compras | `purchases`, `parties` | inventory, cash, accounting (pendiente) |
| Servicio | `service`, `serialized` | sales, inventory, customers, warranties |
| Vendedores/Comisiones/Nómina | `salespeople` | sales, cash, expenses |
| Gastos | `expenses`, `expense-planning` | cash, purchases, accounting (pendiente) |
| Reportes | `reports`, `dashboard`, `exports`, `history` | todos |
| Impresión | `printing`, `printing-bridge`, `files` | sales, fiscal, bridge |
| Organización/Acceso | `organization`, `access`, `devices` | tenant, modules, branches |
| Fiscal/e-CF | `fiscal`, `platform-ecf` | sales, contracts, AlgoBack/MSeller |
| Plataforma | `platform-*`, `support`, `announcements` | tenant, billing, licenses |

## 3. Código compartido entre Cloud y Desktop

**Hoy no existe código compartido en runtime.** Cloud es un monorepo autónomo; Desktop es
Electron/SQLite. Lo que se comparte es **conocimiento y reglas**, no binarios.

| Regla | Desktop | Cloud | Riesgo |
|---|---|---|---|
| Reparto de ofertas | `src/js/offer-allocation.js` | `packages/contracts/src/offer.ts` | Dos implementaciones de la misma regla; deben probarse con el mismo corpus |
| Dinero/redondeo | `lib/money.js` | `packages/contracts/src/money.ts` | Mismo criterio, distinto código |
| Fechas de negocio | `lib/dates.js` + `data.js` (UTC, defecto DC-1) | zona del servidor/navegador | Divergencia real hoy |
| Cambio de precio | `lib/pos-authorization-policy.js` | `contracts/price-change.ts` + `api/lib/price-change.ts` | Regla replicada |
| Permisos | `lib/user-operational-permissions.js`, `module-access.js` | `permissions` + `moduleCatalog` | Modelos distintos (rol vs permiso) |
| Snapshot de cliente | `database.js` (columnas `customer_*`) | `contracts/customer-snapshot.ts` | Debe conservar los mismos campos |
| NCF/e-CF | `lib/ncf-sequences.js`, main | `services/electronic-invoicing.ts` | Fiscal: no unificar por estilo |

**Decisión:** no crear un paquete compartido todavía. Primero estabilizar contratos y pruebas;
solo se empaqueta lo que demuestre necesitar una sola fuente (candidatos: dinero, ofertas,
fechas, cambio de precio).

## 4. Matriz de riesgo de cambio (para ordenar el trabajo)

| Unidad | Acoplamiento | Cobertura actual | Riesgo | Prioridad |
|---|---|---|---|---|
| Fechas de negocio (DC-1) | Alto (POS, caja, ventas, reportes) | Baja en 1.66.6 | Alto | 1 |
| Contrato IPC / preload | Alto | Manual | Bajo si se automatiza | 2 |
| Sidebar/permisos visibles | Medio | Baja | Medio | 3 |
| Impresión/plantillas | Medio | Alta (suites propias) | Medio | 4 |
| Inventario/Conteo | Alto | Alta | Medio | 5 |
| Clientes/CxC | Alto | Alta | Medio | 6 |
| Caja | Alto | Alta | Alto | 7 |
| POS | Muy alto | Alta | Muy alto | 8 |
| Ventas/Correcciones/NCF | Muy alto | Alta | Muy alto | 9 |
| Contabilidad/Bancos | Muy alto | Media | Muy alto | 10 |
| Reportes | Medio | Media | Medio | 11 |
| Cloud páginas (frontend) | Medio | Vitest parcial | Medio | 12 |
| Cloud servicios (sales/e-CF) | Muy alto | Vitest + DB | Muy alto | 13 |

## 5. Regla de integración

Ningún módulo interdependiente se refactoriza “en paralelo” sin una prueba de integración que
ejercite el flujo completo:

- Desktop: POS → Caja → Inventario → Ventas → Devolución → Contabilidad.
- Cloud: POS → Caja → Inventario → Ventas → Devolución → CxC → e-CF (cuando aplique).

Si el flujo no se puede probar, el módulo queda **PENDIENTE DE VALIDACIÓN**, no completado.
