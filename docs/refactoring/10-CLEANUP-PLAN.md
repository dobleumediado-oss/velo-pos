# 10 — Plan de limpieza y arquitectura modular

> Regla: primero limpiar, después organizar, luego validar. Cada unidad conserva contratos y se
> prueba antes de continuar. No se crean carpetas vacías ni capas que solo deleguen.

---

## 1. Arquitectura objetivo Desktop

```
src/main/
  repos/                 ← repositorios de dominio (extraídos de database.js)
    fixed-assets-repo.js ✔ (piloto)
    conduce-repo.js
    crm-repo.js
    accounting-repo.js
    bank-recon-repo.js
    …
  ipc/                   ← registro y handlers por dominio (fase posterior)
    register.js
    handlers/
      accounting.js
      cash.js
      sales.js
      customers.js
      inventory.js
  services/              ← infraestructura del main (fase posterior)
    backup.js
    printing.js
    updater.js
  (lo existente se conserva: business-context, net-*, pdf, excel, system-doctor…)
database.js              ← conexión, esquema base y re-export de repos
main.js                  ← composición: init + llamada a registerHandlers(deps)
```

### Contrato de repositorio

```js
function createXRepo({ getDb, audit, ...deps }) {
  const db = getDb;               // nunca una conexión global capturada
  return { /* métodos con nombres de dominio */ };
}
module.exports = { createXRepo };
```

- Sin acceso a variables de `database.js` distintas de las inyectadas.
- Las migraciones siguen en `versioning.js` (aditivas).
- Las firmas públicas (`repo.getAll()`, etc.) no cambian.

### Renderer (objetivo incremental, sin bundler)

```
src/js/
  core/            ← solo si se demuestra necesario: fechas, escape, formatos
  <módulo>.js      ← una pantalla/responsabilidad
```

No se mueve `data.js` todavía: su orden de carga es un contrato global. Las utilidades puras se
extraen cuando haya una prueba que demuestre equivalencia.

## 2. Arquitectura objetivo Cloud (no ejecutada)

```
apps/web/src/features/<módulo>/
  components/  hooks/  api/  schemas/
apps/api/src/services/<dominio>.ts
apps/api/src/routes/<dominio>.ts
packages/contracts/  ← reglas puras compartidas
```

- Páginas delgadas; la lógica de datos en hooks/servicios.
- No crear un paquete compartido Desktop/Cloud hasta que una regla necesite una sola fuente.
- Se ejecutará en un worktree limpio desde `ec1ae9d`, nunca en el checkout sucio.

## 3. Orden de unidades

### Fase C0 — Auditoría y métricas (✔)

- Métricas antes, duplicados, funciones sin referencia, dependencias.
- Resultado en `09` y `12`.

### Fase C1 — Eliminación segura (✔ parcial)

- 7 funciones muertas eliminadas (257 líneas).
- Verificación: 72/72 + suites afectadas.

### Fase C2 — Repositorios de dominio (en curso)

1. `fixedAssetsRepo` → `src/main/repos/` ✔
2. `conduceRepo` → `src/main/repos/` ✔ (529 líneas, `test:conduce-repo`)
3. `crmRepo` → `src/main/repos/` ✔ (715 líneas, `test:crm`)
4. `bankReconRepo` / `deliveriesRepo` (siguiente)
5. `accountingRepo` (mayor riesgo; después de C3)
6. `salesRepo` (último; núcleo transaccional)

Cada uno: fábrica, re-export en `database.js`, prueba unitaria de cálculos puros, prueba de
integración con SQLite temporal y suite general.

### Fase C3 — Handlers de `main.js`

- **Piloto completado:** `assets:*` (7 canales) y `financial:*`/`bank:*` (17 canales) en
  `src/main/ipc/handlers/`; `test:ipc-contract` audita main + handlers.
- Siguiente: caja, clientes, inventario, ventas.
- `src/main/ipc/register.js` centraliza `ipcMain.handle`, errores y sesión (aprobación aparte).

### Fase C4 — `pos.js`

Orden: carrito/cálculos → pagos → documentos → impresión. Cada extracción con pruebas de POS y
sin cambiar el contrato de `window.api`.

### Fase C5 — Duplicaciones puras

- **Hecho:** `_isLoopback` → `lib/network-addresses.js`; 6 helpers de usuario → `sessionUser()`.
- Pendiente: `round2` de `system-doctor`/`equiparts-import` (solo con equivalencia demostrada).
- Pendiente: escapes HTML (primero los que **no** escapan apóstrofos).
- `_posRound2`/`ventasRound2` y `_posTaxable`/`ventasTaxable`: conservar hasta actualizar los
  arneses que dependen de su ubicación.

### Fase C6 — Cloud

- Worktree limpio desde `ec1ae9d`.
- Extraer hooks/componentes de `pos/page.tsx`, `catalog/page.tsx`, `service/page.tsx`.
- Servicios API grandes (`sales.ts`, e-CF) solo con pruebas de integración.

## 4. Criterios de aceptación por unidad

1. Eliminaciones: referencia cero en producción, tests, docs y plantillas.
2. Extracciones: mismas firmas, mismas consultas, mismos totales.
3. `release:check` + suites del dominio + suite general en verde.
4. Sin cambios fiscales, de permisos ni de contratos IPC/API.
5. Métricas actualizadas en `12` y progreso en `11`.

## 5. Qué no se hará

- Trasladar líneas sin reducir duplicación (no cuenta como mejora).
- Borrar validaciones “repetidas” de permisos sin analizar capas.
- Mover `data.js`, migraciones o `versioning.js` en bloque.
- Tocar Cloud en el checkout con 49 cambios.
- Introducir bundler/TypeScript en Desktop.
