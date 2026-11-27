# C3 — métricas y responsabilidades, 24 noviembre 2026

## Corte y método

Se compara exclusivamente con el estado recibido al iniciar C3, después del cierre de runners; no con HEAD ni con C1. Se preservan las ramas refactor/arquitectura-1.66.6 (a2e7e61) y refactor/arquitectura-cloud (ec1ae9d), sin commits nuevos. Respaldos por archivo y hashes en /private/tmp/velo-c3. Líneas físicas incluyen comentarios y blancos; los cambios de pruebas, informes y runners no se mezclan con código productivo. El universo total puede diferir del usado en campañas anteriores: usar el delta dentro de este corte, no comparar totales absolutos entre métodos.

| Archivo productivo | Antes | Después | Delta |
| --- | --- | --- | --- |
| desktop: src/js/pos.js | 4418 | 4256 | -162 |
| desktop: src/js/pos/catalog-view.js | 105 | 95 | -10 |
| desktop: src/js/pos/catalog-query.js | 0 | 29 | +29 |
| desktop: src/js/pos/scanner.js | 0 | 82 | +82 |
| desktop: src/js/pos/drafts-controller.js | 0 | 110 | +110 |
| cloud: apps/web/src/app/(platform)/pos/page.tsx | 1226 | 1220 | -6 |
| cloud: apps/web/src/lib/pos-catalog.ts | 0 | 24 | +24 |
| Desktop: database.js | 13451 | 13451 | 0 |
| Desktop: main.js | 10340 | 10340 | 0 |

## Eliminación, simplificación y traslado

- POS principal baja 162 líneas; catálogo visual baja 10; página POS Cloud baja 6. Cuatro módulos nuevos suman 245 líneas (221 Desktop y24 Cloud). El JS productivo Desktop crece49 líneas y el código Cloud crece18: neto combinado **+67 líneas**, no eliminación neta. No presentar las 178 líneas que salen de los archivos anteriores como código eliminado.
- Eliminación real de redundancia localizada: las cinco acciones duplicadas de agregar/limpiar/redibujar/notificar pasan a una sola rama; las tres secuencias iguales de cuatro refrescos se centralizan. El efecto neto de composición/fachadas/contratos supera ese ahorro. Código neto eliminado del producto: **0 líneas** en este corte.
- Simplificación: la consulta en minúsculas y sin ceros iniciales se calcula una vez por resolución, antes se repetía dentro del predicado por producto; filter/resolve reciben productos y colaboradores explícitos. El filtro de grid conserva marca/categoría; el scan parcial conserva su búsqueda sin marca/categoría. No se unificaron reglas no equivalentes.
- Traslado textual verificable: **107 líneas sustantivas** conservadas en los módulos nuevos (103 Desktop y4 Cloud), comparadas por subsecuencia y sin sangría, blancos ni comentarios. Es una medida conservadora de texto idéntico; no incluye código adaptado/renombrado y no equivale a reducción neta. El detalle de bloques/criterio está en c3-results/relocation.json.
- Dependencias globales: se retiró **un estado mutable de window**, _barcodeListenerAbort; el controlador conserva su ciclo de vida privado. Los módulos nuevos no leen DB/CFG/user/invoices/DOM implícitos: reciben colaboradores (el scanner recibe un getter de DOM y reloj). Se añaden tres exportaciones factory y tres bindings de composición: **no se afirma reducción neta del número total de bindings globales**. posSearch, invoices y activeInvoice se conservan por compatibilidad y seguridad; su reducción sigue pendiente.

## Mapa vigente del trabajo pendiente

El mapa AST completo está en 28-C3-RESPONSIBILITY-MAP.json (sentencias, líneas, métodos y canales IPC). Es un inventario estructural, no una prueba de todas las dependencias dinámicas.

- database.js: salesRepo2756 líneas, accountingRepo1443, createTables1165, serviceOrdersRepo1134, customersRepo883 y cashRepo559. Las escrituras/transacciones y el esquema no se trasladaron en C3. Los lectores C1/C2 siguen separados. No forzar reducción moviendo transacciones sin caracterización.
- main.js: importación Equiparts400 líneas, sales:create188, setupMultiTerminal156, impresión HTML148 y settings:set143, además de importadores y sincronización contable. IPC/fachadas/whitelist quedan intactos; los contratos siguen probados.
- pos.js: finalizarVenta643, openCobroModal466, posLoadResaleCart204, renderPOS146, autorización de precio84, envío checkout83, selección de clientes y edición comercial. Búsqueda, lector y borradores usan módulos separados; el almacenamiento/limpieza del workspace permanece en data.js y no se cambió.
- Cloud POS1220 líneas: hooks, carga/progresión del catálogo, tickets, cliente/representante, cobro, impresión, entregas y escáner siguen en la página. Solo categorías y filtrado se separaron; sus dependencias React/API no se trasladaron.

## Próxima campaña recomendada

C4: caracterizar y separar selección/búsqueda de clientes y presentación del modal POS; estudiar un punto único de composición que reduzca bindings y haga explícito el estado del documento. En Cloud, caracterizar el ciclo de tickets/handoffs antes de extraer un hook. Preparar por separado lecturas restantes de customersRepo y handlers de consulta; las escrituras necesitan fixtures transaccionales propios. Las metas orientativas1000/800/800 siguen lejos y no se consideran alcanzadas. C4 no se ejecutó.
