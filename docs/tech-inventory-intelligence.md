# Inteligencia de inventario — VELO TECH POS Desktop

La pantalla de inventario resume las referencias, unidades físicas, productos
agotados y productos que están en o por debajo del mínimo configurado. Las
alertas abren el filtro correspondiente para revisar los artículos afectados.

Los indicadores se calculan desde la existencia efectiva que ya entrega el
catálogo, incluida la existencia por IMEI/serial. No escriben datos ni estiman
costos, precios o ganancias.

## Alcance de este cambio

Este módulo agrega orientación operativa al inventario existente. No cambia el
stock guardado, las ventas, compras, reservas ni movimientos. Los traslados
entre sucursales y la asignación de terminales siguen pendientes de portar a
esta rama v1.67.0.

## Verificación

`node scripts/test-inventory-intelligence.js` comprueba conteos, mínimos,
existencia serializada efectiva y respuestas vacías.

## Matriz de auditoría (1 dic 2026, con evidencia)

Estados: **F** existente y funcional · **M** existe pero necesita mejoras · **P** parcial · **N** no implementado · **B** bloqueado por dependencia real.

### Desktop — inventario por sucursal (sin activar; no hay migración ni pantalla de apertura)

| Escritor / flujo | Estado | Evidencia |
| --- | --- | --- |
| Apertura (`openBranchStock`) y reconciliación de reservas | P | `test:inventory-branch-opening`. Existe solo como librería; sin UI ni migración registrada. |
| Ajuste manual | F (en modo sucursal) | `products:adjustStock` resuelve sucursal por terminal en el servidor. |
| Venta fungible + cobro de orden de preventa | F (en modo sucursal) | `test-inventory-branch-sales.js`: baja saldo de la sucursal de la caja, consume reserva, revierte la venta si la terminal no tiene sucursal. |
| Orden de cobro (reserva) | F (en modo sucursal) | Reserva registrada por sucursal; disponibilidad por sucursal; misma prueba. |
| Compras (recepción fungible) | F (en modo sucursal) | Misma prueba. |
| Devoluciones, anulación de devolución/venta, eliminar cotización | F (en modo sucursal) | `test-inventory-branch-returns.js` + conexión de cotización; las salidas históricas sin sucursal se rechazan, nunca se inventan. |
| Correcciones de factura | P | Conectado a la sucursal de la salida original (`test:sale-corrections` 189 OK sin modo sucursal). **Sin prueba específica en modo sucursal.** |
| Conteo físico | B | Bloqueado a propósito en modo sucursal (escribe stock global). Falta conteo por sucursal. |
| Importación histórica con existencias | B | Bloqueada en modo sucursal; usar recepción de compra. |
| Reservas de taller (nuevas) | N | Las reservas de servicio no registran sucursal al crearse; el modo sucursal bloquearía salidas de ese producto. Pendiente. |
| Equipos serializados (venta, compra, devolución, traslado) | N | `applyBranchStockDelta` rechaza serializados; solo existe la apertura por unidad. |
| Traslados entre sucursales en Desktop | N | Solo en Cloud. |
| Pantalla/flujo de apertura y asignación terminal→sucursal | N | Existe la función, sin UI. |

### Cloud (rama `codex/tech-inventory-intelligence-cloud`, commit 251b3d7)

| Área | Estado | Evidencia |
| --- | --- | --- |
| Almacenes y niveles (`Warehouse`, `InventoryLevel`) | F | `schema.prisma`; reservas de preventa y taller se descuentan por almacén. |
| Traslados fungibles y serializados | M | `POST /inventory/transfers` con bloqueo de filas, auditoría y permisos; **no probados en esta sesión** (el worktree no tiene dependencias ni Postgres). |
| Tabla inteligente de catálogo | P | Selector de columnas (251b3d7). Faltan vistas guardadas, filtros, paginación del servidor y datos de inteligencia. |
| Ficha de dispositivos, inteligencia, reposición | P/N | Sin auditar en detalle; no se tocó. |

### Resto de fases del prompt

El texto completo del prompt de la iniciativa no estaba en el mensaje ni en el repositorio; solo se contó con la lista de requisitos del relevo. Experiencia de inventario, ficha de dispositivos, inteligencia financiera y reposición quedan **sin comenzar** hasta que el modelo por sucursal esté completo, como se acordó.

## Verificación

`npm run test:inventory-branch-opening` (apertura, concurrencia, esquema, devoluciones y ventas/cobro/compras) y `npm run test:inventory-intelligence`.
