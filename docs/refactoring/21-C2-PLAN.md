# 21 — Campaña C2 (24 noviembre 2026)

> Plan ejecutado y C2 cerrada. Resultados verificados en 23; métricas reales en 22. Estimaciones de este documento se conservan como plan original.

## Base y autorización
Desktop refactor/arquitectura-1.66.6 / a2e7e61. Inicio: database 13556, main 10377, POS 4859; JS productivo 100641 líneas / 124 archivos. Wilfer aprobó C1 y autorizó C2: catálogo de lectura y presentación POS, con múltiples unidades verificables. No se repite la auditoría general ni se reextraen los módulos de C1.

## Unidades y equipos
1. Arquitectura + QA: proteger lecturas y presentación mediante SQLite y DOM sintéticos, preparar el arnés IMEI para leer el orden real de index.html. Capturar resultados anteriores.
2. Desarrollo: cuatro lectores de productsRepo a product-catalog-read-repo.js; mantener los cuatro nombres en su posición original de la fachada y las escrituras intactas. Getter de BD vigente y tableExists inyectados. Reutilizar una sola comprobación de product_units dentro de getAll.
3. Desarrollo + Seguridad: ocho canales de consulta de productos/categorías/unidades a catalog-read.js. Se incluyen las tres lecturas IMEI junto a las cinco de catálogo inicialmente identificadas. Conservar arrays directos, respuestas de error y campos legacy unit/product. Sustituir requires de BD dependientes de ubicación por getter explícito. No mover mutaciones ni guards.
4. Desarrollo + QA: grilla y disponibilidad de presentación a pos/catalog-view.js, sin cambiar filtros, precios, reservas ni lotes de 60. No sustituir find por un índice sin demostrar primera coincidencia e igualdad estricta.
5. Desarrollo + QA: etiquetas y pestañas a pos/document-tabs-view.js; consolidar las dos tablas documentales idénticas y evitar la lectura repetida del nombre en el título.
6. Desarrollo + QA: renderCart a pos/cart-view.js. No cambiar calcTotals, descuentos, impuestos, crédito, autorizaciones ni cobro. Recorrer en orden inverso sin las copias map/reverse, manteniendo índices originales y huecos de arrays. Caracterizar antes de tocar este bloque.
7. QA + DevOps + Documentación + Revisión: registrar tres suites, conservar las 85 y ejecutar batería completa por componentes, IPC, empaquetado y revisión de bloques. Comparar traslado, simplificación, composición y neto por separado.

## Alcance de archivos
Producción: database.js, main.js, src/js/pos.js, src/index.html; nuevos src/main/repos/product-catalog-read-repo.js, src/main/ipc/handlers/catalog-read.js y tres vistas en src/js/pos. Pruebas: dos scripts C2, arnés IMEI y package.json. Documentos 21–23, referencias a cortes anteriores y AI_HANDOFF. No tocar licencias, migraciones, secuencias fiscales, permisos, datos reales ni configuración productiva.

## Pruebas antes y después
Catálogo: campos físicos serializados frente a stock numérico, costo/valor de unidades, inactivos, historial/limit, movimientos, orden de métodos públicos y cambio de negocio activo. Complementar con product-units, inventory-count, checkout e imei-consistency existentes.
IPC: ejecutar los ocho callbacks originales y los nuevos sobre SQLite; comparar objetos completos, missing IMEI, fallos de lectura y rechazo de promesas donde el contrato original lo exige.
POS: búsqueda/categoría/detalle-mayorista, lotes/scroll, etiquetas, pestañas, carrito vacío, gravado/exento, descuento/cargo, cotización/conduce, ITBIS apagado, orden bloqueada, USD, cajero sin precio y arreglo con huecos aislando totales en ese caso. Comparar HTML, índices y estado, no solo presencia de funciones.

## Riesgos y estimaciones
Los lectores dependen de tablas opcionales y la BD activa: no capturar conexiones ni cambiar proyecciones de stock. La vista del carrito muestra montos pero no debe reescribir la regla que los calcula. Conservar globals que usa HTML y el orden de carga. Estimación orientativa tras C2: database 13420–13460; main 10320–10360; POS 4400–4450. Medir al terminar, sin forzar cifras.

Cloud no se modifica en C2. Conserva 644 PASS y 154 pruebas PostgreSQL/RLS pendientes, que no se declaran aprobadas. Campañas críticas posteriores necesitan caracterización transaccional y revisión de riesgo; terminar C2 no termina la refactorización.

## Recuperación
Estado recibido por archivo en /private/tmp/velo-c2/baseline; checkpoints por unidad y logs separados. No sobreescribir respaldos ni revertir cambios previos. Sin commits, merges, pushes ni despliegues.
