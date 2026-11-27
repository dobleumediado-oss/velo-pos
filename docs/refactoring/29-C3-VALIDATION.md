# C3 — ejecución, regresiones y revisión, 24 noviembre 2026

## Qué se pidió y qué se hizo

Wilfer autorizó C3 desde el cierre local de runners: búsqueda/filtrado, lector y borradores Desktop, más unidades independientes Cloud caracterizadas; sin commits/merge/push/tags/despliegues. Arquitectura delimitó cuatro unidades, Desarrollo simplificó y separó responsabilidades, QA caracterizó y ejecutó perfiles por unidad, Seguridad mantuvo datos/entorno sintéticos, DevOps conservó runners/workflows, Documentación registró métricas y Revisión contrastó el diff propio. No se cambió fiscalidad, precios, transacciones, esquema o permisos.

## Archivos y contratos

Desktop: src/js/pos/catalog-query.js (consultas puras), scanner.js (captura y ciclo de vida privado), drafts-controller.js (ocho operaciones con estado/servicios explícitos); pos.js compone y conserva fachadas de HTML; catalog-view.js delega el filtrado; index.html carga los tres módulos antes de pos.js. scripts/test-c3-pos.js y scripts/fixtures/c3-pos-trace-hashes.json conservan los hashes permanentes de las29 trazas originales. La suite ejecuta cada script por separado en orden real y 29 escenarios con DOM/reloj/almacenamiento sintéticos; compara trazas, HTML, estado y localStorage con el POS recibido durante esta campaña y añade montaje/categoría. package.json registra C3 en test/readiness y verify:quick la incluye; la mecánica de runners se conserva. test-runner-package.cjs exige los tres módulos en ASAR.

Arneses payment-ui-resilience, cash-ui-resilience, additional-charges y desktop-ecf leen las fuentes según index.html mediante el helper existente, conservando sus aserciones. Cloud: apps/web/src/lib/pos-catalog.ts separa categorías y filtro; la página conserva hooks/dependencias useMemo y añade import explícito. tests/c3-pos-catalog.test.ts: seis casos y comparación de28 combinaciones query/categoría; corrieron contra el consumidor original antes de conectarlo. Sin dependencia nueva en C3 y package-lock Cloud intacto respecto al inicio de esta campaña.

## Pruebas realmente ejecutadas

| Ejecución | Componentes del runner | Suma de tiempos | Temporal |
| --- | --- | --- | --- |
| U1-quick | 14/14 PASS | 8.975 s | `Rdd8hg` |
| U2-failed | 2/3 PASS | 0.734 s | `XseN2h` |
| U2-quick | 14/14 PASS | 8.092 s | `VYgks1` |
| U3-quick | 14/14 PASS | 8.267 s | `11BRCJ` |
| desktop-full-initial | 38/39 PASS | 40.627 s | `Yi5XYr` |
| desktop-full | 94/94 PASS | 245.070 s | `JxUmMv` |
| cloud-quick | 5/5 PASS | 138.932 s | `ZdH3Rz` |
| cloud-full | 16/16 PASS | 566.296 s | `7hTFW2` |
| desktop-quick-final | 14/14 PASS | 8.920 s | `hiEInE` |

Caracterización Desktop antes de cambios:29/29; comparación después de U1/U2/U3 y carga separada: PASS, sin relajar expectativas. Montaje dos veces cancela captura previa; precios/descuento no se convierten en scan. Aserciones offline usan solo localStorage falso y productos sintéticos.

Desktop final verify:full:94/94 componentes PASS, incluidas suites de abonos/caja/cargos/e-CF, SQLite, IPC estático/dinámico, compuertas, Electron, upgrade sintético y paquete macOS desempaquetado. El ASAR contiene los tres nuevos módulos. Quick tras cada unidad:14/14. No confundir componentes con casos individuales de Vitest. El timeout y el fallo no se cuentan como aprobado.

Cloud verify:quick:650 PASS,154 omitidas intencionalmente. Full:804/804 PASS (las798 anteriores más6 nuevas),0 fallidas/0 omitidas; PostgreSQL16 local desechable, rol no superuser/sin bypass RLS y casefold Unicode verificados, migraciones sintéticas, lint, typecheck, build y sandbox API6/6 PASS. Clúster propio apagado y postmaster.pid ausente. No se usó una base habitual ni credenciales productivas. El contrato opcional cruzado Desktop del sandbox permanece omitido para independencia.

Tiempos sumados por paso, dependientes de carga del host, no benchmark ni promesa de velocidad. La tabla selecciona las rondas por unidad, el fallo inicial y el cierre. Un quick adicional de refuerzo se solapó con full Desktop; no se toma como cierre secuencial y se repitió después de terminar full (desktop-quick-final). Evidencia compacta en c3-results; logs crudos permanecen en temporales que pueden expirar. El fixture original de comparación no contiene datos reales; su hash y los29 hashes por escenario se conservan. El guardián de trazas permanente se ejecutó además de forma directa y mediante quick después de incorporarlo.

## Regresiones y fallos encontrados

1. Antes de modificar producción, el fixture esperaba id1 para000123; el original devuelve id2 por su regla de ceros iniciales. Se corrigió el fixture, no el producto.
2. U2 introdujo colisión entre colaborador now y const now: ReferenceError antes de inicialización. Se detuvo la extracción y se aliasó el reloj a readClock; caracterización y quick repetidos PASS. Fue regresión de C3, resuelta antes de U3.
3. U3 añadió sangría a literales HTML. Comparación exacta falló; se restauró la cadena original mediante el parser ya instalado en Cloud. No se ignoraron espacios para aprobar. El primer intento buscó TypeScript en Desktop donde no estaba instalado; se corrigió solo la ruta de herramienta, sin añadir dependencia productiva. Una invocación auxiliar Python tuvo SyntaxError antes de editar; se corrigió el ejecutor.
4. Primer full Desktop falló en payment-ui porque cargaba pos.js solo; la nueva composición necesita factories de scripts previos. Se auditó el resto de lectores físicos, se adaptaron cuatro arneses al helper existente y se ejecutaron por separado abonos/caja/cargos/e-CF PASS; full final completo PASS. No se modificaron aserciones comerciales para ocultar el fallo. La revisión también sustituyó las fachadas con rest args por firmas explícitas originales y repitió la caracterización, quick y full. La aplicación carga los módulos en index.html; la nueva prueba ejecuta scripts separados y valida ese orden.

5. El chequeo auxiliar final de whitespace señaló la línea1194 de Cloud, idéntica a la línea1200 recibida. Se corrigió el alcance del chequeo para revisar líneas nuevas/modificadas; se preservó ese whitespace preexistente fuera del cambio. git diff --check no reportó whitespace introducido.

Sin regresiones conocidas pendientes dentro del alcance probado. Esto no prueba todos los flujos de la aplicación.

## Cobertura y límites heredados

Cloud final (alcance API/web/paquetes configurado, sin umbrales): líneas 54.75%, funciones 94.01%, ramas 78.33%. El informe incluye archivos no cargados y NO sustituye E2E navegador. Desktop conserva cobertura V8 parcial por archivos cargados; las VM de las pruebas no proporcionan automáticamente cobertura completa de renderer. No presentar cobertura parcial como global.

Siguen pendientes GitHub Actions remoto, cuatro instaladores Windows, E2E comerciales POS/login/permisos y hardware de impresión; Playwright no instalado. Los workflows no se publicaron ni se declara que funcionaron en GitHub. Los avisos de dependencias del cierre de runners permanecen documentados en25, sin fixes/actualizaciones de paquetes en C3. Migración de todas las versiones históricas no cubierta. Sin emisiones fiscales reales.

## Revisión y reversa

Se revisó el diff propio completo, las fachadas (124 nombres y aridades originales preservados, con parámetros explícitos), callbacks, orden de carga, imports y package scripts. database.js/main.js/data.js/preload.js/versioning.js y lockfile Cloud conservan hashes del inicio C3. Se comprueba que ningún otro archivo productivo anterior cambió fuera del POS/catalog-view y página Cloud; se mantienen DeepSeek/C1/C2 y runners. Las pruebas IPC y empaquetado pasan, sin alterar canales. git diff --check y comprobación inversa del parche propio pasan, sin aplicar reversas.

Parche por worktree: c3-results/c3-own.patch, excluye su propio archivo. Antes de revertir comprobar git apply --reverse --check y contrastar cambios posteriores. Nunca reset/restore global: hay avances anteriores sin commit. Respaldos recibidos en /private/tmp/velo-c3; documentación y resultados compactos permanecen en worktrees. Las metas de reducción siguen pendientes; C3 terminada no significa refactorización completa. Próxima campaña en27; no iniciada.
