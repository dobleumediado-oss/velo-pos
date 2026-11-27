# 15 — Métricas de reducción

> Corte posterior: la campaña C1 está documentada en [20-CAMPAIGN-PROGRESS.md](20-CAMPAIGN-PROGRESS.md), con métricas en [19-CAMPAIGN-METRICS.md](19-CAMPAIGN-METRICS.md). Este archivo conserva el corte anterior.

Recuperación iniciada el 23 noviembre 2026; cierre de esta unidad el 24 noviembre 2026. Fuente Desktop: `refactor/arquitectura-1.66.6` / `a2e7e61`; Cloud: `refactor/arquitectura-cloud` / `ec1ae9d`. Sin commits ni publicaciones.

## Método reproducible
Se cuentan bytes de salto de línea, equivalentes a wc -l. Desktop: seis JS de raíz (main/database/versioning/preload/logger/license) y JS recursivo en src/main, lib, src/js y src/verticals. Cloud: TS/TSX/CSS en apps/web/src, apps/api/src y packages/contracts/src. Excluye tests, docs, vendor, assets y builds. No se presenta esto como el total de CSS/HTML de Desktop ni como el total de Bridge Cloud.

| Métrica | Recibido | Actual |
|---|---:|---:|
| Líneas JS Desktop del perímetro | 100451 | 100461 |
| Archivos Desktop | 109 | 110 |
| Archivos Desktop >500 líneas | 42 | 42 |
| Archivos Desktop >1000 líneas | 27 | 27 |
| Líneas Cloud del perímetro | 53413 | 53413 |
| Archivos Cloud del perímetro | 344 | 344 |

| Archivo | Recibido | Actual | Delta |
|---|---:|---:|---:|
| `database.js` | 14459 | 14360 | -99 |
| `main.js` | 10581 | 10582 | +1 |
| `src/js/pos.js` | 5142 | 5142 | +0 |

## Interpretación
La corrección bancaria añade una línea de composición; no elimina código de negocio. La extracción de Envíos está verificada y cuenta como traslado, no eliminación neta. El total actual incluye la fábrica y su conexión: no se oculta su costo. La mejora medida de Envíos es el número de consultas del resumen, no una reducción neta equivalente de líneas.

No se repitió la herramienta textual de funciones/duplicados anterior: 2108 funciones y 13 grupos siguen siendo cifras históricas, no resultados nuevos. Complejidad ciclomática, cobertura porcentual y grafo completo de ciclos: NO MEDIDOS. No se instalaron herramientas nuevas para inventar precisión.

Tests nuevos e infraestructura se excluyen de producción. Los 26 módulos no están completados por bajar el tamaño de un archivo. Las metas de tamaño siguen siendo orientativas y muy lejos del estado actual.
