# 11 — Progreso de la limpieza

> Actualización Codex: este documento conserva cortes históricos y contradicciones conocidas. Para el estado real recuperado, comandos y resultados posteriores, consultar [17-MODULE-PROGRESS.md](17-MODULE-PROGRESS.md). No interpretar sus PASS históricos como pruebas nuevas.

> Actualizar tras cada unidad. Antes de retomar: leer `09`, `10`, `12`, comprobar `git status` y
> ejecutar la suite afectada.

---

## Estado

| Dato | Valor |
|---|---|
| Fase | Limpieza estructural (C0–C2) |
| Desktop | 1.66.6, worktree `refactor/arquitectura-1.66.6` |
| F2 | Confirmada: 72/72 validaciones antes de limpiar |
| Cloud | Rama `refactor/arquitectura-cloud` en worktree limpio desde `ec1ae9d`; sin `npm ci`/pruebas aún |
| Commit | Ninguno (cambios sin confirmar) |
| Riesgo abierto | B-2 (destino Desktop), B-3 (PostgreSQL Cloud) |

## Unidades completadas

### U-C0. Auditoría y métricas

- Análisis de 104 archivos de producción, 2.126 funciones y 15 grupos duplicados.
- Sin imports desestructurados sin uso; sin bloques de código comentado.
- Dependencias declaradas: 8; ninguna eliminada (todas usadas por runtime o tests).
- Resultado en `09-CLEANUP-AUDIT.md` y `12-CLEANUP-METRICS.md`.
- **Sin cambios de código.**

### U-C1. Eliminación de código muerto (SEGURO)

- 7 funciones sin referencias en producción, tests, docs ni plantillas:
  `getSales`, `mostrarConfirmacionMapeo`, `_parseMICMPrices`, `_venModeLabel`,
  `cbrToggleCredito`, `_posSendWhatsApp`, `previsualizarFactura`.
- **257 líneas eliminadas**, 0 líneas movidas.
- Archivos: `data.js`, `importar.js`, `vehiculos.js`, `vendedores.js`, `pos.js`.
- `node --check` OK; `test:pos`, `test:import`, `test:additional-charges`, `test:printing`,
  `test:payment-ui`, `test:data-loader`, `test:cash-ui`, `test:financial`, `test:system-doctor`
  en verde.
- **Suite completa: 74/74 PASS** (57 de `npm test` + 16 extra de compuerta + `release:check`).

### U-C2. Primer repositorio de dominio extraído

- `fixedAssetsRepo` salió de `database.js` → `src/main/repos/fixed-assets-repo.js` (157 líneas).
- Fábrica `createFixedAssetsRepo({ getDb, audit, accountingRepo })`; `database.js` la re-exporta.
- `database.js`: 15.804 → 15.664 líneas (−140; 142 movidas, +2 de require/estructura).
- Pruebas nuevas:
  - `scripts/test-fixed-assets.js` (aritmética, filtro, validaciones).
  - `scripts/test-fixed-assets-integration.js` (SQLite temporal: alta, resumen, depreciación, baja).
  - `test:fixed-assets` añadido a `npm test`.
- `release:check` OK: 61 módulos del main cubiertos (antes 59; +1 repo y +1 archivo de test no
  empaquetado).

## Próxima unidad segura

**U-C6:** extraer `bankReconRepo` o `deliveriesRepo` (el de menor acoplamiento tras revisar
dependencias) y continuar con `accountingRepo` al final. Después, `pos.js` por bloques
(carrito/cálculos → pagos → documentos), actualizando los arneses que hoy leen posiciones de
`pos.js`.

**Cloud:** worktree limpio creado en
`/Users/mac/.local/share/opencode/worktree/eeddcb/velo-cloud-refactor`, rama
`refactor/arquitectura-cloud` desde `ec1ae9d`; pendiente `npm ci`, lint, typecheck, test y build.

## Unidades adicionales completadas en esta ronda

- `conduceRepo` → `src/main/repos/conduce-repo.js` (529 líneas) + `test:conduce-repo`.
- `crmRepo` → `src/main/repos/crm-repo.js` (715 líneas) con `test:crm`.
- Handlers `assets:*` → `src/main/ipc/handlers/assets.js` (7 canales).
- Handlers `financial:*`/`bank:*` → `src/main/ipc/handlers/banking.js` (17 canales).
- Duplicados: `_isLoopback` (2 copias) y 6 helpers de usuario eliminados; `sessionUser()` único.
- `test:ipc-contract` ahora audita también `src/main/ipc/handlers/*.js`.

## Bloqueos

- **B-2:** falta confirmar dónde se integran los cambios de Desktop.
- **Cloud:** rama confirmada, pero no hay worktree limpio; el checkout principal tiene 49 cambios
  ajenos y no se toca.
- **B-3:** PostgreSQL para RLS en Cloud.
