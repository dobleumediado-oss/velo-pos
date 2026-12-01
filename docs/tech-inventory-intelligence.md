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

## Matriz inicial por fases — Desktop y Cloud

Esta matriz es un punto de partida de la auditoría; «parcial» no implica que
todas las reglas y pruebas del prompt estén completas.

| Área | Estado | Evidencia y trabajo pendiente |
| --- | --- | --- |
| Fundamentos Desktop | Parcial | `versioning.js` contiene sucursales y unidades serializadas; falta integrar disponibilidad y movimientos por sucursal, terminal y migración segura del stock existente. |
| Fundamentos Cloud | Parcial | Prisma contiene sucursales, almacenes, niveles y unidades; los traslados nuevos requieren revisión de concurrencia con ventas y reservas antes de darlos por terminados. |
| Experiencia y tabla | Parcial | Desktop tiene alertas de bajo stock; Cloud tiene selector local de columnas. Faltan vistas, filtros y paginación del alcance solicitado. |
| Dispositivos | Parcial | Desktop registra y consulta unidades; faltan contrastar atributos, transiciones, ficha y trazabilidad con cada requisito. |
| Inteligencia | Parcial | Hay alertas deterministas de stock en Desktop; faltan análisis financiero, antigüedad, rotación y recomendaciones completas. |
| Operaciones avanzadas | Por auditar | Existen flujos de conteo y unidades; se debe contrastar cada operación con los requisitos y permisos antes de considerarla completa. |
| Validación y publicación | Pendiente | Windows y Sandbox del commit final, compilación estándar Cloud y aprobación específica de publicación. |
