# Lecciones de Velo POS Desktop

- Al agregar una reserva fiscal, prueba por separado la reserva, el envío y la
  aceptación con el esquema completo de Desktop. El disparador histórico de NCF
  llenaba la fecha fiscal al guardar cualquier número. La prueba debe verificar
  que un e-NCF reservado o de prueba conserve la fecha fiscal vacía.

- Confirma la base de la rama antes de escribir código. El 13 nov 2026 el
  recibo de egreso se empezó en la carpeta principal, que estaba en 1.54.2
  (63 commits detrás de `v1.65.3`) y con cambios ajenos sin commitear; se
  descubrió al preparar el commit y hubo que portarlo. Al iniciar, compara
  `HEAD` con la última etiqueta `v*` (`git rev-list --count HEAD..<tag>`) y
  revisa `git worktree list`. Si la rama está atrás, avisa y trabaja en un
  worktree nuevo desde la base correcta.
- Antes de afirmar quién puede mover dinero, lee todos los caminos. Se dijo
  que «el cajero no puede pagar gastos» leyendo solo `expenses:pay`, pero
  `expenses:create` le permite registrar y pagar desde caja hasta
  `cajero_limit` (1500 por defecto). Revisa `create`, `pay` y los flujos
  automáticos, y cita el `archivo:línea` de cada uno.
- Un archivo de la raíz puede existir en la base aunque no esté en tu carpeta:
  agrega a `LESSONS.md`, nunca lo reemplaces.
- Lee `LESSONS.md` desde la última etiqueta (`git show <tag>:LESSONS.md`), no
  desde tu carpeta. El 13-14 nov 2026 la cadena de diseño móvil
  (`feature/mobile-design-v1` a `v8`) se armó sobre 1.54.2, 69 commits detrás
  de `v1.65.4`, repitiendo la lección de arriba: la carpeta principal estaba
  en una rama vieja que no tenía este archivo.
- Un atributo «inofensivo» puede cambiar escritorio. En Servicio técnico,
  cambiar una celda vacía a `<td hidden>` acortaba la fila en escritorio. Para
  cambios móviles, compara capturas de 1280 px antes y después, píxel a píxel,
  ignorando solo zonas que dependen de la hora (reloj, hora de muestra).
- Si editas plantillas `` `...` `` con un script, valida la sintaxis después
  (`node -e "new Function(src)"`). Un rotulador de `<td>` cortó la etiqueta en
  un `>` que estaba dentro de una expresión `${...}`.
- Las rejillas en línea con columnas fijas (`grid-template-columns: 1fr 400px`,
  `minmax(320px, …)`) aplastan la otra columna en pantallas estrechas. En
  Apariencia el texto quedó de un carácter de ancho. Busca `px` en
  `grid-template-columns` antes de dar por adaptado un módulo.
- Un SVG sin tamaño ocupa todo el ancho de su contenedor. El ícono del título
  de Reportes de Conduce medía 625×625 px en escritorio. Dale tamaño en CSS a
  cualquier ícono nuevo fuera de los contenedores que ya lo dimensionan.
- El menú y `routeTo` deciden el acceso por separado y pueden desincronizarse:
  el menú del admin de VELO TECH mostraba Servicio técnico, pero `routeTo` lo
  devolvía al Dashboard. Al agregar un módulo, revisa las dos listas.
- En un banco de pruebas con API falsa, un fallo puede venir de los datos
  falsos. Antes de llamarlo bug, repite la misma prueba sobre la versión base;
  si falla igual, es del banco o es previo, no de tu cambio.
- `test:tech-readiness` no es la batería completa. Las tandas móviles 2 y 7
  rompían `test:experience` (busca el texto exacto
  `<table class="velo-sticky-actions">`), y solo apareció al correr
  `npm test` sobre la integración. Antes de dar por terminada una rama que
  toca pantallas, corre también `npm test`.
- Un ensayo superado no prueba el corte. El 14 nov 2026 «Pasar a VELO Cloud»
  pasaba los 20 pasos y el corte habría fallado igual en Windows por tres
  causas que el ensayo no toca: tablas de Desktop sin clasificar en Cloud
  (e-CF), la revisión de configuración que Cloud exige antes de activar y la
  conciliación de conteos de la activación. Antes de publicar un cambio del
  paso a Cloud, corre el corte completo hasta «activado» contra el Sandbox
  local con una copia de la base, y revisa en la página «Migración desde
  Desktop» de Cloud los bloqueos de cobertura de la copia real del cliente.

## Estabilización de refactorización (23 noviembre 2026)

Al mover un handler, un require relativo válido desde main.js puede dejar de resolver desde la carpeta nueva. El chequeo de nombres IPC y un guardián que solo advierte no prueban ejecución. Ejecuta el handler real con colaboradores de prueba y conserva una conexión inyectada desde el punto de composición.

Antes de iniciar typecheck o Vitest en un checkout Cloud recién instalado, genera el cliente Prisma de la aplicación: npm ci por sí solo dejó un cliente provisional y produjo fallos de preparación. No mezcles esos fallos con regresiones del producto.

Las suites adicionales también necesitan revisar su fixture antes de ejecutarse: test:suite-upgrade usa data/velo.db por defecto. La invocación inicial sin argumento falló por archivo ausente; usa siempre una ruta explícita a una base sintética o copia autorizada y documenta qué versiones cubre.

## Fixtures de campaña (24 noviembre 2026)

El primer fixture de reportes omitió sale_items.product_code y falló con SQLITE_CONSTRAINT_NOTNULL antes de modificar el repositorio. Al crear fixtures SQL, revisar todas las columnas NOT NULL del esquema real; una suite que falla antes del cambio no demuestra una regresión. Se corrigió solo el dato sintético y se repitió la caracterización.

La corrección inicial del fixture también introdujo comillas anidadas inválidas (SyntaxError: missing ) after argument list). Usar parámetros o literales de plantilla adecuados y ejecutar node --check inmediatamente después de editar fixtures generados. El ejecutor se detuvo antes de modificar reportes.

El ejecutor de C1 detuvo mantenimiento al intentar reutilizar el respaldo de vehículos: un argumento por defecto había capturado la fase inicial. Resolver la fase al invocar el respaldo y comprobar nombres únicos; no borrar ni sobrescribir el respaldo para continuar.

Al generar parches con difflib, conservar los archivos sin salto de línea final usando el marcador de Git correspondiente. El primer chequeo de reversa del mapa JSON falló por omitir ese marcador; se corrigió el formato y git apply --reverse --check pasó sin aplicar la reversa.

Para comparar tokens de JavaScript con plantillas, usar el árbol del parser y no un escáner aislado sin contexto: el chequeo auxiliar de formato de C1 produjo un falso positivo al interpretar una plantilla. La revisión se corrigió con el parser; expresiones y literales se conservaron y se validó sintaxis.

## Fixtures C2 (24 noviembre 2026)

El fixture IPC esperaba el texto de modelo previo a persistencia y falló antes de modificar código productivo: las reglas vigentes lo normalizan a mayúsculas. Comparar la lista de modelos con el valor persistido, sin cambiar normalización ni expectativas comerciales para acomodar el refactor.

La caracterización de presentación debe distinguir el tipo documental: el fixture C2 exigió Cobrar para un conduce, que por contrato muestra Generar conduce. Se corrigió solo la expectativa de la prueba antes de extraer código.

Los fixtures de comparación IPC deben fijar fechas generadas de unidades: received_at variaba entre corridas y produjo una diferencia temporal sin cambio de código de negocio. Fijar el dato sintético y volver a ejecutar los callbacks originales y los nuevos, manteniendo el campo en la comparación.

C2: test-sale-offers leía solo pos.js y falló al mover renderCart aunque el código visual seguía intacto. Antes de extraer vistas, buscar todas las pruebas que leen la ruta física; usar scripts/helpers/pos-sources según index.html y acompañar las assertions textuales con ejecución del renderer (regalo en cero, precio normal intacto). No atribuir un fallo de arnés a producción ni declararlo resuelto sin repetirlo.


## 24 noviembre 2026 — runners antes de C3
- Electron puede devolver 0 con process.exitCode=1 seguido de app.quit(); verificar salida real mediante un fallo inyectado y app.exit(1). El probe debe usar un argumento de modo inequívoco y verificar la fuente: Chromium inserta flags en argv.
- No depender de un fixture guardado solo en /private/tmp. Crear SQLite/PG propios y datos sintéticos, mantener resultados compactos en docs.
- UTF8 no garantiza casefold Unicode con locale C; fijar en_US.UTF-8 y verificar lower() antes de atribuir una falla a la refactorización.
- NODE_V8_COVERAGE de procesos no cubre por sí solo las máquinas virtuales de Vitest. Verificar archivos realmente medidos y usar el proveedor oficial cuando haga falta. Seleccionar su versión desde el lockfile/instalación efectiva, no desde el límite mínimo del manifiesto; el primer intento 3.2.4 se corrigió a 3.2.7 antes de validar.
- No excluir archivos integration.test del perfil rápido: contienen 18 pruebas siempre activas. Comparar identidades de casos, no solo recuentos.


## C3 — 24 noviembre 2026
- Un colaborador inyectado llamado now colisionó con const now al trasladar el scanner. Revisar identificadores libres/locales y ejecutar la caracterización inmediatamente; usar alias explícito para el reloj.
- Indentar un bloque que contiene plantillas cambia el HTML literal. Comparar las cadenas exactas antes/después y proteger los segmentos de plantilla con el parser, no relajar assertions.
- Una composición al inicio de pos.js requiere cargar sus factories en cada arnés. Buscar todos los lectores físicos antes de extraer, usar el orden de index.html y ejecutar scripts separados para detectar hoisting accidental.
- Los ceros iniciales del scanner son parte del contrato: 000123 busca también123, no necesariamente00123. Caracterizar primera coincidencia y no cambiar la regla para acomodar un fixture.


## C4 — 24 noviembre 2026
- Un reemplazo AST de document alcanzó la propiedad contact.document. Distinguir referencias libres de nombres de propiedad y de literales HTML antes de transformar; la caracterización debe detener la extracción ante una diferencia.
- Los setters simulados de React no deben cambiar los valores del render a mitad del handler. En tickets, ese error del fixture alteró la decisión de reaplicar la pestaña. Conservar valores capturados y aplicar la cola al final de la llamada; no adaptar el producto a un mock incorrecto.
- POS/preventa/cobro no comparten todas las reglas de precio, active y can_order. Consolidar solo asignaciones idénticas y mantener las diferencias probadas; preventa no recalcula inmediatamente el precio del carrito.
- Ejecutores temporales CJS no deben declarar const module ni reasignar una lista const; validar su sintaxis y preparar todas las transformaciones antes de escribir. Los fallos del ejecutor no cuentan como pruebas aprobadas.


## C5 — 25 noviembre 2026
- Un login reenviado debe conservar su procedencia: si falta token de servidor, rechazar; nunca completar identidad buscando el mismo ID en SQLite local. Probar un servidor antiguo y cuentas con IDs coincidentes.
- Heartbeat/logout tardíos no pueden sobrescribir una sesión más reciente ni resucitar una cerrada. Comparar sessionId vigente y renovar el registro actual, conservando la credencial nueva tras un cambio propio autorizado.
- Una corrección de seguridad puede cambiar una caracterización que preservaba HTML inseguro. Actualizar solo el caso deliberado, justificarlo y agregar el negativo; no regenerar todos los golden ni llamarlo falso positivo.
- Un paquete dev puede ser runtime distribuido (Electron). Contrastar condiciones y ramas parcheadas del aviso oficial antes de concluir que un upgrade menor o pasar tests resuelve el riesgo. Detener un salto mayor no previsto según el plan aprobado.


## 2026-11-25 — Evidencia de dependencias y runners Electron
Los temporales de la sesión pueden desaparecer al retomarla: copiar resultados revisados a docs/refactoring durante cada fase, sin depender de /tmp para relevo o reversa. Un smoke de Electron debe usar directorio de aplicación y rutas canónicas (macOS /var y /private/var), dejar la terminal bajo autoridad main y comprobar marcador de finalización además del exit code. Mantener una ventana durante los documentos evita salida prematura del default-app. Electron42 exige preparar explícitamente el binario antes de bloquear red en pruebas; el rebuild nativo no garantiza descargarlo. No interpretar un fallo GPU como validación física ni pruebas unitarias verdes como equivalencia de defaults Zod.


## 2026-11-26 — Soporte de OS y compatibilidad no son equivalentes
Antes de un salto Electron comprobar el mínimo de OS:45está soportado pero no conserva macOS12;43solo resuelve temporalmente esa restricción. Guardar la aprobación de esa decisión y su EOL. En Zod distinguir aceptación/salida, estructura de errores y errores preexistentes:0diferencias semánticas no es compatibilidad total. Los tests que esperan el500BigInt documentan el defecto; nunca presentarlos como corrección. El smoke antiguo bridge estaba desfasado (pairing vs pairForm): corregir el test, no la UI; mantener ventana y marcador final para evitar falsas salidas0. Las pruebas de exposición deben usar payloads sintéticos y procesos acotados; no convertir una medición en producción en un ensayo DoS.

- Al detectar un enlace a un informe ausente, comprobar la existencia antes de describirlo como archivo nuevo. Contrastar cambios no previstos con el responsable y conservar lo aprobado; no atribuirlos automáticamente a un agente concurrente.

## C5 — 26 noviembre 2026: pruebas reproducibles y pins transitivos

Un ensayo PostgreSQL separado falló por locale en macOS: reutilizar LC_ALL=C/LANG=C del runner existente y repetir antes de atribuirlo al producto. npm update no supera un override vulnerable preexistente: revisar el árbol efectivo y actualizar el pin compatible de forma explícita, luego repetir full. En inspecciones ASAR, distinguir /data/ de aplicación de recursos estáticos legítimos dentro de node_modules; registrar y corregir falsos positivos del inspector sin alterar el paquete para ocultarlos.

## C5 —27noviembre2026: presupuestos y transporte real

Los .max de Zod3 no garantizan detener la validación antes de recorrer elementos: inspeccionar tamaño/complejidad antes y limitar el trabajo de errores durante la validación. Preservar uniones legítimas y reportes grandes con presupuestos por parte, sin endurecer números silenciosamente. errorMap no cuenta mensajes explícitos: revisar esos sitios y mantener límites estructurales.

Un stream preParsing que hace pipe inmediatamente puede emitir antes de que Fastify instale su listener; tras413 también puede quedarse sin ese listener. Usar lectura perezosa, preservar receivedEncodedLength/gzip y probar por socket real además de app.inject. Esta unidad detectó y corrigió ese fallo; mantener la regresión permanente. Ubicar caracterizaciones por expresión estable cuando cambian imports/posiciones, conservando oráculos e IDs históricos. La sanitización de logs debe preservar statusCode/code que consumen las compuertas; probar4xx y5xx reales sin serializar mensajes/stack ni debilitar el clasificador. Guardar evidencias fuera de/tmp antes de relevar: los temporales desaparecieron al reiniciar y fue necesario repetir la validación.

El contador cero omitidas de Vitest no incluye saltos opcionales del sandbox: informar separadamente el contrato Desktop/Cloud no ejecutado cuando falta DESKTOP_DIR.


## 27 noviembre 2026 — C6: composición y respuestas diferidas

Al extraer un dueño o controlador, los arneses aislados deben cargar sus dependencias reales en el orden de index.html. Una comprobación textual puede señalar una ubicación anterior: actualizar el alcance de lectura sin debilitar la condición y sin regenerar golden. Ejecutar suites focalizadas antes del full; comprobar también imports usados por el propio arnés (path). Setters React no son síncronos: mantener snapshot pendiente, leer el dueño en reanudaciones y resolver respuestas remotas por clave estable, nunca por índice/closure anterior. Las corridas interrumpidas o fallidas se conservan y no cuentan como aprobadas.

## 29 noviembre 2026 — Velo Experience F9: Desktop adopta VES

- Lo decorativo (destellos, avisos) nunca debe poder romper una venta: varias pruebas del POS
  cargan el código con documentos simulados sin `querySelector` ni `closest`. Envolver la
  decoración en `try` y comprobar cada método antes de usarlo; las pruebas existentes lo detectan.
- Un rastreador de cambios que recibe datos en llamadas separadas (al cambiar de factura llegan
  primero el cliente y después el carrito) debe aprender por ámbito y no destellar hasta que el
  ámbito esté completo; un valor que se actualiza aparte solo destella cuando cambia, nunca al
  aparecer. Lo encontró la QA en la app real, no las pruebas unitarias.
- QA de la app real con un arnés Electron: base demo nueva con `--velo-root-data-dir` en el
  scratchpad y perfil aislado (nunca `data/velo.db`); sin `app.focus({ steal: true })` el `:focus`
  no aplica y las capturas engañan; `sendInputEvent` con Enter no pulsa un `<button>` (usar Espacio);
  el usuario semilla debe cambiar su contraseña (marcar `_pwdChangeRequired = false` solo en esa
  sesión); los módulos de la base demo se encienden en su tabla `settings` con la app cerrada.
- Al medir avisos u otros elementos con animación de entrada, usar `offsetHeight` (alto real): el
  rectángulo incluye la escala de la animación y las separaciones salen irregulares.

## 29 noviembre 2026 — Validación Windows: la app rechazaba su propia ventana

- La verificación de ventana de confianza (C5) comparaba la URL de la ventana con
  `pathToFileURL(...)` **como texto**. Dos causas distintas de la misma falla: en macOS, `__dirname`
  resuelve enlaces (`/var` → `/private/var`) y Electron carga desde `app.getAppPath()` sin resolver;
  en Windows, Node escribe la `~` de un nombre corto (`RUNNER~1`) como `%7E` y Chromium la deja.
  Regla: identidades de archivo se comparan como **rutas** (`fileURLToPath` + misma base que
  `loadFile`), nunca como texto de URL; en Windows sin distinguir mayúsculas.
- Una prueba que «arregla» su entorno (`realpathSync` de la carpeta temporal) puede esconder el
  error que debía encontrar. La prueba de humo ahora usa la ruta tal como la da el sistema.
- Cuando el CI falla en un sistema que no se tiene a mano, no adivinar dos veces: agregar a la
  prueba un diagnóstico que imprima los valores comparados. El primer arreglo (solo la base de la
  ruta) era correcto para macOS e insuficiente para Windows.
- Las pruebas que buscan texto en archivos fuente deben normalizar `\r\n`: en Windows Git los baja
  así. Comprobarlo con una copia en formato Windows antes de subir.
- La Validación Windows nunca había corrido sobre el refactor C1–C6 (repo privado): correrla en
  cuanto una rama llega a un repo nuevo, antes de cualquier candidata.

## 2 dic 2026 — referencia de Desktop en Sandbox VELO
- Qué pasó: el Sandbox no pudo descargar una candidata indicada con un hash abreviado.
- Causa: `actions/checkout` trató el texto corto como nombre de rama o tag, no como commit.
- Prevención: enviar el SHA completo de 40 caracteres y comprobar en el registro el commit descargado antes de dar la compuerta por aprobada.

## 4 dic 2026 — Verifica qué envía Cloud antes de «igualar» Desktop
- **Qué pasó:** se afirmó que Cloud mandaba Municipio, Provincia, teléfono, correo y `UnidadMedida` en el e-CF. Al leer el código, esos nombres solo estaban en la tabla de orden del XSD (Municipio/Provincia viven en la sucursal y solo se imprimen).
- **Causa:** se dedujo del orden de campos en vez de leer qué arma `buildMSellerDocument`.
- **Cómo evitarlo:** antes de planear paridad, leer el documento que realmente se envía (`mseller-ecf.ts`) y compararlo campo por campo; no agregar campos que el comprobante aceptado en producción no lleva.

## Pruebas que dependen del reloj (4 dic 2026)
- **Qué pasó:** la Validación Windows falló en `test:desktop-ecf` y `test:control-report` pasada la medianoche UTC (8 p. m. en RD). Las pruebas comparaban la fecha de la venta (`date('now','localtime')` del equipo, UTC en el runner) contra `todayStr()` (hora de República Dominicana).
- **Causa:** dos relojes distintos en la misma comparación. No era un error del cambio que se validaba: solo se vio al correr de noche.
- **Cómo evitarlo:** en una prueba, compara contra la fecha que guardó la propia venta (`sale_date`), no contra `todayStr()`. Antes de dar por buena una compuerta, córrela con `TZ=UTC` y con `TZ=Pacific/Auckland`.

## Una rama de Cloud necesita el CI completo, no solo el Sandbox (5 dic 2026)
- **Qué pasó:** la rama de Cloud de la bandeja e-CF tenía el Sandbox VELO en verde, pero al abrir el PR el CI (`verify`) falló en dos pruebas de vitest: un fixture de Zod que ubica el esquema por posición en `fiscal.ts` y una prueba de VES que exige la fila «Cargando comprobantes…» con `!loaded.current`.
- **Causa:** el Sandbox no corre vitest, y el CI de Cloud solo corre en pull requests o ramas `refactor/**`. Mis cambios movieron código y cambiaron una condición que esas pruebas vigilan.
- **Cómo evitarlo:** antes de dar una rama de Cloud por lista, correr `npx vitest run --exclude '**/*.integration.test.ts'` con `DATABASE_URL` y `NODE_ENV=test`, y abrir el PR para ver el CI completo. Si se edita un archivo que cita `c5-zod-source-locations.json`, registrar la ubicación histórica del esquema que se mueva.

## El tag de release va a `velo-pos-privado` (5 dic 2026)
- **Qué pasó:** este checkout tiene `origin` apuntando al repo público `velo-pos`, y el primer intento de empujar usó un nombre de remoto que no existe (`velo-pos`).
- **Causa:** el workflow de release solo despliega si el repo es `dobleumediado-oss/velo-pos-privado`; un tag en `origin` no publica nada.
- **Cómo evitarlo:** las ramas y la Validación Windows van a `origin`; el tag `v*` va al remoto `privado`. Comprobar con `git remote -v` y, tras empujar, ver la corrida de `release.yml` en el repo privado y los 12 archivos en `velo-pos-releases`.
