# C5 — Mitigación Zod 3 y propuesta de cierre DEP-01

27 de noviembre de 2026. Estado: **verificación local final aprobada; se propone cerrar DEP-01 por mitigación de su exposición actual y completar C5 localmente**. No es una corrección upstream de Zod ni una autorización de publicación. C6/C7 continúan detenidas. Sin commits, merges, pushes, tags, despliegues o datos productivos.

## Alcance y roles

Se reutilizó el cierre45/46, sin repetir auditorías arquitectónicas ni los39,150 casos. Arquitectura delimitó fronteras y presupuestos; Desarrollo implementó controles de entrada y validación por fila; Seguridad revisó consumidores, errores y logs; QA ejecutó caracterización, HTTP real, PostgreSQL/RLS y full; DevOps conservó aislamiento y reversa; Revisión contrastó diff/hashes/locks; Documentación actualizó este informe y AI_HANDOFF. Roles asumidos en secuencia, sin otros agentes trabajando sobre la rama. Evidencias Cloud: /Users/mac/.local/share/opencode/worktree/eeddcb/velo-cloud-refactor/docs/refactoring/c5-zod-boundary-results/; la copia Desktop de este informe es documental.

Desktop: refactor/arquitectura-1.66.6 / a2e7e61babb4ec47922766cae2198c371ac6194d. Cloud: refactor/arquitectura-cloud / ec1ae9d42f340ecf6d1740c2682ac04520e34d06. Solo worktrees autorizados; checkout principal intacto.

## Fronteras realmente expuestas

Inventario incremental AST: **46 archivos de rutas y403 llamadas parse/safeParse**, incluidos aliases, excluyendo JSON.parse/Date.parse; no son403 endpoints ni contratos únicos. Véase c5-zod-boundary-results/input-inventory.json. Body, query y params pasan por hooks raíz antes de handlers. Los roles/permisos siguen aplicándose en sus hooks existentes; las entradas excesivas pueden rechazarse antes con400/413, sin revelar identidad o acceder a datos.

Excel POST /v1/exports/excel era el consumidor amplificador confirmado: mantiene autenticación y25MiB, pero ahora inspecciona antes de Zod y valida cabecera/hoja/fila por separado. Un reporte inválido no acumula errores de todas sus filas. El manifiesto importado desde Desktop se inspecciona después de AES-GCM y de los límites binarios existentes, con profundidad anterior a JSON.parse y presupuesto anterior a Zod. Los tickets de impresión conservan límite y firma previos al decodificado; sus contratos fijos quedan dentro del presupuesto por solicitud. Desktop/bridge no usan Zod en su fuente; no se modificó su runtime. La validación local web de snapshots/formas fijas no sustituye la frontera API.

## Límites implementados y fundamento

| Control | Límite / comportamiento |
|---|---|
| Bytes HTTP | Se conservan los existentes:1MiB general;25MiB Excel;23MiB paquete Desktop;2MiB snapshot de soporte. Fastify conserva su parser y descompresor. |
| Profundidad estructural | Máximo24 desde raíz0. Detector léxico previo al parser JSON conserva estado entre chunks, ignora llaves/comillas escapadas dentro de strings y frena contenedores antes de construir árboles extremos; la inspección posterior aplica el límite exacto. |
| Nodos generales |250,000 antes de Zod; recorrido iterativo sin recursión. Se amplió el candidato50,000 al comprobar una recepción legítima de10,000 unidades, menor que1MiB, que lo superaba. |
| Colecciones generales |1000 elementos por array y10,000 claves propias por objeto. Cubren las colecciones comerciales actuales y el mapa probado de revisión de10,000 clientes. No se recortan valores. |
| Perfil Excel |20 hojas,60 columnas,100,000 filas por hoja y60 celdas por fila: límites originales. Presupuesto16,000,000 nodos, sujeto a25MiB; cubre tablas numéricas compactas sin imponer el límite general de1000 filas. |
| Presupuesto de errores |4096 issues estándar contabilizados por solicitud; se interrumpe al intento4097 antes de añadirlo. AsyncLocalStorage evita compartir el contador entre solicitudes. Solo API pública setErrorMap; no prototipos ni cambios en node_modules. |
| Excel y presupuesto |Presupuesto independiente por parte/fila, con detención en primera fila inválida. No se rechazan reportes válidos por sumar fallos transitorios de ramas de unión de miles de celdas numéricas. |
| Errores públicos |Como máximo32 mensajes,240 caracteres por mensaje; sin serializar unionErrors ni aplanar el árbol completo. Se conserva400/VALIDATION_ERROR, mensaje español genérico, details.formErrors/fieldErrors y requestId. |

**Alcance exacto del contador:** los mensajes explícitos de esquemas no pasan por errorMap; tampoco se cobran invalid_literal ni el fallo transitorio de email vacío necesario para uniones legítimas. No se presenta4096 como tope universal de todos los objetos ZodError. Se revisaron los37 sitios actuales de mensajes explícitos: reglas fijas y un campo repetible de precio corregido, sin refinamientos/uniones recursivas que generen errores masivos. Se conservan los límites estructurales para esos casos. Las uniones rechazadas sí consumen presupuesto. Nuevos refinamientos masivos, uniones o consumidores exigen reabrir esta revisión.

No se alteraron reglas fiscales, cálculos, defaults, coerciones, formatos ni datos válidos de los contratos caracterizados. Infinity y enteros inseguros mantienen la política heredada donde el contrato anterior los aceptaba: la propuesta46 sigue pendiente; no se hizo una migración encubierta a Zod4. Los nuevos límites de recursos son explícitos; entradas arbitrarias que excedan esos límites se rechazan completas, sin transformarlas ni escribirlas.

## Privacidad y contrato de errores

Los errores simples actuales conservan sus mensajes, incluido Invalid en secuencias fiscales. Se dejan de reflejar valores de enum/literal y nombres de claves desconocidas en mensajes públicos; se usa Invalid input. Los casos con muchos errores reciben como máximo32; no se promete el diagnóstico completo anterior de todos los campos/filas inválidos.

Los logs de solicitud no incluyen URL/query/cuerpos ni árboles de errores: conservan método, requestId, estado, tiempos y código controlado. El campo err conserva únicamente statusCode/code sanitizados para el contrato del sandbox; se retiraron message/stack y el Error original de esos registros para no filtrar entradas recibidas. Se pierde detalle diagnóstico automático a cambio de privacidad explícita; no se modificó el historial comercial de auditoría. Marcadores sintéticos de enum/JSON/query comprobaron ausencia en mensajes y logs.

## Regresión introducida, detectada y corregida

La primera versión del guard JSON usaba pipe inmediato dentro de un hook async. app.inject aprobaba, pero HTTP por socket real produjo **Unhandled 'error' event / AppError**: el stream podía emitir antes del listener de Fastify o después de que este se retirara por413. Se corrigió con lectura perezosa Readable.from, chunks binarios y protección de errores tardíos; Fastify recibe los errores durante la lectura. Se añadió una regresión permanente por socket que rechaza profundidad, gzip y un cuerpo que excede tamaño antes de otra violación, y luego comprueba que el mismo servidor responde200.

Las cinco pruebas HTTP reales finales aprobaron: gzip excesivo413; gzip profundo400; Content-Type JSON con espacios400; vendor JSON no soportado415 (compatibilidad anterior preservada); brackets y comillas dentro de strings gzip válidos200. Los handlers no se ejecutaron en los rechazos.

Una ejecución posterior aprobó977 pruebas, build y los6 recorridos del sandbox, pero su gate clasificó7 rechazos4xx como500 porque la sanitización había retirado err.statusCode. Se corrigió el contrato del log con err limitado a statusCode/code, sin reintroducir datos ni alterar el clasificador del sandbox. Una prueba permanente comprueba403/500 y que el500 real sigue detectándose. Esa ejecución fallida se conserva como full-failed-log-metadata; no se cuenta como full aprobado.

También se corrigieron errores de tipos y referencias de caracterización ligadas a offsets: ahora los cinco esquemas de Excel se localizan por expresión/ocurrencia, conservando IDs históricos, inputs y resultados esperados. Ninguna prueba existente se eliminó ni se debilitó para ocultar las regresiones; scripts/sandbox/run.sh conserva su detector conservador de5xx.

Se conservan **dos ejecuciones full interrumpidas deliberadamente**: antes de completar profundidad JSON y al detectar el problema del stream. El runner las registra como FAIL por terminación; no se cuentan como aprobadas ni como resultados finales. PostgreSQL se cerró en ambos casos. La tabla siguiente corresponde únicamente al código final.

## Pruebas finales y evidencia

| Verificación | Resultado |
|---|---|
| npm run typecheck |PASS |
| npm run lint |PASS |
| Seis suites focalizadas, entorno sintético |**155 PASS**, cero fallidas/omitidas |
| HTTP por socket real |**5/5 PASS**, además de la regresión permanente de supervivencia del servidor |
| Cloud npm run verify:full |**16/16 pasos PASS; 978 pruebas PASS**, cero fallidas/omitidas; 594.972s acumulados |
| PostgreSQL/RLS y fiscal |Incluidos en full: cluster temporal, rol sin superusuario/bypass RLS, migraciones de prueba, autorización/sesiones/BigInt, exportación real de1001 filas y ausencia de escrituras fiscales en rechazos |
| Build / sandbox API |PASS dentro de full; solo datos sintéticos y loopback |
| Desktop |Runtime y fuentes protegidas sin cambios. Último full102 PASS del informe45 conservado, **no reejecutado en esta unidad documental de Desktop**. |

**Omisión separada del sandbox:** sus6 recorridos API aprobaron, pero el contrato opcional con el cliente Desktop **no se ejecutó** porque el perfil no recibió DESKTOP_DIR. No está incluido en el contador de cero omisiones de Vitest. Sigue pendiente como validación de interoperabilidad antes de publicar, junto con Windows/CI remoto/hardware/E2E comerciales.

Cobertura Vitest final Cloud: líneas/statements **54.94%**, ramas **78.61%**, funciones **94.06%**. Se conserva vitest-coverage-summary.json; coverage-summary.json nativo es una medición parcial distinta. Ninguna equivale a cobertura completa de UI, Windows o todo el sistema.

### Evidencia acotada de recursos y compatibilidad

Microbenchmark en procesos sintéticos con heap256MiB: reproducer anterior retiene18,001 issues; mitigación rechaza antes de Zod y retiene0. Caso de100,000 filas inválidas de60 celdas se detiene en la primera fila y retiene360 issues, con32 públicos. Recepción comercial con100,000 unidades malformadas interrumpe al intento estándar4097; el AppError final no retiene árbol Zod. **retainedIssues no representa todas las asignaciones transitorias:** standardIssueWork mide los intentos del presupuesto.

Reporte válido de10,000 filas/12 celdas, tres muestras frescas por versión: media anterior **161.87ms**, media mitigada **188.57ms**, diferencia **26.70ms**. Es un coste medido de validación, no cero sobrecarga ni un SLA de producción. Se conservaron salida exacta, tipos, defaults, unknowns y límites máximos. Se probó además100,000 filas/60 celdas,20 hojas y recepción de10,000 unidades dentro de1MiB. No se ensayó DoS real ni OOM masivo del parser anterior. No se declara capacidad concurrente comercial a partir de estas medidas.

## Archivos de esta unidad

| Archivo Cloud | Cambio |
|---|---|
|apps/api/src/lib/input-limits.ts|Nuevo: scanner, límites, presupuesto por contexto y detalles públicos acotados.|
|apps/api/src/app.ts|Hooks antes del parser/handler, ámbito por solicitud, logs y respuesta controlada.|
|apps/api/src/routes/exports.ts|Validación por partes/fila con mismo contrato de valores válidos.|
|apps/api/src/lib/desktop-package.ts|Profundidad y complejidad del manifiesto antes de interpretarlo con Zod.|
|tests/c5-input-limits.test.ts|Nuevo: límites, equivalencia, máximos comerciales, errores, concurrencia, privacidad y socket real.|
|tests/c5-input-limits.integration.test.ts|Nuevo: ruta Excel autenticada,400 sin datos fiscales y exportación de1001 filas.|
|tests/desktop-migration.test.ts|Dos negativos del manifiesto cifrado.|
|tests/c5-zod-contracts.test.ts / fixtures/c5-zod-source-locations.json|Referencias estables; casos/expectativas anteriores intactos.|
|tests/fixtures/c5-excel-legacy-schema.ts|Oráculo anterior congelado, solo pruebas.|
|scripts/measure-c5-input-limits.mts|Microbenchmark reproducible; rechaza entorno real y legacy masivo.|

Ambos worktrees: informe48 complementado, este49, AI_HANDOFF y LESSONS. Manifiestos, locks, contratos fiscales, migraciones, roles y datos no cambiaron. Evidencias de ejecución propias en Cloud/c5-zod-boundary-results; Desktop conserva su informe y hashes de preservación.

## Riesgos residuales, responsable y revisión

Responsables indicados son roles de mantenimiento; Wilfer conserva la aprobación de decisiones y releases. No se ha programado ni ejecutado ninguna actualización futura.

| Riesgo | Responsable | Revisión | Condición de reapertura / compuerta |
|---|---|---|---|
|Zod3 conserva aviso alto upstream; mitigación depende de fronteras actuales|Seguridad/Arquitectura, decisión Wilfer|10 diciembre2026 y cada cambio de contratos|Nuevo consumidor externo, copia adicional de Zod, reemplazo de errorMap, refinamiento masivo/recursivo, nuevo bodyLimit o fallo de las pruebas de presupuesto: reabrir DEP-01. No suprimir el aviso ni declarar paquete parcheado.|
|UUID/ExcelJS: dos avisos moderados del lock anterior, sin ruta de buffer no confiable demostrada|Seguridad/Desarrollo|10 diciembre2026|Aparece uso UUID3/5/6 con buffer controlado o parche compatible: revisar alcance y pruebas XLSX. No degradar ExcelJS ni aplicar major sin aprobación.|
|Vitest/tinypool y otras herramientas: avisos históricos, incluidos críticos de desarrollo|DevOps/Seguridad|3 diciembre2026|No se usa servidor público; vitest run, red externa bloqueada y sin secretos en las pruebas locales. Reabrir como prioritario si se expone watch/server, se ejecuta código no confiable o se incorporan secretos. El aviso crítico no se redefine como moderado por conveniencia.|
|Electron43.8.13/macOS12, fin de soporte tentativo5enero2027|Wilfer/Arquitectura/DevOps|10 diciembre2026, antes del vencimiento|Decidir OS mínimo y candidato soportado, validar nativos y actualizaciones; no mantener43 indefinidamente ni actualizar automáticamente.|
|Rendimiento de exportaciones grandes y capacidad concurrente|QA/Arquitectura|10 diciembre2026 o antes de elevar límites|Carga con volúmenes reales anonimizados/sintéticos, colas y presupuesto de memoria según despliegue; no afirmar escalabilidad total por el microbenchmark.|
|Windows, macOS12 real, Actions remoto, hardware, instalación/actualización y E2E comercial completos|QA/DevOps, autorización Wilfer|Antes de cualquier publicación; revisar3diciembre2026|Siguen pendientes. Son compuertas operativas de release; protocolo RPC seguro exige coordinación con instalaciones existentes.|
|Política numérica y mensajes de Zod4|Arquitectura/QA, aprobación Wilfer|Antes de proponer migración4|Aplicar solo tras aprobar46; no hacer cambios silenciosos de datos aceptados.|

La auditoría npm del26noviembre permanece como referencia: Desktop0 runtime; Cloud1alto Zod y2moderados, locks idénticos. No se volvió a auditar todo ni se afirma que los conteos disminuyeran con estas guardas. El cierre se fundamenta en exposición controlada y pruebas, no en ocultar el aviso. No se identificó un P0/P1 sin mitigación dentro del alcance autorizado de C5; esto no es una auditoría completa nueva del sistema.

## Reversa, reproducción y cierre recomendado

Respaldo durable anterior a la unidad: /Users/mac/.local/share/opencode/backups/c5-zod-boundary-20261126-2dagp0_8/manifest.json. Incluye las correcciones previas de BigInt/autoridad y dependencias parcheadas. Recuperar solo los archivos de esta unidad después de contrastar hashes y salvar el estado actual; no restaurar HEAD ni descartar DeepSeek/C1–C5. Revertir las guardas reabre el riesgo: no publicarlo así. No hay migraciones de datos que revertir. unit-source.patch conserva el diff de código de esta unidad; git apply --reverse --check verifica su reversa sin aplicarla ni usar HEAD.

Desde el worktree Cloud: npm run verify:full crea y destruye su PostgreSQL sintético y conserva resultados. Para focalizar, usar el entorno seguro del runner y node node_modules/vitest/vitest.mjs run tests/c5-input-limits.test.ts tests/c5-input-limits.integration.test.ts tests/c5-session-authority.integration.test.ts tests/c5-bigint-impact.integration.test.ts; la parte DB requiere RUN_DB_TESTS=1 y la base temporal exacta, nunca un .env real.

Microbenchmark: archivo VELO_ENV_FILE vacío fuera del repo, NODE_ENV=test, DATABASE_URL=postgresql://test@127.0.0.1:1/velo_sandbox_disabled y NODE_OPTIONS=--require ./scripts/runner-network-guard.cjs; ejecutar node --max-old-space-size=256 --import tsx scripts/measure-c5-input-limits.mts bounded reproducer (también valid, many-invalid, contract-errors). Para comparar legacy, solo valid/reproducer. HTTP real reproducible en c5-zod-boundary-results/reproduce/transport.mts con el mismo entorno; solo loopback.

**Propuesta:** cerrar DEP-01 como mitigado en los consumidores actuales, conservar su registro upstream y las condiciones de reapertura, y dar por completada la implementación/verificación local de C5. No exigir Zod4 ni nuevas campañas para este cierre. Solicitar la revisión final del dueño; no avanzar automáticamente a C6/C7. Las compuertas remotas y de plataformas anteriores siguen vigentes antes de publicar y no se presentan como aprobadas.

Fuentes: [aviso Zod](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5), [hooks y streams Fastify](https://fastify.dev/docs/latest/Reference/Hooks/#preparsing), [calendario Electron](https://releases.electronjs.org/schedule). La evidencia del código y las ejecuciones está en los informes locales enlazados, no en el número de avisos.
