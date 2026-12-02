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

## Permiso «Ver costos y márgenes» (`ver_costos`)

- **Quién ve costos:** `admin` y `superadmin` siempre. Un cajero solo con permiso individual `ver_costos` (se activa en la misma pantalla de permisos por usuario) o, si no tiene política propia, cuando ya administraba inventario (así nadie pierde lo que veía). Sin identidad válida: no.
- **Dónde se aplica (servidor):** `products:getAll`, `productUnits:listForProduct`, `productUnits:findByImei` y `products:getPriceHistory` devuelven costos, valor de inventario y variaciones de costo como `null` (nunca `0`). `products:update` conserva el costo actual si el usuario no puede verlo.
- **Ventas:** si el cliente no conoce el costo (viene 0), el servidor usa el costo del producto fungible; en equipos serializados ya salía de la unidad. Así ocultar costos no deja el costo de venta en cero.
- **Interfaz (`inventario.js`):** valor de inventario, margen, columna de costo, historial y vista de entrada muestran 🔒 o se omiten. La pantalla es una ayuda; la protección es la del servidor.
- **Código:** `lib/user-operational-permissions.js` (`canViewCosts`), `lib/cost-redaction.js`, `src/main/ipc/handlers/catalog-read.js`. Prueba: `npm run test:cost-permission`.
- **Fugas conocidas, NO cubiertas:** reportes y exportaciones con márgenes, compras (costos de órdenes), ventas/facturas (`unit_cost` de líneas), contabilidad y dashboard. Un usuario con acceso a esos módulos puede seguir viendo costos por ahí. Además el servidor confía en el `requestUserId` que envía el renderer (patrón actual de toda la app); lo ideal sería derivarlo de la sesión de main.

## Activación del inventario por sucursal (procedimiento)

1. Solo administrador, solo VELO TECH POS. Inventario → «Sucursales».
2. La pantalla muestra: existencias a mover (productos y equipos), inconsistencias que bloquean (reservas mayores que la existencia), reservas vigentes y terminales conocidas.
3. Se elige la sucursal principal (activa) y se escribe `ACTIVAR`. El servidor guarda un respaldo completo y, en una sola transacción: crea saldos y equipos en esa sucursal, asigna las reservas vigentes y las terminales conocidas a ella, verifica producto por producto y equipo por equipo, y deja auditoría. Si algo falla, no queda nada a medias.
4. Facturas y movimientos anteriores **no** se asignan a ninguna sucursal; devolver o anular un equipo vendido antes de activar se rechaza (no hay ubicación verificable).
5. **Reversa:** cerrar la app en todas las terminales y restaurar el respaldo `velo_pre_sucursales_*.db` (pierde lo operado desde la activación).

## Ciclo de vida de equipos (13 estados)

- **Diseño:** `product_units.status` (5 valores, con CHECK) sigue mandando sobre la disponibilidad comercial —venta, conteo y POS—, porque reescribir esa tabla va contra las reglas del proyecto. La migración `1.67.2-unit-lifecycle` solo añade `lifecycle_state` (opcional, sin rellenar en equipos existentes) y la tabla `product_unit_events`. El estado efectivo (`lib/unit-lifecycle.js`) sale de ambos; si discrepan, manda el estado antiguo.
- **Estados internos** (recibido, pendiente de inspección, en diagnóstico, en acondicionamiento, en reparación, en transferencia, no comercializable, dado de baja) se proyectan como `servicio` en el estado antiguo: **no se pueden vender** ni cuentan como existencias. «En garantía» mantiene `vendido`.
- **Transiciones manuales** (tabla `TRANSITIONS`): `vendido`, `reservado`, `devuelto` y `en_transferencia` los producen la venta, la preventa, la devolución y el traslado; nunca se eligen a mano. Dar de baja exige administrador y es definitivo. Volver a «disponible» un equipo que ya salió en una factura exige administrador y un motivo de 10+ letras, y limpia el vínculo con esa venta (queda en el historial).
- **Seguridad de concurrencia:** el cambio es una sola actualización con comparación del estado leído; si el equipo cambió, se rechaza. Un equipo con orden de servicio abierta o marcado faltante en un conteo no se puede cambiar a mano.
- **Ingreso avanzado:** `productUnitsRepo.create({ initial_state: 'recibido' | 'pendiente_inspeccion' })` deja el equipo no vendible hasta inspeccionarlo; el registro rápido sigue siendo «disponible». Aún sin casilla en el asistente de ingreso.
- **Anular una venta** devuelve el equipo a «disponible» y lo registra; no crea unidades duplicadas.
- **Servicio técnico:** al cerrar una orden de un equipo que estaba en un estado interno, ese estado se conserva (antes caía en «vendido»).
- **IPC y pantalla:** `productUnits:lifecycle` y `productUnits:transition` (solo VELO TECH POS, administradores de inventario); botón «Estado» en la lista de equipos (`src/js/inventario-ciclo.js`). Pruebas: `npm run test:unit-lifecycle`, `npm run test:unit-lifecycle-ui`.

## Ficha 360° del equipo

- **Dónde:** Inventario → Equipos → botón «Ficha» (o «Ver ficha completa» al buscar por IMEI). Solo VELO TECH POS, solo administradores de inventario. IPC `productUnits:profile`; datos en `lib/unit-profile.js`; pantalla `src/js/inventario-ficha.js`.
- **Pestañas (todas con datos reales):** Resumen (estado, sucursal, proveedor, última venta, «Cambiar estado»), Especificaciones, Diagnóstico y reparaciones (órdenes de servicio del equipo), Costos y rentabilidad, Movimientos (cambios de estado y traslados), Garantía, Historial comercial (compra, trade-in y todas las ventas del IMEI) y Auditoría.
- **Costos:** solo si el usuario tiene «Ver costos y márgenes»; el servidor ni siquiera envía los montos. Se distingue beneficio **potencial** (sobre el precio de lista sin impuestos) de ganancia **realizada** (por venta, con el costo del momento). Margen = beneficio / precio neto; markup = beneficio / costo.
- **Sin inventar:** lo no registrado se muestra «—», nunca 0. No hay pestaña de fotografías ni documentos porque esa función no existe todavía.
- **Corrección hallada al hacerla:** al activar el inventario por sucursal, los equipos en taller o devueltos no recibían sucursal y después no se habrían podido vender; ahora la apertura también les asigna la sucursal principal (los vendidos no).
- **Pruebas:** `npm run test:unit-profile`, `npm run test:unit-profile-ui`.

## Motor financiero, antigüedad y rotación

- **Dónde:** `lib/inventory-finance.js` (solo lee). IPC `inventoryFinance:overview` (VELO TECH POS, administradores de inventario); pantalla `src/js/inventario-inteligencia.js` (botón «Inteligencia»). Pruebas: `npm run test:inventory-finance`, `npm run test:inventory-finance-ui`.
- **Fórmulas:** precio neto = precio / (1 + ITBIS) si el producto lleva impuesto; beneficio potencial = neto − costo registrado; margen = beneficio / neto; markup = beneficio / costo (son distintos). El costo es el registrado de adquisición: **no** incluye reparaciones ni gastos atribuibles. Lo potencial nunca se presenta como ganancia realizada.
- **Permisos:** sin «Ver costos y márgenes» el servidor no calcula ni envía capital, valor, márgenes, marcas, costos de antigüedad ni ventas bajo costo; sí envía conteos (referencias, unidades, sin rotación, antigüedad por equipo).
- **Referencias ≠ unidades:** referencias = productos con existencias; unidades = piezas por cantidad + equipos con IMEI disponibles.
- **Calidad de datos:** costo incompleto (existencias con costo 0), sin precio, margen negativo, sin margen. «Por debajo del margen objetivo» devuelve «información insuficiente» porque no hay un objetivo configurado; no se inventa uno.
- **Antigüedad:** por equipo con IMEI (días desde el ingreso; rangos 0-30, 31-60, 61-90, 91-180, más de 180). Los productos por cantidad no se controlan por lote: se declara información insuficiente en vez de estimarla.
- **Rotación (período 30–365 días):** ventas netas de devoluciones y sin facturas anuladas; velocidad por día, cobertura en días, sell-through, días desde la última venta, sin rotación, alta rotación y clasificación ABC (80/15/5 sobre ventas netas). Si el negocio tiene menos días de ventas que el período, se usan los días reales y se avisa. La rotación contable y el GMROI quedan como «información insuficiente» (no hay inventario promedio histórico).
- **Ventas bajo costo:** facturas del período con precio neto menor que el costo al vender; los regalos de oferta se excluyen.
- **Sucursales:** el motor admite filtrar existencias por sucursal; las ventas históricas no tienen sucursal y se cuentan completas. La pantalla aún no ofrece ese filtro.
- **Es solo lectura:** no cambia precios, costos ni existencias; las recomendaciones automáticas con estado (resolver/descartar) y la reposición siguen pendientes.

## Recomendaciones y reposición

- **Dónde:** Inventario → «Recomendaciones» (solo VELO TECH POS, administradores de inventario). `lib/inventory-recommendations.js`, `lib/inventory-replenishment.js`, IPC `inventoryRecs:list|update|replenishment`, pantalla `src/js/inventario-recomendaciones.js`. Migración aditiva `1.67.3` (tabla `inventory_recommendations`). Pruebas: `npm run test:inventory-recommendations`, `npm run test:inventory-recommendations-ui`.
- **Tipos (todas con datos reales):** precio bajo el costo, costo incompleto, sin precio, mayorista bajo el costo, capital inmovilizado, concentración por marca, agotado con demanda / reposición sugerida, stock bajo, exceso de inventario, candidato a liquidación, diagnóstico pendiente (equipo ≥ 3 días sin avanzar), IMEI con formato inconsistente (15 dígitos y Luhn) y conteo físico sin terminar (≥ 7 días).
- **Ciclo:** se recalculan al abrir el panel. Una recomendación nueva queda *abierta*; si la condición desaparece se cierra sola («ya no se cumple»); *descartada* (exige motivo) se respeta aunque la condición siga; *pospuesta* vuelve a abrirse al vencer; *resuelta* manualmente se reabre si la condición persiste. Una clave única evita duplicados.
- **Umbrales:** concentración por marca 50 % (`inventory_brand_concentration_pct`) y capital con más de 180 días 25 % (`inventory_aged_capital_pct`), editables en ajustes; sin pantalla propia todavía.
- **Permisos:** las recomendaciones que usan costos, márgenes o capital (y su impacto en RD$) solo se listan y se pueden gestionar con «Ver costos y márgenes». La reposición oculta el último costo sin ese permiso.
- **Reposición:** sugerido = ⌈ velocidad × cobertura deseada (30 días) + mínimo − disponible − compras pendientes ⌉, solo si hubo ventas en el período. Disponible = existencia − reservas de preventa y taller. **No** se sugiere comprar un agotado sin ventas ni un exceso. «Crear orden de compra» usa `purchases:create` (permiso del módulo Compras): queda *pendiente* de recepción y no cambia existencias.
- **Nada se ejecuta solo:** las recomendaciones nunca cambian precios, costos ni existencias.

## Tabla inteligente (Vista avanzada)

- **Dónde:** Inventario → pestaña «Vista avanzada» (solo VELO TECH POS, administradores de inventario). La tabla anterior y sus pestañas no cambian. `lib/inventory-query.js`, `lib/inventory-table-prefs.js`, IPC `inventoryTable:*`, pantalla `src/js/inventario-tabla.js`. Migración aditiva `1.67.4` (preferencias y vistas guardadas). Pruebas: `npm run test:inventory-table`, `npm run test:inventory-table-ui`.
- **El servidor decide:** busca (varios atributos, sin acentos ni mayúsculas; un producto aparece también al buscar el IMEI de cualquiera de sus equipos), filtra, ordena (los vacíos siempre al final) y pagina (25/50/100/200). A la pantalla solo llega la página visible.
- **Vistas:** *Productos*, *Equipos individuales* (IMEI, estado, batería, antigüedad, garantía, sucursal) y *Por modelo* (agrupada por marca y modelo).
- **Permisos:** sin «Ver costos y márgenes» no existen columnas, filtros, orden ni totales por costo, margen, beneficio o capital; el servidor los ignora aunque alguien los pida. Las columnas y filtros guardados se validan de nuevo en cada consulta.
- **Preferencias por usuario:** columnas, densidad, tamaño de página, orden, filtros y búsqueda se recuerdan; hasta 30 vistas guardadas con nombre por usuario (nadie ve ni borra las de otro).
- **Acciones masivas:** cambio de estado de equipos seleccionados (hasta 200) con motivo; cada equipo se valida por separado (orden de servicio abierta, transición no permitida…) y se informa cuántos cambiaron y cuántos no.
- **Exportación:** Excel con todas las filas del filtro y solo las columnas visibles y permitidas; queda auditada.
- **Datos:** `received_at`, `warranty_until`, proveedor, sucursal y estado salen de los registros; lo no registrado se muestra «—».

## Áreas del inventario (VELO TECH)

- **Navegación:** barra de 8 áreas sobre la pantalla de Inventario (`src/js/inventario-areas.js`); la tabla clásica, sus pestañas y todas las operaciones existentes se conservan dentro de **Resumen**. VELO POS (auto repuestos) no cambia: conserva su encabezado y no tiene áreas.
- **Qué abre cada área (sin duplicar módulos):** Resumen = métricas, alertas y tabla clásica · Dispositivos = Vista avanzada de equipos individuales · Accesorios e insumos = Vista avanzada de productos por cantidad · Servicios = módulo de Servicio técnico existente · Movimientos = libro nuevo · Reposición = reposición sugerida (en página) · Auditoría = conteo físico + historial de acciones · Inteligencia = indicadores (en página).
- **Movimientos y Auditoría** (`lib/inventory-ledger.js`, IPC `inventoryLedger:query`): movimientos de existencias y cambios de estado de equipos con usuario, motivo, sucursal y factura; historial de acciones del inventario. Búsqueda sin acentos, filtros por tipo y fechas, orden y paginación en el servidor. **Sin el permiso de costos el texto de auditoría con costos o importes se oculta** y no se puede deducir buscándolo.
- **Encabezado compacto:** búsqueda rápida (un número largo busca por IMEI), sucursal de la terminal (rojo si el modelo está activo y la terminal no tiene sucursal), «Alertas (n)» con las recomendaciones abiertas, «Accesorio o insumo», «Ingresar dispositivo» y un menú «Más operaciones» con Buscar IMEI, Descripciones, Entrada de mercancía, Mover categoría, PDF, Excel, Recomendaciones y Sucursales/traslados. El conteo físico pasó a **Auditoría**.
- **Pruebas:** `npm run test:inventory-ledger`, `test:inventory-areas-ui` y `test:inventory-integration-ui` (monta el `inventario.js` real en TECH y en VELO POS y falla si hay errores de consola). Todas están en la batería `npm test`.

## Reservas de equipos

- **Dónde:** ficha del equipo → «Reservar para un cliente» (equipo disponible) o «Ver reserva»; menú «Más operaciones» → «Reservas de equipos» (lista por estado). Solo VELO TECH POS; reservan y cancelan administradores de inventario y quienes venden (POS). `lib/unit-reservations.js`, IPC `unitReservations:create|cancel|list`, pantalla `src/js/inventario-reservas.js`. Migración aditiva `1.67.5`. Pruebas: `npm run test:unit-reservations`, `npm run test:unit-reservations-ui`.
- **Reglas (en el servidor):** cliente registrado y activo (no consumidor final ni cliente de paso); de 1 a 30 días (por defecto 3, ajuste `inventory_reservation_days`); solo equipos disponibles y no faltantes; **una sola reserva activa por equipo** (índice único en la base). El estado «reservado» no se cambia a mano.
- **Venta:** un equipo reservado solo se factura al cliente que lo reservó; a otro cliente o a consumidor final se rechaza con el nombre del cliente reservante. No hay saltos silenciosos: para venderlo a otra persona hay que **cancelar la reserva con motivo** (auditado). El POS ofrece al cliente elegido sus equipos reservados junto a los disponibles. Al facturar, la reserva pasa a «convertida».
- **Vencimiento:** una reserva vencida se libera sola (con su evento en la línea de tiempo) cuando alguien consulta, reserva o vende ese equipo; no depende de un proceso en segundo plano. Anular la venta devuelve el equipo a disponible.
- **Quién cancela:** quien la creó o un administrador/administrador de inventario, siempre con motivo.
- **Recomendación:** «Reserva por vencer» (24 h; alta si faltan 6 h o menos).
- **Lo que NO hace:** no registra depósitos ni movimientos de caja, y no reserva desde preventa/despacho de equipos.

## Etiquetas y QR internos

- **Dónde:** ficha del equipo → «Imprimir etiqueta»; Vista avanzada (Equipos) → seleccionar equipos → «Imprimir etiquetas» (hasta 200). `lib/unit-qr.js`, IPC `unitQr:labelData|resolve`, pantalla `src/js/inventario-etiquetas.js`. Pruebas: `npm run test:unit-qr`, `npm run test:unit-labels-ui`.
- **El QR:** `VELO-U1-<id>-<firma>`. Contiene solo el identificador del equipo y una firma de 8 caracteres calculada con un secreto propio de cada instalación (tabla `inventory_qr_secret`, que no sale al renderer). **No** incluye IMEI, costos, clientes ni datos del negocio. Un código alterado, de otro negocio o inventado se rechaza con el mismo mensaje «Código no reconocido».
- **Etiqueta:** QR vectorial, marca y modelo, variante, condición, batería, IMEI/serial, SKU y precio de venta (opcional). Los costos nunca se incluyen. Reutiliza el diseño, el perfil, la calibración y `printLabelBatch` del módulo de etiquetas; exige el mismo acceso que ese módulo (administradores, o cajeros habilitados) y la impresora de etiquetas elegida en el Centro de impresión (no usa la de facturas). Si la etiqueta no cabe en el medio, no imprime. Cada impresión se audita.
- **Lectura:** un lector físico escribe el código; se puede pegar o teclear en «Buscar IMEI» y en la búsqueda rápida del encabezado, y abre la ficha (requiere sesión y permiso de inventario).
- **Límites reales:** no verifiqué la impresión en una impresora real ni la lectura con un lector o cámara; no hay escaneo con cámara; el POS no reconoce el QR; y las etiquetas de productos por cantidad siguen sin QR.

## Importación de equipos

- **Dónde:** Inventario → «Más operaciones» → «Importar equipos (Excel/CSV)». Solo VELO TECH POS, administradores de inventario. `lib/unit-import.js`, IPC `unitImport:template|preview|confirm`, pantalla `src/js/inventario-importar.js`. Pruebas: `npm run test:unit-import`, `npm run test:unit-import-ui`.
- **Flujo:** descargar la plantilla (hoja de datos + hoja de instrucciones, sin columna de costo si no puedes verlos) → elegir el archivo (el selector lo abre el proceso principal; la pantalla nunca manda rutas) → **vista previa por fila** (listas, avisos, errores y modelos nuevos; nada se escribe) → confirmar. La confirmación usa exactamente lo previsualizado (token por usuario, vence a los 15 minutos).
- **Validación por fila:** marca y modelo obligatorios; IMEI de 15 dígitos con dígito verificador o serial (4–40 caracteres); condición (nuevo, usado, reacondicionado, consignación, especial), grado (A+, A, B, C), batería 0–100, costo y precio numéricos, fechas AAAA-MM-DD o DD/MM/AAAA, estado inicial (disponible, recibido, pendiente_inspeccion). **Duplicados**: repetidos dentro del archivo o ya registrados → error. Hasta 2,000 filas y 5 MB; .xlsx y .csv (coma o punto y coma, comillas, BOM).
- **Política de modelos:** un modelo existente (misma marca y modelo) se reutiliza y **nunca se modifica** (el precio del archivo se ignora con aviso). Un modelo nuevo solo se crea si el usuario marca «Crear modelos nuevos» y la fila trae precio mayor que cero. Si hay más de un modelo igual, error.
- **Costos:** solo se leen con «Ver costos y márgenes»; sin permiso la columna se ignora con aviso y los equipos quedan con costo 0 (aparecen como «costo incompleto»).
- **Errores:** por defecto, con errores no se importa nada; el usuario puede elegir «importar solo las válidas». La ejecución es una transacción: si algo falla (incluida una terminal sin sucursal), no queda nada, ni siquiera el modelo nuevo. Si otra persona crea el modelo entre la vista previa y la confirmación, se reutiliza.
- **Resultado y trazabilidad:** cada equipo entra con su evento de ingreso; la importación queda en la auditoría (equipos, modelos nuevos, filas omitidas y nombre del archivo). Proveedor: se enlaza por nombre si existe; si no, se importa sin proveedor con aviso.

## Registro avanzado de equipos

- **Dónde:** asistente «Ingresar dispositivo» (paso 2, sección plegable «Registro avanzado (opcional)») y la edición de «Detalles» del equipo; se ve en la ficha (Resumen y Especificaciones). `lib/unit-attributes.js`, `src/js/inventario-avanzado.js`. Migración aditiva `1.67.6` (columna `imei2` indexada y `extra_json`). Pruebas: `npm run test:unit-attributes`, `test:unit-advanced`, `test:imei-ui`.
- **Todo opcional:** el registro rápido no pide nada de esto ni guarda campos vacíos; lo que se deja en blanco queda sin registrar (no se inventa ningún dato).
- **IMEI secundario:** 15 dígitos con dígito verificador, distinto del principal, y **único frente a todos los IMEI principales, secundarios y seriales** (en ambos sentidos: un secundario no puede ser el principal de otro, ni un principal nuevo el secundario de otro). Se encuentra por «Buscar IMEI» y en la Vista avanzada (que también encuentra el producto).
- **Atributos:** tipo de SIM (nano, dual, nano + eSIM, solo eSIM), eSIM (sí/no), región o país de origen, operador o desbloqueo, ubicación física (vitrina/caja) y estado de pantalla, carcasa y cámaras (bueno, regular, dañado; vacío = sin evaluar). Valores y largos validados en el servidor; claves desconocidas se ignoran.
- **«Requiere inspección antes de vender»:** el equipo entra como «Pendiente de inspección» (no vendible) en lugar de «Disponible».
- **Edición:** si la edición trae los campos avanzados se actualizan (vacío quita el dato); si no los trae, no se tocan.
- **Sin migración:** una base sin la migración sigue funcionando con el registro rápido; pedir campos avanzados falla con un mensaje claro y no deja nada a medias.
- **No incluido:** diagnóstico por checklist completo, verificaciones manuales con responsable y evidencia, y la importación de estos campos (el importador solo trae los datos principales).

## Verificación

`node scripts/test-inventory-intelligence.js` comprueba conteos, mínimos,
existencia serializada efectiva y respuestas vacías.

## Matriz de auditoría (1 dic 2026, con evidencia)

Estados: **F** existente y funcional · **M** existe pero necesita mejoras · **P** parcial · **N** no implementado · **B** bloqueado por dependencia real.

### Desktop — inventario por sucursal (sin activar; no hay migración ni pantalla de apertura)

| Escritor / flujo | Estado | Evidencia |
| --- | --- | --- |
| Apertura por sucursal (migración, procedimiento y pantalla) | P | Migración aditiva `1.67.1-inventory-branch-schema` (crea tablas, no activa nada). `lib/inventory-branch-admin.js`: estado, reconciliación, reservas asignadas a la sucursal principal, terminales conocidas, confirmación `ACTIVAR`, verificación posterior y reversión total si algo no cuadra. IPC `inventoryBranch:status/activate/assignTerminal` (solo admin y solo VELO TECH POS) con respaldo previo `velo_pre_sucursales_*.db`. Pantalla «Sucursales» en Inventario (`src/js/inventario-sucursales.js`). Pruebas: `test-inventory-branch-activation.js` y `test:inventory-branch-ui`. **No probado en la app completa.** |
| Ajuste manual | F (en modo sucursal) | `products:adjustStock` resuelve sucursal por terminal en el servidor. |
| Venta fungible + cobro de orden de preventa | F (en modo sucursal) | `test-inventory-branch-sales.js`: baja saldo de la sucursal de la caja, consume reserva, revierte la venta si la terminal no tiene sucursal. |
| Orden de cobro (reserva) | F (en modo sucursal) | Reserva registrada por sucursal; disponibilidad por sucursal; misma prueba. |
| Compras (recepción fungible) | F (en modo sucursal) | Misma prueba. |
| Devoluciones, anulación de devolución/venta, eliminar cotización | F (en modo sucursal) | `test-inventory-branch-returns.js` + conexión de cotización; las salidas históricas sin sucursal se rechazan, nunca se inventan. |
| Correcciones de factura | P | Conectado a la sucursal de la salida original (`test:sale-corrections` 189 OK sin modo sucursal). **Sin prueba específica en modo sucursal.** |
| Conteo físico | P (en modo sucursal) | Cada conteo pertenece a una sucursal (`inventory_counts.branch_id`, columna aditiva): compara el saldo y los equipos de esa sucursal, aplica con movimiento por sucursal y rechaza aplicar desde otra sucursal o un borrador anterior a la activación. `test-inventory-branch-count.js`. El título del conteo muestra su sucursal (la de la terminal). **Falta:** elegir otra sucursal desde la pantalla, conteo ciego y aprobación en dos pasos. |
| Importación histórica con existencias | B | Bloqueada en modo sucursal; usar recepción de compra. |
| Reservas de taller | F (en modo sucursal) | `test-inventory-branch-service.js`: reserva por sucursal al aprobar y consumo en la entrega. |
| Equipos serializados | P (en modo sucursal) | `test-inventory-branch-units.js`: cada unidad tiene sucursal (apertura o ingreso por terminal); venta solo desde su sucursal; alta sin sucursal, lote con duplicado y anulación de equipo sin sucursal verificable se rechazan. Ingresos cubiertos: alta manual, producto con primer equipo, recepción de compra, compra a particular, trade-in. **Falta:** traslado entre sucursales, conteo de equipos por sucursal, reserva de equipo por cliente. |
| Traslados entre sucursales en Desktop | P | `lib/inventory-branch-transfer.js` + IPC `inventoryBranch:transfer` (solo admin): cantidad y equipo, atómico, idempotente por operación, respeta reservas, auditado. `test-inventory-branch-transfer.js`. Pantalla «Trasladar inventario» (Inventario → Sucursales, admin + TECH): producto, origen/destino, cantidad o equipo, motivo, existencias por sucursal con lo disponible tras reservas e historial; cada envío lleva una operación idempotente. IPC `inventoryBranch:productStock` y `:transfers`. Sin estado «en tránsito» (el traslado es inmediato). Pruebas: `test-inventory-branch-transfer.js`, `test:inventory-branch-ui`. |
| Asignación terminal→sucursal | P | Pantalla en el panel de Sucursales; solo lista terminales ya vistas (cajas abiertas o asignadas). Las demás deben asignarse después y mientras tanto no pueden mover inventario. |

### Cloud (rama `codex/tech-inventory-intelligence-cloud`, commit 251b3d7)

| Área | Estado | Evidencia |
| --- | --- | --- |
| Almacenes y niveles (`Warehouse`, `InventoryLevel`) | F | `schema.prisma`; reservas de preventa y taller se descuentan por almacén. |
| Traslados fungibles y serializados | M | `POST /inventory/transfers` con bloqueo de filas, auditoría y permisos; **no probados en esta sesión** (el worktree no tiene dependencias ni Postgres). |
| Tabla inteligente de catálogo | P | Selector de columnas (251b3d7). Faltan vistas guardadas, filtros, paginación del servidor y datos de inteligencia. |
| Ficha de dispositivos, inteligencia, reposición | P/N | Sin auditar en detalle; no se tocó. |

### Verificación contra el prompt «Inventory Intelligence & Experience System» (1 dic 2026)

Estados: **F** existente y funcional · **M** existe, necesita mejoras · **P** parcial · **N** no implementado · **B** bloqueado. Evidencia = lo comprobado en el código; sin evidencia no se marca F.

| § | Requisito | Estado | Evidencia / falta |
| --- | --- | --- | --- |
| 5–6 | Navegación por áreas (Resumen, Dispositivos, Accesorios, Servicios, Movimientos, Reposición, Auditoría, Inteligencia) y encabezado rediseñado | P | Implementadas las 8 áreas y el encabezado compacto en VELO TECH (ver sección «Áreas del inventario»). Falta el rediseño visual premium del resto de la pantalla (vidrio, microinteracciones, modo oscuro revisado) y una pantalla propia para «Servicios» (hoy lleva al módulo de taller). |
| 6 | Estilo VELO Experience premium | N | Sin trabajo visual específico; las pantallas nuevas usan los componentes existentes. |
| 7 | Dashboard financiero (capital, valor, margen, inmovilizado) | P | Panel «Inteligencia» (Inventario → Inteligencia): capital invertido, valor comercial neto, beneficio y margen potenciales, referencias vs unidades, sin rotación, ventas bajo costo, calidad de datos, antigüedad, rotación y concentración por marca, con jerarquía principal/secundaria/expandible. Falta: capital inmovilizado como cifra propia, garantías por vencer, discrepancias de conteo y filtro por sucursal/almacén en pantalla. |
| 7, 26 | Ocultar costos/márgenes por permiso | P |
| 8 | Modelo → variante → unidad | P | Unidad con IMEI, **IMEI secundario**, serial, condición, grado, batería, color, capacidad, proveedor, compra y garantía, más el **registro avanzado** opcional (tipo de SIM, eSIM, región, operador/desbloqueo, ubicación física y estado de pantalla, carcasa y cámaras) — ver sección «Registro avanzado». Faltan: SKU/código interno por unidad, fotografías y documentos, costos atribuibles (reparaciones y gastos) y precios por unidad (mínimo, promocional), y verificaciones manuales con responsable y evidencia. |
| 9 | Ciclo de vida (13 estados) | P | Implementado de forma aditiva (ver sección «Ciclo de vida de equipos»): 13 estados, transiciones manuales validadas, historial inmutable y pantalla de estado. Falta: reserva de equipos por cliente (`reservado`) y traslado «en transferencia» (hoy el traslado es inmediato), y el campo de registro avanzado en el asistente de ingreso. |
| 10 | Ficha 360° | P | Implementada (ver sección «Ficha 360° del equipo»): 8 pestañas con datos reales, abre desde la lista de equipos y desde la búsqueda por IMEI. Faltan fotografías y documentos, diagnóstico por checklist ligado a la unidad, acciones de precio/reserva/etiqueta/QR y abrir por QR. |
| 11–12 | Tabla inteligente, vistas guardadas, filtros, paginación servidor | P | Pestaña «Vista avanzada» (Inventario, TECH): ver sección «Tabla inteligente». Cubre columnas configurables y guardadas por usuario, orden, filtros combinables, búsqueda por varios atributos y por IMEI, paginación en el servidor, encabezado fijo, filas expandibles, selección múltiple con cambio masivo de estado, vistas guardadas, densidad compacta/detallada, vistas por producto / equipo individual / agrupada por modelo y exportación a Excel según filtros. Faltan: vista de tarjetas, fotografías, acciones masivas de precio o etiquetas, y virtualización (la paginación basta hoy). La tabla anterior se conserva sin cambios. |
| 13–14 | Motor financiero, antigüedad, rotación, ABC | P | `lib/inventory-finance.js` (ver sección «Motor financiero»). Faltan: rotación contable y GMROI (sin inventario promedio histórico), antigüedad de productos por cantidad (sin lotes), depreciación configurable, historial de costos/precios, rentabilidad por proveedor/categoría y precio de equilibrio. |
| 15 | Motor de recomendaciones con estado | P | Implementado (ver sección «Recomendaciones y reposición»): tipo, severidad, motivo, datos, impacto, registros afectados, acción, fecha y estado (abierta, resuelta, descartada, pospuesta), sin duplicados; incluye reservas de equipos por vencer. Faltan: venta cruzada con accesorios compatibles (requiere compatibilidad registrada), transferencias pendientes (el traslado es inmediato) y umbrales configurables desde pantalla. |
| 16 | Reposición inteligente | P | Implementada: existencias, reservas, compras pendientes, velocidad de venta, mínimo y cobertura deseada; distingue agotado con demanda, demanda comprobada, sin ventas, agotado sin ventas y sobreinventario; crea la orden de compra por el módulo Compras con sus permisos. Falta: tiempo de entrega del proveedor y estado «descontinuado» (no existen en el sistema), y aprobación propia de la orden más allá del estado pendiente.
| 17 | Trazabilidad por IMEI (línea de tiempo) | P | `product_unit_events` registra ingreso, venta, anulación y cambios de estado con usuario y motivo; se ve en la pantalla de estado. Faltan cambios de precio/costo, traslados, diagnósticos y reservas dentro de la misma línea. |
| 18 | Diagnóstico con checklist | P | Existe recepción/diagnóstico en taller (`service_orders`); no hay checklist ligado a la unidad de inventario. |
| 19 | Accesorios y compatibilidad | P | `tech_product_compatibility` existe (catálogo); sin venta cruzada en POS. |
| 20 | Garantías | M | Garantía de proveedor y de venta en unidades; sin reclamaciones ni exclusiones. |
| 21 | Reservas de dispositivos | P | Implementadas para equipos con IMEI/serial (ver sección «Reservas de equipos»): cliente, fecha, vencimiento, estado, responsable, motivo de cancelación e historial; una sola activa por equipo (índice único); venta solo al cliente que reservó. **Bloqueado por dependencia real:** depósito asociado (no existe una operación financiera para equipos; no se inventan depósitos ni movimientos de caja) y reserva desde preventa/despacho de equipos (las órdenes de cobro son por cantidad). |
| 22 | Trade-in / consignación | P | Trade-in en ventas y `consignment-physical.js` existen; sin contrastar contra las reglas contables del prompt. |
| 23 | Etiquetas / QR / código de barras | P | Etiquetas de equipos con QR interno, individuales (ficha) y masivas (selección en la Vista avanzada), con vista previa, copias, precio opcional y el motor de impresión existente (ver sección «Etiquetas y QR internos»). Lectura del QR con lector físico o entrada manual. **Sin verificar:** impresión en una impresora real y lectura con un lector/cámara real. **No implementado:** escaneo con cámara, QR en las etiquetas de producto por cantidad, y envío del QR al POS (el POS no lo reconoce todavía). |
| 24 | Importación / exportación | P | Exportación a Excel de la Vista avanzada según filtros y permisos, e **importación de equipos** desde Excel/CSV con plantilla, validación por fila, previsualización, detección de duplicados, confirmación y auditoría (ver sección «Importación de equipos»). Falta: importación de productos por cantidad y actualización de existentes con política explícita (el módulo `importar.js` anterior no se tocó), y exportación CSV. |
| 25 | Conteo físico | M | `inventory-count.js` (borrador, IMEI, concurrencia, contabilidad); ya cuenta por sucursal en modo sucursal. |
| 26 | Seguridad e idempotencia | P | Ventas/compras/reservas por sucursal con transacción y reversión probadas; faltan permisos por sucursal/almacén, costos y exportaciones. |
| 27 | Migración segura | P | Migración aditiva registrada y activación con respaldo previo y verificación. Sin backfill de ubicaciones históricas (a propósito). Reversa: restaurar `velo_pre_sucursales_*.db`; la app no ofrece «desactivar». |
| 28 | Rendimiento (paginación servidor, índices IMEI) | N | Sin medición ni paginación por servidor en Desktop. |
| 34 | Publicación | B | Requiere Validación Windows, Sandbox VELO y tu autorización explícita. El prompt dice «push y publicar»; tus restricciones y `CLAUDE.md` lo prohíben sin aprobación específica, por eso no se hizo. |

Orden recomendado (respeta dependencias, §30): 1) terminar fundamentos por sucursal (serializados, conteo por sucursal, traslados, migración y apertura) → 2) permisos de costos → 3) estados y transiciones de unidad + línea de tiempo → 4) motor financiero y antigüedad → 5) tabla/ficha/UI → 6) reposición y operaciones avanzadas.

## Verificación

`node scripts/test-inventory-intelligence.js` comprueba conteos, mínimos,
existencia serializada efectiva y respuestas vacías.

## Matriz de auditoría (1 dic 2026, con evidencia)

Estados: **F** existente y funcional · **M** existe pero necesita mejoras · **P** parcial · **N** no implementado · **B** bloqueado por dependencia real.

### Desktop — inventario por sucursal (sin activar; no hay migración ni pantalla de apertura)

| Escritor / flujo | Estado | Evidencia |
| --- | --- | --- |
| Apertura por sucursal (migración, procedimiento y pantalla) | P | Migración aditiva `1.67.1-inventory-branch-schema` (crea tablas, no activa nada). `lib/inventory-branch-admin.js`: estado, reconciliación, reservas asignadas a la sucursal principal, terminales conocidas, confirmación `ACTIVAR`, verificación posterior y reversión total si algo no cuadra. IPC `inventoryBranch:status/activate/assignTerminal` (solo admin y solo VELO TECH POS) con respaldo previo `velo_pre_sucursales_*.db`. Pantalla «Sucursales» en Inventario (`src/js/inventario-sucursales.js`). Pruebas: `test-inventory-branch-activation.js` y `test:inventory-branch-ui`. **No probado en la app completa.** |
| Ajuste manual | F (en modo sucursal) | `products:adjustStock` resuelve sucursal por terminal en el servidor. |
| Venta fungible + cobro de orden de preventa | F (en modo sucursal) | `test-inventory-branch-sales.js`: baja saldo de la sucursal de la caja, consume reserva, revierte la venta si la terminal no tiene sucursal. |
| Orden de cobro (reserva) | F (en modo sucursal) | Reserva registrada por sucursal; disponibilidad por sucursal; misma prueba. |
| Compras (recepción fungible) | F (en modo sucursal) | Misma prueba. |
| Devoluciones, anulación de devolución/venta, eliminar cotización | F (en modo sucursal) | `test-inventory-branch-returns.js` + conexión de cotización; las salidas históricas sin sucursal se rechazan, nunca se inventan. |
| Correcciones de factura | P | Conectado a la sucursal de la salida original (`test:sale-corrections` 189 OK sin modo sucursal). **Sin prueba específica en modo sucursal.** |
| Conteo físico | P (en modo sucursal) | Cada conteo pertenece a una sucursal (`inventory_counts.branch_id`, columna aditiva): compara el saldo y los equipos de esa sucursal, aplica con movimiento por sucursal y rechaza aplicar desde otra sucursal o un borrador anterior a la activación. `test-inventory-branch-count.js`. El título del conteo muestra su sucursal (la de la terminal). **Falta:** elegir otra sucursal desde la pantalla, conteo ciego y aprobación en dos pasos. |
| Importación histórica con existencias | B | Bloqueada en modo sucursal; usar recepción de compra. |
| Reservas de taller | F (en modo sucursal) | `test-inventory-branch-service.js`: reserva por sucursal al aprobar y consumo en la entrega. |
| Equipos serializados | P (en modo sucursal) | `test-inventory-branch-units.js`: cada unidad tiene sucursal (apertura o ingreso por terminal); venta solo desde su sucursal; alta sin sucursal, lote con duplicado y anulación de equipo sin sucursal verificable se rechazan. Ingresos cubiertos: alta manual, producto con primer equipo, recepción de compra, compra a particular, trade-in. **Falta:** traslado entre sucursales, conteo de equipos por sucursal, reserva de equipo por cliente. |
| Traslados entre sucursales en Desktop | P | `lib/inventory-branch-transfer.js` + IPC `inventoryBranch:transfer` (solo admin): cantidad y equipo, atómico, idempotente por operación, respeta reservas, auditado. `test-inventory-branch-transfer.js`. Pantalla «Trasladar inventario» (Inventario → Sucursales, admin + TECH): producto, origen/destino, cantidad o equipo, motivo, existencias por sucursal con lo disponible tras reservas e historial; cada envío lleva una operación idempotente. IPC `inventoryBranch:productStock` y `:transfers`. Sin estado «en tránsito» (el traslado es inmediato). Pruebas: `test-inventory-branch-transfer.js`, `test:inventory-branch-ui`. |
| Asignación terminal→sucursal | P | Pantalla en el panel de Sucursales; solo lista terminales ya vistas (cajas abiertas o asignadas). Las demás deben asignarse después y mientras tanto no pueden mover inventario. |

### Cloud (rama `codex/tech-inventory-intelligence-cloud`, commit 251b3d7)

| Área | Estado | Evidencia |
| --- | --- | --- |
| Almacenes y niveles (`Warehouse`, `InventoryLevel`) | F | `schema.prisma`; reservas de preventa y taller se descuentan por almacén. |
| Traslados fungibles y serializados | M | `POST /inventory/transfers` con bloqueo de filas, auditoría y permisos; **no probados en esta sesión** (el worktree no tiene dependencias ni Postgres). |
| Tabla inteligente de catálogo | P | Selector de columnas (251b3d7). Faltan vistas guardadas, filtros, paginación del servidor y datos de inteligencia. |
| Ficha de dispositivos, inteligencia, reposición | P/N | Sin auditar en detalle; no se tocó. |

### Resto de fases del prompt

El texto completo del prompt de la iniciativa no estaba en el mensaje ni en el repositorio; solo se contó con la lista de requisitos del relevo. Experiencia de inventario, ficha de dispositivos, inteligencia financiera y reposición quedan **sin comenzar** hasta que el modelo por sucursal esté completo, como se acordó.

## Cierre de la iniciativa (2 dic 2026): estado y plan de publicación

### Qué queda en la rama
Rama `codex/inventario-sucursal-recuperacion`, 21 commits sobre `b48b338` (línea 1.67.0): 81 archivos, +5,849 −141. Seis migraciones **aditivas** (`1.67.1` a `1.67.6`): tablas del inventario por sucursal, ciclo de vida de equipos, recomendaciones, preferencias de tabla, reservas de equipos y registro avanzado. Nada destructivo: no se borra ni reescribe ninguna tabla existente.

### Qué está apagado hasta que alguien lo active
- **Inventario por sucursal:** sigue desactivado hasta que un administrador lo active con la pantalla «Sucursales» (respaldo previo y verificación incluidos). Sin eso, todo se comporta como antes.
- **Todas las pantallas nuevas son solo de VELO TECH POS:** VELO POS (auto repuestos) conserva su encabezado y su tabla; una prueba monta el inventario real en ambas verticales.
- **Los equipos existentes no se reclasifican:** su estado sale del estado antiguo; no se inventan sucursales, ubicaciones ni atributos.

### Antes de publicar (no se ha hecho nada de esto)
1. **Decisión de integración:** esta rama parte de la línea 1.67.0, no de `main` (que está muy atrás). Hay que decidir el destino (rama de release) y el número de versión (propuesta: `1.68.0`, porque suma funcionalidad y migraciones; requiere subir `package.json` y el `CHANGELOG.md`).
2. **Push de la rama** (requiere aprobación): dispara la **Validación Windows** (`windows-readiness.yml` corre en ramas `codex/**`). Debe quedar en verde para el commit exacto a publicar. Hoy **no** se ha corrido, y `test:tech-readiness` falla en el entorno local por `test-c5-runtime-dependencies.cjs` (la versión instalada de `electron-updater` reenvía `Authorization` al cambiar de origen; es ajeno a esta iniciativa y hay que resolverlo o confirmar que el CI instala la versión correcta).
3. **Sandbox VELO** (repo de Cloud): obligatorio por regla del proyecto. Esta iniciativa no toca `lib/cloud-direct*.js`, pero la regla exige las dos compuertas en verde.
4. **Ensayo de migraciones sobre una COPIA de la base de un cliente real** (no se ha hecho; nadie debe tocar `data/velo.db`): arrancar la app contra la copia, comprobar que corren `1.67.1`–`1.67.6`, que `integrity_check` da `ok` y que el inventario y las ventas se ven igual. Si el cliente es TECH, ensayar también la activación por sucursal sobre otra copia.
5. **Instaladores de prueba:** Actions → Validación Windows → Run workflow con `buildPilot` (construye los cuatro instaladores sin publicarlos) y probar en una PC con Windows: arranque, Inventario, una venta de equipo, etiquetas con la impresora real y lectura del QR con un lector.
6. `npm run release:check` ya pasa en local (107 módulos del proceso principal cubiertos por `build.files`).

### Pasos de publicación (solo con aprobación explícita para cada acción)
1. Subir versión y changelog en un commit aparte; revisar el diff final.
2. Push de la rama → esperar Validación Windows y Sandbox VELO en verde.
3. Integrar en la rama de release acordada.
4. `git tag v1.68.0 && git push origin v1.68.0` → `release.yml` compila y publica las cuatro ediciones; `electron-updater` las ofrece a los clientes **de forma automática**.
5. Verificar después de publicar: versión realmente publicada en el release, que cada edición recibe su canal (`latest.yml`, `latest-tech.yml`, `server.yml`, `server-tech.yml`), arranque de un cliente TECH real, módulo de Inventario, y que un cliente de VELO POS no ve cambios.

### Plan de reversa
- **Antes del tag:** descartar la rama; no hay efecto en clientes.
- **Después del tag:** no se borra la versión mala (los clientes que ya actualizaron la tienen). Se publica una versión nueva que revierta los commits (`git revert` de la serie) o un parche. Las migraciones son aditivas: una versión anterior ignora las tablas y columnas nuevas y funciona; las ventas y el stock global se mantienen coherentes porque el inventario por sucursal actualiza también `products.stock`.
- **Si un cliente activó el inventario por sucursal y hay que volver atrás:** cerrar la app en todas las terminales y restaurar `velo_pre_sucursales_*.db` (se pierde lo operado desde la activación). La app no ofrece «desactivar».
- **Respaldo:** la app ya hace respaldo diario y cada 6 h; antes de actualizar un cliente conviene un respaldo manual.

### Limitaciones reales (para decidir, no para ocultar)
- **No verificado en una app completa ni en Windows:** todo se probó con bases temporales, ventanas de prueba y el `inventario.js` real montado en una ventana; ninguna prueba arrancó la aplicación completa con un negocio real.
- **No verificado con hardware:** impresión de etiquetas en una impresora real y lectura del QR con un lector o cámara.
- **Cloud:** no se tocó (la iniciativa se hizo en Desktop; la rama de Cloud `codex/tech-inventory-intelligence-cloud` sigue en `251b3d7`, sin probar).
- **Fugas de costos fuera del inventario:** reportes, compras, ventas y contabilidad aún pueden mostrar costos a usuarios con acceso a esos módulos; el servidor confía en el `requestUserId` que envía la pantalla.
- **Sin empezar:** rediseño visual premium (vidrio, microinteracciones, modo oscuro), depreciación comercial configurable, diagnóstico por checklist, fotografías y documentos, trade-in y consignación contrastados con la contabilidad, escaneo con cámara, QR en el POS, venta cruzada con accesorios compatibles, tiempo de entrega del proveedor, importación de productos por cantidad y exportación CSV.

## Verificación

`npm run test:inventory-branch-opening` (apertura, concurrencia, esquema, devoluciones y ventas/cobro/compras) y `npm run test:inventory-intelligence`.
