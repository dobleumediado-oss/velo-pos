# 18 — Plan de descomposición por campañas (24 noviembre 2026)

## Base y autorización
Desktop: refactor/arquitectura-1.66.6 / a2e7e61, 14360 / 10582 / 5142 líneas en database/main/POS. Se conservan los cambios anteriores y las 79 comprobaciones. Wilfer autorizó múltiples extracciones de bajo riesgo sin pedir aprobación por archivo; se detiene cualquier cambio incompatible, fiscal o de alto riesgo. Sin commits, merges, pushes ni despliegues.

## Mapa completo
18-MONOLITH-MAP.json recorre los tres archivos completos mediante el parser y símbolos de TypeScript ya instalado en Cloud, sin instalar dependencias. Registra todas las sentencias superiores, funciones, repositorios/métodos, canales, dependencias estáticas, posiciones y categorías de efectos. Hay 86 funciones superiores en database, 96 en main y 148 en POS; no se detectaron clases superiores. Esto no es cobertura funcional ni prueba de ausencia de llamadas dinámicas.

- database: 10055 líneas en repositorios todavía inline; createTables 1165; inicializadores, migraciones históricas, numeración, semillas y helpers forman el resto. Los repos ya extraídos se identifican como llamadas a fábricas, no se vuelven a extraer.
- main: 7676 líneas en sentencias que registran IPC; el resto compone runtime, ventanas, red, sesiones, licencias, impresión, importación, backups y actualizadores. Importación (1300 líneas de handlers), ventas/correcciones, autenticación y pagos son de riesgo alto.
- POS: 148 funciones. Cinco grandes concentran renderPOS (178), renderCart (292), reventa (204), cobro (466) y finalizarVenta (643). Otras responsabilidades: borradores/pestañas, búsqueda y escáner, cantidades, precios/autorizaciones, descuentos, impuestos/totales, clientes/representantes, preventa, opciones de impresión, crédito, e-CF/NCF y recuperación de confirmación.

## Variables y conexiones
DB activa (`db`) cambia por negocio: las fábricas reciben getDb diferido. La fachada y sus exports se conservan. Las dependencias cruzadas sales↔cash/accounting/returns/customer requieren getters o composición diferida antes de separarse; no se capturan repositorios todavía no inicializados. Las transacciones conservan su conexión y límite actual.

Main comparte ventana, runtime, negocio activo, sesiones y autorizaciones temporales. Los handlers se agrupan por dominio con colaboradores explícitos; los requires relativos encontrados dentro de un bloque se resuelven desde la composición o se corrigen y prueban.

POS conserva nombres globales usados por HTML, eventos y scripts. Se buscaron funciones en plantillas y en scripts/test-*.js. Dos pruebas leen físicamente el bloque de impresión o el ancho del carrito: se preparará un lector que siga index.html y pruebas de ejecución antes de moverlos. El listener velo:printers-changed y su estado se trasladan juntos, una sola vez.

## Campaña C1 autorizada y orden
| Unidad | Responsable | Bloque / archivos | Validación antes y después |
|---|---|---|---|
| C1.1 | Desarrollo + QA | bankReconRepo (~138), repos/bank-recon-repo.js | SQLite sintético: importación, duplicados, signos, selección, vínculo manual, ignorar, desvincular y lote |
| C1.2 | Desarrollo + QA | reportsRepo (~558), repos/reports-repo.js | Resúmenes/segmentos/fechas, filtros inválidos, tendencias y consultas; financial/documents/corrections |
| C1.3 | Desarrollo + QA | vehículos y mantenimiento (~75), fábricas de dominio | Combustible, eléctrico, historial, entrega desvinculada y borrado transaccional sintético |
| C1.4 | Desarrollo + QA | proveedores (~26) y settings (~19), fábricas separadas por dominio | Alta/edición/baja lógica y persistencia de settings con fachada intacta |
| C1.5 | Desarrollo + Seguridad | IPC reports, CRM, proveedores, sucursales, vehículos y descripciones TECH (~279) | Ejecución antes/después por canal; errores, permisos, defaults y respuesta; IPC/empaquetado |
| C1.6 | Desarrollo + QA | POS opciones de impresión (~203) y disposición carrito (~77) | Preparar arneses primero; globals, etiquetas excluidas, salida, evento, ancho y fallback almacenamiento |
| Cierre | QA, DevOps, Documentación, Revisión | package, scripts, index, docs 13–20 y AI_HANDOFF | Conservar 79, añadir suites de campaña, compuertas y revisión del diff propio |

No se ejecuta la siguiente unidad con una prueba fallida sin resolver. Cada unidad tiene respaldo previo y registro en 20-CAMPAIGN-PROGRESS.md; las unidades pequeñas no se agrupan sin validar.

## Simplificaciones candidatas, no promesas
En bankRecon la lista de tipos positivos es redundante con el retorno positivo por defecto; se comprobarán tipos negativos/desconocidos. Reportes conserva tres variables SQL siempre vacías: retirarlas elimina estado sin cambiar filtros. creditAlerts calcula una fecha que no utiliza. Los filtros de summary y paymentsHistory NO se unifican con buildDateFilter: el fallback y las columnas difieren. No se alteran esas reglas por reducir líneas. Los escapes, redondeos, validaciones y permisos no se consolidan sin equivalencia demostrada.

## Plan completo posterior y estimaciones
1. Terminar repositorios restantes por dominio: productos+unidades, compras+costos, clientes+pagos, gastos, caja, devoluciones, servicio, contabilidad y ventas al final de su grupo de dependencias. Tras extraer todos los repos actuales, database quedaría aproximadamente en 4300–4500 líneas, no en 1000.
2. Separar inicialización/conexión, esquema base, semillas, migraciones históricas y numeración en infraestructura con funciones explícitas. No cambiar esquema ni orden de llamadas. Solo después de caracterizar upgrade por época y flujos fiscales; no forma parte de la campaña segura actual. La fachada final se estima 700–1400 líneas, a verificar con cada bloque.
3. Completar IPC por dominio. Main quedaría cerca de 3000 líneas después de sacar registros y añadir composición; luego separar ventanas/ciclo de vida, servicios de impresión/mercado, conexiones, backups y actualización. Sesión/licencia/autorización requieren campaña de riesgo y aprobación específica. Composición final estimada 600–1200, no un límite garantizado de 800.
4. POS: después de adaptar arneses, separar búsqueda/productos, pestañas/borradores, selección cliente, carrito, validación de precios y descuentos, totales puros, cobro/crédito y confirmación/recuperación. Mantener aliases globales necesarios. La composición con renderPOS y coordinación puede quedar en 400–900; no se divide finalizarVenta para cumplir números sin pruebas integrales de sus efectos.
5. Cloud después de Desktop: mantener lint/typecheck/644 PASS/154 omitidas. Preparar PostgreSQL desechable antes de certificar RLS. No se cambia Cloud en C1.

Estimación de C1: database alrededor de 13550–13600; main alrededor de 10330–10360; POS alrededor de 4860–4880. Se miden tras ejecutar, no se publican estimaciones como resultados.

## Seguridad y reversa
No datos reales ni archivos .env. No cambios de permisos, fiscalidad, pagos ni secuencias. Pruebas sintéticas con temporales eliminados al terminar. Respaldos por unidad en /private/tmp/velo-decompose-campaign/snapshots; preservar diferencias anteriores y nunca usar reset/restore global. Los 79 PASS son una línea base, no cobertura completa ni autorización de producción.
