# C5 — Resolución final de bloqueos autorizados

26 de noviembre de 2026. Este informe sustituye el estado pendiente de BigInt y los conteos runtime de los informes 41–43; conserva esos documentos como evidencia histórica. No se repitió la auditoría arquitectónica ni la matriz de 39,150 casos.

## Resultado y alcance

BigInt corregido; parches runtime compatibles aplicados; Zod permanece en **3.25.76** y Electron en **43.8.13** tanto en Desktop como en bridge. No hay commits, merges, pushes, tags, publicación, despliegue, cambios productivos ni inicio de C6/C7.

Arquitectura y Seguridad delimitaron las guardas y los parches; Desarrollo implementó unidades reversibles; QA ejecutó pruebas focalizadas y ambos perfiles completos; DevOps comprobó paquetes macOS sin publicación; Revisión contrastó el diff incremental y hashes de protecciones C5; Documentación conserva resultados y relevo. Se trabajó en los dos worktrees autorizados, no en el checkout principal.

## BigInt fiscal

`packages/contracts/src/index.ts`: antes de convertir a BigInt, ambos superRefine comprueban que los tres campos cumplan el formato que sus esquemas ya exigían: exactamente ocho dígitos tradicionales y diez electrónicos. Si no cumplen, conservan el error de campo original y omiten las comparaciones relacionales. No se cambia el conjunto válido, los ceros iniciales, los valores por defecto, las reglas de rango, numeración, documentos o migraciones. Se elimina el SyntaxError accidental que convertía una entrada inválida en HTTP 500.

El contrato existente ahora responde HTTP **400**, `error.code=VALIDATION_ERROR`, mensaje `Los datos enviados no son válidos`, `details.fieldErrors` y `requestId`. Los detalles de formato siguen siendo `Invalid`; no se tradujeron ni normalizaron silenciosamente.

Pruebas: 82 casos unitarios nuevos (malformados, tipos, tamaños, límites y relaciones), 26 caracterizaciones Zod y ocho pruebas HTTP de impacto/autorización, además de las regresiones fiscales existentes: **126 aprobadas**, cero fallos/omisiones. Las seis pruebas HTTP de campos recorren 24 solicitudes inválidas entre las dos rutas PUT. Comprueban ausencia de filas en secuencias tradicionales/electrónicas, ventas y numeración documental; sesión válida 200, anónimo 401 y sin permiso 403. Solo PostgreSQL temporal exacto `velo_runner_sandbox`, rol sin superusuario ni bypass RLS y datos sintéticos. No emisión fiscal real.

Archivos: `tests/c5-fiscal-sequence-validation.test.ts`, `tests/c5-bigint-impact.integration.test.ts` y actualización de la caracterización preexistente `tests/c5-zod-contracts.test.ts`. No se conserva un test que considere deseable el 500 anterior.

## Parches y clasificación de dependencias

| Componente | Cambio aplicado | Clasificación e impacto |
|---|---|---|
| Desktop y bridge, electron-updater | 6.8.3 → 6.8.11; builder-util-runtime efectivo 9.7.0 | Función vulnerable reproducida con cabeceras sintéticas; posible exposición si se usan credenciales y redirecciones entre orígenes. No fuga productiva demostrada. Prueba previa falla; parche pasa 18 combinaciones de cabeceras/origen, conserva credenciales del mismo origen. |
| Desktop js-yaml | 4.3.0 → 4.3.2 | Parser alcanzable mediante metadata updater; carga hostil sintética acotada y merge válido probados. Cloud ya tenía 4.3.2. |
| Desktop brace-expansion | 1.x → 1.1.22 y 2.x → 2.1.8 | Riesgo potencial de patrones; sin patrón hostil desde una petición demostrado. Parches compatibles, pruebas de patrones, Excel y backups. Se actualizó el override **preexistente** de glob 7: 1.1.16 → 1.1.22, sin agregar override ni cambiar major de minimatch/glob. |
| Cloud source-map-js | 1.2.1 → 1.2.4 | Riesgo potencial en herramientas/web; sin entrada API de mapas no confiables demostrada. Ocho offsets malformados rechazados, mapa válido y build aprobados. |
| Cloud Zod | 3.25.76, sin cambio | Alto runtime pendiente: amplificación confirmada de errores en consumidor real; payload sintético previo de 9,048 bytes produce 18,001 issues. Ruta de exportación autenticada, límite 25 MiB. No se ejecutó DoS real. |
| Cloud uuid / exceljs | Sin cambio | Dos avisos moderados propagados. Sin ruta controlada por usuario a UUID 3/5/6 con buffer de salida demostrada. La solución sugerida por npm implica cambiar major/degradar ExcelJS: fuera del parche compatible autorizado. |
| Vitest / tinypool y otras herramientas | Sin cambio | Hallazgos históricos de desarrollo, incluidos críticos; no se confunden con runtime comercial. Se usa vitest run, sin servidor público de pruebas. Actualización mayor requiere unidad y aprobación separadas; no se ha vuelto a auditar todo el toolchain. |

`npm audit --omit=dev --json`, tras los parches: **Desktop cero avisos**; **Cloud un alto (Zod) y dos moderados (uuid/exceljs), cero críticos**. Son conteos de paquetes reportados, no incidentes ni CVEs independientes. Electron distribuido sigue siendo runtime aunque npm lo clasifique como devDependency; el conteo cero no acredita seguridad total de Chromium/Electron.

Se reutilizaron dependencias existentes, sin audit fix --force, saltos mayores ni herramientas duplicadas. El nuevo `scripts/test-c5-runtime-dependencies.cjs` se integra en quick/full Desktop y mediante wrapper Vitest en Cloud. No realiza tráfico externo. Feed updater concurrente, canales, permisos, RPC y sesiones se vuelven a comprobar con las suites existentes.

## Verificación final realmente ejecutada

| Plataforma / comando | Resultado final | Tiempo |
|---|---|---|
| Desktop `npm run verify:full` | **102/102 pasos PASS**, SQLite, migraciones, IPC/RPC, autorización, inicio real, PDF, updater local y paquete macOS sin publicar | 301.337 s |
| Cloud `npm run verify:full` | **16/16 pasos PASS**, **937/937 pruebas**, cero fallidas/omitidas; PostgreSQL/RLS aislado, lint, typecheck, build y sandbox API | 840.515 s |
| Cloud fiscal focalizado | **126 PASS**, cero fallidas/omitidas | Ver logs en fiscal-focused |
| Cloud bridge focalizado | **16 PASS** en cuatro suites | Ver evidencias de la unidad |
| Bridge `npm run verify:bridge` | PASS, ejecución aislada real | bridge-runtime.log |
| Desktop Excel y backup focalizados | PASS; cubiertos nuevamente por full | Logs de full |
| ASAR Desktop y bridge | PASS: updater 6.8.11, ejecutor 9.7.0, YAML 4.3.2; bytes de httpExecutor idénticos al paquete instalado y probado | desktop-package.json / bridge-package.json |

El primer full Desktop pasó antes del último pin de glob; se repitió completamente después. La tabla contiene la segunda ejecución. No se afirma un nuevo quick separado en esta unidad: las validaciones focalizadas y full son las ejecutadas aquí.

Cobertura Vitest Cloud: líneas/statements **54.78% (20,441/37,313)**, ramas **78.4% (9,765/12,455)**, funciones **94.01% (1,210/1,287)**. `full/vitest-coverage-summary.json` conserva la medición; `full/coverage-summary.json` es otra métrica nativa parcial. Desktop usa cobertura V8 de scripts cargados, sin porcentaje global equivalente. Ninguna representa cobertura completa de UI, Windows o todo el sistema.

Incidencias de infraestructura: el primer PostgreSQL focalizado falló al iniciar por locale de macOS; se aplicó LC_ALL=C/LANG=C como el runner existente y se repitió todo con éxito. La primera inspección adicional ASAR señaló `node_modules/exceljs/lib/doc/data/theme1.json`: recurso estático legítimo, falso positivo de una regla que confundía cualquier carpeta data con datos de aplicación. Se corrigió el inspector privado para excluir `/data/` de la aplicación y se repitió; no se cambió el empaquetado para silenciarlo. No son regresiones funcionales. Se conserva el fallo esperado del reproducer de redirecciones anterior al parche.

## Electron, aceptación operativa y límite temporal

43.8.13 permanece como versión de trabajo por la decisión de conservar macOS 12. El calendario oficial indica **5 de enero de 2027 como fin de soporte tentativo de 43**: no es solución indefinida. Antes de esa fecha se debe decidir una versión soportada entonces, verificar sus breaking changes/nativos y coordinar el mínimo de macOS con los clientes; no prometer soporte de macOS 12 en ramas futuras sin comprobarlo.

Host probado macOS 15.7.5 x64; mínimo 12 configurado, no ejecutado en macOS 12. Quedan pendientes Windows real/instaladores, CI remoto, hardware de impresión, actualización instalada y E2E comerciales completos. Aquí se verificaron paquetes macOS unpacked; no se generaron ni validaron nuevos DMG/ZIP en esta unidad. No atribuir resultados históricos de instaladores a estos nuevos parches. Despliegues existentes requieren coordinación del protocolo RPC seguro, sin restablecer confianza en requestUserId del renderer.

## Revisión, reversa y decisión de cierre

Fuentes de identidad, tokens RPC, permisos, sesiones, migraciones, rutas fiscales y bridge conservadas por hash; solo el archivo de contratos cambia intencionalmente sus dos guardas de formato. Diff incremental, invariantes de versiones, locks y pruebas revisados; resultados en `c5-final-results/review.json`. No se modificaron AGENTS/CLAUDE ni se descartaron avances anteriores.

Respaldo recuperable: `/Users/mac/.local/share/opencode/backups/c5-final-20261126-vj0wub_m/manifest.json`, fuentes y dependencias previas. Reversa por unidad: guardar el estado nuevo, recuperar únicamente el manifiesto/lock/paquetes de esa unidad desde el respaldo y reconstruir/verificar en aislamiento. No resetear HEAD ni restaurar autoridad C5. Revertir los parches reintroduciría los avisos; revertir guardas reintroduciría HTTP 500. No hay migración de datos que deshacer.

**Recomendación concreta:** dar por terminadas las correcciones autorizadas de BigInt y parches compatibles. Mantener un único bloqueo de seguridad para cerrar DEP-01: mitigar la amplificación de Zod 3 en consumidores alcanzables, mediante una unidad acotada de validación previa y límite de errores con contrato explícitamente aprobado, sin exigir migrar a Zod 4. Criterio de cierre: reproducer acotado deja de amplificar trabajo/errores, casos válidos y HTTP documentados permanecen compatibles, pruebas negativas y full aprueban. No basta truncar el JSON después de que Zod genere todos los errores. Una aceptación explícita y temporal del riesgo sería otra decisión del dueño, no una conclusión técnica de esta entrega.

UUID moderado sin ruta demostrada y mantenimiento del toolchain pueden gestionarse con responsables y vencimiento explícitos; Windows/CI/hardware son compuertas antes de publicar, no motivo para nuevas extracciones indefinidas. El EOL de Electron tiene fecha propia. No considerar cerrado el aviso alto de Zod ni declarar el sistema completamente seguro/escalable. C6/C7 siguen detenidas.

Fuentes: [calendario Electron](https://releases.electronjs.org/schedule), [updater](https://github.com/advisories/GHSA-p2f4-r6v6-j797), [YAML](https://github.com/advisories/GHSA-2883-xcg3-v3hh), [source-map-js](https://github.com/advisories/GHSA-68fv-2mgg-jv7q), [Zod](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5).
