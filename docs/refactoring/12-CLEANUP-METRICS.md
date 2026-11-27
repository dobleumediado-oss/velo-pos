# 12 — Métricas de limpieza (antes / después)

> Actualización Codex: este documento conserva cortes históricos y contradicciones conocidas. Para el estado real recuperado, comandos y resultados posteriores, consultar [17-MODULE-PROGRESS.md](17-MODULE-PROGRESS.md). No interpretar sus PASS históricos como pruebas nuevas.

> Medición con `wc -l` y análisis textual propio. Excluye `node_modules`, `dist`, vendor,
> binarios, tests y documentación de las cifras de **producción**.
> “Líneas movidas” no cuentan como reducción.

---

## 1. Producción Desktop

| Métrica | Antes | Después | Δ |
|---|---:|---:|---:|
| Líneas de producción | 100.631 | 100.451 | **−180** |
| Archivos de producción | 104 | 109 | +5 (3 repos + 2 handlers) |
| Funciones de nivel superior | 2.126 | 2.108 | **−18** |
| Archivos >500 líneas | 40 | 42 | +2 (repos extraídos) |
| Archivos >1.000 líneas | 27 | 27 | 0 |
| Grupos de duplicados exactos | 15 | **13** | **−2** |
| Dependencias declaradas | 8 | 8 | 0 |

### Desglose por área

| Área | Antes | Después |
|---|---:|---:|
| Raíz (`main/database/versioning/preload/logger/license`) | 30.718 | 29.191 |
| `src/main` (incluye `repos/` y `ipc/handlers/`) | 7.701 | 9.321 |
| `lib/` | 4.883 | 4.889 |
| `src/js/` | 57.170 | 56.891 |
| `src/verticals/` | 159 | 159 |

### Archivos principales

| Archivo | Antes | Después | Δ |
|---|---:|---:|---:|
| `database.js` | 15.804 | 14.459 | **−1.345** |
| `main.js` | 10.767 | 10.581 | **−186** |
| `src/js/pos.js` | 5.348 | 5.142 | **−206** |
| `src/main/repos/fixed-assets-repo.js` | — | 157 | movido |
| `src/main/repos/conduce-repo.js` | — | 529 | movido |
| `src/main/repos/crm-repo.js` | — | 715 | movido |
| `src/main/ipc/handlers/assets.js` | — | 51 | movido |
| `src/main/ipc/handlers/banking.js` | — | 174 | movido |

## 2. Pruebas y documentación (no cuentan como producción)

| Métrica | Antes | Después |
|---|---:|---:|
| Líneas en `scripts/` | 17.186 | 17.398 |
| Archivos `test-*.js` | 79 | 85 |
| Documentos de refactorización | 9 | 13 |

El aumento de pruebas es intencional: cubre el contrato IPC, el sidebar, las fechas y los activos
fijos extraídos.

## 3. Cloud (solo lectura, sin cambios)

| Área | Líneas | Archivos |
|---|---:|---:|
| `apps/web/src` (TS/TSX/CSS) | 29.239 | 169 |
| `apps/api/src` (TS) | 22.773 | 167 |
| `packages/contracts/src` | 1.401 | 8 |
| **Producción total** | **53.413** | **344** |
| `tests/` | 16.158 | 166 |
| `apps/api/prisma` | 3.559 | 2 |
| Archivos >500 líneas | — | 20 |

Mayores: `pos/page.tsx` 1.226 líneas, `globals.css` 1.809, `desktop-ui/styles.css` 1.679,
`mobile-design.css` 1.443, `services/sales.ts` 706, `electronic-invoicing.ts` 697.

**Cloud no se modificó.** No hay métricas “después” hasta que exista un worktree limpio.

## 4. Duplicación

15 grupos exactos antes y después. No se unificó ninguno todavía porque:

- algunos helpers difieren en semántica (`round2` con `Number.EPSILON`, escapes con/sin
  apóstrofos);
- otros viven en contextos distintos (`tableExists` con conexiones distintas);
- unificarlos sin prueba de equivalencia cambia cálculos o HTML.

Candidatos seguros para la siguiente ronda: `_isLoopback` (2 copias idénticas),
`_cajaUser`…`_vUser` (6 copias idénticas), `_posRound2`/`ventasRound2` (idénticas).

## 5. Complejidad de funciones

Top por longitud (después):

| Líneas | Archivo | Función |
|---:|---|---|
| 2.339 | `src/main/sale-corrections-repo.js` | `createSaleCorrectionsRepo` (fábrica completa) |
| 1.399 | `src/js/config.js` | `renderConfiguracion` |
| 1.165 | `database.js` | `createTables` |
| 911 | `src/js/superadmin.js` | `renderSuperAdmin` |
| 848 | `src/js/dashboard.js` | `renderDash` |
| 682 | `src/js/importar.js` | `ejecutarImportacion` |
| 643 | `src/js/pos.js` | `finalizarVenta` |
| 572 | `src/js/envios.js` | `modalNuevoEnvio` |

No se partieron en esta unidad: requieren pruebas de flujo y aprobación por dominio.

## 6. Rendimiento

No se midió rendimiento: la limpieza no cambió consultas, transacciones ni cálculos. Las únicas
modificaciones de comportamiento son la fecha de negocio (F2, ya validada) y la eliminación de
código sin llamadas.

## 7. Validación

| Validación | Resultado |
|---|---|
| `release:check` | PASS (61 módulos del main) |
| Suites de `npm test` (57) | 57 PASS |
| Suites extra de la compuerta (16) + `release:check` | 17 PASS |
| Total | **74/74 PASS** |

## 8. Interpretación honesta

- La reducción neta de producción es **180 líneas** (−0,18 %). No es el objetivo principal:
  se eliminaron 257 líneas muertas, pero **1.626 líneas se movieron** a repositorios/handlers y se
  añadieron fábricas/comentarios de contrato.
- El avance estructural sí es material: `database.js` **−1.345**, `main.js` **−186** y
  `pos.js` **−206**; 3 repositorios y 2 dominios IPC viven en módulos independientes.
- Duplicados: **15 → 13 grupos**; se eliminaron 8 copias (2 `_isLoopback` + 6 helpers de usuario).
- Los archivos gigantes siguen siendo grandes; partirlos sin pruebas sería trasladar el problema.

## 8. Reproducir

```bash
# producción Desktop
wc -l main.js database.js versioning.js preload.js logger.js license.js \
       src/main/*.js src/main/repos/*.js lib/*.js src/js/*.js src/verticals/*.js

# pruebas
wc -l scripts/*.js

# funciones y duplicados (script temporal de la sesión)
node cleanup-audit.js .
```

Cloud: `git archive ec1ae9d | tar -x -C <tmp>` y medir `apps/web/src`, `apps/api/src`,
`packages/contracts/src`.
