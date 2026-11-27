# C4 — métricas y trabajo estructural restante

Cierre verificado: 25 noviembre 2026. Plan y corte inicial: 24 noviembre. Comparación exclusiva contra el cierre C3 recibido; no contra HEAD. Se preservaron los worktrees y avances anteriores. El plan de arquitectura previo a implementación está en [30-C4-ARCHITECTURE-PLAN.md](30-C4-ARCHITECTURE-PLAN.md); los criterios de descomposición se mantienen, no se sustituyen por número de campañas o líneas.

## Tamaños y balance real

| Archivo | Antes C4 | Después C4 | Delta físico |
| --- | ---: | ---: | ---: |
| desktop: src/js/pos.js | 4256 | 3510 | -746 |
| desktop: src/js/pos/customer-selection.js | 0 | 423 | +423 |
| desktop: src/js/pos/payment-modal-view.js | 0 | 403 | +403 |
| desktop: src/js/pos/runtime.js | 0 | 15 | +15 |
| cloud: apps/web/src/app/(platform)/pos/page.tsx | 1220 | 1194 | -26 |
| cloud: apps/web/src/lib/pos-tickets.ts | 0 | 47 | +47 |
| Desktop: database.js | 13451 | 13451 | 0 |
| Desktop: main.js | 10340 | 10340 | 0 |

`pos.js` baja 746 líneas y la página Cloud 26: 772 líneas salen de esas entradas. No son 772 líneas eliminadas del producto. Los cuatro módulos nuevos contienen 888 líneas. El código productivo crece **95 líneas Desktop + 21 Cloud = 116 netas**. C4 mejora propiedad/contratos y reduce duplicación local, pero **no logra eliminación neta de líneas del producto**.

Diff físico bruto de los archivos productivos afectados: 904 líneas retiradas y 1020 añadidas, incluyendo movimientos, adaptaciones y formato. De estas, al menos **679 líneas sustantivas** se conservan textualmente en los módulos (clientes 300, HTML 356, tickets 23). Método: subsecuencia de líneas exactas ignorando sangría, blancos y comentarios; excluye código renombrado/adaptado y movimientos internos de composición. No interpretar esas cifras como lógica nueva ni ahorro neto. Métricas reproducibles y bytes por archivo en c4-results/metrics.json.

## Simplificación y eliminación demostradas

- Cinco secuencias de cuatro asignaciones de contacto y seis de cinco asignaciones de sucursal se reducen a dos helpers con el mismo orden y valores, más sus once llamadas: 50 sentencias originales pasan a 20. **30 sentencias imperativas redundantes eliminadas localmente**; no se unifican diferencias de identidad/teléfono/validación entre POS, preventa y cobro.
- HTML del modal separado: openCobroModal pasa de 466 a 103 líneas; calcula una vez los totales y las cuentas para el modelo. Efectos, permisos, divisas, consultas fiscales y confirmación permanecen en coordinadores existentes. HTML/callbacks/estado coinciden con la caracterización original.
- Cloud: dos predicados idénticos de contenido pasan a hasTicketContent; cuatro copias del map de pestaña activa pasan a withActiveTicket. Se retiran tres clones de map y un clon de predicado, conservando referencias, orden y efectos. Restauración de líneas queda parametrizada por catálogo y precio; no se altera el ciclo remoto de guardar/eliminar borradores.
- No se eliminó ninguna de las 124 funciones públicas: siguen con el nombre y aridad originales como contratos/fachadas. No hubo prueba suficiente para declarar funciones públicas muertas. Una función corta o un wrapper no se borra por parecer redundante mientras tenga consumidores HTML/dinámicos.

## Estado y dependencias

Los cuatro bindings de composición C3 (posSearch, posCatalogQuery, posScanner, posDrafts) pasan a **una instancia posRuntime**. Los dos estados mutables `posSearch` y `window._cbrBaseTotals` quedan privados en esa instancia. Se añade un único namespace `window.VeloPOSModules` para los módulos C4; se conservan factories C3 compatibles. En la raíz POS los bindings léxicos pasan de cinco (incluye NCF_TYPE_LABELS) a dos: reducción de tres. Al considerar también el namespace nuevo y la propiedad window retirada, el balance sigue siendo tres bindings globales menos, no eliminación total de globals.

Clientes declara 17 colaboradores; la vista recibe 23 datos y siete helpers. Se prueban ambos módulos sin DB/CFG/user/document globales; un chequeo AST confirma que no leen esos globals de dominio. Dos runtime distintos no comparten búsqueda ni totales. Esos contratos aún son amplios: reducirlos requiere separar puertos de consulta, selección y presentación, no esconder dependencias en un objeto genérico.

`invoices`, `activeInvoice`, cachés DB/CFG, workspace de data.js, globals fiscales y fachadas de HTML siguen siendo deuda explícita. No se cambiaron sus reglas. Cloud conserva sus hooks y setters: el modelo de tickets no equivale a un hook de coordinación completo.

## Mapa posterior y estimación fundamentada

Inventario estructural completo: [32-C4-RESPONSIBILITY-MAP.json](32-C4-RESPONSIBILITY-MAP.json). Las líneas identifican código actual; los canales se obtienen de llamadas AST en la raíz, no de comentarios. No incluye como handlers raíz los módulos ya registrados por otras factories ni demuestra resolución dinámica completa; la suite IPC es una compuerta separada.

- **database.js:** quedan 19 objetos repositorio con 9131 líneas estructurales. Ventas 2756, contabilidad 1443, taller 1134, clientes 883, caja 559; createTables añade 1165 y hay conexión/inicialización/integridad fuera de los repositorios. Faltan propietarios y límites transaccionales; no mover todo a otro archivo grande.
- **main.js:** quedan 396 llamadas ipcMain.handle identificadas en la raíz y 45 prefijos, además de ciclo Electron, multi-terminal, impresión/importadores y contexto. Prioridad futura: familias de adaptadores y casos de uso; no confundir prefijo con unidad independiente.
- **pos.js:** finalizarVenta 643, reventa 204, montaje 146, coordinador de modal 103, autorización de precio 84 y envío a caja 83, además de pagos, crédito, totales, NCF y workspace. Clientes/HTML/runtime ya tienen dueños, pero el archivo aún no cumple los criterios de entrada de composición.
- **Cloud:** página POS 1194; permanecen recuperación/persistencia y hooks, aplicación/captura de campos, operaciones API de borradores, handoffs, cobro, impresoras y JSX. El módulo de tickets tiene 47 líneas y no ejecuta React/API/storage; la fábrica conserva crypto.randomUUID como default compatible, admitiendo key explícita.

Para planificar el backend Desktop: 19 propietarios repo + al menos tres fronteras de infraestructura (conexión, esquema/arranque, integridad) todavía requieren trabajo. Una lectura/simple CRUD necesita uno o dos cortes verificables; los siete grupos de mayor riesgo (ventas, caja, devoluciones, contabilidad, taller, NCF y e-CF) necesitan proteger lectura, mutación/rollback y orquestación/contratos. Supuestos del rango: 12 propietarios simples/medios × 1–2 cortes, siete críticos × 2–3 cortes agrupando planos compatibles, tres fronteras de infraestructura × 1–2 cortes. Como **orden de magnitud condicionado**, 29–51 cortes técnicos para esas fronteras si se agrupan los adaptadores IPC del mismo dominio; no son campañas ni un compromiso de calendario. Las aproximadamente ocho familias POS restantes deben integrarse en esos cortes o requerir unidades adicionales. El rango subirá si se descubren ciclos o carencias de caracterización.

Para completar solo la coordinación de tickets Cloud: estimación inicial de **3–6 unidades** (persistencia/versiones, transiciones/hook, borradores remotos/error, handoffs/autorización y prueba de render/E2E, agrupables según riesgo). No es una estimación del resto de Cloud: sus demás páginas/API no se reauditaron en C4. No hay fundamento para prometer fecha ni porcentaje de arquitectura completada a partir de líneas.

## Siguiente unidad recomendada y criterio de cierre

C5 sugerida: consultas de clientes en backend y su adaptador IPC con caracterización SQLite por negocio; controlador de efectos del modal y pagos de UI separado de confirmación; en Cloud, coordinación de tickets contra el modelo ya protegido. No implementada en C4. Las transacciones/numeración/autorización necesitan su plan y pruebas específicas antes de intervenir.

Los tres archivos se considerarán descompuestos cuando sean fachadas/composición, sin SQL/reglas/vistas de dominios ajenos; cada responsabilidad tenga propietario, colaboradores trazables, límites de transacción claros, ausencia de ciclos hacia la fachada y contratos/datos/offline protegidos. Las pruebas remotas/Windows/E2E pendientes continúan condicionando la validación operativa. El tamaño orientativo no sustituye esos criterios.
