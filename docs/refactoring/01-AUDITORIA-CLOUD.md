# 01 — Auditoría Cloud (VELO Cloud)

> Repositorio: `velo-cloud.git` · Monorepo `apps/web` (Next.js), `apps/api` (Fastify),
> `apps/bridge` (Electron), `packages/contracts`, PostgreSQL + Prisma.
> Rama auditada: **`origin/codex/cloud-continuidad-migracion` = `ec1ae9d` (2026-11-23)**,
> la más reciente publicada. **La rama autorizada está pendiente de confirmación (B-1).**
> Lectura desde el checkout principal sin modificarlo. No se ejecutó la app ni la API.

---

## 1. Estado del repositorio (verificado)

| Dato | Valor |
|---|---|
| Checkout principal | `/Users/mac/Documents/microparts-pos/cloud` |
| Rama del checkout | `codex/migracion-completa-desktop` (461aea1, 2026-11-09) |
| Cambios sin confirmar en ese checkout | **49 archivos** |
| `main` local | `325a7dc` (2026-09-21) |
| `origin/main` | `2bb3353` (2026-11-12) |
| Rama más reciente publicada | `ec1ae9d` (2026-11-23) |
| Diferencia `main...HEAD` del checkout | **0 atrás, 164 adelante** |
| Tags | ninguno |
| `AGENTS.md` propio de Cloud | **no existe** |
| Worktrees Cloud | 20+ (varias en `/private/tmp`, algunas `prunable`) |

**Consecuencia:** `main` no representa el Cloud actual. El trabajo vive en muchas ramas
(`codex/cloud-movil-t1..t5`, `codex/cloud-continuidad-migracion`, `claude/control-*`, etc.).
Auditar el checkout principal mezclaría 49 cambios locales; auditar `main` ignoraría 164 commits.
Por eso se usa `ec1ae9d` como referencia **provisional**.

## 2. Arquitectura observada

```
apps/web (Next.js, PWA, responsive)
  ├─ (platform) rutas del tenant: dashboard, pos, checkout, catalog, cash, customers,
  │   sales, returns, purchases, receivables, expenses, payroll, commissions,
  │   salespeople, service, reports, printing, organization, access, devices,
  │   fiscal, history, settings, delivery-notes, goals, desktop-migration
  └─ /control (plataforma): empresas, cobros, e-CF, registros, soporte, avisos,
      auditoría, desktop
apps/api (Fastify)
  ├─ 47 rutas: auth, tenant, access, catalog, inventory, sales, quotes, checkout,
  │   cash, purchases, returns, receivables, parties, salespeople, service,
  │   serialized, printing, fiscal, exports, history, audit, organization,
  │   devices, dashboard, platform-*, …
  └─ services: sales (64 KB), electronic-invoicing (55 KB), sale-corrections (42 KB),
      desktop-cutover (34 KB), desktop-invoices (56 KB)
packages/contracts
  ├─ moduleKeys (36), moduleCatalog, editionProfiles, permissions (70+)
  └─ money, customer-snapshot, financial, offer, aging, price-change, ecf-print
PostgreSQL (Prisma + RLS por tenant)
```

| Métrica | Valor |
|---|---:|
| Páginas de tenant | 26 |
| Páginas `/control` (plataforma) | 13 |
| Páginas públicas | login, registro, onboarding, recuperación, `[slug]` |
| Archivos `apps/web/src` `.ts/.tsx` | 146 |
| Archivos `apps/api/src` `.ts` | 167 |
| Módulos de contrato (`moduleKeys`) | 36 |
| Permisos declarados | 70+ |
| Pruebas en `tests/` | 39+ archivos Vitest (integración con PostgreSQL si `RUN_DB_TESTS=1`) |

## 3. Seguridad observada (documentada por el propio proyecto)

- Cookie de sesión `HttpOnly`, `Secure` en producción, `SameSite=Lax`; el navegador no ve tokens.
- Contraseñas Argon2id; sesiones y recuperación guardadas como SHA-256; cambio de contraseña
  revoca sesiones.
- `tenant_id` se deriva de la sesión, nunca del navegador.
- Cada consulta empresarial usa `SET LOCAL app.tenant_id`; RLS en PostgreSQL.
- Identidad de conexión obligatoriamente `NOSUPERUSER` y `NOBYPASSRLS`.
- `audit_logs` append-only por trigger.
- Zod valida cuerpos y parámetros.

**No verificado en esta sesión:** ejecución real de RLS, rate limiting, emisión fiscal, ni
`npm audit` de Cloud. No se declaran como probados.

## 4. Módulos y paridad

El contrato Cloud define **36 claves**, más que las 26 entradas del sidebar Desktop porque separa
capacidades que Desktop agrupa (cotizaciones, crédito, proveedores, CxP, IMEI, trade-in,
garantías, NCF, e-CF, usuarios/roles).

Según `docs/velo-cloud-parity.md` (verificado contra el árbol):

| Estado | Módulos |
|---|---|
| Funcional / réplica | Dashboard, POS (venta/crédito/cotización), Caja, Clientes, Inventario/Catálogo, Ventas, Servicio, Compras (base), Preventa, Vendedores, Comisiones, Nómina, Sucursales, Usuarios/roles, Reportes, Impresión |
| Parcial | Devoluciones, CxC, CRM, Envíos, Conduces, NCF/e-CF (31/32), Garantías, Trade-in, Historial |
| **Pendiente** | **Bancos, Contabilidad, Vehículos/mantenimiento, CxP, gastos con libros, portal del cliente** |

Estados son declaraciones del proyecto; no se validaron contra la app.

## 5. Hallazgos

### ALTO

#### AC-1. Fuente de verdad ambigua y trabajo paralelo sin integrar

Evidencia: `main` 164 commits atrás; 49 archivos sin confirmar en el checkout principal; 20+
worktrees; ramas móviles activas el mismo día (`ec1ae9d`). No hay `AGENTS.md` en Cloud.

Impacto: cualquier refactor sobre una rama equivocada se pierde o genera conflictos masivos.
**Bloqueo B-1.** No se modifica Cloud hasta confirmar la rama.

#### AC-2. Páginas monolíticas en el frontend

| Archivo | Tamaño |
|---|---:|
| `apps/web/src/app/(platform)/pos/page.tsx` | 108.6 KB |
| `apps/web/src/app/(platform)/catalog/page.tsx` | 75.7 KB |
| `apps/web/src/app/(platform)/service/page.tsx` | 61.6 KB |
| `apps/web/src/app/(platform)/sales/page.tsx` | 59.6 KB |
| `apps/web/src/app/(platform)/printing/page.tsx` | 58.0 KB |
| `apps/web/src/app/(platform)/customers/page.tsx` | 53.5 KB |
| `apps/web/src/app/(platform)/settings/page.tsx` | 52.8 KB |

Impacto: estado, formularios y presentación en un solo archivo; difícil probar y revisar.
Recomendación: extraer hooks de datos y subcomponentes por pestaña, sin cambiar contratos.

#### AC-3. CSS global muy grande y con posibles capas duplicadas

| Archivo | Tamaño |
|---|---:|
| `apps/web/src/app/globals.css` | 259.5 KB |
| `apps/web/src/desktop-ui/styles.css` | 182.4 KB |
| `apps/web/src/desktop-ui/mobile-design.css` | 72.4 KB |

Impacto: regresiones visuales difíciles de aislar; riesgo de que una pantalla pise a otra.
Recomendación: inventariar selectores por módulo y medir duplicados antes de dividir.

#### AC-4. Servicios de API grandes en rutas críticas

`services/sales.ts` 64 KB; `lib/desktop-invoices.ts` 56 KB;
`services/electronic-invoicing.ts` 56 KB; `services/sale-corrections.ts` 42 KB.

Impacto: mezcla de validación, transacción, fiscalidad y mapeo. Cualquier cambio toca venta,
caja, inventario y e-CF a la vez. No se toca sin pruebas de integración con PostgreSQL.

### MEDIO

- **AC-5.** La paridad se declara en Markdown + JSON (`parity/`), pero no hay una prueba que
  impida que una página se marque “implementada” sin operación real.
- **AC-6.** El checkout principal con 49 cambios hace que `npm test` allí no sea una línea base
  válida.
- **AC-7.** Las pruebas de integración requieren PostgreSQL (`RUN_DB_TESTS=1`); sin esa variable
  el aislamiento RLS no se ejerce.
- **AC-8.** Módulos de contrato y rutas del sidebar no comparten una única definición:
  `moduleCatalog` (36) ≠ navegación web (≈22) ≠ sidebar Desktop (26). Es legítimo, pero exige un
  mapa mantenido (este inventario).

### BAJO

- **AC-9.** No hay reglas de agente propias de Cloud; se depende de la documentación de Desktop.
- **AC-10.** Varios worktrees en `/private/tmp` aparecen `prunable`; conviene limpiarlos con
  autorización (no se tocaron).

## 6. Línea base propuesta (no ejecutada aún)

```bash
cd cloud
npm ci
npm run lint
npm run typecheck
npm test                 # Vitest sin PostgreSQL
RUN_DB_TESTS=1 npm test  # integración/RLS (requiere PostgreSQL migrado)
npm run build
npm run parity:check
```

**Estado:** `NO EJECUTADO`. Requiere confirmar rama y disponer de PostgreSQL.
