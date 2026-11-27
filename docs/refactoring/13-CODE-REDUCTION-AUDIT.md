# 13 — Auditoría de reducción: recuperación y estabilización

> Corte posterior: la campaña C1 está documentada en [20-CAMPAIGN-PROGRESS.md](20-CAMPAIGN-PROGRESS.md), con métricas en [19-CAMPAIGN-METRICS.md](19-CAMPAIGN-METRICS.md). Este archivo conserva el corte anterior.

Recuperación iniciada el 23 noviembre 2026; cierre de esta unidad el 24 noviembre 2026. Fuente Desktop: `refactor/arquitectura-1.66.6` / `a2e7e61`; Cloud: `refactor/arquitectura-cloud` / `ec1ae9d`. Sin commits ni publicaciones.

## Alcance verificado
Se conservaron los cambios sin commit de DeepSeek. Se leyeron los documentos 00–12 y se contrastaron los cinco módulos extraídos con sus consumidores y rutas reales. No se repitió la auditoría funcional de los 26 módulos.

Confirmados: `fixed-assets-repo`, `conduce-repo`, `crm-repo`, handlers `assets` y `banking`. Los requires de los repositorios resuelven a `lib/money` y `lib/dates`. Las dependencias de sus fábricas y registradores están inyectadas desde database/main.

## Hallazgos y clasificación
- **Regresión de extracción corregida:** banking conservaba `require('./database')`, válido desde main.js y roto desde la carpeta nueva. Se reprodujo ejecutando el handler real; el chequeo IPC estático no detectaba el fallo. Ahora recibe `getDb` desde main, con la misma resolución diferida y consultas.
- **Suposición preexistente de ubicación corregida:** el verificador de paridad Cloud buscaba Desktop en su carpeta padre. Se agregó `VELO_DESKTOP_ROOT` opcional; el comportamiento por defecto se conserva. La ejecución con el worktree real pasó.
- **Preparación de entorno, resuelta:** npm ci no había generado el cliente Prisma de aplicación. El primer typecheck y 10 suites de tests fallaron por tipos/cliente ausentes. Después de db:generate se repitieron los chequeos. No se cambió código de negocio para resolverlo.
- **Fixture de upgrade:** la invocación inicial sin ruta terminó con salida 2 porque no existe data/velo.db en este worktree. Se repitió con una base sintética explícita; pasó. No se abrió ninguna base real. Esa corrida verifica repetición de migraciones sobre esquema actual, no todas las versiones históricas.
- **Documentación heredada contradictoria:** 05–08/11–12 mezclan estados anteriores y posteriores. Se conservan como historia y apuntan al estado verificado en 17.

## Oportunidad priorizada en esta sesión
Envíos tiene un repositorio dependiente únicamente de la conexión activa y cuatro consultas de resumen sobre la misma tabla. Caracterizarlo permite reducir recorridos de SQLite sin cambiar totales ni mutaciones, y separar su responsabilidad de database.js.

BankRecon, accounting y sales permanecen pendientes de caracterización propia. No se eliminan validaciones ni contratos por semejanza textual. No se actualizaron dependencias ni se alteró la fiscalidad.
