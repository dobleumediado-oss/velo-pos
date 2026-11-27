# Arquitectura restante y límites de esta etapa

25 noviembre 2026. Foto de los worktrees identificados en18. Documento de análisis; no se trasladó código. Mapa detallado anterior preservado: [32-C4-RESPONSIBILITY-MAP.json](32-C4-RESPONSIBILITY-MAP.json).

## Método y limitaciones

Inventario AST de135 archivos JS Desktop y337 JS/TS/TSX Cloud de producción seleccionados (raíz/src/lib o apps/packages, sin vendor/node_modules/generados). Cero diagnósticos de sintaxis en esa selección. No equivale a lint/typecheck/build. Complejidad estimada =1+if/ternarios/bucles/case/catch/operadores lógicos por función, excluyendo funciones anidadas; es heurística de priorización, no McCabe certificado ni medida de defectos. JSX/guardas aumentan el indicador. Conteo físico incluye comentarios/blancos.

Grafo de imports/require literales locales de la selección, resolviendo índices/.js→.ts y aliases conocidos: **ninguna componente fuertemente conexa de más de un archivo**, tanto con dependencias perezosas como sin ellas. No certifica ausencia de ciclos de negocio, globals de scripts o plugins dinámicos. require no literal observado main.js:5741: path.join hacia tools/license-provider.js, condicionado a desarrollo no empaquetado; no marcado como import roto. Orden de scripts y consumidores HTML siguen verificados por contratos C2–C4, no por ese grafo.

No hay inventario global probado de código muerto. clearDocument Cloud tiene consumidor JSX; las124 funciones POS Desktop mantienen nombre/aridad y referencias potencialmente dinámicas. No eliminar wrappers por parecer triviales. Duplicaciones C4 demostradas son las recogidas en31; similitud entre UI/fiscalidad/negocio no prueba equivalencia.

## Desktop: propietarios y prioridades

| Subsistema / evidencia | Bien separado / conservable | Acoplamiento restante | Tratamiento |
| --- | --- | --- | --- |
| Electron main / main.js10340 | preload separado, módulos de transporte y handlers extraídos; impresión y ventanas tienen servicios. | Ciclo app, autorizaciones, importaciones, LAN, impresión, lógica comercial y396 handlers/45 prefijos en raíz. Algunos deciden identidad por payload. | **Obligatorio:** frontera de identidad/autorización y registro trazable. **Recomendado:** extraer familias restantes cuando se modifiquen. No mover396 callbacks sin revisar confianza. |
| Preload / preload.js | Whitelist de métodos, sin Node genérico para renderer. | Payloads amplios y userId declarado; whitelist no es autorización. | **Obligatorio:** contratos mínimos/validación/actor main; compatibilidad del shape público salvo corrección de seguridad aprobada. No exponer invoke arbitrario. |
| SQLite / database.js13451 | WAL,foreign_keys,timeout; transacciones en operaciones centrales; repos extraídos con factories/getDb. | db/dataDir/DB_PATH compartidos, inicialización, esquema e integridad junto a19 repos/9131líneas. | **Obligatorio:** contexto/UoW y resultado de arranque. **Recomendado:** extracción posterior por dominios completos. Conservar repos críticos dentro de una transacción. |
| Renderer / src/js/data.js,app.js,pos.js | Vanilla/offline, router y módulos, impresión central print.js, módulos POS separados. | Cachés CFG/DB/user, workspace invoices/activeInvoice, callbacks HTML, orden de scripts global. | **Obligatorio:** propietario del documento POS y puertos de efectos. **Recomendado:** vistas/historial/config cuando cambien; sin framework/buildstep nuevo. |
| POS búsqueda/escáner/borradores/clientes/vista | Factories C1–C4, runtime15líneas; módulos aislados con caracterización. | Clientes17 colaboradores; modal23datos/7helpers; efectos de cobro y selección fiscal en entrada. | Mantener helpers puros; agrupar puertos coherentes de consultas/estado/efectos, no service-locator opaco. |
| Ventas/caja/contabilidad/NCF/e-CF | Consistencia local, claves de operación y suites específicas. | Mutaciones cruzan stock,unidad,caja,AR y contabilidad; errores/rollback no admiten límites de transacción independientes. | Conservar núcleo transaccional legado, documentar dueño/entrada/salida. Extraer políticas puras solo con pruebas específicas; no cambia por campaña estética. |
| Impresión/integraciones | Servicio print.js central y perfiles, PDF/A4/bridge; clientes externos localizados. | printReceipt402líneas, plantillas con globals, spooler/red/hardware. | P2 modularizar plantillas/adaptadores; P1 operacional probar hardware/reintentos. No llamada directa desde módulos nuevos al print IPC. |
| Arranque/versionado/recuperación | Migraciones aditivas y respaldos conservados. | Error se registra pero arranque continúa; esquema y conexión mezclados. | INT-01 antes del cierre; ejecución solo sintética autorizada. No reescribir historial MIGRATIONS. |

## Monolitos: evidencia distinta de tamaño

| Archivo / grupo | Medida actual | Dependencias y contrato | Simplificación/extracción razonable |
| --- | --- | --- | --- |
| database.js | 13451; salesRepo2756,accounting1443,serviceOrders1134,customers883,cash559; createTables1165 | module.exports sigue siendo fachada de consumidores; getDb debe resolver negocio correcto; SQL/transacciones cruzan dominios. createSaleTx en5743 ocupa1259líneas, indicador521. | Separar contexto de persistencia y lector clientes piloto; no envolver todo salesRepo en un módulo gigante y llamarlo descompuesto. Preparar política pura de validación/cálculo antes de tocar transacción. |
| main.js | 10340;396 registros/45 prefijos | Eventos Electron, bridge local/remoto, autorización, repos, filesystem,printer. | Registro seguro de canales y actor/contexto; helpers de validación por familia. API IPC pública se mantiene trazable, con errores de autorización explícitos. |
| src/js/pos.js | 3510; finalizarVenta643(ind370),reventa204,render146,modal103,precio84,checkout83 | DB/CFG/user,documento activo, API, modal/toast/print y navegación.124 firmas públicas. | Un controlador de documento por instancia y adaptadores de UI; separar efectos de modal de reglas de finalizarVenta. No cambiar cálculo/NCF/pagos por refactor. |
| ventas.js / configurar / clientes / inventario | 4698/3165/3104/2849 | DOM,cache,IPC y políticas de cada pantalla; no revisados todos sus flujos en profundidad aquí. | P2 por próximas funcionalidades; reglas compartidas solo tras equivalencia demostrada. |
| importar.js | 2362; ejecutarImportacion682(ind306) | Validación,formatos,preview,conflictos,escrituras. | P2 separar normalización/preview del aplicador con fixtures; P1 si cambia la entrada/importación utilizada en producción o se acredita exposición insegura. |
| print.js / plantillas.js | printReceipt402(ind251); renderCartaRecibo433(ind185) | Plantilla/datos/perfil/hardware; no comparación semántica integral nueva. | Conservar servicio central. P2 proyectores de documento y vistas puras, aceptación hardware obligatoria separada. |
| versioning.js / sale-corrections-repo.js | 3062/2712 | Historial aditivo y lógica de correcciones protegida; longitud no implica división necesaria. | Guardar resultado/estado de arranque, sin fragmentar migraciones históricas ni romper corrección atómica. |

La prioridad deriva de autoridad, propiedad de estado y límites de transacción, no de los indicadores. No hay base para decir que521 implica vulnerabilidad ni que una función de50líneas es segura.

## Cloud: capas existentes y trabajo necesario

| Subsistema | Estado observado | Decisión |
| --- | --- | --- |
| Frontend/rutas/componentes/hooks | Next App Router con componentes y helpers compartidos; POS1194 mezcla hooks,ciclo de tickets,API,impresión y JSX. | ARC-02: aislar coordinador de documento/tickets con pruebas de render; mantener páginas como composición. Otras páginas P2. |
| API/rutas/servicios | Fastify, schemas Zod, requirePermission/actor, servicios separados. sales.ts706 contiene transacción central de466líneas(ind229). | Mantener autoridad en API y UoW; no repartir cada paso de checkout entre transacciones. Revisar límites Zod/dependencias y bypass sistema enC5. |
| Prisma/PostgreSQL/RLS | db.ts único acceso contextual, tenant transaccional y locks; migraciones con restricciones/FORCE RLS, pruebas154 ejecutadas. | Conservar diseño; completar inventario de accesos privilegiados y validar rol/config real enC7 sin credenciales productivas en tests. |
| Autenticación/autorización/multiempresa | Sesión derivada del servidor, membresía/branch/device, cookies HttpOnly/SameSite y permisos. Proxy web solo redirige por presencia de cookie; API mantiene autoridad. | No confundir routing web con control de acceso. Probar matriz negativa por rol/tenant/sucursal/token revocado; no reescribir auth para “modularizar”. |
| Contratos / packages/contracts/src/index.ts1166 | Validaciones y tipos compartidos, entradas públicas de imports. | P2 dividir por dominios con index de reexport si existe demanda; no cambiar serialización/unidades/centavos o milésimas. No compartir automáticamente reglas Desktop/Cloud por nombres parecidos. |
| PWA/build/bridge | Build existente; sw.js limita caché a estáticos/offline; bridge imprime/actualiza fuera de API. | Mantener requisito de conexión Cloud; comprobar instalabilidad/cache/upgrade y hardware real enC7. Bridge engines.cjs855 P2 por cohesión, no tamaño solo. |

Otros focos: settings630,dashboard626,app-shell626,sales620; CatalogPage437(ind159),SalesPage514(ind116),CustomersPage487(ind100),ServiceWorkspace451(ind89). Son candidatos de componentes/selectores, no bloqueos demostrados. La página POS tiene1136líneas de función/ind157; separar estado y efectos beneficia mantenibilidad, pero no sustituye validación de venta/autorización en API.

Tickets Cloud: modelo47líneas ya extraído; captura/restauración/persistencia local,activeTicket,setters,heldId y borradores remotos continúan en página. Repetición de campos puede contener diferencias intencionales (precio vigente vs manual,autorización limpiada,documento origen). Debe existir una tabla de transiciones nuevo/cambiar/cerrar/limpiar/retomar/vender/restaurar/catálogo incompleto/error. clearDocument491 no limpia todos los mismos campos que otros handlers: es un punto de caracterización, **no se declara bug** sin demostrar la regla comercial esperada.

## Arquitectura objetivo para cierre esencial

Desktop: renderer → preload de capacidades → registro IPC con emisor válido y principal de sesión → caso de uso con contexto de negocio/UoW → repos de dominio → SQLite. RPC autenticado construye un contexto propio; no inventa un WebContents ni confía en ID enviado. Composición Electron aporta puertos de impresión/archivos/reloj, sin SQL desde renderer. Adaptadores nuevos reciben dependencias; no importan main.js ni database.js para recuperarlas por efecto lateral. Núcleo legado restante queda identificado por entrada, contexto y transacción, sin expandir su alcance en funcionalidades nuevas.

POS: fachada compatible → controlador del documento → estado por instancia + políticas puras; vistas reciben modelo/datos, efectos se inyectan (consulta,modal,notificación,impresión). Cliente/representante/sucursal se capturan juntos; una instancia no muta otra. La persistencia de borradores tiene contrato propio; no confundir estado de UI con operación confirmada.

Cloud: página/componentes → coordinador de tickets/documento → helpers puros y cliente API → rutas/permiso → servicio transaccional → withTenant/Prisma/RLS. Un único dueño de transición; respuestas tardías no sobrescriben otro ticket/negocio. API vuelve a verificar tenant,sucursal,permisos/precio/stock; web no es fuente de autoridad.

## Estimación y distinción de métricas

C4 confirmado:904líneas retiradas y1020añadidas en diff productivo, neto **+116**;772 salieron de entradas,888 están en cuatro módulos nuevos; al menos679líneas sustantivas trasladadas literalmente.30 sentencias repetidas eliminadas localmente (50→20); Cloud cuatro maps→helper y dos predicados→uno. No sumar esas sentencias como líneas netas ni contabilizar todo movimiento como eliminación. Esta evaluación: **0líneas productivas eliminadas/simplificadas/trasladadas/añadidas;0dependencias cambiadas**.

Proyección condicionada de B: si C6 traslada lector clientes/adaptador y coordinación de documento/modal, database puede quedar aproximadamente12–13.5k, main9–10.5k,pos2–3.5k y página POS Cloud0.7–1.2k. Son bandas de planificación desde tamaños y grupos observados, no compromiso ni delta neto: C5 añade controles y tests, wrappers conservan firmas, catálogo clientes no equivale a las883líneas completas de customersRepo. Reducción neta total todavía no estimable sin probar equivalencia; medir por unidad con baseline propio. Es aceptable quedar dentro o fuera de esas bandas si se cumple21.

Objetivo completo C (facades sin SQL/reglas/vistas ajenas, responsabilidad por propietario, sin dependencias de vuelta y contratos protegidos) sigue válido como evolución, con orientativos1000/800/800. Requeriría trasladar al menos buena parte de9131líneas de repos,1165de esquema y cientos de handlers; seguirá existiendo como código en módulos. No hay estimación defendible de reducción neta ni fecha. **Cerrar B no significa declarar que esos tres monolitos estén completamente descompuestos.**
