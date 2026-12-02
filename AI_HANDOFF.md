# Relevo vigente — trabajo preservado en commits y candidatas propuestas — 27 noviembre 2026

Agente: Claude Code (traspaso desde Codex/OpenCode/DeepSeek). Wilfer autorizó commits locales en las ramas de refactor; **no** push, merge, tags `v*`, despliegue, migraciones productivas ni C7.

- Desktop `refactor/arquitectura-1.66.6` (base `a2e7e61` = v1.66.6): `ecbd3e1` código, `c7f7293` pruebas, `b269ef4` documentación, `b873a66` AGENTS.md (solo descripción de Electron, reglas intactas), más el commit de este relevo y del informe 53. `verify:full` exit 0, 106/106 PASS, 174 s.
- Cloud `refactor/arquitectura-cloud` (base `ec1ae9d`, web 0.2.8): `b23e5a4` código, `a62ad54` pruebas, `decae3d` documentación, más el commit de este relevo y del informe 53. `verify:full` exit 0, 16/16 pasos, Vitest 994/994 (0 fallidas, 0 omitidas), 626 s.
- Respaldo completo previo a los commits: `~/.local/share/opencode/backups/pre-commit-20261127` (bundle, diff binario, tar de archivos nuevos, SHA256SUMS). Restauración probada: 0 diferencias.
- Candidatas propuestas en `docs/refactoring/53-VERSIONES-CANDIDATAS.md`: Desktop 1.67.0-rc.1, Cloud web 0.2.9-rc.1, bridge 0.6.2-rc.1. Ningún número escrito en `package.json`; etiquetas locales `rc/*` (nunca `v*`: `release.yml` publica con cualquier `v*`).
- Cloud ya integró los 8 commits de producción en `19492a6` (Vitest 1027/1027). El contrato «Pasar a VELO Cloud» de esta candidata Desktop pasó contra ese Cloud en el sandbox local.
- Bloqueos: terminal y servidor 1.67 no interoperan con 1.66.x; el repo `velo-pos` es **público** y la documentación C5 describe una falla de autoridad presente en 1.66.6.
- Worktrees de Velo Experience: `feature/velo-experience-desktop` y `feature/velo-experience-cloud`, creados desde los commits de arriba, sin implementación visual.

Respaldo remoto (aprobado por Wilfer: «Cloud + Desktop privado»): Desktop en el repo **privado** nuevo `dobleumediado-oss/velo-pos-privado`, rama `refactor/arquitectura-1.66.6`; Cloud en `dobleumediado-oss/velo-cloud` (privado), rama `refactor/arquitectura-cloud`. Ramas nuevas, sin force. **Nada** en `velo-pos` público; no subir esta rama allí hasta que el arreglo de autoridad llegue a los clientes. Etiquetas `rc/*` y ramas `feature/velo-experience-*` siguen solo locales.

Siguiente decisión de Wilfer: alcance de C7.

---

# Relevo vigente — C6 completada localmente — 27 noviembre 2026

Rama refactor/arquitectura-1.66.6; HEAD a2e7e61babb4ec47922766cae2198c371ac6194d, sin commits nuevos. Estado previo preservado debajo. C5 formalmente aceptada: COMPLETADA LOCALMENTE — DEP-01 MITIGADO CON RIESGO RESIDUAL DOCUMENTADO;50/52. No listo para producción.

C6 implementa contexto SQLite/UoW síncrona y lector/IPC clientes explícitos, dueño documento/modal con guards tardíos Desktop, workspace tickets Cloud con setters diferidos/claves/lease comercial. Frontera/pilotos del plan20/21/51; no descomposición masiva ni cambio fiscal. Aliases y transacciones legadas conservados. Fuentes, métricas, pruebas, fallos corregidos y pendientes52 y c6-results/review.json.

- desktop `entry-full`: exit0, 102 pasos, 147.502s; PASS.
- desktop `u1-context-quick`: exit0, 23 pasos, 26.373s; PASS.
- desktop `u2-customer-quick`: exit0, 23 pasos, 26.165s; PASS.
- desktop `u3-document-quick`: exit0, 24 pasos, 26.636s; PASS.
- desktop `u4-modal-corrected-quick`: exit0, 25 pasos, 27.069s; PASS.
- desktop `final-quick`: exit0, 26 pasos, 50.23s; PASS.
- desktop `final-accepted-full`: exit0, 106 pasos, 245.638s; PASS.
- cloud `final-quick`: exit0, 5 pasos, 157.823s; PASS.
  Vitest: 822 aprobadas / 0 fallidas / 172 omitidas de 994.
- cloud `verified-full`: exit0, 16 pasos, 606.27s; PASS.
  Vitest: 994 aprobadas / 0 fallidas / 0 omitidas de 994.

Backup durable /Users/mac/.local/share/opencode/backups/c6-20261127-5o5f2siz; fuentes recibidas/source, fuentes finales/c6-source, hashes y parches de reversa comprobados sin aplicar. No restaurar HEAD ni sobrescribir trabajo histórico. Locks/versiones y C5 preservados; Electron43.8.13/Zod3.25.76. Seguimiento Wilfer/Seguridad/DevOps: herramientas3dic, Zod/UUID/Electron/capacidad10dic; reapertura49/50/52.

No C7 automática, commits/merges/push/tags/deploy ni datos reales. Pendientes CI remoto, Windows/macOS12 reales, instaladores/actualización, hardware/carga/E2E y contrato opcional Desktop/Cloud del sandbox. Próxima decisión: aprobar alcance operativo C7; no abrir campañas estructurales solo por tamaño.

---

# Relevo vigente — C5 aceptada / C6 autorizada —27noviembre2026

Rama refactor/arquitectura-1.66.6, HEAD a2e7e61babb4ec47922766cae2198c371ac6194d. C5: **COMPLETADA LOCALMENTE — DEP-01 MITIGADO CON RIESGO RESIDUAL DOCUMENTADO**, aprobado por Wilfer. Comp puertas50: Desktopfull102PASS147.502s; Cloud978PASS vigente por hashes, seguridad incluida, no nueva ejecución. No listo para producción. Riesgos/responsables/fechas/reapertura49/50 se conservan.

C6 autorizada y comenzando con caracterización según51: contexto/UoW + lector clientes/IPC; dueño documento/modal Desktop; coordinador tickets Cloud. Sin nuevas reglas fiscales ni extracción masiva. Preservar C5/DeepSeek/C1–C4. Backup durable /Users/mac/.local/share/opencode/backups/c6-20261127-5o5f2siz; fuentes recibidas y hashes por plataforma. Ejecutar quick por unidad/full final; parar ante regresión. No C7 ni commits/merges/push/tags/deploy. Historial debajo es anterior y no amplía autorizaciones.

---

# Relevo vigente — C5 / propuesta cierre DEP-01 —27 noviembre2026

Rama refactor/arquitectura-1.66.6; HEAD a2e7e61babb4ec47922766cae2198c371ac6194d, sin commits. Historial anterior íntegro debajo, sustituido por informe49 para esta unidad. Usuario aprobó mitigar Zod3 sin migrarlo; conservar Electron43.8.13, Zod3.25.76, autoridad/RPC/sesiones/migraciones/BigInt. No C6/C7, merges/push/tags/deploy autorizados.

Mitigación Cloud final: profundidad24 antes de Zod y scanner JSON previo al parser;250k nodos/1000 elementos/10k claves generales; perfil Excel conserva20/60/100000/60 y25MiB,16M nodos;4096 issues estándar por solicitud mediante ALS/API pública, filas Excel con presupuesto independiente;32 errores públicos de240 caracteres; logs sin valores/URL/query. Mensajes explícitos/literal/email descartados no son un tope universal:37 sitios revisados, límites estructurales vigentes y reapertura si cambian. Contratos válidos, defaults, política numérica y BigInt preservados.

Pruebas: focales 155PASS; HTTP socket5/5PASS más regresión permanente; Cloudfull978PASS,0fallidas/omitidas,16pasos,594.972s. Build/PostgreSQL/RLS/sandboxPASS. Dos full previos interrumpidos, no aprobados. Regresiones introducidas del stream y del contrato de metadatos de logs corregidas y cubiertas por pruebas; nunca ocultarla como simple cambio de tests. Desktop runtime sin cambios, último full102 del informe45 histórico, no reejecutado en esta unidad.

Omisión explícita: el sandbox API aprobó6/6, pero no ejecutó el contrato opcional del cliente Desktop (DESKTOP_DIR ausente); no confundirlo con0omitidas de Vitest. Interoperabilidad Desktop/Cloud sigue pendiente antes de publicar.

Recomendación: cerrar DEP-01 como mitigado en exposición actual y completar C5 localmente, sujeto a revisión del dueño. No marcar paquete Zod parcheado ni ocultar advisory. Riesgos/responsables/fechas en49: toolchain3dic; Zod/UUID/Electron/capacidad10dic; Windows/CI/hardware/E2E/actualización instalada antes de publicar. EOL43 tentativo5ene2027. Política46 numérica/mensajes Zod4 pendiente. No ejecutar C6/C7 automáticamente.

Evidencia Cloud docs/refactoring/c5-zod-boundary-results, review.json y49; preservación hashes autoridad/locks/contratos. Backup durable /Users/mac/.local/share/opencode/backups/c5-zod-boundary-20261126-2dagp0_8. Contrastar estado Git/hashes antes de retomar; no usar /tmp como única evidencia ni restaurar HEAD.

---

# Continuación C5 —27 noviembre2026 — validación final EN CURSO

Última unidad autorizada: mitigar Zod3 sin migrarlo, sin C6/C7 ni commits/push/tags/deploy. Fuentes Cloud actuales: input-limits nuevo; app, exports y decoder de manifiesto integrados; presupuestos por solicitud/filas y errores públicos32. Contratos BigInt, autoridad, sesiones, RPC, migraciones, manifests/locks conservados. Desktop solo documentación, runtime sin cambios.

Focales finales154 PASS; typecheck/lint PASS; cinco pruebas HTTP por socket PASS. Regresión introducida en stream (error sin listener) detectada y corregida con lectura perezosa y test permanente. Dos full anteriores interrumpidos deliberadamente, no aprobados. **Full final actual pendiente:** Cloud/docs/refactoring/c5-zod-boundary-results/full/execution.log; no declarar cierre hasta resultados exitCode0 y cero fallidas/omitidas. No repetir auditoría completa.

Respaldo previo intacto /Users/mac/.local/share/opencode/backups/c5-zod-boundary-20261126-2dagp0_8/manifest.json. Continuación recuperable en execution-20261127 con helpers de validación/documentación/revisión y snapshot de fuentes actuales/hashes; no confundir ese snapshot con el estado anterior de reversa. /tmp puede desaparecer. Tras full aprobado, document.py y review.py preparan informe49 y cierre; contrastar fuentes, ramas y resultados antes de ejecutarlos. Propuesta de cierre será mitigación local, no parche upstream ni autorización de release. Pendientes Windows/CI/hardware/E2E y EOL43 se conservan.

---

# Relevo vigente — cierre de correcciones C5 — 26 noviembre 2026

Rama `refactor/arquitectura-1.66.6`, HEAD `a2e7e61babb4ec47922766cae2198c371ac6194d`. Estado anterior conservado debajo como histórico. Las afirmaciones antiguas de BigInt sin corregir y avisos anteriores quedan sustituidas por este relevo e informe 45.

BigInt corregido con dos guardas de formato en contratos Cloud, sin modificar secuencias válidas ni migraciones. HTTP 400/VALIDATION_ERROR, sin escrituras fiscales. 126 pruebas focalizadas PASS; full Desktop 102 pasos PASS / 301.337 s; full Cloud 937 pruebas PASS, cero omitidas/fallidas / 840.515 s. PostgreSQL temporal con datos sintéticos; protección C5 de autoridad/IPC/RPC/sesiones/migraciones preservada por hash. Paquetes ASAR macOS Desktop/bridge inspeccionados: updater 6.8.11, builder-util-runtime 9.7.0, YAML 4.3.2, ejecutor probado idéntico. No instalación/publicación.

Electron 43.8.13 y Zod 3.25.76 intactos. Parches compatibles: updater ambos, YAML/brace-expansion Desktop (incluido pin preexistente glob), source-map-js 1.2.4 Cloud. Audit runtime: Desktop 0 avisos; Cloud Zod alto y uuid/exceljs 2 moderados. DEP-01 sigue abierto por amplificación de Zod 3 confirmada; no hay aceptación implícita. Diez diferencias numéricas y mensajes Zod 4 documentados en 46, sin aplicar.

Siguiente decisión acotada: aprobar mitigación de recursos Zod 3 en consumidores alcanzables con contrato de errores explícito y criterios del informe 45; no repetir auditoría completa ni exigir migración 4. Windows/CI remoto/hardware/E2E comercial/actualización instalada pendientes. macOS 12 configurado, solo macOS 15.7.5 x64 ejecutado. EOL Electron 43 tentativo 5 enero 2027; decidir soporte OS antes. No C6/C7, commits/merge/push/tags/despliegues autorizados.

Evidencias: docs/refactoring/c5-final-results y review.json; informes 45/46. Backup recuperable `/Users/mac/.local/share/opencode/backups/c5-final-20261126-vj0wub_m` con manifest, fuentes y paquetes. Reversión solo de unidad; no restaurar HEAD ni perder C5/DeepSeek/C1–C4. Contrastar hashes y estado Git antes de retomar. No modificar el checkout principal.

---

# Relevo actual — C5 runtime43 y Zod sin migrar — 26 noviembre2026

Ramarefactor/arquitectura-1.66.6; HEADa2e7e61babb4ec47922766cae2198c371ac6194d. Wilfer autorizó45.5.0preferida, luego confirmó **mantener macOS12 y evaluar43** e incluir el bridge Cloud. Instalado43.8.13exacto en ambos. No commits/merge/push/tags/despliegue/publicación; no C6/C7. Trabajo anterior íntegro debajo.

Soporte43hasta5enero2027tentativo: requiere decidir futuro de macOS12antes. Info.plist mínimo12, probado host15.7.5/x64, no ejecutado macOS12niWindows. Node24.22.3/ABI148; SQLite12.11.1reconstruido. Desktopquick21PASS34.085s,full101PASS205.355s. Cloudquick685PASS165omitidas148.635s;full850PASS0omitidas561.683s, build/API6/6/pg-stopPASS. Runtimebridge real aislado,50IPC, PDF/térmicaPASS; ASARmacunpackedPASS. DesktopDMG/ZIPsinfirmageneradosyverificados, nunca instalados/publicados. JobbridgeWindows hospedado preparado, no ejecutado.

Nueva prueba preload sandbox/updater local con coalescencia concurrente y falla inyectada; nuevas26pruebas Zod y4BigInt en PG. BigInt real: administrador fiscal obtiene500en ambosPUT con cadena no numérica; anónimo401/sinpermiso403;0escrituras/avances. Sigue sin corregir. No confundir tests que caracterizan el500con bug resuelto.

Zod3.25.76/contratos/APIproductivos intactos.39150casosporvariante; defaults adaptados en laboratorio resuelven13diferencias y TS2769, quedan10numéricas. Variante legacy preserva23y0diferencias semánticas, pero sigue29724diferencias deerror yretiene números peligrosos; no es aprobada para producción. Tiposcontratos/API/webPASSconadaptaciones. Sin PG/E2Econ4. Próximadecisión: números/errores públicos, aprobación de migración yguardBigInt.

Avisos completosDesktop13/Cloud25; omitdevDesktop5altos/Cloud4altos+2moderados,0críticosruntimeenesa vista. Vitest/tinypoolcríticosdev. Zodexposición acotada confirmada:payload9048B→18001issues3vs1en4, rutaexportsautenticada25MiB, sin DoS real. Updater/YAML/transitivas y riesgoOS/Windows siguen en43. **DEP-01/C5 abiertos**.

Documentos40–43; informes durables c5-supported-results y review.json de esta fase (los reviewanteriores son históricos). Respaldo permanente/Users/mac/.local/share/opencode/backups/c5-supported-20261125-k8tcpp4m, manifest y715hashes/probepar42SQLiteABI146PASS. No restaurar HEAD ni fuentes de autoridad; reversión solo de unidad dependencias. Preservación de main/preload/database/versioning/IPC/API fiscal/bridge fuentes demostrada porhash. Contrastar relevo/estadoGit al retomar. No modificar reglas fiscales ni aceptar requestUserId privilegiado para compatibilidad.

Continuidad: Wilfer confirmó que no hay otro agente y autorizó revisar/integrar documentos recibidos. Se conservaron los cambios de versión en AGENTS/overview/auditoría Desktop y la nota histórica39; su enlace roto a un informe inexistente se corrigió hacia42. No se cambiaron las reglas de AGENTS ni se sobrescribió código ajeno.

---
## Historial conservado

# Relevo actual — C5 DEP-01, Electron actualizado y Zod caracterizado — 25 noviembre 2026

Rama refactor/arquitectura-1.66.6; HEAD a2e7e61babb4ec47922766cae2198c371ac6194d. Wilfer autorizó Electron Desktop42.11.16 y caracterización Zod4.6.7, NO migración definitiva ni C6/C7. Sin commits/merge/push/tags/despliegues. Conservar todo el historial inferior y trabajo DeepSeek/C1–C5.

Desktop instalado/pinned42.11.16, SQLite12.11.1 reconstruidoABI146, builder26.15.3/updater6.8.3 conservados. prepare:electron explícito en tresworkflows. Nuevos tests c5-runtime y c5-app-smoke en quick/full. Nuevos resultados durables: Desktopquick20/20(28.649s),full100/100(249.573s); Cloudquick659PASS161omitidas(149.541s),full820/820ceroomitidas(571.513s),16pasos/build/API/pg-stopPASS. ZIP/DMGmacx64unsigned locales generados, comprobados, nunca publicados. Windows/Actions/firma/update real/hardware/GPU siguen pendientes. No hay cobertura global nueva: nativeV8parcial.

C5protecciones conservadas por hash:40archivos Desktop y20Cloud; solo package.json/velo-runner y la documentación AI_HANDOFF/LESSONS esperados cambian en ese inventario. main/preload/database/versioning/identidad/RPC/permisos no cambiaron en esta unidad. Nueva auditoríaDesktop13avisos,Cloud27. Electron42fuera soporte; bridgeCloud41.7.1 y Zod3.25.76 NO actualizados. **DEP-01 y C5 siguen abiertos.** No comenzar C6/C7.

Zod:89consumidores,54imports directos,130schemas exportados+1,407expresiones;39150observaciones finales,23semánticas y29734de errores distintas (aliases/repeticiones).3y4laboratorios659testsPASS161PGomitidos cadauno;4falla types de supportRequest.default({}), PATCHcontact introduce defaults destructivos. Prototipo privado9/9casos de dosadaptacionesPASS. BigInt con secuencia no numérica lanza en ambasversiones: hallazgo preexistente, documentado y no corregido; no endpoint ni emisión real. No migrar sin aprobación y pruebasPG/API/E2Econ4.

Fuentes38/39 e informes c5-dependency-results. El temporal inicial de respaldos/informes desapareció al retomarse la sesión; se repitió evidencia y guardó en repo. No confiar en rutas temporales históricas para reversa. Temporales actuales /private/tmp/velo-c5-resume-u1rbt831, también descartables. Revertir únicamente unidad dependencias, nunca restaurar protecciones C5 desdeHEAD. Siguiente paso: revisión de Wilfer de riesgos/estrategia antes de autorizar nueva actualización. Contrastar hashes/estado Git antes de retomar.

---
## Historial conservado

# Relevo actual — C5 local validada, cierre pendiente — 25 noviembre 2026

Rama refactor/arquitectura-1.66.6; base a2e7e61babb4ec47922766cae2198c371ac6194d. Wilfer aprobó Plan B y comenzar C5; prohibió avanzar automáticamente a C6/C7. Sin commits/merge/push/tags/despliegues ni datos reales. Preservar avances anteriores e historial inferior.

P0 de identidad corregido: autoridad main/worker, sesiones por ventana/terminal/negocio, token RPC privado en main, capacidades de consola de un uso y controles de jerarquía. No hay fallback a IDs locales al autenticar con servidor antiguo. UI consulta auth:session. Expiración/revocación y carreras de heartbeat/logout cubiertas. Arranque/migración propaga errores y no avanza app_version ante fallo; historia MIGRATIONS intacta. Soporte universal retirado; bcrypt local y opt-in temporal por instalación; un punto HTML escapado. Documentos34–36 y c5-results.

QA final: Desktop quick18/18,full98/98 (134.938s);45 escenarios de autorización,459canales protegidos negados antes de callback,5 escenariosSQLite y driverIPC Electron real. Cloud quick659PASS161omitidos deliberados;full820PASS0omitidos (411.884s),incluye154PG/RLS anteriores+7C5,build/sandbox6/6/pg-stopPASS. Cobertura Cloud54.73líneas/94.01funciones/78.35ramas;DesktopV8parcial. No Windows/Actions/hardware/E2E comercial completo.

**C5 NO cerrada: DEP-01 abierto.** Auditoría Desktop15/Cloud27avisos; Electron41.7.1 tiene aviso TLS de certificados comprometidos, sin parche41 ni mitigación app según fuente oficial. Propuesta42.11.16;Zod3 también requiere corrección/mitigación validada (propuesta4.6.7 con caracterización). El plan20 obliga detener unidad si exige cambio mayor no previsto. Ninguna dependencia/lock cambiada; propuesta fuera de repo /private/tmp/velo-c5/dependency-proposal. Pedir aprobación de esa ampliación de C5; no C6/C7. No presentar avisos dev como incidentes API ni declarar todos inaplicables.

Incompatibilidades: protocolo antiguo no se acepta para negocio; coordinar cliente/servidor. Superadmin local de recuperación no es sesión comercial remota. Temporal de soporte requiere hash/instalación/caducidad privados, nunca valores en Git. Reversa propia privada puede contener verificador retirado: no incorporarla al repo ni restaurar P0 automáticamente. Backups/manifest /private/tmp/velo-c5. Contrastar relevo con Git antes de retomar.

---
## Historial conservado

# Relevo actual — evaluación de cierre, 25 noviembre 2026

Rama refactor/arquitectura-1.66.6; HEAD base a2e7e61babb4ec47922766cae2198c371ac6194d. Mismos worktrees autorizados; avances DeepSeek/C1–C4/runners conservados. Wilfer pidió evaluación final y plan finito, NO implementación. Sin cambios de código/dependencias/datos/migraciones, commits/merge/push/tags/despliegues.

Documentos nuevos exactos18-CLOSURE-ASSESSMENT,19-REMAINING-ARCHITECTURE,20-FINAL-CAMPAIGN-PLAN,21-ACCEPTANCE-CRITERIA en docs/refactoring (idénticos en ambas plataformas). Propuesta B: tres campañas C5seguridad/integridad,C6fronteras esenciales,C7aceptación operativa; pendientes de aprobación. C8/C9no programadas. Cierre estructural no equivale a monolitos completamente eliminados ni a producción lista.

P0SEC-01 Desktop: users:create acepta autoridad del requestUserId del renderer; callback real con dobles sintéticos confirma aceptación al declarar IDadmin. Guard/callback ya presentes enHEAD, preexistente aC4; no DB ni acción real. P1: resultado de migraciones/arranque,avisos ysoporte,contextoUoW/documentoPOS,aceptación operacional. No comenzar nuevas extracciones antes de resolver fronteras bloqueantes autorizadas.

Verificaciones actuales: AST135Desktop/337Cloud sin diagnósticos,grafo literal sin SCC,probe sintético,lecturaC4,consulta npmaudit sobre copias. AvisosDesktop15(6moderados/9altos),Cloud27(17moderados/8altos/2críticosherramientas);no equivalen a CVEsindependientes ni a explotación runtime probada. Ningún verify:quick/full nuevo: conservan evidencia históricaC4Desktop95/95/Cloud813/813 incl154PG. Windows/Actions/hardware/E2E/carga/restore pendientes.

Siguiente paso: presentar plan y esperar aprobaciónC5. Cualquier operación remota/deploy/migración real necesita permiso específico. Contrastar estos documentos yGit antes de continuar. AI_HANDOFF previo íntegro debajo; temporales propios /private/tmp/velo-closure-assessment,pueden expirar.

---
## Historial conservado

# Relevo actual — C4 cerrada, 25 noviembre 2026

Rama refactor/arquitectura-1.66.6; base a2e7e61babb4ec47922766cae2198c371ac6194d. Wilfer aprobó C3 y autorizó C4 con planificación arquitectónica previa. Sin commits/merge/push/tags/despliegues. Conservar avances DeepSeek/C1/C2/C3/runners y el historial de abajo.

Plan de descomposición en docs/refactoring/30-C4-ARCHITECTURE-PLAN.md; métricas/estimación31, mapa32, validación33 y c4-results. No sustituir arquitectura por número de campañas.

Desktop: clientes, vista modal y runtime separados; pos.js4256→3510, openCobroModal466→103. Dos estados mutables globales privados, composición4→1 y 124 nombres/aridades conservados. database13451/main10340 intactos. Cloud POS1220→1194, modelo de tickets47 líneas, hooks/API sin trasladar. Neto productivo+116 líneas; no declarar eliminación neta. Duplicaciones reales y traslado mínimo se distinguen en31.

QA: Desktop quick15/15 por unidad, full95/95; 24 escenarios C4 originales y29 C3, aislamiento sin globals y ASAR PASS. Cloud quick659PASS154omitidas; full813PASS0omitidas (804anteriores+9), build/API6/6, PG propio apagado. Una regresión AST de contact.document corregida antes de la siguiente extracción; fixtures corregidos antes de caracterizar. Sin regresiones conocidas pendientes en alcance.

Archivos: tres módulos nuevos pos/customer-selection,payment-modal-view,runtime; pos/index/catalog-view; dos arneses C2/C3 adaptados al getter/setter de búsqueda; script C4/fixture/registro npm/runners/ASAR. Cloud lib/pos-tickets, página y tests/fixture. Documentación30–33, resúmenes, LESSONS y relevo. Parche propio comprobado sin aplicarlo. No reset global.

Restan19 repositorios raíz,45 prefijos IPC y ocho familias POS aproximadamente; criterios y estimación condicionada en31. C5 sugerida: lectores de clientes + adaptador IPC, efectos modal y coordinación tickets; no iniciada. Autorización integral/dependencias/carga/E2E/Windows/Actions/hardware pendientes. No afirmar seguridad/escalabilidad total ni cobertura completa. Contrastar Git y este relevo antes de continuar.

---
## Historial conservado

# Relevo actual — C3 cerrada, 24 noviembre 2026

Rama refactor/arquitectura-1.66.6; base a2e7e61babb4ec47922766cae2198c371ac6194d. Wilfer aprobó runners y autorizó C3; ejecutada en estos worktrees, sin commits/merge/push/tags/despliegues. Preservar DeepSeek/C1/C2/runners y el historial de abajo.

Desktop: pos4418→4256, catalog-view105→95, tres módulos nuevos221 líneas; neto productivo+49. database13451/main10340 intactos. Cloud: página POS1226→1220, módulo puro24 líneas, neto+18. No confundir178 líneas que salen de archivos con eliminación neta (+67 combinado). Un estado mutable window retirado; nuevas APIs/bindings de composición documentados. Ver27 para traslado textual/duplicaciones simplificadas y28 para mapa restante.

QA: Desktop quick14/14 tras cada unidad, full final94/94; 29 escenarios contra el original y montaje repetido/categoría/carga separada. Cloud quick650PASS154omitidas, full804PASS0omitidas (798anteriores+6), build/API6/6 y apagado PG PASS. Fallos intermedios (reloj/plantillas/arneses) corregidos y repetidos; sin regresión conocida pendiente en alcance. Documentos26–29 y c3-results contienen pruebas, tiempos, cobertura, archivos y reversa. No afirmar cobertura completa ni validación remota.

Pendientes heredados: Actions/Windows/instaladores/E2E navegador/hardware; avisos de dependencias en25. Sin datos/credenciales reales ni cambios fiscales/transaccionales. C4 recomendado: clientes/presentación y composición explícita del POS; tickets Cloud solo tras caracterizar su ciclo. No iniciada. Contrastar Git y relevo antes de continuar; no reset global.

---
## Historial conservado

# Relevo actual: runners antes de C3 — 24 noviembre 2026

Rama refactor/arquitectura-1.66.6; commit base a2e7e61babb4ec47922766cae2198c371ac6194d. Plan de infraestructura aprobado por Wilfer; C3 NO autorizada todavía. No commits/push/tags/merge/despliegues.

Implementados verify:quick/full, guardas de red/entorno, temporales sintéticos, cobertura y workflows refactor/**. Desktop completo93/93 y rápido13/13; Cloud completo798/798 sin omitidas, sandbox API6/6, rápido644 y154 omitidas intencionales. Ver docs/refactoring/24-RUNNER-INFRASTRUCTURE.md y 25-RUNNER-VALIDATION.md para comandos, tiempos, cobertura y todos los límites. Código comercial preservado por hashes C2; documentación DeepSeek/C1/C2 conservada.

Cambios propios: scripts/velo-runner.cjs, runner-network-guard.cjs, runner-coverage.cjs, test-runner-safety.cjs; package scripts y workflows; Desktop añade scripts test-runner-*, runner-electron-profile.cjs y aislamiento/salida en cuatro GUI; Cloud añade proveedor coverage-v8, vitest.config.ts, sandbox/env.sh y run.sh. Documentación24/25, runner-results y LESSONS. Reversa por parche propio comprobado, nunca reset global. Hay cambios anteriores sin commit.

Pendientes: Actions/Windows no ejecutados, browser E2E POS/login/roles no diseñado, Playwright no instalado, hardware/instaladores y todas las versiones de upgrade fuera de validación local. No usar credenciales reales ni data/velo.db. Próximo paso: presentar resultados y esperar instrucción para C3, sin reiniciar auditoría ni extraer módulos nuevos.

---
## Historial de relevo preservado

# Relevo actual — C2 cerrada, 24 noviembre 2026

Desktop: /Users/mac/.local/share/opencode/worktree/eeddcb/velo-1666, refactor/arquitectura-1.66.6, base a2e7e61. Cloud: /Users/mac/.local/share/opencode/worktree/eeddcb/velo-cloud-refactor, refactor/arquitectura-cloud, base ec1ae9d. Sin commits nuevos. Trabajar exclusivamente en estos worktrees; preservar DeepSeek, estabilización y C1. Sin commits, merges, pushes ni despliegues autorizados.

Wilfer aprobó C1 y autorizó C2 (catálogo de lectura y presentación POS). C2 completada: cuatro lectores BD, ocho canales IPC y tres vistas POS. Fachadas, contratos, globals y reglas comerciales preservados. database 13556→13451, main 10377→10340, POS 4859→4418: reducción de monolitos 583, JS productivo 100641→100690 (+49), cinco módulos nuevos. No equiparar traslado con eliminación neta. Documentos 21 plan, 22 métricas y 23 cierre/pruebas/revisión son el corte vigente.

QA: 88/88 componentes únicos finales de ambas cadenas principales más adicionales, CRM y upgrade sintético PASS; tres caracterizaciones antes/después y suites por unidad PASS. Primera batería 87 PASS/1 FAIL por test-sale-offers leyendo la ruta antigua: arnés corregido y repetido PASS; presentación de ofertas ejecutada contra POS original y nuevo PASS. No se afirma ejecución literal de ambos agregadores ni pruebas visuales completas. Otras incidencias resueltas: mayúsculas del modelo, botón de conduce y received_at fijo. Sin regresiones de producto conocidas en alcance probado. Revisión compara el resto de los tres monolitos de forma exacta con el estado recibido; no cambió reglas de cálculo ni escrituras.

Cloud sin cambios C2: 644 PASS históricos, 154 PostgreSQL/RLS NO EJECUTADAS; no completamente validada. No tocar .env productivos ni migrar datos. Pruebas Desktop sobre SQLite sintético temporal, sin data/velo.db.

Archivos C2: database.js, main.js, src/js/pos.js, src/index.html; cinco módulos en repos/product-catalog-read-repo, handlers/catalog-read y pos/catalog-view,document-tabs-view,cart-view; scripts/test-c2-catalog.js, scripts/test-c2-presentation.js, arneses IMEI/ofertas, package.json, LESSONS, docs19–23 y este relevo. No atribuir el resto del árbol sucio a C2.

Evidencia temporal /private/tmp/velo-c2: baseline por archivo, checkpoints, snapshots, eventos, full-validation/results.json (87 PASS/1 FAIL inicial) y final-results.json (88 PASS finales tras repetir ofertas y presentación). c2-own.patch comprobado con git apply --reverse --check, sin aplicarlo. No usar reset/restore global; temporales pueden desaparecer. C1 conserva su parche propio separado.

Siguiente conjunto recomendado (aún no ejecutado): búsqueda/escáner y ciclo de borradores POS con caracterización; preparar escrituras de catálogo/historial/unidades con transacciones antes de extraer; consultas IPC coherentes; PostgreSQL aislado para 154 pruebas Cloud antes de modularizar páginas. No repetir auditoría general. Fiscalidad, caja, pagos, autenticación y esquema requieren revisión/autoridad de riesgo de su campaña. La arquitectura integral y metas 1000/800/800 siguen pendientes.

---

## Historial conservado — el estado C2 de arriba prevalece

# Relevo actual — Campaña C1, 24 noviembre 2026

Desktop: refactor/arquitectura-1.66.6 / a2e7e61; no commits nuevos. Wilfer autorizó campañas con múltiples extracciones de bajo riesgo; sin commits, merges, push, tags ni despliegues. Conservar todos los avances previos.

## Estado actual
C1 completada y validada con 85/85 comprobaciones por componentes, incluidas las 79 anteriores. Seis repositorios, seis grupos IPC (35 canales) y dos bloques POS separados. database 14360→13556; main 10582→10377; POS 5142→4859. Total productivo 100461→100641 (+180), con ocho líneas retiradas realmente y composición explícita añadida. No presentar traslado como eliminación.

Archivos propios: database/main/pos, seis archivos nuevos en src/main/repos, seis en src/main/ipc/handlers, dos en src/js/pos, src/index.html, package.json, tests/helpers y pruebas de campaña, LESSONS, docs/refactoring/13–20 y este relevo. El árbol ya contenía muchos cambios de DeepSeek y de la estabilización; no atribuirlos todos a C1.

## Evidencia y límites
Plan y mapa completo en 18-DECOMPOSITION-PLAN.md / 18-MONOLITH-MAP.json; métricas en 19; resultados y comandos en 20-CAMPAIGN-PROGRESS.md. Fixtures/errores del ejecutor resueltos y documentados. No se abrieron datos reales ni se alteraron reglas fiscales, pagos, autenticación o permisos. Cloud sin cambios nuevos: 644 PASS, 154 omitidas; RLS sigue NO EJECUTADO.

## Reversa y continuación
La reversa del parche propio pasó git apply --reverse --check sin aplicarse.

Respaldos por unidad en /private/tmp/velo-decompose-campaign/snapshots; parche C1 en /private/tmp/velo-decompose-campaign/c1-own.patch. Contrastar con git y las tablas de 20 antes de continuar o revertir. No usar reset/restore global ni descartar cambios ajenos. Los temporales pueden desaparecer: la documentación y pruebas permanecen en el worktree.

Siguiente campaña: C2 según 18 y 20, priorizando catálogo de lectura y presentación POS. Los núcleos sales/cash/accounting/fiscal y el esquema necesitan caracterización transaccional específica antes de intervenir. No volver a extraer los repositorios ya separados ni reiniciar la auditoría completa.

---

## Historial anterior (se conserva; el estado actual de arriba prevalece)

# Relevo de estabilización y refactorización

Inicio: 23 noviembre 2026. Cierre de esta unidad: 24 noviembre 2026.

Rama: `refactor/arquitectura-1.66.6`. Commit base: `a2e7e61`. Sin commits nuevos.

## Objetivo y aprobación
Wilfer autorizó estabilizar los worktrees recuperados, corregir el resumen bancario y continuar automáticamente con la siguiente unidad segura. Se conservan los avances de DeepSeek. No cambiar de rama ni integrar automáticamente.

## Estado y archivos propios
main.js, src/main/ipc/handlers/banking.js, scripts/test-banking-handlers.js, package.json, database.js, src/main/repos/deliveries-repo.js, scripts/test-deliveries-repo.js, LESSONS.md, docs/refactoring/05–08,11–17. Este AI_HANDOFF es nuevo. Contrastar git status antes de continuar: Desktop ya tenía 37 archivos rastreados modificados y múltiples archivos sin seguimiento; no atribuirlos todos a esta sesión.

## Pruebas y evidencia
Resultados completos en `/Users/mac/.local/share/opencode/worktree/eeddcb/velo-1666/docs/refactoring/17-MODULE-PROGRESS.md`. Desktop: 76/76 iniciales y 79/79 tras Envíos, con CRM y upgrade sintético incluidos en la ronda final. Cloud: lint, typecheck preparado, Vitest estándar, build y paridad con ruta explícita. Integración PostgreSQL/RLS NO EJECUTADA. No se abrieron datos reales ni se emitieron documentos fiscales.

## Riesgos y reversa
Respaldos del estado recibido: /private/tmp/velo-refactor-before-stabilization, /private/tmp/velo-refactor-before-deliveries , /private/tmp/velo-refactor-before-parity y /private/tmp/velo-refactor-before-docs. Parches propios: /private/tmp/velo-refactor-codex-desktop.patch y /private/tmp/velo-refactor-codex-cloud.patch; se comprobará su reversa con git apply --reverse --check. Son reversa local de hunks propios, no una autorización para sobreescribir archivos ni descartar cambios ajenos. Antes de revertir, contrastar diff y respaldos. Los archivos temporales pueden desaparecer; no depender exclusivamente de ellos.

## Siguiente paso
La estabilización automática estándar está verificada con el alcance documentado. Revisar la unidad de Envíos y sus métricas. Seguir con caracterización de bankRecon y después accounting; sales y POS requieren preservar transacciones y arneses actuales. No volver a auditar todo ni repetir extracciones terminadas. Preparar PostgreSQL desechable con aprobación concreta antes de certificar aislamiento/RLS.

## Prohibiciones vigentes
Sin commits, merges, pushes, tags, despliegues ni migraciones productivas autorizados. No tocar datos reales ni reglas fiscales/comerciales. Los worktrees están fuera de la raíz de escritura inicial de Codex: usar la autorización de herramienta correspondiente, sin copiar el trabajo a otra rama para evitarla.


## Campaña C1 en curso — 24 noviembre 2026
Wilfer amplió la autorización a múltiples unidades seguras. Plan completo en docs/refactoring/18-DECOMPOSITION-PLAN.md; mapa AST en 18-MONOLITH-MAP.json; estado vivo en 20-CAMPAIGN-PROGRESS.md. No reiniciar la auditoría ni confundir esta autorización con permiso para producción.

Campaña C1: seis repositorios extraídos y validados; seis dominios IPC extraídos con 35 canales ejecutados antes/después y contratos/empaquetado PASS. Siguiente: adaptar arneses y separar dos bloques POS.


## C2 en curso — 24 noviembre 2026
Wilfer aprobó C1 y autorizó catálogo de lectura y presentación POS. Plan en 21-C2-PLAN.md; estado por unidad en 23-C2-PROGRESS.md. No se autorizan publicación ni cambios críticos de reglas.

C2: Preparación completa PASS; fixtures corregidos antes de cualquier cambio productivo.

C2: Catálogo BD: cuatro lectores extraídos; caracterización e integración PASS. Escrituras intactas y métodos públicos en el mismo orden.

C2: Ocho lectores IPC PASS tras fijar received_at del fixture y comparar de nuevo los callbacks originales y extraídos.

C2: grid: vista extraída y simplificaciones previstas caracterizadas antes/después; HTML, índices, estado y suites relacionadas PASS.

C2: tabs: vista extraída y simplificaciones previstas caracterizadas antes/después; HTML, índices, estado y suites relacionadas PASS.

C2: cart: vista extraída y simplificaciones previstas caracterizadas antes/después; HTML, índices, estado y suites relacionadas PASS.

C2: Tres suites C2 registradas y aprobadas en ambas cadenas principales; pendiente validación completa.

C2: Revisión: comentarios acompañan sus módulos e indentación consistente; las tres caracterizaciones, IPC y empaquetado PASS.


## 30 noviembre 2026 — inventario TECH v1.67.0 (C7 en curso)

- Rama `codex/tech-inventory-intelligence-v167`, base `494afa8` (`v1.67.0`).
- Aprobación del dueño: trabajar en worktrees limpios y llevar inventario
  inteligente/paridad TECH a Desktop v1.67.0 y Cloud 0.3.0. No se autorizó
  push, tag ni despliegue en esta fase.
- Desktop: agregó alertas deterministas de productos agotados y stock bajo,
  conteo de referencias/unidades y acceso directo a los filtros. El cálculo no
  expone costo, precio ni ganancia.
- Pruebas Desktop: `npm run test:inventory-intelligence`, `npm run
  release:check`, `node --check` de los dos módulos JS, y `npm run verify:full`
  pasaron. La prueba nueva se integró a `test` y `test:tech-readiness`.
- Pendiente antes de cerrar C7: portar el modelo por sucursal, asignación
  terminal→sucursal, traslado y disponibilidad por ubicación desde la
  implementación anterior, resolviendo los conflictos contra v1.67.0 sin
  reemplazar `database.js`/`main.js` ni movimientos existentes. No se añadió
  migración Desktop en este checkpoint.
- No hay commit ni publicación de este checkpoint. Antes de publicar se
  requieren Validación Windows y Sandbox VELO en verde para el commit de salida.

## Recuperación — 1 diciembre 2026

- Rama `codex/inventario-sucursal-recuperacion`, base `8b0a03e`; el
  worktree anterior de /private/tmp desapareció con cambios sin commit.
- Reconstruidos `lib/inventory-branch-opening.js` y pruebas sintéticas de
  apertura y concurrencia. Se exige asignación explícita de reservas vigentes;
  no se atribuye ubicación a facturas históricas. Sin migración registrada ni
  integración en ventas, compras, devoluciones o conteos.
- Pruebas de apertura, concurrencia y esquema completo temporal PASS. Falta
  conectar los escritores de forma transaccional.
- No push, tag ni despliegue autorizados en esta fase.
- Preparación adicional: `lib/inventory-branch-stock.js` actualiza saldo de
  sucursal, stock global y movimiento dentro de una transacción existente;
  rechaza descuadres, faltantes y reservas sin asignar. Pruebas del esquema
  temporal PASS. Todavía no está invocado por las operaciones existentes ni
  hay migración activa: conectar ventas, compras, reservas, devoluciones,
  correcciones y conteos antes de habilitarlo.
- `productsRepo.adjustStock` acepta ahora una sucursal explícita interna y
  usa la operación atómica, sin cambiar el comportamiento de llamadas
  existentes. Pruebas de apertura, conteos y POS PASS. Ningún handler pasa aún
  la sucursal; no activar el modelo hasta conectar y probar todos los flujos.
- Avance: asignación terminal→sucursal con validación de administrador y
  registro de cambios; ajuste manual resuelve terminal en el servidor cuando
  existe apertura. No se registra migración ni UI de activación. Prueba de
  apertura PASS. `test:tech-readiness` abortó Electron con SIGABRT en sandbox;
  fuera del sandbox superó runtime pero se interrumpió tras varios minutos sin
  salida en `test:c5-app-smoke`. Compuerta completa pendiente.
- Preparada consulta de sucursal de salida original por venta y producto:
  rechaza movimientos históricos sin ubicación o con sucursales ambiguas.
  `npm run test:inventory-branch-opening` PASS en SQLite temporal. Aún no
  se utiliza en anulaciones ni devoluciones; la integración sigue pendiente.
- Conectadas devoluciones fungibles, anulación de devolución y anulación de
  venta a la sucursal comprobada de salida cuando exista apertura; la ausencia
  de trazabilidad revierte la operación. Pruebas de devoluciones por sucursal,
  `test:financial` y `test:sale-cancellation-payments` PASS en bases
  temporales. Ventas nuevas, serializados, compras y conteos siguen pendientes.
- Se añadió protección para rechazar ajustes sin sucursal cuando ya existe una
  apertura. La suite de apertura/devolución y `test:financial` pasaron después
  de esa protección. No activar: hay escritores directos y serializados aún sin
  conexión y no existe un flujo de apertura para usuarios.
- Preparado consumo transaccional de reserva de preventa con límite por línea,
  sucursal y orden; rollback y doble consumo probados con SQLite temporal.
  Aún no está conectado al cobro, no cubre reservas de taller y el esquema
  experimental no tiene migración de actualización. No activar.

## 1 diciembre 2026 (tarde) — continuación inventario por sucursal

- Rama `codex/inventario-sucursal-recuperacion`, commit `e33af1b`. Worktree persistente de Cloud: `worktrees/velo-cloud-inventario` (rama `codex/tech-inventory-intelligence-cloud`, 251b3d7); el de /private/tmp ya estaba podado.
- Conectado en modo sucursal: venta fungible (+ consumo de reserva de preventa), creación de órdenes de cobro (reserva y disponibilidad por sucursal), recepción de compras, eliminar cotización y correcciones de factura. Conteo físico e importación histórica con existencias fallan cerrados.
- Pruebas PASS (bases temporales): `test:inventory-branch-opening` (incluye la prueba nueva de ventas), `test:inventory-count`, `test:financial` 223, `test:sale-cancellation-payments` 42, `test:checkout` 28, `test:sale-corrections` 189, `test:inventory-intelligence`. NO corridas: `test:tech-readiness`, Validación Windows, Sandbox VELO, pruebas de Cloud.
- Sigue sin activarse: falta reservas de taller nuevas, serializados, conteo por sucursal, traslados en Desktop, UI/migración de apertura, prueba de correcciones en modo sucursal. Matriz en `docs/tech-inventory-intelligence.md`.
- No push, tag ni despliegue.
- Taller conectado (`ea97816`): aprobación de presupuesto registra reservas por sucursal; la entrega las consume antes de descontar. `test-inventory-branch-service.js` PASS y `test:service-orders` 46 OK.
- Matriz contra el prompt completo (§5–§34) añadida a `docs/tech-inventory-intelligence.md`. El prompt fuente está en `/Users/mac/.codex/attachments/dcfcb81a-0106-4363-bf4b-4b6d90e22c8f/Texto pegado.txt`.
- Serializados conectados: `lib/inventory-branch-units.js`; alta, venta, compra, compra a particular, trade-in y anulación respetan la sucursal del equipo. `test-inventory-branch-units.js` PASS; `test:imei-consistency`, `test:product-units`, `test:serialized-sale`, `test:trade-in-warranty`, `test:tech-lifecycle`, `test:service-orders`, `test:checkout`, `test:sale-corrections` PASS. Pendiente: traslados, conteo por sucursal, migración/apertura con UI.
- Traslados Desktop: `lib/inventory-branch-transfer.js`, IPC `inventoryBranch:transfer` (admin), `test-inventory-branch-transfer.js` PASS. Sin UI ni estado en tránsito.
- Conteo por sucursal: `lib/inventory-count.js` (columna `branch_id`), IPC pasa la sucursal de la terminal; `test-inventory-branch-count.js` PASS, `test:inventory-count` PASS. Desktop ya no tiene escritores de stock sin conectar conocidos, salvo importación histórica con existencias (bloqueada) y lo de «Pendiente» en la matriz.
- Permiso `ver_costos` (Desktop): ver sección en `docs/tech-inventory-intelligence.md`. Redacción servidor en catálogo, guarda en `products:update`, costo de venta fungible por servidor si el cliente manda 0, UI de inventario. `test:cost-permission` y regresión (financial, checkout, service-orders, sale-corrections, serialized-sale, product-units, trade-in, imei, count, pos, tech-lifecycle, sale-cancellation) PASS. Pendiente: reportes/compras/ventas/contabilidad/dashboard siguen exponiendo costos; no probé la UI en la app real.
- Apertura por sucursal: migración `1.67.1-inventory-branch-schema` (aditiva), `lib/inventory-branch-admin.js`, IPC `inventoryBranch:status|activate|assignTerminal`, pantalla `src/js/inventario-sucursales.js` (botón «Sucursales», admin + TECH). El borrado del negocio (`business:resetData`) ahora limpia también las tablas por sucursal. Pruebas: `test-inventory-branch-activation.js` (en `test:inventory-branch-opening`) y `test:inventory-branch-ui` PASS; regresión financial/checkout/service/sale-corrections/serialized/product-units/imei/pos PASS. NO probado: arranque real de la app con migración sobre una copia de base de clientes, ni activación en la app completa.
- Pantallas por sucursal: traslados (`openInvTransferPanel` en `src/js/inventario-sucursales.js`, desde Inventario → Sucursales → «Trasladar inventario»), lecturas `inventoryBranch:productStock|transfers`, y el conteo muestra su sucursal. `test:inventory-branch-ui` (con captura opcional `VELO_BRANCH_PREVIEW_PATH`), `test-inventory-branch-transfer.js` y `test-inventory-branch-count.js` PASS; regresión financial/checkout/service/serialized/pos/count PASS. Revisión visual hecha solo en la prueba aislada (captura), no en la app completa. Pendiente: elegir sucursal en el conteo, conteo ciego/aprobación, UI de reservas de equipos.
- Ciclo de vida de equipos: migración `1.67.2-unit-lifecycle` (aditiva), `lib/unit-lifecycle.js`, eventos en ingreso/venta/anulación, IPC `productUnits:lifecycle|transition`, botón «Estado» (`src/js/inventario-ciclo.js`). Corrige un caso latente: cerrar una orden de servicio de un equipo en estado interno lo dejaba «vendido». `test:unit-lifecycle` y `test:unit-lifecycle-ui` PASS; regresión de equipos/ventas/taller/conteo/costos/sucursales PASS. No probado en la app completa. Pendiente: casilla de ingreso avanzado en el asistente, reservas de equipos, ficha 360°.
- Ficha 360° del equipo: `lib/unit-profile.js`, IPC `productUnits:profile`, `src/js/inventario-ficha.js` (botón «Ficha» y «Ver ficha completa»). Costos solo con permiso, servidor no envía montos si no. Corregido: la apertura por sucursal ahora asigna sucursal también a equipos en taller o devueltos. `test:unit-profile` y `test:unit-profile-ui` PASS; regresión equipos/ventas/taller/sucursales/costos PASS. No probado en la app completa. Pendiente: fotos y documentos, checklist de diagnóstico por unidad, acciones de la ficha (precio, reservar, etiqueta, QR).
- Motor financiero y panel «Inteligencia»: `lib/inventory-finance.js`, IPC `inventoryFinance:overview`, `src/js/inventario-inteligencia.js`. Cifras verificadas a mano en `test:inventory-finance` (capital 2210, neto 3500, beneficio 1290, margen 36.86 %, markup 58.37 %). Servidor oculta montos sin permiso. Rotación contable/GMROI y antigüedad por cantidad: información insuficiente (declarado). `test:inventory-finance` y `test:inventory-finance-ui` PASS; regresión PASS. No probado en la app completa. Pendiente: motor de recomendaciones con estado, reposición, filtro por sucursal en pantalla, depreciación configurable.
- Recomendaciones con estado y reposición: migración `1.67.3-inventory-recommendations`, `lib/inventory-recommendations.js`, `lib/inventory-replenishment.js`, IPC `inventoryRecs:*`, `src/js/inventario-recomendaciones.js` (botón «Recomendaciones»). Se refactorizó `lib/inventory-finance.js` para exponer `buildValuationLines` y `buildRotationItems` (comportamiento verificado igual). Orden de compra vía `purchases:create` existente. `test:inventory-recommendations` y su UI PASS; regresión PASS. No probado en la app completa. Pendiente: venta cruzada con compatibilidad, umbrales en pantalla, tiempo de entrega y descontinuados (datos inexistentes).
- Tabla inteligente («Vista avanzada», pestaña nueva solo TECH): migración `1.67.4-inventory-table-prefs`, `lib/inventory-query.js`, `lib/inventory-table-prefs.js`, IPC `inventoryTable:*`, `src/js/inventario-tabla.js`. `test:inventory-table` y `test:inventory-table-ui` PASS. Se corrigió una regresión del permiso de costos: `src/js/data.js` usaba `sessionUser()` dentro de `reloadProducts` y rompía `test:sales-history-performance`; ahora usa `window._currentUser`. Pendiente: tarjetas, acciones masivas de precio/etiquetas, virtualización, importación segura.
- Batería completa (`npm test`, 1 dic/2 dic): se detuvo en `test:tech-test-data` por una regresión mía (la tabla nueva `product_unit_events` referenciaba las unidades que retira `lib/tech-test-data.js`); corregido borrando también eventos, traslados y ubicación de esas unidades. Las 2 pruebas siguientes de la cadena pasan. Las suites nuevas de TECH se añadieron al final de `npm test`. Falta volver a correr la cadena completa de una vez tras estos últimos cambios.
- `lib/inventory-ledger.js` (Movimientos y Auditoría, solo lectura, importes ocultos sin permiso de costos) + `test:inventory-ledger` PASS; aún sin IPC ni pantalla.
- Áreas del inventario TECH: `src/js/inventario-areas.js` (barra de 8 áreas, encabezado compacto, páginas de Movimientos/Auditoría), IPC `inventoryLedger:query` y `inventoryBranch:current`, Reposición e Inteligencia también en página (`renderInventoryReplenishment`, `renderInventoryIntelligence`), `openSmartInventory(preset)` en la Vista avanzada. La pestaña «Vista avanzada» ya no existe como pestaña: Dispositivos y Accesorios la abren. `test:inventory-areas-ui`, `test:inventory-integration-ui` (monta el inventario.js real) PASS. Pendiente: rediseño visual premium del resto, pantalla propia de Servicios, registro avanzado en el asistente, reservas de equipos, etiquetas/QR, importación segura, Cloud.
- Reservas de equipos por cliente: migración `1.67.5-unit-reservations`, `lib/unit-reservations.js`, regla de venta en `database.js` (solo el cliente que reservó; el preflight acepta `reservado` si es suyo), IPC `unitReservations:*`, POS ofrece sus reservados (`listForProduct` con `customerId`), `src/js/inventario-reservas.js`, recomendación «reserva por vencer». También se corrigió `retireTechTestData` y el borrado de negocio para las tablas nuevas. `test:unit-reservations` y `test:unit-reservations-ui` PASS. Bloqueado: depósitos y reserva desde preventa de equipos. No probado en la app completa ni con una venta real en el POS.
- Etiquetas y QR internos de equipos: `lib/unit-qr.js` (código firmado por instalación, sin datos sensibles), IPC `unitQr:*`, `src/js/inventario-etiquetas.js` (vista previa, copias, precio opcional, `printLabelBatch` existente), botones en la ficha y en la Vista avanzada, lectura en «Buscar IMEI» y búsqueda rápida. `test:unit-qr` y `test:unit-labels-ui` PASS. NO verificado: impresión real, lectura con lector/cámara. Pendiente: cámara, POS con QR, QR en productos por cantidad. Batería completa con reservas: EXIT=0 antes de este commit.
- Importación de equipos Excel/CSV: `lib/unit-import.js` (lectura, validación por fila sin escribir, ejecución atómica, plantilla), IPC `unitImport:*` con vista previa por token, `src/js/inventario-importar.js`, entrada en «Más operaciones». No sobrescribe modelos existentes; crea modelos solo con permiso del usuario y precio; costos solo con permiso. `test:unit-import` (incluye reversión por falta de sucursal y carrera de modelo) y `test:unit-import-ui` PASS. NO probado: selector de archivos real con un .xlsx de un usuario. Pendiente: productos por cantidad, actualización con política explícita, exportación CSV. Batería con etiquetas/QR: EXIT=0.
- Registro avanzado de equipos: migración `1.67.6-unit-advanced` (`imei2` + `extra_json`), `lib/unit-attributes.js`, `src/js/inventario-avanzado.js` (asistente de ingreso, edición de detalles), IMEI secundario único frente a todos los IMEI/seriales/secundarios, «requiere inspección» (estado inicial pendiente), ficha y búsqueda. `test:unit-attributes`, `test:unit-advanced`, `test:imei-ui` (wizard real, ahora en la batería) PASS. Pendiente: checklist de diagnóstico, verificaciones manuales con evidencia, importación de estos campos. Batería con importación: EXIT=0.
- CIERRE (2 dic 2026): rama `codex/inventario-sucursal-recuperacion`, 22 commits locales sobre `b48b338` (sin push, sin tag, sin despliegue). Batería completa `npm test` en verde (EXIT=0) con todas las suites nuevas. Plan de publicación, reversa y límites reales en `docs/tech-inventory-intelligence.md` («Cierre de la iniciativa»). Pendiente ANTES de publicar: decidir destino y versión (propuesta 1.68.0), push → Validación Windows y Sandbox VELO en verde, ensayo de migraciones 1.67.1–1.67.6 sobre una copia de base de cliente, instaladores de prueba y etiquetas/QR con hardware real, y aprobación explícita del dueño.


## 2 dic 2026 — preparación de publicación con borradores
- Rama `codex/release-espejo-seguro`, base `d4939ea`. Cambio propuesto: construir ambos releases como borradores con archivos completos y publicar después; el workflow solo despliega desde el repositorio privado para evitar una segunda publicación desde el tag público.
- Pruebas locales sintéticas: `node scripts/test-publish-release.cjs`, `npm run test:c5-authorization`, validación YAML, `bash -n` y `git diff --check`: OK. Se simulan fallos en las cuatro operaciones, archivos ausentes y guard del espejo; no se publicó ni se probó contra releases reales de GitHub.
- Restricciones: publicar dos repositorios no es atómico; si falla el segundo `edit`, un release podría quedar publicado y el otro en borrador. No borrar ni sobrescribir automáticamente. Confirmar los nombres reales de los cuatro canales en los pilotos y ensayar API real aislada antes de producción.
- Falta investigar error de sesión en la instalación; el usuario no pudo intentar entrar. Repetir Windows y Sandbox para el commit final y confirmar tag según `docs/release-process.md`. La corrección aún no autoriza despliegue.
- Ampliación: el workflow de piloto invoca el script en modo `--check-only` para comprobar los cuatro ejecutables, blockmaps y canales reales sin token ni publicación. Publicación simulada local pasa; pendiente Windows real para comprobar compatibilidad y archivos. Los dos releases no se publican atómicamente y el acceso real sigue sin comprobarse.
- El primer Sandbox de `aaa3380` falló en checkout porque se envió un hash abreviado; no llegó a ejecutar pruebas. Se repitió con SHA completo en `46953289904`. Lección registrada en `LESSONS.md`; cambios de documentación pendientes de commit.
- Revisión adicional: se añadió bloqueo antes de crear borradores si ya existe el tag o release de la versión, o si la consulta a GitHub falla. Esto evita asumir que `--target` reemplaza un tag preexistente. Prueba local simulada: `node scripts/test-publish-release.cjs` PASS; consulta read-only de tag inexistente devolvió 0. Las verificaciones remotas deben repetirse para el commit que incorpore este control.
