# 09 — Auditoría de limpieza estructural

> Fase especial de limpieza (prioridad sobre la refactorización funcional).
> Desktop: 1.66.6 (`a2e7e61`), worktree `refactor/arquitectura-1.66.6`.
> Cloud: `ec1ae9d`, **solo lectura** (sin worktree limpio todavía).
> F2 confirmada antes de empezar: **72/72 validaciones en verde**.

---

## 1. Método

1. Inventario de archivos propios (sin `node_modules`, vendor, builds ni tests).
2. Conteo de líneas, archivos, funciones y archivos >500/>1,000.
3. Detección de funciones sin referencia por nombre (texto completo del proyecto,
   incluyendo plantillas `onclick` y tests), seguida de verificación manual.
4. Detección de cuerpos de función duplicados (normalizados).
5. Búsqueda de imports desestructurados sin uso, comentarios de código y dependencias sin uso.
6. Clasificación: **SEGURA Y VERIFICADA**, **PROBABLEMENTE INNECESARIA**, **CONSERVAR**.
7. Eliminación solo del primer grupo, con pruebas después de cada unidad.

> Limitación: no hay análisis AST en el proyecto. La detección es textual + verificación manual;
> por eso una función con cero referencias no se borra si puede invocarse por nombre dinámico,
> objeto, test o documentación.

## 2. Código eliminado (SEGURO Y VERIFICADO)

| Archivo | Función | Líneas | Evidencia |
|---|---|---:|---|
| `src/js/data.js` | `getSales` | 12 | solo definición; sin tests, docs ni llamadas |
| `src/js/importar.js` | `mostrarConfirmacionMapeo` | 3 | wrapper de una línea; `mostrarVistaPrevia` se usa directamente |
| `src/js/vehiculos.js` | `_parseMICMPrices` | 30 | parser MICM sin ninguna referencia |
| `src/js/vendedores.js` | `_venModeLabel` | 7 | helper sin uso (Comisiones usa su propio `_comMode`) |
| `src/js/pos.js` | `cbrToggleCredito` | 3 | wrapper sin uso; `cbrTogglePago` se usa directo |
| `src/js/pos.js` | `_posSendWhatsApp` | 31 | flujo viejo; el vigente es `_posSendWhatsAppPDF` |
| `src/js/pos.js` | `previsualizarFactura` | 171 | vista previa fiscal antigua sin referencias; el flujo real usa `print.js` |

**Total eliminado: 257 líneas.** Se actualizaron imports/llamadas solo donde existían; no se tocó
ninguna regla de negocio. Verificación final: **74/74 validaciones en verde**.

### U-C2. Repositorios de dominio

| Repositorio | Origen | Destino | Líneas | Prueba |
|---|---|---|---:|---|
| Activos fijos | `database.js` | `src/main/repos/fixed-assets-repo.js` | 157 | unitaria + integración |
| Conduces | `database.js` | `src/main/repos/conduce-repo.js` | 529 | `test:conduce-repo` |
| CRM Cerebro | `database.js` | `src/main/repos/crm-repo.js` | 715 | `test:crm` |

- Contratos: `createXRepo({ getDb, ...deps })`; mismos métodos y firmas.
- `database.js`: **15.804 → 14.459** líneas.
- Handlers sin cambios: `main.js` sigue consumiendo los mismos repos.

### U-C3. Handlers del main por dominio (piloto)

| Módulo | Canales | Destino | Líneas |
|---|---|---|---:|
| Activos fijos | 7 | `src/main/ipc/handlers/assets.js` | 51 |
| Bancos/conciliación | 17 | `src/main/ipc/handlers/banking.js` | 174 |

- `main.js`: **10.767 → 10.581** líneas; mismas respuestas, permisos y normalización.
- `test:ipc-contract` ahora escanea `main.js` **y** `src/main/ipc/handlers/*.js`.

### U-C4. Duplicados puros eliminados

| Duplicado | Copias | Acción |
|---|---:|---|
| `_isLoopback` | 2 | movido a `lib/network-addresses.js` |
| `_cajaUser`…`_vUser` | 6 | una sola `sessionUser()` en `data.js` |

- Grupos duplicados: **15 → 13**.
- Conservados con motivo: `round2` (semántica distinta), escapes HTML (apóstrofos),
  `tableExists` (conexiones distintas), `ventasRound2`/`_posRound2` (tests dependen de su ubicación).

## 3. Código conservado y por qué

| Elemento | Clasificación | Motivo |
|---|---|---|
| `ventasCreateSaleWithRecovery` | CONSERVAR | `test-payment-ui-resilience.js` la invoca por propiedad (`cancelContext.…`), no por llamada textual |
| `invTotal` | CONSERVAR | `test-additional-charges.js` localiza el bloque por su nombre para verificar `calcTotals` |
| `activePaymentsForSale`, `openPaymentsForSale` | CONSERVAR | flujo de abonos/correcciones; alto riesgo, requiere auditoría funcional |
| `ventasPrintGeneratedCorrectionDocument` | CONSERVAR | documentos de corrección; no se borra sin flujo probado |
| `openCambioPasswordModal`, `wizardSkipPassword` | CONSERVAR | autenticación/onboarding; verificación pendiente |
| `_launchBusinessWorker` | CONSERVAR | falso positivo: se pasa como `launchWorker` en un objeto |
| `jsbarcode` (devDependency) | CONSERVAR | el runtime usa `src/vendor/jsbarcode`; el paquete documenta/regenera el asset |
| `qrcode-generator` | CONSERVAR | usado por `test-pdf-compatibility` y `test-desktop-ecf` |
| `date('now','localtime')` en SQL | CONSERVAR | correcto en máquinas con zona RD; parametrizarlo es una unidad aparte |

## 4. Duplicaciones detectadas

> **Estado tras la ronda:** se eliminaron 2 grupos (6 helpers de usuario y `_isLoopback`).
> Quedan **13 grupos**; los siguientes se abordan con prueba de equivalencia.

15 grupos exactos al inicio. Los de mayor valor:

1. **6 copias** de `_cajaUser` / `_cndUser` / `_cfgUser` / `_eUser` / `_sUser` / `_vUser`.
2. **3 copias** del escape de 4 caracteres: `posEscHtml`, `_repEsc`, `ventasEsc`
   (ninguna escapa apóstrofos).
3. **3 copias** de opciones de recibo en `printing-center.js`.
4. **3 copias** de `tableExists` (`sale-corrections-repo`, `equiparts-import`, `ncf-sequences`).
5. **2 copias** de `_isLoopback` (`net-server`, `server-service`).
6. **2 copias** de `round2` (`system-doctor`, `equiparts-import`).
7. Pares menores: `_posRound2`/`ventasRound2`, `_posTaxable`/`ventasTaxable`,
   `_cajaEsc`/`_nomEsc`, `cfNormalizePhone`/`normalizeCustomerPhone`.

**Decisión:** no se unifican aún. Cada grupo requiere demostrar equivalencia exacta (algunos
difieren en `Number.EPSILON`, apóstrofos o alcance). Se harán por unidad, empezando por las puras.

## 5. Imports, exports y comentarios

- **Imports desestructurados sin uso:** 0 detectados en el análisis textual.
- **Comentarios de código:** 39 coincidencias, todas **prosa** (explicaciones que empiezan con
  `// users(...)`, `// getOpen(...)`, etc.). **No se encontraron bloques de código comentado**.
- **Dependencias declaradas:** 8; todas usadas por runtime o pruebas. No se eliminó ninguna.
- **Exports no usados:** no se encontró un export huérfano verificable; los repos se consumen por
  `main.js` y los helpers por el renderer/tests.

## 6. Archivos gigantes (estado)

| Archivo | Antes | Después | Cambio |
|---|---:|---:|---|
| `database.js` | 15.804 | 14.459 | **−1.345** (3 repositorios extraídos) |
| `main.js` | 10.767 | 10.581 | **−186** (2 dominios IPC extraídos) |
| `src/js/pos.js` | 5.348 | 5.142 | **−206** (funciones muertas) |
| `src/main/sale-corrections-repo.js` | 2.712 | 2.712 | sin cambios |
| Cloud `pos/page.tsx` | 1.226 líneas | 1.226 | no se tocó |

## 7. Riesgos de la limpieza

- Una función “sin referencias” puede ser API de consola/plugin; por eso solo se borraron las que
  no aparecen en tests, docs ni plantillas.
- `previsualizarFactura` estaba documentada como punto histórico de un bug fiscal; el documento
  histórico se conserva, el código muerto se retiró.
- El análisis no es AST: antes de borrar en la siguiente unidad se repetirá la verificación.
