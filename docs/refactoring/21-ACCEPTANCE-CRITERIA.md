# Criterios verificables de finalización

25 noviembre 2026. Evaluación documentada; C5/C6/C7 propuestas, no ejecutadas. La refactorización estructural **todavía no se declara completada** y la versión de estas ramas **todavía no se declara lista para producción**. Este dictamen no certifica ni altera instalaciones existentes.

## Refactorización estructural completada: salida C5/C6

| Criterio / responsable | Evidencia exigida | Estado actual |
| --- | --- | --- |
| SEC-01: autoridad main/RPC / Seguridad y QA | Matriz de todos los canales privilegiados; principal verificado por sesión y emisor; negativos de ID falsificado, sin sesión, revocación, roles y cambio de negocio; RPC autenticado. Excepciones explícitas. | Falla la frontera de autoridad en users:create; reproducido con dobles sintéticos. |
| INT-01: arranque íntegro / Desarrollo y QA | Un fallo inyectado de migración requerida impide anunciar éxito y escribir; backup verificable, rollback íntegro y recuperación sin repetir efectos. Conservar historial de migraciones. | Pendiente; el catch continúa y no agrega el estado de fallo. |
| DEP-01: dependencias / Seguridad y DevOps | Inventario por artefacto, runtime y herramientas. Avisos alcanzables corregidos o mitigación probada y revisada; ningún crítico grave alcanzable sin resolver. Lock reproducible. | 15 entradas Desktop y 27 Cloud; alcanzabilidad incompleta. |
| SEC-02: soporte y entradas / Seguridad | Método de soporte revocable y auditable aprobado; pruebas de autorización y expiración; escape de entradas pertinentes. Sin secretos ni PII en fixtures o informes. | Verificador compilado confirmado; política pendiente. XSS potencial no demostrado. |
| ARC-01: contexto/UoW / Arquitectura y QA | Piloto de clientes con puertos explícitos y pruebas por negocio; fallo y reentrada no filtran conexión; venta conserva atomicidad. Módulos nuevos no importan fachadas para recuperar estado por efecto lateral. | getDb mejora inyección; contexto mutable raíz todavía sin ese cierre demostrado. |
| ARC-02 Desktop: documento / Desarrollo y QA | Un dueño por documento/instancia; estado y vista separados de efectos. Dos instancias y cambios de cliente/contacto/sucursal no se contaminan; 24 trazas C4, 29 C3 y 124 firmas/callbacks conservados. | Vista, runtime y clientes separados; coordinación y estado de dominio pendientes. |
| ARC-02 Cloud: tickets / Desarrollo y QA | Tabla de transiciones, pruebas de render, errores y respuestas tardías; estado aislado por ticket; API mantiene autoridad de negocio, rol y sucursal. | Modelo puro de 47 líneas y nueve trazas; no equivale a React o navegador completo. |
| Compatibilidad e integridad / QA y Revisión | Contratos IPC/API y normalización; orden de scripts y referencias dinámicas; dinero, stock, NCF, contabilidad y fechas sin diferencias no aprobadas. Suites relevantes y full de ambas plataformas sobre la misma fuente. | C4 histórico: 95 componentes Desktop y 813 casos Cloud aprobados; no nueva ejecución aquí. |
| Arquitectura mantenible / Arquitectura y Revisión | Propietarios, puertos y transacciones documentados; sin nuevos ciclos hacia fachadas; piloto real de clientes y documento permite ampliar sin global nuevo. Legado restante con dueño y tests, sin ampliar su mezcla. | Mapa32 y documento19; separación esencial incompleta. |
| Alcance y documentación / Documentación | IDs P0/P1 estructurales cerrados con evidencia; P2/P3 aplazados; fuentes, comandos, tiempos, skips, cobertura y reversa propia registrados. Diff revisado sin sobrescribir terceros. | Esta evaluación fija el backlog; no resuelve los hallazgos. |

No exige database≤1000 o main/pos≤800. Esos objetivos orientan el escenario C. Se admite un núcleo legado transaccional grande si entradas, contexto, autoridad, rollback y consumidores están delimitados, probados y revisados. **No permite declarar “monolitos eliminados”** mientras sigan SQL, handlers, reglas o vistas de dominios mezclados en raíz. Cierra una etapa suficientemente mantenible, no la descomposición total.

Las dudas comerciales no se resuelven regenerando golden hasta aprobar. Si falla una prueba funcional, detener las unidades dependientes y distinguir regresión de defecto preexistente. Aplazar P2 es válido; un P0 sin corregir impide el cierre. Un P1 sin evidencia o mitigación revisada también conserva abierto su ID.

## Listo para producción: salida C7 por plataforma y entorno

Requiere el cierre estructural y las comprobaciones relevantes para la versión y el artefacto a entregar:

| Área | Criterio y evidencia | Estado actual |
| --- | --- | --- |
| Identidad de la versión | Commit y árbol con fuentes pendientes incluidas; hash de manifiestos y artefactos, versiones Node/Electron/PG. Pruebas del mismo árbol. | HEAD no contiene todos los avances; solo trabajo local autorizado, sin commit/push. |
| Regresión automatizada | verify:quick y verify:full por plataforma; sin fallos ni saltos críticos sin explicar; cobertura con alcance explícito. PG/RLS activas en full. | C4: Desktop95/95 y Cloud813/813. Repetir después de C5/C6. |
| CI remoto | Corridas GitHub Actions realmente verdes del árbol candidato; permisos mínimos, refactor/** y controles principales conservados; publicación deshabilitada. Enlaces, run IDs e informes. | Workflows locales; no se afirma ejecución remota. |
| Windows Desktop | Cuatro variantes: instalación limpia, servicio, upgrade desde versiones representativas, desinstalación y rollback; diferencias POS/TECH. Sin datos reales ni releases. | Pendiente; ASAR macOS o análisis estático no prueban instaladores Windows. |
| E2E comercial | Login, permiso denegado, cliente, ticket/borrador, venta sintética, impresión y devolución; coherencia stock/caja/documento y ausencia de duplicación al reintentar. Electron y web. | VM, fixtures y API parciales; recorrido completo pendiente. |
| Aislamiento | Identidades, roles, dispositivos, empresas y sucursales cruzados rechazados; RLS con rol app sin SUPERUSER/BYPASSRLS; pool sin arrastre de contexto. Configuración del entorno objetivo comprobada con autorización. | 154 PG/RLS locales ejecutadas; configuración real y matriz total de endpoints no acreditadas. |
| Rendimiento y concurrencia | Dataset, cajas, negocios, sucursales, operaciones, duración y presupuestos pactados antes del ensayo. p95/p99, errores, pool, RAM, bloqueos, deadlocks y event loop; última unidad y NCF/reintentos consistentes. | Sin capacidad cuantificada. Sin SLO/carga definidos no emitir certificación. |
| Recuperación y offline | Restore de backup sintético en instalación limpia y conciliación de stock, caja, deudas y documentos. Fallos de IO/arranque/red; reconexión Desktop sin doble efecto. RPO/RTO definidos y medidos. | Hay tests de backup/cutover; falta ensayo operacional completo. Cloud necesita conexión para operar. |
| Hardware e impresión | Escáner, térmica, A4, corte, bridge y drivers por configuración/versión; spooler y reintento sin duplicación. | Contenido y PDF sintéticos protegidos; hardware pendiente. |
| Fiscalidad e integraciones | Homologación autorizada; contratos, errores, reintentos, idempotencia y entrega. Sin credenciales, secuencias ni emisión productivas. | Suites sintéticas no certifican DGII/MSeller; requisito según funciones de la versión objetivo. |
| Seguridad operacional | TLS, proxy, CORS, cookies, rol SQL, RPC/puertos, secretos/logs/PII, rate limit y actualizaciones verificados en configuración objetivo; riesgos residuales registrados. | Producción no inspeccionada de forma invasiva; configuración pendiente. |
| Entrega y reversa | Artefactos verificables, backup, pasos exactos de reversa y compatibilidad con esquema aditivo. Autorización específica antes de publicar. | Esta evaluación no autoriza publicar. |

Si un control no aplica, justificar artefacto, entorno y responsable; no marcar omitido como aprobado. Cloud web no necesita instalador Windows para su build, pero Desktop y bridge Windows sí para sus entregas. Cada plataforma recibe su dictamen; el éxito de una no suple a otra.

## Evidencia creada en esta evaluación

Inventario AST/grafo y huellas SHA256 de archivos de texto seleccionados; metadatos Git, locks y workspaces; probe del callback users:create con authRepo/usersRepo sintéticos; consultas npm audit en copias temporales; lectura de código y resultados C4; fuentes oficiales Electron/PostgreSQL y avisos de paquetes. Cero bases reales abiertas, migraciones, builds, instalaciones o despliegues. No cubre rutas no seleccionadas ni una auditoría completa del historial de secretos.

Reproducción segura: `git status --short --branch`, `git rev-parse HEAD`, conteo físico y AST de fuentes; extraer callback sin importar main.js y ejecutar con repos dobles; copiar manifiestos/locks, incluidos workspaces, a temporal y ejecutar `npm audit --package-lock-only --ignore-scripts --json`. La consulta requiere red y cambia con el registro. Los perfiles verify generan datos y builds: ejecutarlos dentro del marco autorizado y con aislamiento, no como una lectura inocua. Este análisis estático no reemplaza los informes C4.

Scripts, inventario y auditorías actuales permanecen en `/private/tmp/velo-closure-assessment` y pueden expirar; los resultados, hechos y criterios quedan resumidos en18–21. El probe utilizó el guard y callback AST reales, presentes también en HEAD: mismo emisor sintético, ID cajero rechazado, ID administrador declarado aceptado, una llamada al create doble, cero IO productivo. Reproduce el defecto de confianza; no es explotación de la app instalada.

## Revisión y reversa documental

Verificar solo cuatro documentos nuevos y un encabezado AI_HANDOFF con historia íntegra en cada worktree. Comparar las huellas de fuentes, manifiestos, tests, configuración y documentación previa contra el inventario inicial; comprobar whitespace del cambio propio. No reset global. Reversa propuesta: retirar únicamente los cuatro documentos creados y recuperar el encabezado previo de AI_HANDOFF tras comprobar que no existe trabajo posterior. Requiere autorización; no ejecutada.

## Decisión solicitada

Autorizar plan B y comenzar C5: diseño de identidad y soporte, pruebas negativas, resultado de arranque y clasificación/corrección acotada de dependencias. C6/C7 quedan delimitadas; cambios mayores de alcance, infraestructura, commits/push, migraciones reales y despliegues necesitan permisos concretos aparte. Hasta esa decisión no implementar nuevas campañas. Al cumplir C6 y sus criterios estructurales, cerrar la etapa; no abrir C8/C9 por tamaño remanente.

## Actualización C6 — 27 noviembre 2026

El estado histórico anterior corresponde a25noviembre y no describe el árbol actual. C5 formal aprobada50; evaluación actual por criterio, contratos, pruebas, responsables y limitaciones en52-C6-STRUCTURAL-CLOSURE.md. Pilotos ARC-01/ARC-02 satisfechos localmente; aceptación de producción/C7 pendiente.
