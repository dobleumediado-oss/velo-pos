# Validación real de runners — 24 noviembre 2026

C3 NO iniciada. Infraestructura implementada en los dos worktrees autorizados; sin commits, pushes, tags, merges ni despliegues. Estos resultados son locales macOS x64 con Node22.14.0, Electron instalado y PostgreSQL16; no certifican GitHub Actions ni Windows.

## QA: perfiles finales

Comandos ejecutados desde cada worktree: `npm run verify:quick` y `npm run verify:full`.

| Ejecución | Componentes | Suma de tiempos por paso | Sufijo de carpeta temporal |
| --- | --- | --- | --- |
| desktop-full | 93/93 PASS | 155.550 s | `3kpBj9` |
| desktop-quick | 13/13 PASS | 30.966 s | `pEZaS2` |
| cloud-full | 16/16 PASS | 419.376 s | `Sihh2g` |
| cloud-quick | 5/5 PASS | 83.977 s | `HBEBbq` |

Los tiempos suman pasos, no son un benchmark comparable entre máquinas ni promesa de velocidad. Los componentes Desktop contienen múltiples casos/aserciones; no sumar sus números a los casos Vitest.

- Desktop completo final: 93 componentes aprobados, incluidos SQLite/transacciones/permisos/facturación sintética/impresión, GUI, IPC, upgrade sintético, seguridad Electron y fallos sintéticos con salida 1. Paquete macOS desempaquetado sin firma/publicación y ASAR verificado. Rápido: 13/13.
- Cloud completo final: lint, typecheck, Prisma generate y migraciones aisladas, 798/798 casos Vitest aprobados, 0 fallidos, 0 omitidos. Las 154 pruebas PostgreSQL/RLS antes pendientes se ejecutaron. Build posterior en modo producción aprobado. Sandbox HTTP existente: 6/6 aprobadas sobre una segunda base sintética; contrato cruzado Desktop omitido expresamente. El clúster propio se apagó con resultado PASS.
- Cloud rápido: 644 aprobados, 0 fallidos, 154 omitidos deliberadamente por no iniciar PostgreSQL. Conserva exactamente el conjunto de 644 casos activos de la ejecución previa, incluidos 18 dentro de archivos integration.test. SHA256 del conjunto ordenado archivo::nombre: `22661f7d19bd271b2b9df52ec84a5af279977ffec94dba4e375a037241149b9d`.
- Preparación explícita del caché electron-builder aprobada; se descargó su recurso público icons-bundle.tar.gz. Ejecución posterior con guarda de red aprobada. No son cuatro instaladores ni prueba de publicación.
- Controles Electron negativos persistentes: PDF/seguridad/conteo/Excel/reporte devolvieron 1 ante falla inyectada en memoria. Positivos PDF/seguridad devolvieron 0 con marcador de éxito y marcador de fuente real.

## Cobertura inicial

Desktop nativo: 76 archivos cargados, 2011/2305 rangos de funciones observados ejecutados. NO es porcentaje global de funciones, líneas ni ramas; faltan archivos nunca cargados y source maps. Resumen por archivo conservado.

Cloud: proveedor oficial V8 3.2.7, perfil completo final, sin umbral. Incluye explícitamente código API/web/paquetes aunque no se cargue. Las páginas web sin pruebas reducen estos valores y siguen sin E2E comercial.

| Métrica Cloud | Cubierto/total | Porcentaje del alcance configurado |
| --- | --- | --- |
| lines | 20412/37296 | 54.72% |
| statements | 20412/37296 | 54.72% |
| functions | 1207/1284 | 94% |
| branches | 9727/12422 | 78.3% |

Los primeros resúmenes nativos Cloud (0 archivos en quick, 2 archivos auxiliares en el full previo) NO medían el código Vitest. Se descartaron como línea base del producto. Native NODE_V8_COVERAGE no captura por sí solo las máquinas virtuales Vitest; se añadió la capacidad faltante mediante su proveedor oficial, conservando el runner 3.2.7 recibido.

## Fallos encontrados y clasificación

| Hallazgo real | Clasificación | Resolución / límite |
| --- | --- | --- |
| PDF: fallo sintético observado con salida 0 en el snapshot recibido | Preexistente en infraestructura de test | app.exit(1), limpieza antes de salir y prueba negativa persistente. No se cambió impresión comercial. |
| Fixture de upgrade temporal C2 desaparecido | Infraestructura no reproducible recibida | Fixture sintético permanente en scripts; ninguna base real. |
| Guarda Socket.connect omitía la forma normalizada de argumentos | Regresión del nuevo runner detectada por autotest | Se desenvolvió la forma array; autotest y suites posteriores PASS. |
| node --check: error interno WeakRef con source map de Leaflet | Límite de la herramienta | Parser vm.Script sin ejecutar; vendor intacto. |
| PostgreSQL: arranque falló con entorno locale heredado; C locale falló búsqueda con mayúsculas acentuadas (797/798) | Entorno nuevo incorrecto; supuesto de casefold Unicode del producto | Clúster en_US.UTF-8 y prueba SQL antes de migrar; 798/798. No se corrigió lógica comercial. Locale C sigue fuera de este entorno soportado. |
| Primer Vitest completo excedió 600 s | Timeout de infraestructura, nunca PASS | Límite 1800 s, ejecución serial, registro TIMEOUT y apagado propio. |
| Primeros probes Electron seleccionaban argv[2] ocupado por flags Chromium | Error del probe nuevo | Último argumento y marcador explícito de fuente; se repitieron negativos/positivos. Resultados anteriores no contados. |
| Primer proveedor elegido por el mínimo ^3.2.4 | Error de selección de dependencia | Se contrastó lockfile: versión efectiva 3.2.7; proveedor final exacto 3.2.7. Vitest final conserva versión recibida. |
| electron-builder sin icons-bundle en caché | Dependencia de toolchain faltante | Preparación pública explícita; paquete posterior PASS, sin firma/publicación. |

No se atribuye ninguno de estos fallos a C2 sin evidencia. No se modificó código comercial para ocultar errores. Las ejecuciones fallidas y previas permanecen en temporales; los resúmenes seleccionados documentan cuáles cuentan como línea base.

## Seguridad, revisión y límites

`npm ci --no-audit --no-fund` final: PASS, 766 paquetes instalados en 18 s; luego se repitió verify:quick. Avisos de paquetes obsoletos conservados, sin actualizaciones automáticas. Auditoría npm consultada sin aplicar fixes: lockfile recibido 24 entradas afectadas (14 moderadas, 8 altas, 2 críticas); final 27 (17 moderadas, 8 altas, 2 críticas). Las tres entradas moderadas adicionales son @vitest/coverage-v8, test-exclude y glob, incluyendo propagación de avisos, NO tres vulnerabilidades independientes. Los avisos altos/críticos ya existían. El proveedor se ejecuta solo sobre código local confiable, no como servidor público; esto no elimina los avisos. npm propone cambios mayores para parte de la cadena Vitest; requieren otra unidad de mantenimiento, no se aplicaron para esta tarea. No declarar dependencias libres de vulnerabilidades.

Entorno filtrado y archivos sintéticos, guardas Node/Chromium, rol sin bypass RLS, ECF watcher apagado, proveedores externos deshabilitados. No se usaron credenciales ni bases productivas; sin emisión fiscal real. El trust local está limitado al clúster loopback sintético en máquina confiable, no a usuarios hostiles del host.

Workflows YAML parseados localmente; scripts CJS parseados; Bash comprobado con bash -n; git diff --check y reversa del parche propio comprobados. Archivos de producción Desktop143/Cloud514 comparados con hashes fuente del ZIP C2: sin diferencias por esta tarea. La revisión distingue cambios C1/C2/DeepSeek del parche de runners.

Límites pendientes: sin ejecución remota de Actions/Windows; sin cuatro instaladores Windows; sin hardware de impresora; sin todas las versiones históricas de upgrade; sin E2E navegador POS/login/permisos; contrato opcional Desktop↔Cloud no ejecutado en este perfil. Playwright evaluado, no instalado. Cobertura Desktop parcial; cobertura Cloud no sustituye los E2E ausentes. No declarar cobertura completa.

## Evidencia y continuidad

Resúmenes persistidos en runner-results/ junto a este documento: resultados por paso, resumen Vitest y cobertura. Los logs y datos crudos quedan únicamente en las carpetas temporales impresas, que pueden expirar; no se adjuntan a CI por contener fixtures/estado sintético. Dependencias: herramientas existentes más proveedor oficial V8 necesario; sin otro framework, browser ni runner autohospedado.

Reversa: parche propio runner-results/runner-infrastructure.patch, comprobar con git apply --reverse --check antes de aplicar. No restaurar el worktree contra HEAD: descartaría avances anteriores. El siguiente agente debe leer este documento y AI_HANDOFF.md, contrastar Git y esperar la instrucción para C3.
