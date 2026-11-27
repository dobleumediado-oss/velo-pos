# 02 — Auditoría Desktop (VELO POS / VELO TECH 1.66.6)

> Fuente: tag **v1.66.6** (`a2e7e61`, 2026-11-22), rama `claude/fase-a-licencias-ecf`.
> Worktree de trabajo: `refactor/arquitectura-1.66.6` (creado desde el tag).
> Árbol limpio al crear el worktree. No se modificó el árbol del dueño.
> `npm ci` y `npm run rebuild` ejecutados en este worktree; las suites aún no se ejecutaron.

---

## 1. Stack y arquitectura

| Componente | Valor verificado |
|---|---|
| Runtime | Electron `41.7.1` (AGENTS.md todavía dice “Electron v29”) |
| Base | SQLite `better-sqlite3` 12.11.1, WAL, `foreign_keys ON` |
| IPC | `contextIsolation:true`, `nodeIntegration:false`, preload con whitelist |
| Renderer | JS vanilla, 46 archivos, sin build step ni módulos |
| Migraciones | 82 entradas en `MIGRATIONS`, tabla `db_migrations` |
| Pruebas | 79 scripts `test-*.js`, 99 scripts npm |
| Lint/Typecheck | **no existen** |

### Tamaños

| Archivo | Líneas |
|---|---:|
| `database.js` | 15.804 |
| `main.js` | 10.767 |
| `src/js/pos.js` | 5.348 |
| `src/js/ventas.js` | 4.699 |
| `src/js/config.js` | 3.170 |
| `src/js/clientes.js` | 3.104 |
| `versioning.js` | 3.061 |
| `src/js/inventario.js` | 2.849 |
| `src/js/print.js` | 2.441 |
| `src/js/caja.js` | 2.352 |
| `preload.js` | 693 |

- **463** handlers `ipcMain.handle`.
- **795** referencias a `requestUserId` en `main.js`.
- **545** usos de `innerHTML` en el renderer.
- **662** manejadores `onclick="…"` generados en plantillas.
- **57.086** líneas en `src/js/`.

## 2. Flujo crítico (verificado en código, no ejecutado)

```
sidebar (app.js) → routeTo → render<Módulo>(el)
  → window.api.<dominio>.<acción>          (preload.js)
  → ipcMain.handle('<dominio>:<acción>')   (main.js)
  → <dominio>Repo.<método>()               (database.js)
  → SQLite (transacción) → auditoría
  → print.js / PDF / Excel cuando aplica
```

Venta: `pos.js` → `sales:create` → `salesRepo.create` en una transacción (venta, ítems, pagos,
caja, CxC, NCF, auditoría). Los hooks contables corren después y son recuperables.

## 3. Hallazgos

### CRÍTICO

#### DC-1. La fecha de negocio sigue en UTC (el defecto aprobado no está en 1.66.6)

Evidencia verificada en el tag:

- `src/js/data.js:932` → `const today = () => new Date().toISOString().split('T')[0];`
- `lib/dates.js:9-11` → `todayStr()` usa `toISOString()`.
- El POS toma la fecha por defecto de `today()` y la guarda en la venta.
- Los reportes SQL usan `date('now','localtime')`.

Impacto: en RD (UTC-4), de 20:00 a medianoche, la venta y la caja nacen fechadas al día
siguiente. Es el mismo defecto C-1 ya corregido y aprobado en el trabajo previo (motor
`src/js/business-dates.js`). **No se aplicó en este worktree**: requiere una unidad de
refactorización y aprobación para portarlo a 1.66.6.

**Confirmación en la línea base:** `test:desktop-ecf` y `test:control-report` fallaban a las 21:20
AST porque el documento guardaba `2026-11-23` (local) y la prueba esperaba `todayStr()` =
`2026-11-24` (UTC). Era el defecto activo, no una regresión nueva.

> **Corregido en F2 (2026-11-23, aprobado por el dueño).** Motor único
> `src/js/business-dates.js` (`America/Santo_Domingo`); `todayStr()` y `today()` devuelven la
> fecha de negocio; documentos históricos intactos. Las dos suites volvieron a verde y la corrida
> final quedó 72/72.

### ALTO

#### DC-2. Monolitos y responsabilidades mezcladas

`main.js` (10.767) registra handlers, ventana, red, updater, backups y servicio Windows.
`database.js` (15.804) mezcla esquema, migraciones históricas y ~36 repositorios.
`pos.js` (5.348) y `ventas.js` (4.699) contienen varias pantallas y flujos.

#### DC-3. Identidad por `requestUserId` del renderer

795 referencias. Los handlers resuelven permisos consultando el id que envía el renderer; no hay
sesión anclada al `webContents`. Mismo patrón que el hallazgo A-1 del trabajo previo. Requiere
decisión de arquitectura (P-2 del plan anterior) y pruebas de permisos.

#### DC-4. Escape HTML inconsistente y CSP con `unsafe-inline`

545 `innerHTML`, 662 `onclick` inline y ~20 helpers de escape con contratos distintos (algunos no
escapan apóstrofos). La CSP lo permite explícitamente. No se demostró un XSS explotable; es
superficie de riesgo y deuda de mantenibilidad.

#### DC-5. Una migración fallida no se hace visible

`runMigrations()` registra el error y continúa. La app puede arrancar con esquema parcial sin
avisar al usuario. Hay `system-doctor` para diagnóstico, pero no se alimenta del fallo.

#### DC-6. Dependencias vulnerables

`npm audit` en 1.66.6: **15 vulnerabilidades (9 altas, 6 moderadas)**. Incluye `electron 41.7.1`,
`electron-updater 6.8.3`, `js-yaml` y `fast-uri`. No se corrigió: afecta el canal de release.

### MEDIO

- **DC-7.** Renderer global: 46 scripts cargados por orden; sin imports ni fronteras.
- **DC-8.** Convenciones UTC/local mezcladas en columnas de auditoría.
- **DC-9.** `renderAuditoria` vive en `wizard.js`, no en un módulo de auditoría.
- **DC-10.** `comisiones.js` (68 líneas) concentra HTML y lógica en líneas muy largas; difícil de
  revisar, aunque funcional.
- **DC-11.** 79 scripts de prueba sin runner, cobertura ni una lista única compartida entre local
  y CI.

### BAJO

- **DC-12.** AGENTS.md dice Electron v29; el runtime real es 41.
- **DC-13.** `_boot.js` de desarrollo con temporizador fijo.
- **DC-14.** Helpers duplicados: `_currentUser`, `round2`, formateo de moneda.

## 4. Diferencias con Cloud (resumen)

| Aspecto | Desktop | Cloud |
|---|---|---|
| Persistencia | SQLite local por negocio | PostgreSQL + RLS por tenant |
| Identidad | `requestUserId` del renderer | cookie HttpOnly + sesión en API |
| Módulos | 14 flags + vertical | 36 `moduleKeys` + edición + entitlement |
| Offline | Sí, por diseño | PWA; no offline operativo completo |
| Impresión | local/térmica/PDF | Bridge + navegador |
| Multi-negocio | archivos de BD separados | tenants aislados en una BD |
| Fiscal | NCF/e-CF local | e-CF 31/32 base; faltan flujos |

## 5. Línea base Desktop

Ejecutado:

- `npm ci` → 411 paquetes.
- `npm run rebuild` → `better-sqlite3` para Electron 41.7.1.
- `npm audit` → 15 vulnerabilidades.

Pendiente de ejecutar (siguiente unidad):

```bash
npm run release:check
npm run test:tech-readiness
npm test
```

**Resultado de la línea base final (tras F2):** `npm test` → **54 PASS · 0 FAIL**; suites extra de
la compuerta → **17 PASS · 0 FAIL**; total **72/72 validaciones en verde**. Incluye
`desktop-ecf` y `control-report`, que fallaban de noche antes del motor de fechas.
