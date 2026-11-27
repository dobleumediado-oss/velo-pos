# 16 — Arquitectura modular actual

> Corte posterior: la campaña C1 está documentada en [20-CAMPAIGN-PROGRESS.md](20-CAMPAIGN-PROGRESS.md), con métricas en [19-CAMPAIGN-METRICS.md](19-CAMPAIGN-METRICS.md). Este archivo conserva el corte anterior.

Recuperación iniciada el 23 noviembre 2026; cierre de esta unidad el 24 noviembre 2026. Fuente Desktop: `refactor/arquitectura-1.66.6` / `a2e7e61`; Cloud: `refactor/arquitectura-cloud` / `ec1ae9d`. Sin commits ni publicaciones.

## Fronteras conservadas
- main.js compone Electron y registra handlers por dominio. banking recibe repositorios, auditoría, política de autorización, normalizadores y el getter de conexión; no importa database desde su ubicación propia.
- database.js mantiene inicialización, esquema y la fachada pública. Las fábricas extraídas reciben getDb y colaboradores explícitos; no abren otra base ni capturan permanentemente una conexión de negocio.
- src/main/repos contiene activos fijos, conduces y CRM, además de Envíos en esta unidad. Se preservan nombres, firmas y exports consumidos por main.
- El renderer conserva IPC vía window.api, JS vanilla y el orden de carga vigente. POS y ventas no se modularizaron en esta estabilización.
- Cloud conserva Next.js/Fastify/PostgreSQL y sus workspaces. Solo cambió una herramienta de paridad y su documentación; no hay cambios productivos de web/API.

## Dependencias revisadas
Se resolvieron los requires locales recorridos por el guardián de empaquetado; no quedan advertencias de resolución tras el arreglo. Se revisaron las referencias a __dirname/__filename, rutas y colaboradores de los módulos extraídos. Los módulos de repositorio no importan la fachada database, y banking recibe un getter: las unidades de esta sesión no agregan ciclos hacia esa fachada. Esto no equivale a una certificación de ausencia de ciclos en todo el producto.

## Próxima secuencia
Caracterizar y separar bankRecon antes de accounting; dejar sales al final por sus transacciones y colaboradores. Antes de dividir POS, migrar con cuidado los arneses que leen funciones por su posición textual. No introducir capas compartidas entre Desktop y Cloud hasta demostrar equivalencia de contratos.
