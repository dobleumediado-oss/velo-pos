# Plan finito de cierre propuesto

25 noviembre 2026. **Pendiente de aprobación. No iniciado.** Sustituye la recomendación de siguiente unidad para efectos de priorización; conserva íntegros DeepSeek/C1–C4. Recomendación B:3 campañas, C5/C6 estructurales y C7 operacional; pueden cerrar Desktop/Cloud independientemente con evidencia por plataforma. No hay fecha prometida.

## Equipos y secuencia

| Rol | Entregable y responsabilidad |
| --- | --- |
| Arquitectura | Inventario de fronteras, contratos/contextos y tabla de transiciones, con alcance congelado por IDs de18. |
| Seguridad | Matriz de autoridad/identidad/tenant, avisos por alcanzabilidad y soporte; revisa antes de implementar cambios sensibles. |
| QA | Pruebas de caracterización y negativas que fallen ante defecto real; fixtures sintéticos, baseline por unidad. |
| Desarrollo | Cambio pequeño del límite aprobado; sin nuevas extracciones mientras exista regresión. |
| DevOps | Aislamiento, artefactos/informes y validación operacional; ningún deploy/push/tag implícito. |
| Documentación | Métricas eliminado/simplificado/trasladado/añadido/neto, responsabilidad restante y relevo. |
| Revisión | Releer diff completo y matriz, intentar romper límites de confianza/rollback, verificar ausencia de cambios ajenos. |

Los roles pueden ejecutarse secuencialmente por un agente; no se necesita instalar runners ni sumar frameworks por defecto. En cada unidad: caracterizar → modificar → suite específica/quick → revisión. Full al cierre de campaña. El perfil rápido Cloud omite154PG/RLS a propósito: cualquier cambio de persistencia/permisos exige las suites PG relevantes, aunque quick pase. Preservar V8/Vitest existentes; E2E navegador se añade solo si cubre una brecha concreta y se aprueba la dependencia justificada.

## C5 — Autoridad e integridad de las fronteras (SEC-01,INT-01,DEP-01,SEC-02)

**Objetivo:** corregir el P0 y poder confiar en autorización/arranque antes de reorganizar negocio. **Dependencia:** autorización explícita de esta campaña sensible, diseño revisado de identidad/soporte y compatibilidad offline/RPC. No implica permiso de migración en datos reales.

1. Arquitectura/Seguridad/QA: enumerar todos los canales expuestos/privilegiados y rutas RPC/locales; relacionar login/logout/heartbeat, actor/negocio/terminal y revocación. Separar usuario autenticado de aprobador de acción especial. Inventariar todas las ramas especiales de soporte y withSystem Cloud. Diseño antes del parche, con política de compatibilidad explícita.
2. QA/Desarrollo: pruebas negativas con emisor válido pero ID ajeno, sin sesión, sesión expirada/revocada, permisos cambiados y RPC suplantado; luego sesión main/contexto RPC autenticado y validación de entrada/origen en registro. Cambiar usuarios/conexión como piloto, y cerrar inventario de todos los canales privilegiados antes de aceptar. No declarar cerrado el P0 por corregir solo users:create ni confiar en una clave de terminal como identidad humana.
3. Seguridad/Desarrollo: decisión de soporte revocable/auditable, alcance/tiempo de aprobaciones; escape de entradas HTML pertinentes. No publicar ni recuperar credenciales maestras. Avisos: runtime/tooling/artefactos y condiciones de explotación; actualizar paquetes compatibles o mitigar con prueba. Si requiere cambio mayor no previsto, presentar alternativas y detener esa unidad. No aceptar un riesgo crítico alcanzable solo porque el contador baje.
4. QA/Desarrollo/DevOps: contrato de resultado de arranque/esquema; probar fallo inyectado, rollback/backup y modo bloqueado antes de habilitar escrituras. Alcance previsto versioning.js:initVersioning/runMigrations y arranque main; conservar contenido/historial de migraciones. Ninguna migración real sin autorización específica.

**Archivos/fronteras previstas:** main.js,preload.js,src/main/ipc-bridge.js,net-server.js y adaptadores de sesión por diseñar; versioning.js, scripts/test-user/IPC/login y casos negativos nuevos; manifests/locks solo para avisos acordados; Cloud lib/auth,db,schemas como revisión y cambios únicamente si un caso demuestra necesidad. No tocar secuencias NCF/reglas de negocio ni datos reales. Esta lista es un límite, no un diff preimplementado.

**Riesgos:** romper login/offline/multi-terminal; actor equivocado tras cambiar negocio; bloqueo innecesario por esquema no esencial; incompatibilidad de dependencias. **Pruebas:** contratosIPC,sesión/roles,support flow; permisosSQLite; catálogo/checkout; arranque fallido sintético y upgrade; Cloud tenant-isolation/access/production-config y contratos; quick por unidad/full por plataforma al cierre. Cubrir modo local,servidor,cliente y emisor no confiable.

**Aceptación:** todos los canales privilegiados inventariados usan identidad verificada y política explícita; declarar otro ID no cambia autoridad; logout/revocación/empresa no filtran contexto; no listo/escritura con esquema requerido fallido; dependencia relevante corregida o mitigación reproducible revisada; política de soporte aprobada; ninguna regresión. **Bloqueo:** necesidad de datos reales, soporte sin decisión, canal privilegiado sin clasificación, migración/actualización mayor no aprobada, fallo funcional de baseline. Detener nuevas extracciones, documentar y resolver/consultar.

**Resultado:** P0 cerrado con pruebas y límites de confianza verificables. No equivale a validación productiva ni a eliminación de los monolitos.

## C6 — Contexto y documento: modularidad suficiente (ARC-01,ARC-02)

**Objetivo:** que un cambio nuevo no requiera ampliar globals ni romper transacciones. **Dependencia:** C5 aceptada en las fronteras utilizadas; baseline de contratos vigente.

1. Arquitectura/QA: contrato explícito de contexto de negocio/conexión/UoW; caracterización de cambio de negocio,detached DB,excepción/reentrada y rollback. Implementar acceso consistente y piloto de consultas de clientes con adaptador IPC seguro. No extraer ventas/caja/contabilidad simultáneamente ni introducir transaction por cada repo.
2. Desarrollo/QA Desktop: separar propietario de documento/estado y efectos del modal, reutilizar runtime/clientes/vista ya extraídos. Mantener fachadas124firmas y callbacks HTML/dinámicos. Caracterizar cliente/contacto/sucursal,limpieza,descuento,precio,autorización,borradores,pago y errores con dos instancias/negocios. finalizarVenta no cambia regla comercial; si la separación obliga a cambiarla, detener y presentar prueba/alcance específico.
3. Desarrollo/QA Cloud: coordinador de transiciones de tickets y efectos local/remoto, con pruebas de render y actualización tardía; reutilizar modelo puro. Nuevo/cambiar/cerrar/limpiar/guardar/retomar/restaurar/vender/catálogo ausente,storage corrupto y API fallida. No regenerar golden para acomodar cambios ni asumir setter inmediato. No “arreglar” clearDocument sin decidir/testear la regla esperada.
4. Arquitectura/Revisión: mapa de dependencias, guardas de imports/orden/scripts y compatibilidad; registrar núcleo legado y dueños, impedir que módulos nuevos importen fachada/estado mutable por atajo. Ninguna duplicación se elimina sin comparación semántica; no repetir refactor de páginas enteras por estética.

**Archivos previstos:** database.js/contexto y repos lectores,handlerclientes; src/js/pos.js,pos/runtime y módulos nuevos de documento/efectos; carga src/index.html y contratos; Cloud páginaPOS,lib/pos-tickets y coordinador/hooks/tests de transición. Mantener servicios transaccionales/API/fiscalidad intactos salvo adaptador de contexto aprobado.

**Riesgos:** conexión del negocio equivocado,referencias compartidas,cálculo distinto,callbacks perdidos,respuesta tardía sobre otro ticket. **Pruebas:** test:business,customer-companies,c2-catalog,IPC,C2/C3/C4,POSpolicy/checkout/printing; Cloud c4-pos-tickets,pos-drafts,pos-checkout-details,access-scope/tenant-isolation; pruebas de render/browser pequeñas; quick tras unidad/full final. ContextosSQLite separados/PGsintético.

**Aceptación:** cliente lectura piloto sin dependencia global oculta; UoW conserva conexión/rollback; cada documento tiene dueño e instancias aisladas; entrada POS coordina contratos definidos; vista no lee DB/CFG/user; comportamiento y firmas compatibles salvo seguridad aprobada; todos los criterios estructurales de21; legado restante explícito sin blockers. **Bloqueo:** divergencia de negocio no caracterizada,regresión,necesidad de reescribir checkout/fiscalidad sin pruebas o DBreal. **Resultado:** cierre estructural condicionado a21; archivos aún grandes reconocidos, P2 aplazado con dueño.

## C7 — Aceptación de la versión objetivo (OPS-01)

**Objetivo:** distinguir “estructura cerrada” de “publicable”. **Dependencia:** C5/C6, árbol fuente exacto fijado, entornos sintéticos y autorizaciones operativas concretas.

1. QA/DevOps: repetir quick/full de ambos productos y guardar manifiesto/hash de fuentes, versiones,comandos,exitcodes,tiempos,cobertura y skips. Ejecutar realmente workflows hospedados sobre la versión a entregar,conservar permisos mínimos y flujos principales. Para materializar cambios sin commit en GitHub se necesitará permiso separado de commit/push; esta propuesta no lo concede. Windows: construir y probar4 variantes terminal/TECH/server/TECH-server,instalación limpia y upgrade/rollback sin publicar.
2. QA/Seguridad: E2E comercial mínimo por plataforma (login,rol denegado,cliente,ticket,venta sintética,impresión/devolución,stock/caja), dos cajas sobre última unidad/documento/reintento,tenant/sucursal,revocación y reconexión. Medir carga/volumen en aislado con objetivos pactados antes del ensayo (dataset,negocios,sucursales,cajas,latencia,errores,recursos). No prometer capacidad a partir de pruebas funcionales. Prueba de RLS con rol de aplicación no privilegiado y negativo cruzado; producción solo comprobación de configuración autorizada, nunca tests de estrés.
3. QA/DevOps/operación: backup/restore en instalación limpia con datos inventados y conciliación stock/caja/deuda/fiscal; fallo de arranque/IO/red,escáner e impresoras térmica/A4/bridge; PWA actualización/fallback estático; homologación fiscal si corresponde al alcance de entrega y con credenciales de prueba autorizadas. Registrar qué hardware/config/version se comprobó.

**Riesgos:** costes/secretos CI,publicación accidental,emisión fiscal real,carga no aislada. **Protección:** hosted runners,sin secrets productivos,publish desactivado,guardas de red/entorno,no tags,no datos reales. **Aceptación:** evidencia de21 para cada entorno; omisiones críticas bloquean “listo para producción”, no se convierten en PASS ni disparan refactor cosmético. **Bloqueo:** autorización remota/hardware/homologación ausente, fallo P0/P1 o artefacto distinto al árbol probado. Se informa exactamente, sin declarar C7 terminada. **Resultado:** decisión de preparación por plataforma; desplegar requiere otra autorización.

## Tamaño del trabajo y regla de parada

Planificación inicial: C5 cuatro paquetes de trabajo; C6 cuatro paquetes con aproximadamente4–6 unidades verificables al separar contexto,lectores,documento y coordinador; C7 tres paquetes operacionales. **Aproximadamente11–13 unidades de aceptación**, no jornadas ni compromisos de LOC. Un paquete de identidad puede abarcar muchos canales: inventario y pruebas definen su final, no un contador de archivos. Hallazgos nuevos se priorizan como cambio de alcance, no se incorporan silenciosamente.

El objetivo mínimo se congela en SEC-01,INT-01,DEP-01,SEC-02,ARC-01,ARC-02 yOPS-01. Cada ID tiene una evidencia de cierre en21. No se crean C8/C9 automáticamente. Solo se abre una campaña adicional si aparece un nuevo P0/P1 con reproducción/impacto y aprobación, o si Wilfer encarga una funcionalidad que justifique P2. Un impedimento externo deC7 se registra como aceptación pendiente; no se compensa dividiendo otros archivos.

P2 aplazado: extraer19repos/45familias IPC completas,políticas internas de checkout/contabilidad,todas las páginas grandes,plantillas/importadores/contratos por dominio. P3: nombres/carpetas/LOCcosmético. El escenarioC de descomposición completa requiere plan adicional;29–51cortes anteriores no se convierten en obligación mínima.

Al aceptarC6 con21 estructural cumplido, **termina esta etapa de refactorización** y se retoma desarrollo sobre límites definidos. C7 completa aceptación operacional. Si una frontera esencial sigue fallando, no cerrarC6 por haber agotado campañas; presentar el bloqueo concreto. Toda nueva implementación espera aprobación del presente plan. No commits,merges,push,tags,despliegues ni migraciones reales implícitos.
