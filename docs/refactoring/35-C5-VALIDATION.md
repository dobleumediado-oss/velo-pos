# C5 — Validación local y bloqueo de cierre

25 noviembre 2026. Wilfer aprobó Plan B y autorizó C5 expresamente. **P0 de identidad corregido y verificado localmente; C5 todavía NO cerrada: DEP-01 requiere decidir cambios mayores.** C6 y C7 no iniciadas. No commits, merges, pushes, tags, despliegues ni datos productivos. Ramas/base de18 conservadas; cambios propios medidos contra el estado recibido, no contra HEAD.

## Resultado por hallazgo

| Hallazgo | Resultado comprobado | Límite |
| --- | --- | --- |
| SEC-01 / P0 | Sesiones main y servidor, actor ligado a emisor/terminal/negocio, IDs declarados sin autoridad. Callback real users:create y RPC HTTP negativos; Electron real positivo/negativo. | Evidencia local, no certificación de instalaciones existentes ni de todos los permisos por registro. |
| INT-01 / P1 | Migración fallida revierte su transacción, detiene las siguientes y lanza MIGRATION_FAILED con causa/versión. app_version solo avanza tras éxito; main solicita salida1 y headless no abre diálogo. Setup de transporte obligatorio no se traga silenciosamente. | Historial MIGRATIONS idéntico. No se ejecutó upgrade sobre bases reales ni Windows. Las reparaciones históricas opcionales conservan su comportamiento; no se declara auditado cada catch del sistema. |
| SEC-02 / P1 acotado | Verificador universal compilado retirado. Bcrypt local vigente; soporte opt-in temporal por instalación. Consulta de cliente ocasional escapa HTML. | CSP/HTML de todo el producto no certificados; solo se corrigió el punto demostrado. Política e incompatibilidad de soporte descritas abajo. |
| DEP-01 / P1 | Auditoría reproducida y exposición clasificada. Electron tiene un aviso aplicable a conexiones TLS sin parche en rama41. | **Abierto: requiere aprobación del salto mayor. Zod también requiere corrección o mitigación probada.** No llamar a estos avisos “resueltos” por pasar pruebas. |

## Arquitectura, Seguridad y Desarrollo

- Sesión IPC por WebContents principal y frame exacto de src/index.html. El predicado productivo se ejecutó con Electron real y un documento sintético. sessionStorage queda como caché visual; la restauración consulta auth:session en main.
- Sesión RPC de256bits aleatorios, guardada en main cliente y validada por el worker. No se entrega al renderer. AccessKey/allowlist siguen identificando la terminal, sin sustituir al usuario. Coinciden token, terminal y negocio; se releen cuenta activa, credencial, rol y permisos del usuario. Login remoto sin token se rechaza: nunca se busca ese ID en la base local para “completar” autenticación.
- Inactividad3min, renovada por heartbeat; máximo12h y límite menor si es soporte. Logout, cierre de ventana, toma de sesión y cambios de credencial invalidan los registros pertinentes. El cambio propio autorizado de contraseña conserva su sesión para no romper el asistente inicial y revoca las demás; un cambio externo la invalida. No se cancela a mitad una operación ya autorizada.
- El límite común envuelve cada registro: 480 canales enumerados, 459 protegidos y21 excepciones presentes de bootstrap/logout idempotente. Sin sesión, los459 se rechazan antes de ejecutar el callback. El selector de usuarios expone solo sus campos mínimos; settings previo al login solo marca/selector, sin claves ni hashes. Los demás roles y reglas específicas de negocio siguen en los handlers, además de mínimos para administración.
- requestUserId se compara con el actor verificado y se completa desde este. userId de compras, impresión, auditoría y ciclo de sesión también se vincula al actor; no se reemplazan indiscriminadamente IDs de clientes, vendedores, usuarios editados o documentos históricos. Un administrador ordinario no crea/promueve una cuenta superadmin ni cambia su contraseña: la UI ya excluía esas cuentas de su gestión.
- Administración del servicio: capacidad HMAC con clave privada local generada por instalación, canal/payload/terminal/negocio ligados, nonce de un uso y30s. Gateway valida dispositivo antes de consumir capacidad y antes de efectos de traslado; worker verifica de nuevo. Un administrador remoto de otro negocio no obtiene autoridad sobre principal. El superadmin local conserva recuperación/configuración y consola; su login local no equivale a una sesión comercial remota.
- Las autorizaciones especiales del POS quedan ligadas a su sesión, además de usuario, acción, roles, ámbito y caducidad existentes. No cambiaron límites de crédito/precio, cálculos, numeración o transacciones de venta.

[36-C5-CHANNEL-MATRIX.json](36-C5-CHANNEL-MATRIX.json) enumera fuente/línea, mínimos y delegación a políticas existentes para cada canal, y91 sitios withSystem Cloud como inventario. Enumerar un bypass no demuestra por sí mismo un fallo ni acredita revisar todos sus caminos de autorización por registro. Cloud mantiene actor de sesión hasheada, membresía activa, permisos, withTenant y RLS; su código productivo no cambió. Siete casos nuevos reales de PostgreSQL/API comprueban identidad ajena, permisos, token falso/ausente, expiración, revocación, cuenta/membresía retiradas y tenant sin membresía; el administrador legítimo conserva acceso.

## Archivos propios

| Archivos | Cambio |
| --- | --- |
| src/main/ipc-security.js,ipc-policy.js,console-authority.js | Propiedad de sesión, políticas de entrada, proyección mínima y capacidades de consola. Módulos nuevos sin dependencia nueva. |
| main.js,preload.js,src/js/app.js | Composición segura, consulta de sesión, restauración UI, aislamiento de aprobación y propagación de fallo de inicio. |
| src/main/ipc-bridge.js,connection.js,net-client.js,net-server.js | Contexto por petición, transporte del token/capacidad, actor de sesión y códigos de rechazo. |
| src/main/service-config.js,server-service.js | Clave privada de consola y validación previa a efectos del gateway; no se modificó configuración real. |
| lib/support-access.js | Soporte temporal por instalación, sin verificador universal distribuido. |
| versioning.js | Control de ejecución y resultado; versiones históricas y lógica SQL de migraciones intactas. |
| src/js/pos/customer-selection.js | Una interpolación de consulta usa posEscHtml; sin cambiar selección ni precios. |
| scripts/test-c5-authorization.cjs,test-c5-startup.cjs,test-c5-electron-identity.cjs | Pruebas negativas, SQLite temporal y sesión IPC en Electron real. |
| scripts/test-server-service.js,fixtures/c4-pos-trace-hashes.json | Pruebas del nuevo contrato de consola y cambio de una traza por corrección de HTML inseguro. No se retiró una suite ni se regeneraron todos los golden. |
| package.json,scripts/velo-runner.cjs,test-runner-package.cjs | Registrar3 suites en quick/test/readiness y exigir4 módulos nuevos en ASAR; dependencias y locks intactos. |
| Cloud tests/c5-session-authority.integration.test.ts |7 casos nuevos API/PG aislados, conservando los813 anteriores. |
| docs/refactoring/34–36,c5-results,AI_HANDOFF,LESSONS | Plan, decisiones, matriz, resultados, límites y relevo; historia anterior preservada. |

## QA — verificaciones realmente ejecutadas

| Comando/perfil | Resultado final | Suma de pasos |
| --- | --- | --- |
| Desktop verify:quick de entrada |15/15 antes de cambios | Runner8v94qk |
| Desktop verify:quick U1 |16/16 | Runner9BWcoS |
| Desktop verify:quick U2 |17/17 | Runner5HrBwB |
| Desktop verify:quick final |18/18 | 11.66s |
| Desktop verify:full final |98/98 componentes,0fallos | 134.938s |
| Cloud verify:quick |659aprobados,161omitidos deliberados (154previos+7C5 PG) | 93.072s |
| Cloud verify:full |820/820casos,0fallidos,0omitidos;16/16pasos | 411.884s |

Desktop:45 escenarios de autorización (uno recorre459 entradas),5 de arranque SQLite y driver IPC real Electron. Callback real users:create, login/logout HTTP, origen/frame y reload; además suites de SQLite, permisos, ventas, facturación sintética, impresión, continuidad, upgrade y ASAR macOS. No son98casos individuales ni validación de cuatro instaladores Windows.

Cloud:154 PG/RLS anteriores conservadas y7 negativas adicionales ejecutadas en PostgreSQL16 propio, rol NOSUPERUSER/NOBYPASSRLS. Lint/typecheck/build y sandbox HTTP6/6; pg-stop PASS y postmaster.pid ausente. El contrato cruzado Desktop opcional del sandbox continúa fuera de este perfil. Ninguna omisión de Vitest full se contó como aprobada.

Cobertura Cloud configurada:54.73%líneas,94.01%funciones,78.35%ramas; sin umbrales nuevos ni pretensión de cobertura total. Desktop conserva cobertura V8 por rangos de funciones observadas; no equivale a cobertura global de líneas/ramas y excluye archivos no cargados/VM no atribuidas. Resúmenes y comandos en c5-results; logs/DB/env solo temporales privados. Tiempos sumados, no benchmark.

## Revisión — fallos y cambios deliberados

1. El staging parcial no resolvía lib/cloud-cutover-freeze; se completó la copia temporal antes de probar. El sandbox bloqueó loopback con EPERM; se repitió la prueba con permiso y solo red local. No eran fallos funcionales del producto.
2. La revisión del nuevo código encontró carreras propias: heartbeat tardío podía revivir una sesión cerrada o restaurar la credencial anterior; logout antiguo podía borrar un login nuevo. Se corrigieron con identidad de sesión vigente y nuevos negativos, y se repitió full después de congelar la fuente final.
3. También se detectó una ambigüedad propia del login remoto sin token: podía buscar el ID en la base local. Se eliminó ese fallback y se reprodujo contra servidor HTTP antiguo sintético. No se permite modo de compatibilidad inseguro.
4. La corrección de HTML cambió la traza cbrFilterCli:Nuevo <&> y quick rWP7Q4 falló en esa expectativa. Se actualizó únicamente ese hash, con prueba negativa de inyección separada; las otras23 trazas originales permanecen idénticas. Fue un cambio de seguridad intencional, no un falso positivo ocultado ni relajación de assertions.
5. Superadmin protegido y alcance de consola principal se comprobaron para evitar elevarse por rol propuesto, cuenta destino o coincidencia de IDs entre negocios. No se alteraron reglas comerciales para hacer pasar pruebas.
6. Se comprobó igualdad textual de MIGRATIONS y ausencia de cambios ajenos al alcance frente al respaldo inicial. Revisión final y comparación de huellas registradas en c5-results/review.json. El inventario cubre fuentes/config/pruebas seleccionadas; no es escaneo exhaustivo de secretos de todo el historial.

## Seguridad de dependencias — DEP-01 permanece abierto

npm audit --package-lock-only --ignore-scripts --json se ejecutó en copias temporales de manifiestos/locks y workspaces, con configuración npm vacía. Desktop15entradas (6moderadas/9altas); Cloud27 (17moderadas/8altas/2críticas), iguales a la evaluación inicial. Exit1 significa avisos, no una prueba aprobada. Tiempos3.92s/32.45s. Son entradas de paquetes y propagaciones, no CVEs independientes. Ningún paquete se instaló, actualizó ni sustituyó.

| Grupo | Evaluación sustentada | Decisión |
| --- | --- | --- |
| Electron41.7.1 | El aviso de certificados comprometidos afecta conexiones TLS interceptables; Desktop realiza conexiones y usa impresión offscreen (no asumir todas las superficies inalcanzables). La rama41 no tiene parche de ese aviso. | **Bloquea cierre de DEP-01.** Proponer42.11.16, mínimo publicado corregido de rama42; requiere salto mayor, rebuild nativo y repetir perfiles. No hay mitigación de aplicación según el aviso oficial. |
| Zod3.25.76 | Aviso alto de memoria al acumular errores de arrays grandes. Está en runtime API/contratos. Hay límites HTTP, pero rutas de exportación/migración permiten25/23MiB; no se demostró que esos límites eliminen el riesgo. | **Abierto.** Caracterizar validación de entradas/errores/defaults y aplicar mitigación probada o migrar a4.6.7 preservando contratos. No declarar protegido por el rate limit ni cambiar reglas comerciales a ciegas. |
| Vitest3.2.7/tinypool1.1.1 | Las2 entradas críticas Cloud son de herramientas. Requieren condiciones de contaminación de prototipo/opciones de workers; no hay import de tinypool/mocker en fuentes API/web/contratos. El runner usa CLI run, entorno filtrado y no entrega secretos productivos. | Alcance reducido al toolchain, sin explotación de API demostrada. Mantener evaluación y actualización del conjunto compatibles con cobertura; no saltar automáticamente a Vitest5 ni considerar dev inocuo. |
| electron-updater/builder-util-runtime | Aviso de cabeceras sensibles en redirect entre orígenes. Feed actual GitHub público y no se encontraron requestHeaders privados configurados en main. | Sin fuga demostrada en esta configuración. Parche compatible6.8.11 a ensayar junto al runtime; no probar con tokens reales ni publicar. |
| source-map-js,vite,glob,brace-expansion y otras transitivas | Riesgos dependen de procesar mapas/patrones/servidor de desarrollo no confiables. No se identificó consumo directo de mapas remotos/tinypool en API productiva. extract-zip/XML e importadores todavía necesitan revisión por artefacto. | No se declaran todas inaplicables ni corregidas. Lista completa en dependency-audit-summary.json; fijar alcanzabilidad y ensayos acotados antes de actualizar. |

Fuentes primarias consultadas: [Electron/certificados](https://github.com/advisories/GHSA-jr5w-w6x2-84p9), [Zod](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5), [tinypool/workers](https://github.com/advisories/GHSA-5gmw-xhrv-c9v3), [tinypool/run](https://github.com/advisories/GHSA-85c8-ppgw-ccpr), [Vitest/mocker](https://github.com/advisories/GHSA-82fw-gwwq-j7x9), [updater](https://github.com/advisories/GHSA-p2f4-r6v6-j797), [source-map-js](https://github.com/advisories/GHSA-68fv-2mgg-jv7q). La consulta CLI de GitHub devolvió URLError; se contrastaron los avisos con las páginas oficiales. No se debilitó TLS para obtenerlos.

El [plan aprobado20](20-FINAL-CAMPAIGN-PLAN.md) exige: «Si requiere cambio mayor no previsto, presentar alternativas y detener esa unidad». Por eso no se aplicaron Electron42 ni Zod4. Propuesta de manifiestos exclusivamente fuera del repo en /private/tmp/velo-c5/dependency-proposal; sin lock resuelto ni runtime descargado. Próxima unidad de C5 propuesta: Electron42.11.16 en Desktop y bridge Cloud; Zod4.6.7 solo tras caracterización de compatibilidad o alternativa de validación acotada demostrada. Bloqueo técnico y de alcance, no falta de permiso para cada archivo.

## Compatibilidad, operación y reversa

- Nuevo cliente/servidor deben actualizarse coordinadamente: clientes antiguos no transportan sesión; servidores antiguos no emiten token y se rechazan. No publicar una combinación mixta ni quitar la guarda para compatibilidad.
- La contraseña universal anterior deja de funcionar. La cuenta de soporte mantiene su bcrypt local. Acceso temporal opcional requiere VELO_SUPPORT_PASSWORD_HASH (bcrypt coste10–14), VELO_SUPPORT_MACHINE_ID y VELO_SUPPORT_EXPIRES_AT (UTC, máximo24h). Configurar mediante mecanismo privado del operador, nunca en Git/chat/log. Caduca también la sesión; revocar configuración y reiniciar destruye sesiones. No se configuró una habilitación real aquí.
- La consola genera una clave privada nueva al normalizar su archivo de servicio, con escritura atómica/privada; no se devuelve por publicConfig/settings. Windows/ACL y distribución requieren aceptación C7.
- El superadmin local de recuperación no recibe autoridad comercial de otro servidor por coincidencia de ID. Para operación remota se necesita la sesión de usuario del negocio. La capacidad de consola no habilita ventas remotas. Restricción de seguridad explícita; no se declara que los clientes antiguos sigan siendo interoperables.
- Cada acción remota valida sesión; la consulta adicional tiene coste de latencia aún no medido. LAN HTTP requiere red privada de confianza o túnel; C5 no añade cifrado, no certifica transporte hostil ni privilegios frente a un atacante del sistema operativo. Carga, E2E comerciales, permisos por recurso completos, CSP, hardware, Windows y CI remoto siguen pendientes.
- Reversa solo por hunks propios y con aprobación, preservando cambios DeepSeek/C1–C4/runners. Backups y parche exclusivo en /private/tmp/velo-c5, privados; el parche de reversa puede contener el verificador retirado y **no se incorpora al repo ni se comparte**. No reintroducir el P0 como solución operativa: preferir corrección hacia delante. Nunca reset global. No hay reversa ejecutada.

## Métricas y siguiente paso

Código productivo propio: +449 / -90 líneas físicas Desktop, neto+359; Cloud0líneas productivas cambiadas. Son controles nuevos/adaptaciones, no reducción neta ni líneas trasladadas disfrazadas de eliminación. No se midió eliminación semántica global. Monolitos actuales:database13451,main10374,POS3510,CloudPOS1194. C6 mantiene responsabilidad de contexto/UoW/estado y no comenzó.

Entregar para revisión C5: P0/arranque/controles de soporte locales validados; DEP-01 abierto. Solicitar aprobación de cambios mayores necesarios y continuar **dentro de C5**. No declarar campaña cerrada, sistema totalmente seguro/escalable ni listo para producción; no avanzar a C6/C7.
