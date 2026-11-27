# Evaluación de cierre después de C4

Evaluación: 25 noviembre 2026. Alcance autorizado: lectura segura y documentación; ninguna campaña nueva implementada. Este diagnóstico se refiere a los worktrees con cambios pendientes, no al código desplegado ni a los checkouts principales.

## Decisión propuesta

Recomendar **escenario B: tres campañas acotadas**: C5 seguridad e integridad, C6 fronteras estructurales esenciales, C7 aceptación operacional. C5/C6 permiten cerrar la etapa estructural si cumplen los criterios; C7 permite evaluar preparación para publicar en cada plataforma. No comprometer fechas. C8/C9 no forman parte del mínimo recomendado.

No cerrar ahora: hay un defecto de autorización Desktop confirmado con colaboradores sintéticos y riesgos de arranque/dependencias pendientes. Tampoco convertir los 19 repositorios restantes en 19 campañas. Una concentración transaccional protegida puede conservarse como núcleo legado con propietario y contratos explícitos. No se declara seguridad o escalabilidad integral.

## Estado contrastado

| Plataforma | Worktree autorizado | Rama | HEAD base |
| --- | --- | --- | --- |
| Desktop | /Users/mac/.local/share/opencode/worktree/eeddcb/velo-1666 | refactor/arquitectura-1.66.6 | a2e7e61babb4ec47922766cae2198c371ac6194d |
| Cloud | /Users/mac/.local/share/opencode/worktree/eeddcb/velo-cloud-refactor | refactor/arquitectura-cloud | ec1ae9d42f340ecf6d1740c2682ac04520e34d06 |

Al inventariar: 83 entradas de estado Git Desktop y 22 Cloud, incluidas carpetas no seguidas; no son 83/22 archivos propios de esta evaluación. HEAD solo identifica la base: las evidencias C4 incluyen cambios sin commit. Ambos checkouts principales tienen otras revisiones; no se sincronizaron ni se tocaron. Se leyeron reglas, fichas, lecciones, relevo y documentación relevante DeepSeek/C1–C4/runners. La ficha Desktop y package.json prevalecen sobre menciones antiguas a Electron29: el lock actual fija Electron41.7.1.

Los cuatro nombres exactos de esta evaluación no existían. Se añaden sin reemplazar documentos antiguos con numeración coincidente. Los informes iniciales conservan bloqueos históricos: la rama Cloud ya está autorizada y las 154 pruebas PG/RLS ya se ejecutaron en C4; esos puntos dejaron de ser bloqueos de infraestructura local. El relevo C4 sugiere lectores de clientes como siguiente paso; este plan propone anteponer el límite de identidad descubierto, pendiente de aprobación.

## Evidencia de pruebas existente, no repetida ahora

Fuente: [33-C4-VALIDATION.md](33-C4-VALIDATION.md) y resúmenes de c4-results. Se contrastaron tamaños/código actual; no se ejecutaron verify:quick/full en esta evaluación porque crean bases, ejecutan migraciones sintéticas y generan builds. No se cuentan resultados históricos como pruebas nuevas.

| Evidencia local C4 | Resultado documentado | Tiempo suma de pasos |
| --- | --- | --- |
| Desktop quick final | 15/15 componentes; tras cada unidad relevante también15/15 | 13.497s final |
| Desktop full | 95/95 componentes, no 95 casos individuales | 207.342s |
| Cloud quick | 659 casos aprobados,154 omitidos deliberadamente | 130.003s |
| Cloud full | 813 aprobados,0 fallidos,0 omitidos; incluye154 PG/RLS | 586.349s |
| Cloud sandbox HTTP | 6/6; PG temporal detenido | Incluido en full |

Cloud: cobertura configurada 54.73% líneas,94.01% funciones,78.34% ramas. Desktop: V8 parcial; no mide automáticamente todo el renderer evaluado en VM. Estos números no certifican cobertura funcional completa. ASAR/macOS/Electron locales no equivalen a instaladores Windows ni a una corrida hospedada. El contrato Desktop cruzado opcional del sandbox Cloud no se ejecutó en ese perfil.

## Hallazgos priorizados

| ID / prioridad | Evidencia actual y estado | Decisión de cierre |
| --- | --- | --- |
| SEC-01 **P0** | main.js:1880 users:create /1897 users:update consultan authRepo con requestUserId del payload e ignoran el evento. preload.js:32 expone el payload; ipc-bridge.js:165 pasa args sin principal autenticado. Prueba aislada del callback real: mismo sender sintético, ID cajero rechazado, ID administrador declarado aceptado y usersRepo.create doble llamado una vez. _connRequireSA main.js:1207 acepta igualmente un ID declarado. | Bloquea nuevas entregas que dependan de autorización fiable. Vincular identidad a sesión verificada en main y contexto RPC autenticado; inventariar todos los canales privilegiados. No basta validar solo la URL del emisor. |
| INT-01 **P1** | versioning.js:2744 marca app_version antes de runMigrations; catch en2790ss registra y continúa; initVersioning puede anunciar lista sin propagar el fallo. Cada migración sí tiene transacción. No se ejecutó una migración fallida ni se observó corrupción real. | Resultado de arranque verificable; ante esquema obligatorio incompleto bloquear escrituras y no anunciar éxito. Conservar migraciones existentes y respaldos. |
| DEP-01 **P1** | Auditoría npm actual de locks copiados: Desktop15 entradas (6moderadas/9altas); Cloud27 (17moderadas/8altas/2críticas). Paquetes y exposición se separan abajo. | Clasificar alcanzabilidad y corregir/mitigar los avisos relevantes para los artefactos objetivo. No ejecutar audit fix --force ni imponer cero avisos sin analizar. Si se demuestra explotación grave alcanzable, elevar aP0. |
| SEC-02 **P1** | main.js:666 _isSupportMasterPassword compara contra un verificador compilado; login y aprobación privilegiada admiten esa ruta. Existencia confirmada; no se obtuvo contraseña ni se intentó login real. CSP con unsafe-inline y HTML dinámico amplían superficie, sin exploit XSS demostrado. | Decidir soporte revocable/auditable y caracterizar autorizaciones; revisar/escapar los puntos de HTML con datos no confiables. No eliminar soporte comercial ni endurecer CSP a ciegas. |
| ARC-01 **P1** | database.js:289 initDetachedDB sustituye temporalmente db/dataDir/DB_PATH y restaura en finally; repos raíz comparten conexión mutable. Repos extraídos reciben getDb. | Límite de contexto/UoW por operación y negocio, probado con piloto de clientes y rollback/reentrada. No hay corrupción concurrente demostrada; la dependencia implícita impide demostrar aislamiento composicional. |
| ARC-02 **P1** | POS Desktop mantiene invoices/activeInvoice/DB/CFG/user y finalizarVenta643líneas; selección ya extraída declara17 colaboradores. Cloud conserva hooks/efectos/API junto a tickets;9 trazas no ejecutan React. clearDocument Cloud491 sigue usado por botón998. | Un dueño explícito del documento y adaptadores de efectos; pruebas de render/transiciones y errores. No declarar clearDocument muerto ni corregir reglas de limpieza sin caracterización. |
| OPS-01 **P1 aceptación** | Workflows preparados localmente; faltan ejecución remota del mismo árbol, Windows, E2E comerciales, hardware, carga y restauración operativa. | Bloquea “listo para producción” en el entorno correspondiente, no obliga a extraer todos los repos para terminar C6. |
| ARC-03 **P2** | 19 repos raíz/396 registros IPC/45 prefijos; contratos estables y suites. ventas.js4698/config3165/print2441, Cloud otras páginas y contratos1166. | Extraer por demanda de cambio o riesgo probado; no por superar1000líneas. Conservar núcleo fiscal/transaccional protegido. |
| ARC-04 **P3** | Uniformidad de nombres/carpetas, fragmentación cosmética y eliminación de fachadas públicas solo por brevedad. | Fuera del cierre. No eliminar APIs dinámicas sin consumidores demostrados. |

SEC-01 es un fallo de frontera de confianza confirmado en el código, con consecuencia privilegiada reproducida contra dobles; no es una intrusión demostrada contra la app instalada o la red. Requiere capacidad de invocar el bridge desde renderer. El callback y guard ya están idénticos en HEAD: **preexistente a C4**. El catálogo de usuarios en database.js:3088 proyecta campos sin contraseña; no se acusa filtración de hashes por users:getAll. auth:getSuperPass, pese al nombre, devuelve identificación de equipo; no se considera fuga de contraseña. No hay regresión C4 conocida pendiente dentro del alcance probado; el defecto contact.document introducido durante C4 fue corregido y revalidado antes de otra unidad.

## Seguridad: controles, límites y dependencias

Desktop usa contextIsolation:true, nodeIntegration:false, webSecurity:true y sandbox en empaquetado (main.js:550); whitelist preload, bloqueo de navegación/ventanas y bcrypt. Eso no resuelve SEC-01. RPC (src/main/net-server.js:32) escucha por defecto0.0.0.0, HTTP, con clave de terminal/allowlist; Tailscale/topología/firewall son controles de despliegue pendientes de comprobar, no evidencia de exposición pública. Los archivos de datos/env reales no se abrieron.

Cloud: lib/auth.ts deriva actor/tenant de sesión hasheada y comprueba revocación/caducidad, usuario/negocio/membresía/dispositivo activos; requirePermission aplica permisos. Rutas POS drafts comprueban propietario y withTenant. db.ts:16 establece tenant en transacción; withSystem:28 permite bypass explícito para funciones de sistema. Prisma, SQL parametrizado, restricciones y políticas ENABLE/FORCE RLS aportan defensa comprobada localmente. No se verificaron credenciales, rol SQL real, cookies/TLS/domains, secretos desplegados ni topología de producción. trustProxy:true (app.ts:62) exige que el proxy y el acceso directo estén controlados; no se probó suplantación de cabeceras. Helmet sin CSP en API no prueba por sí mismo XSS de la web; revisar la política web por separado.

La guía oficial [Electron Security](https://www.electronjs.org/docs/latest/tutorial/security) recomienda validar el emisor IPC. La validación de origen y la autorización de usuario son controles distintos. [PostgreSQL16 RLS](https://www.postgresql.org/docs/16/ddl-rowsecurity.html) documenta el bypass de superusuarios/BYPASSRLS: el éxito con el rol sintético no acredita el rol productivo. También queda inventario completo de endpoints withSystem y minimización de logs/PII; no se encontró evidencia suficiente para afirmar una fuga concreta.

Auditorías: npm audit --package-lock-only --ignore-scripts --json sobre copias temporales de manifiestos/locks, incluidos workspaces Cloud; sin instalar. Resultado exit1 por avisos, no PASS. Primer intento falló por ENOTFOUND del sandbox; se repitió con acceso aprobado. Ejecución final Desktop2.18s/Cloud3.02s. Las cifras cuentan entradas de paquetes y propagaciones; no CVE independientes. Metadata de copia inicial Cloud sin workspaces no se usa para clasificar runtime.

| Paquete/cadena | Evidencia y exposición | Tratamiento |
| --- | --- | --- |
| Electron41.7.1 y electron-updater6.8.3 | Avisos altos en ambos locks. Electron figura dev por instalación, pero se distribuye como runtime Desktop; Cloud lo usa en herramientas/cliente Desktop, no se asume que sirve la API. builder-util-runtime propaga aviso de redirect/credenciales al updater. | Inventariar artefactos y opciones reales; actualización compatible y prueba de navegación/actualización/instaladores antes de publicar. No se probaron condiciones del aviso en producción. |
| Vitest3.2.7 / tinypool1.1.1 | Dos entradas críticas Cloud, herramientas de pruebas; no equivalen a dos fallos críticos del servidor API. El aviso tinypool depende de contaminación del prototipo en opciones de workers. | Aislar CI sin secretos de producción y resolver con actualización compatible o mitigación documentada; no saltar automáticamente a Vitest5. |
| Zod3.25.76 | Alto Cloud; dependencia de API/contratos, aviso de agotamiento de memoria con colecciones grandes. | Revisar límites HTTP y esquemas alcanzables, ensayar payloads limitados en aislado; decidir parche/mitigación. No enviar payload de estrés al servidor real. |
| source-map-js / vite / brace-expansion / glob y cadena ESLint/cobertura | Superficies distintas: build, tests, tooling o transitivas. @vitest/coverage-v8,test-exclude,glob añadieron3 entradas moderadas propagadas al incorporar cobertura, según comparación de runners. | Clasificar por uso, no ocultar dev ni actualizar todo como una sola unidad. |
| extract-zip y @xmldom/xmldom | Avisos altos de archivo/symlink o XML según lock; la presencia no demuestra entrada no confiable alcanzable. | Revisar imports/importadores y distribución; una cadena de build también importa para integridad de artefactos. |

Fuentes consultadas del aviso: [updater](https://github.com/advisories/GHSA-p2f4-r6v6-j797), [tinypool](https://github.com/advisories/GHSA-5gmw-xhrv-c9v3), [Zod](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5), [extract-zip](https://github.com/advisories/GHSA-7pqw-9j4j-h8q3). No se fija aquí una versión de actualización sin ensayo de compatibilidad. La cantidad Cloud coincide con runners; la evolución del registro npm no demuestra que C4 añadiera vulnerabilidades. Ninguna dependencia cambió en esta evaluación.

## Escalabilidad: qué está sustentado

| Dimensión | Capacidad actual observada | Límite/validación pendiente |
| --- | --- | --- |
| Módulos/funcionalidades/verticales | Flags de módulos, repos/factories, bridge y vertical TECH; pruebas de contratos/verticales existentes. | Cambios transversales aún cruzan globals y dos entradas grandes; ARC-01/02 y políticas IPC son obligatorias. No hace falta reescribir ambos productos. |
| Negocios Desktop | Directorios/conexión por negocio y pruebas detached; operación local offline. | Conexión mutable y SQLite síncrono en main; un escritor por archivo, busy_timeout/WAL no garantizan ausencia de pausas ni permiten crecimiento ilimitado. |
| Multi-terminal/sucursales | RPC y contexto terminal/negocio; Cloud actor/branch/warehouse, transacciones y RLS. | Identidad RPC, conflictos, pérdida de red, cambio de negocio y carrera sobre stock/NCF necesitan pruebas negativas y concurrentes. |
| Multiempresa Cloud | Tenant ligado a sesión, withTenant, RLS y pruebas aisladas ya ejecutadas. | Rol productivo, alcance de bypass, exportaciones y pertenencia por sucursal requieren aceptación; no se afirma aislamiento de cada endpoint por muestreo. |
| Volumen/concurrencia Cloud | PostgreSQL, locks de filas FOR UPDATE en sales.ts y advisory locks por tenant en db.ts. | Capacidad/pool/timeouts/deadlocks/noisy-neighbor no medidos; locks son coordinación, no benchmark. Definir carga y p95/p99/RAM/errores antes de medir. |
| Pruebas aisladas | Perfiles separados, SQLite/PG desechables, fixtures sintéticos, cobertura e informes. | VM y dobles no cubren interacción Electron/React completa, actualizaciones reales, hardware ni todos los fallos. |
| Offline | Desktop conserva SQLite/renderer local; suites relevantes históricas. | Cloud PWA cachea estáticos/página offline y excluye API en sw.js; **no es POS transaccional offline**. No prometer paridad offline Cloud. |
| Crecimiento operativo | Contratos y servicios de negocio Cloud, migración/continuidad Desktop. | Ensayos de restauración, permisos, recursos y despliegue por versión siguen pendientes; no existe cifra de negocios/usuarios simultáneos validada. |

Conclusión: hay una base modular y comprobable para seguir desarrollando; no hay evidencia para certificar escalabilidad física o seguridad completa. Desarrollo de bajo riesgo fuera de las fronteras bloqueadas es viable, pero cerrar SEC-01 debe preceder funcionalidades que amplíen autoridad/usuarios.

## Cobertura comercial y operacional

| Flujo | Protección existente inspeccionada (histórica C4) | Falta de aceptación |
| --- | --- | --- |
| Ventas/precios/crédito | Desktop test:pos,checkout,walk-in-credit,pos-policy; Cloud checkout,pos-checkout-details,sale-price integration. | E2E navegador/Electron real, reintento doble click y caída de conexión con verificación de un único documento. |
| Inventario/compras/devoluciones | product-units,imei-consistency,inventory-count,serialized-sale; Cloud purchases,returns,trade-in/consignment integration. | Contención de última unidad, concurrencia de dos cajas y reversión por fallo a mitad. |
| Caja/contabilidad | financial-core,cash-policy,system-doctor; Cloud financial-events,cashier-like-desktop,receivables integration. | Cuadre end-to-end tras fallo/reintento y restauración; ningún movimiento real permitido. |
| NCF/e-CF/DGII/MSeller | test:ncf,desktop-ecf; Cloud document-numbering,ecf-environments,mseller-emission,electronic-invoicing. | Datos/transportes sintéticos no certifican emisión fiscal real; usar solo homologación autorizada, jamás secuencias o credenciales reales en pruebas. |
| Impresión térmica/A4/exportes | test:printing,pdf-compatibility,excel; Cloud print-documents,thermal-zebra-printing,bridge-print. | Drivers, rollos/cortes, A4, impresoras puente y spooler físicos. |
| Reportes/autorización | test:user-permissions,login,IPC,control-report; Cloud access,tenant-isolation,access-scope,security. | Pruebas de ID/sesión falsos y revocación en bridge real; SEC-01 muestra la brecha pese a suites aprobadas. |
| Sincronización/continuidad | cloud-cutover,terminal-handoff,manual-backup,business; Cloud realtime,desktop-cutover integration. | Reconexión real y restore en instalación limpia, fallos de disco/energía y versiones previas representativas. |
| Operación/despliegue | Workflows locales refactor/**, build/ASAR/macOS y sandbox HTTP. | GitHub Actions del árbol a entregar,4 instaladores Windows, actualización/rollback, firma/antivirus/periféricos. |

## Comparación de alternativas

| Escenario | Beneficio | Coste/riesgo | Dictamen |
| --- | --- | --- | --- |
| A: parar C4 | Cambios estables acotados; empezar funcionalidades sin más traslados. | Deja SEC-01, arranque y avisos sin cierre; el mantenimiento sigue atado al contexto global. | Viable solo para cambios ajenos a fronteras sensibles; no recomendable como cierre ni autorización de publicación. |
| B: cerrar P0/P1 | Resuelve autoridad/integridad, crea seams esenciales y valida uso real sin desarmar todo el núcleo fiscal. | C5 requiere aprobación sensible; C7 depende de accesos/Windows/hardware. | Recomendado:3 campañas,2 estructurales y1 operacional. Finito por IDs y criterios de21. |
| C: descomponer todo | Facades pequeñas, más dominios aislados y cambios locales futuros. | Más superficies tocadas, pruebas nuevas de cada transacción;29–51 cortes backend estimados en31, además del POS/otras páginas, sin calendario probado. | P2 posterior; no condición de cierre esencial. Reabrir por demanda o evidencia, no por LOC. |

La estimación anterior29–51 correspondía a descomposición completa. No se elimina ni se presenta ahora como el mínimo. B acepta explícitamente mantener parte del núcleo legado detrás de límites revisados; esa decisión requiere aprobación del plan. Véanse [19](19-REMAINING-ARCHITECTURE.md), [20](20-FINAL-CAMPAIGN-PLAN.md), [21](21-ACCEPTANCE-CRITERIA.md).
