# 14 — Simplificación de lógica

> Corte posterior: la campaña C1 está documentada en [20-CAMPAIGN-PROGRESS.md](20-CAMPAIGN-PROGRESS.md), con métricas en [19-CAMPAIGN-METRICS.md](19-CAMPAIGN-METRICS.md). Este archivo conserva el corte anterior.

Recuperación iniciada el 23 noviembre 2026; cierre de esta unidad el 24 noviembre 2026. Fuente Desktop: `refactor/arquitectura-1.66.6` / `a2e7e61`; Cloud: `refactor/arquitectura-cloud` / `ec1ae9d`. Sin commits ni publicaciones.

## Estabilización bancaria
Se sustituyó una dependencia de la ubicación del archivo por una dependencia explícita: `registerBankingHandlers({ getDb, ... })`. El getter se evalúa al invocar `financial:getSummary`, no al registrar los canales. SQL, período local, campos de salida, signos, valores por defecto y manejo de errores se conservaron.

La prueba ejecuta los handlers reales con dependencias en memoria: falló antes y pasó después del arreglo. Cubre resumen, ceros, error de conexión y rechazo de las 12 mutaciones sin permiso. Se integró en npm test y test:tech-readiness.

## Envíos
Se caracterizaron filtros, edición parcial, validaciones de contacto/sucursal, transiciones y fecha de entrega en SQLite temporal antes de modificar el repositorio. La misma prueba pasó después.

El resumen ahora usa un SELECT con COUNT condicional y SUM condicional sobre deliveries. Devuelve las mismas cuatro propiedades y ceros en tabla vacía. Se conservaron el filtro de entregados y el orden de suma; los casos con costo nulo/cero y estados excluidos están cubiertos. La consulta incluye todos los estados para que un resumen sin entregados siga produciendo ceros.

**Consultas SQL por resumen: 4 → 1 (−75 %).** No se midió latencia ni se afirma una mejora de tiempo del 75 %. Los métodos de escritura y sus consultas se trasladaron sin cambios de reglas.
