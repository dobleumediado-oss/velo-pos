# C4 — arquitectura de descomposición y plan autorizado

24 noviembre 2026. Wilfer aprobó C3 y autorizó unidades de bajo riesgo C4. Trabajar en worktrees existentes, preservar DeepSeek/C1/C2/C3/runners, sin commits/merge/push/tags/despliegues. Plan elaborado antes de implementar. No se vuelve a auditar todo el producto: se contrasta el mapa28 y los bloques afectados.

## Estado y bloqueos reales

database.js13451 líneas: salesRepo2756, accountingRepo1443, createTables1165, serviceOrdersRepo1134, customersRepo883 y cashRepo559. Quedan19 objetos repositorio en el archivo (excluye tablas de constantes), además de conexión mutable, inicialización, normalización, integridad, numeración y migraciones/semillas. Lectores C1/C2 ya extraídos se conservan. Dependencias: db cambia por negocio, this en métodos, llamadas sales/cash/accounting/stock, helpers de fechas/numeración/impuestos, tablas opcionales. Una extracción que abra otra conexión o rompa el límite transaccional es inaceptable.

main.js10340: registro de canales, guards y normalización, importadores (Equiparts400 líneas), sales:create188, setupMultiTerminal156, impresión148, settings:set143, licencias/autenticación/actualización, archivos/backup y procesos Electron. El mapa28 enumera prefijos IPC y dinámicos; varios dominios ya tienen adaptadores extraídos. Dependencias: sesión/negocio/terminal activos, permisos, require('./database'), ventanas, cachés, transporte y flags. No copiar guards ni capturar sesión/BD como valores estáticos.

pos.js4256: clientes (bloque principal351 líneas y selector de cobro), openCobroModal466, finalizarVenta643, transferencia de reventa204, precio/autorización, impuestos/totales, pagos, NCF, impresión/WhatsApp y composición de query/scanner/drafts. Bloqueos: DB/CFG/user/invoices/activeInvoice, funciones globales de HTML, mutaciones de documento y orden de scripts. C3 creó módulos con colaboradores, pero dejó tres bindings de composición más posSearch; eso no es todavía una raíz de composición pequeña.

Cloud página POS1220: tickets con captura/aplicación, estado React por campo, sessionStorage v1/v2, reconstrucción contra catálogo, pestañas, límite20, cierre con borrador remoto y handoffs. Hay tres copias de captura de pestaña activa y dos predicados idénticos de contenido; no son equivalentes todos los caminos de guardado: redondeo del descuento y precios manuales tienen diferencias que se preservan.

## Arquitectura objetivo

```mermaid
flowchart TD
  Renderer[POS: composición y fachadas compatibles] --> Controllers[Controladores de clientes / modal / tickets]
  Controllers --> Views[Vistas con datos y callbacks explícitos]
  Controllers --> Domain[Reglas puras y estado del documento]
  Controllers --> IPC[Adaptador window.api / IPC]
  Main[main: ciclo Electron y composición] --> IPCHandlers[Registro IPC por dominio con guards]
  IPCHandlers --> UseCases[Casos de uso y límites transaccionales]
  UseCases --> Repos[Repositorios por dominio]
  Repos --> Connection[Conexión activa e integridad SQLite]
```

Cloud mantiene su separación web/API/contratos/Prisma. Tickets puros no importan React, DOM, API ni almacenamiento. Los hooks coordinan efectos; los adaptadores realizan IO. No se comparte código fiscal Desktop/Cloud automáticamente por semejanza textual.

## Grupos, orden y pruebas necesarias más allá de C4

1. BD conexión/contexto y esquema: extraer bootstrap sin reordenar ni reescribir migraciones; probar reapertura, cambio de negocio, versiones históricas y tablas opcionales.
2. Repositorios de lectura/clientes/compras y catálogo: getters de conexión vigentes, respuestas completas y orden, métodos this; caracterización SQLite y consumidores IPC.
3. Ventas/caja/abonos/correcciones/devoluciones y contabilidad: servicios transaccionales con una conexión y propiedad explícita de la transacción; probar rollback, idempotencia, concurrencia, stock/IMEI, dinero/redondeo y auditoría. Numeración/fiscal/autorización necesitan revisión específica antes de implementar.
4. main: extraer adaptadores por dominio contra una tabla de registros/guards; probar argumentos, resultados, fallos, autorización, prefijos dinámicos, reconexión multi-terminal y empaquetado. Electron lifecycle/updater/instaladores quedan en un bootstrap independiente.
5. POS: separar consulta/selección del cliente, vistas/modal, controlador de pagos, validación de solicitud y confirmación/recuperación; cálculo fiscal y permisos no se convierten en vistas. Persistencia/workspace tiene propietario propio.
6. Cloud: modelo de tickets -> coordinación de efectos -> componentes de presentación; conservar API y límites de sesión. E2E comerciales son necesarios para certificar el recorrido de navegador.

## Unidades C4 aprobadas y equipos

Arquitectura define contratos; QA caracteriza ANTES; Desarrollo implementa una unidad; Seguridad revisa estado/contexto/IO; DevOps ejecuta perfiles; Documentación mide; Revisión intenta detectar roturas. Roles en secuencia, sin agentes editando archivos simultáneamente.

- U1 Desktop clientes: consultas y selección/render de POS/preventa/cobro a customer-selection.js con getters de clientes/documento/DOM y callbacks explícitos. Consolidar solo grupos idénticos de limpieza de contacto/sucursal. Preservar diferencias de filtros active/can_order, id estricto frente a numérico y showAll. No cambiar política de crédito ni precio.
- U2 modal: construir HTML en payment-modal-view.js con modelo y colaboradores explícitos; openCobroModal conserva permisos, efectos y consultas. Calcular totales una sola vez únicamente después de caracterizar equivalencia. Preservar HTML, handlers, snapshots y orden de efectos. No cambiar finalizarVenta, cálculo, NCF ni pagos.
- U3 composición: runtime.js concentra instancias C3 y estado efímero de búsqueda; sustituir tres bindings y posSearch por una instancia con acceso explícito. No migrar invoices ni activeInvoice en esta unidad: consumidores y workspace aún dependen de ellos. Adaptar arneses sin cambiar resultados C3. Los callbacks mantienen lectura del estado actual, no snapshots obsoletos.
- U4 Cloud tickets: después de caracterizar ciclo, tipos/fábrica/predicado de contenido/actualización de pestaña y reconstrucción de líneas a pos-tickets.ts; hooks y operaciones API permanecen en página. Deduplicar el predicado y captura de ticket activo, preservar referencias, precios0 fallback y eliminación de autorizaciones al aplicar. No reformular guardado/cierre remoto sin pruebas propias.

## Criterios verificables de descomposición

database.js: contiene solo fachada y composición/conexión; todo repositorio/caso de uso tiene propietario, no SQL de negocio en la raíz; ninguna dependencia circular de repositorios hacia la fachada; conexión y transacción explícitas; contratos y cambios de negocio/rollback probados. El esquema tiene bootstrap propio y migraciones preservadas.

main.js: no registra directamente handlers de negocio ni implementa SQL/reglas/importadores; solo compone adaptadores y lifecycle. Cada canal está inventariado, registrado una vez, con autorización y contexto trazables, whitelist compatible y errores caracterizados; empaquetado/Windows y reconexión probados.

pos.js: entrada de montaje/composición/fachadas, sin HTML grande ni cálculos/reglas/IO de otros dominios; cada módulo declara colaboradores, no accede a globales de dominio implícitos; documento/workspace y estado de vista tienen dueños definidos; carga separada, callbacks HTML/IPC, offline, caracterización comercial y E2E protegidos.

No basta cumplir un límite de líneas ni terminar campañas. Las compuertas futuras de dependencia deben verificar estos criterios; este documento NO afirma que ya se cumplan. El mapa AST es evidencia estructural, no análisis completo de referencias dinámicas.

## Validación, riesgos y estimación

Caracterización sintética antes/después (HTML, cambios de campos, orden de callbacks, límites y referencias); conservar golden C3, familias IPC y aserciones existentes. verify:quick tras cada unidad aplicable; verify:full Desktop y Cloud al cierre, cada perfil secuencial dentro de su worktree. PG propio con Unicode y datos sintéticos, 804 casos Cloud anteriores, sin emisiones reales. Respaldos por archivo en /private/tmp/velo-c4; parche propio y comprobación inversa, nunca reset global.

Riesgos: identidades/representantes/sucursales no equivalentes entre pantallas, precios preferidos, HTML literal, efectos async de modal y stale state React. Se detiene la siguiente extracción ante regresión.

Estimación estructural inicial:19 repositorios raíz todavía necesitan propietarios, bootstrap/conexión/esquema al menos3 separaciones, decenas de prefijos IPC y más de10 responsabilidades POS. Son fronteras, no tareas sumables: el mismo dominio cruza varios archivos. Dominio de lectura simple necesita normalmente caracterización+extracción+validación; núcleo transaccional exige varias unidades y pruebas de fallo/concurrencia. Al cerrar C4 se actualizarán conteos y se estimará por familias/riesgo, sin prometer una fecha a partir de líneas o número de campañas.

Pendientes de seguridad/escalabilidad: autorización integral, avisos de dependencias de25, carga/concurrencia/volumen/latencia/memoria, recuperación operativa, E2E comerciales, Actions y cuatro instaladores Windows. Suites verdes no certifican seguridad completa ni escalabilidad.
