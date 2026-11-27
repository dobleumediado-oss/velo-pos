# 05 — Progreso de la refactorización

> Actualización Codex: este documento conserva cortes históricos y contradicciones conocidas. Para el estado real recuperado, comandos y resultados posteriores, consultar [17-MODULE-PROGRESS.md](17-MODULE-PROGRESS.md). No interpretar sus PASS históricos como pruebas nuevas.

> Actualizar después de cada unidad. Antes de retomar: leer este archivo, `04`, `06`, `07` y
> comprobar `git status` + `git log -1` en **ambos** repositorios.

---

## Estado de la sesión

> **Fase activa:** limpieza estructural (ver `09`–`12`). F0, F1 y F2 quedaron completadas y
> validadas (72/72 en ese corte; hoy **74/74** tras la limpieza). La limpieza conserva esos trabajos.

| Dato | Desktop | Cloud |
|---|---|---|
| Repositorio | `velo-pos.git` | `velo-cloud.git` |
| Versión / referencia | **1.66.6** (`a2e7e61`, tag `v1.66.6`) | **`ec1ae9d`** (provisional) |
| Worktree de trabajo | `velo-1666` (rama `refactor/arquitectura-1.66.6`) | lectura desde `/Users/mac/Documents/microparts-pos/cloud` |
| Árbol | limpio al crear; ahora solo `docs/refactoring/` nuevo | 49 cambios ajenos en el checkout principal (no tocados) |
| Entorno | `npm ci` + `rebuild` hechos | sin ejecutar |
| Fase | F0 completada, F1 completada, **F2 completada** | F0 pendiente (rama confirmada `ec1ae9d`) |

## Matriz de seguimiento

| Módulo | Cloud | Desktop | Auditoría | Refactor | Pruebas | Estado |
|---|---|---|---|---|---|---|
| Dashboard | Sí | Sí | Transversal | No | Pendiente | AUDITANDO |
| Punto de Venta | Sí | Sí | Transversal | No | Pendiente | AUDITANDO |
| Preventa y Despacho | Sí | Sí | Transversal | No | Pendiente | AUDITANDO |
| Inventario | Sí | Sí | Transversal | No | Pendiente | AUDITANDO |
| Servicio técnico | Sí (TECH) | Sí (TECH) | Transversal | No | Pendiente | AUDITANDO |
| Compras | Sí | Sí | Transversal | No | Pendiente | AUDITANDO |
| Clientes | Sí | Sí | Transversal | No | Pendiente | AUDITANDO |
| CRM Cerebro | Parcial | Sí | Transversal | No | Pendiente | AUDITANDO |
| Ventas | Sí | Sí | Transversal | No | Pendiente | AUDITANDO |
| Devoluciones | Parcial | Sí | Transversal | No | Pendiente | AUDITANDO |
| Colaboradores | Sí | Sí | Transversal | No | Pendiente | AUDITANDO |
| Comisiones | Sí | Sí | Transversal | No | Pendiente | AUDITANDO |
| Caja | Sí | Sí | Transversal | No | Pendiente | AUDITANDO |
| Gastos | Parcial | Sí | Transversal | No | Pendiente | AUDITANDO |
| Nómina | Sí | Sí | Transversal | No | Pendiente | AUDITANDO |
| Bancos y Cuentas | **No** | Sí | Transversal | No | Pendiente | AUDITANDO |
| Contabilidad | **No** | Sí | Transversal | No | Pendiente | AUDITANDO |
| Sucursales | Sí | Sí | Transversal | No | Pendiente | AUDITANDO |
| Vehículos | **No** | Sí (POS) | Transversal | No | Pendiente | AUDITANDO |
| Envíos | Parcial | Sí | Transversal | No | Pendiente | AUDITANDO |
| Conduces | Sí (POS) | Sí (POS) | Transversal | No | Pendiente | AUDITANDO |
| Reportes | Sí | Sí | Transversal | No | Pendiente | AUDITANDO |
| Centro de impresión | Sí | Sí | Transversal | No | Pendiente | AUDITANDO |
| Configuración | Sí | Sí | Transversal | No | Pendiente | AUDITANDO |
| Auditoría | Sí | Sí | Transversal | No | Pendiente | AUDITANDO |
| Panel Dev | `/control` | Sí | Transversal | No | Pendiente | AUDITANDO |

**Ningún módulo está COMPLETADO.** “Auditoría transversal” significa inventario + hallazgos
iniciales; no reemplaza la auditoría funcional por módulo (pasos B y C del método).

## Unidades completadas

### U-0. Identificación de entorno (2026-11-23)

- 39 árboles revisados; Desktop 1.66.6 localizado y verificado (tag `v1.66.6`).
- Cloud identificado como monorepo separado (`apps/web`, `apps/api`, `packages/contracts`).
- Se creó un worktree dedicado en 1.66.6 para no tocar el árbol del dueño.
- Se documentaron las diferencias de versión y el estado de Git de cada candidato.
- **Sin cambios de código.**

### U-1. Inventario y auditoría inicial

- `00-INVENTARIO-MODULOS.md`: 26 entradas + módulos Cloud fuera del sidebar.
- `01-AUDITORIA-CLOUD.md`: arquitectura, seguridad, hallazgos AC-1…AC-10.
- `02-AUDITORIA-DESKTOP.md`: arquitectura, métricas, hallazgos DC-1…DC-14.
- `03-MATRIZ-DEPENDENCIAS.md`: grafos, código compartido y riesgo.
- **Sin cambios de código.**

### U-2. Línea base Desktop 1.66.6 (2026-11-23)

- `npm ci` (411 paquetes) + `npm run rebuild` (Electron 41.7.1).
- `release:check`: OK, 59 módulos del main cubiertos.
- `verify:packaging`: OK. `verify:marker`: falso positivo conocido en prosa de `clientes.js`.
- `npm test` suite por suite: **52 PASS · 0 FAIL**.
- Suites extra de la compuerta: **14 PASS · 2 FAIL** preexistentes por fecha UTC/local
  (`test:desktop-ecf`, `test:control-report`); ver `06-PRUEBAS-REGRESION.md`.
- `npm audit`: 15 vulnerabilidades (9 altas).
- **Sin cambios de código de producto.**

### U-3. F1 — Contrato IPC y sidebar protegidos

- **Archivos:** `scripts/test-ipc-contract.js`, `scripts/test-sidebar.js`, `package.json`.
- **Objetivo:** detectar canales preload sin handler (incluidos los dinámicos
  `cloudDirect:${name}`), módulos del renderer sin cargar, y cambios no intencionales en las 26
  entradas del sidebar, sus rutas y sus guards de superadmin/TECH.
- **Resultado:** ambos en verde.
  - 458 canales del preload cubiertos (461 handlers estáticos + 2 prefijos dinámicos).
  - 46 módulos del renderer cargados.
  - Sidebar: 26 admin / 23 cajero, todas las entradas con `case`, Auditoría y Panel Dev solo
    bajo superadmin, Servicio atado a TECH y Conduces oculto en TECH.
- **Decisión pendiente:** si estas dos pruebas también entran en `test:tech-readiness`
  (hoy están en `npm test`).

### U-4. F2 — Fecha de negocio (aprobado por el dueño)

- **Archivos:** `src/js/business-dates.js` (nuevo), `lib/dates.js`, `src/js/data.js`,
  `src/index.html`, POS, caja, contabilidad, dashboard, conduce, envíos, gastos, importación,
  inventario, plantillas, reportes, superadmin, vehículos, ventas, excel, experience, `main.js`,
  `database.js`, `versioning.js`, `salespeople-repo`, `system-doctor`, 5 arneses de prueba,
  `scripts/test-business-dates.js` (nuevo), `package.json`.
- **Objetivo:** una sola fecha de negocio (`America/Santo_Domingo`) para main y renderer; corregir
  DC-1 sin reescribir documentos históricos.
- **Diseño:** motor UMD compartido; `todayStr()`/`nowStr()` delegan; `today()` del renderer usa la
  misma fuente; timestamps de auditoría siguen en UTC.
- **Pruebas:** `test:business-dates` PASS; los dos fallos nocturnos (`desktop-ecf`,
  `control-report`) ahora pasan; **72/72 suites** (52 de `npm test` + 16 extra de compuerta +
  `release:check` + las nuevas) en verde.
- **Riesgo residual:** los filtros SQL `date('now','localtime')` dependen de la zona del sistema
  operativo; en máquinas configuradas en RD coinciden. Parametrizarlos queda como pendiente.

## Próxima acción concreta

1. Confirmar B-2 (destino Desktop): los cambios están en `refactor/arquitectura-1.66.6`.
2. Iniciar F0 Cloud en la rama autorizada `ec1ae9d`: worktree, `npm ci`, lint, typecheck, test y
   build. La integración RLS sigue bloqueada por B-3 (PostgreSQL).
3. Decidir si `test:ipc-contract`, `test:sidebar` y `test:business-dates` quedan en la compuerta
   (hoy `business-dates` ya está; las otras dos están en `npm test`).
4. Continuar F3 (Impresión → Inventario → Clientes → Compras) cuando B-2 esté confirmado.

## Bloqueos activos

- **B-1** rama Cloud sin confirmar.
- **B-2** confirmación del destino Desktop (rama `refactor/arquitectura-1.66.6`).
- **B-3** base PostgreSQL para pruebas RLS de Cloud.
