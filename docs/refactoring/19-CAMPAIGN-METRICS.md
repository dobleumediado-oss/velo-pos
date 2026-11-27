# 19 — Métricas de campaña C1 (24 noviembre 2026)

> Corte histórico C1 conservado. Estado actual: [cierre C2](23-C2-PROGRESS.md) y [métricas C2](22-C2-METRICS.md).

## Perímetro y base
Se conserva el perímetro de JS productivo de 15: seis archivos raíz y JS recursivo en src/main, lib, src/js y src/verticals. Conteo de saltos de línea, equivalente a wc -l. No incluye tests, docs, assets, vendor, builds ni todo el HTML/CSS de Desktop. Base al comenzar C1: 100461 líneas, 110 archivos. No confundir con la base de DeepSeek ni con el corte previo a Envíos.

| Archivo | Inicio C1 | Final C1 | Delta |
|---|---:|---:|---:|
| `database.js` | 14360 | 13556 | -804 |
| `main.js` | 10582 | 10377 | -205 |
| `src/js/pos.js` | 5142 | 4859 | -283 |

Los tres monolitos reducen **1292 líneas** en conjunto. No son 1292 líneas eliminadas: parte importante vive ahora en módulos.

| Métrica de producción | Inicio C1 | Final C1 |
|---|---:|---:|
| Líneas | 100461 | 100641 |
| Archivos | 110 | 124 |
| Archivos >500 | 42 | 43 |
| Archivos >1000 | 27 | 27 |

## Traslado, eliminación y adición separados
- Bloques originales seleccionados: **1378 líneas** (816 repositorios, 279 IPC, 283 POS). Se cuentan bloques con terminador de línea; incluye sus comentarios y separaciones.
- Código retirado realmente: **8 líneas**: rama positiva redundante en _sign (1), tres constantes vacías de filtro SQL y fecha sin uso en reportes (4), declaración/retorno/actualización de estado no consumido en impresión POS (3). No se eliminó ninguna función pública, validación, regla financiera o permiso.
- Código conservado/trasladado de esos bloques: **1370 líneas**.
- Módulos nuevos de producción: **14 archivos / 1472 líneas**, que incluyen código trasladado y composición propia de las fábricas/registradores.
- Código de composición añadido: **188 líneas** entre módulos y fachadas.
- Reducción neta de producción: **−180 líneas** (es decir, el total creció 180). La modularidad tiene un costo explícito en esta campaña; no se presenta como reducción neta positiva.

## Complejidad real reducida y límites
Se eliminó una prueba redundante de tipos positivos, tres variables constantes sin significado, una fecha calculada sin uso y un estado que no evitaba ninguna recarga. El listener de impresoras ya no filtra una lista para descartarla antes de volver a consultar. No se midió latencia ni se afirma un porcentaje de velocidad.

Funciones simplificadas: bankRecon._sign, reports.summary, reports.creditAlerts, _posLoadPrinters y callback de velo:printers-changed. No se unificaron filtros de fechas con contratos distintos, escapes, redondeos ni guards.

El mapa completo registra funciones anidadas/callbacks al inicio: 792 database, 810 main y 367 POS; no hay clases en los tres archivos. Estas cifras incluyen callbacks y métodos y NO son comparables con las 2108 funciones superiores de la herramienta histórica. Duplicados semánticos, complejidad ciclomática y cobertura porcentual no medidos de nuevo.

La comparación de bloques verificó seis repositorios y 35 handlers con solo las diferencias enumeradas de inyección y simplificación. No acredita equivalencia formal de todo el sistema. Los módulos críticos restantes continúan monolíticos y pendientes del plan 18.
