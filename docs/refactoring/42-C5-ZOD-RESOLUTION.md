# C5 · Resolución de diferencias Zod, sin migración definitiva

Estado:26 noviembre2026. Zod3.25.76 continúa en contratos/API y lockfile. **No se aplicó migración definitiva ni adaptación productiva.** Fuente protegida por hashes. Los candidatos4.6.7 se modificaron y compilaron únicamente en copias temporales creadas por el laboratorio.

## Resultado medido
| Variante aislada | Contratos/API/web types | Casos | Diferencias semánticas | Diferencias de errores |
|---|---|---|---|---|
|4sin adaptar, línea base anterior|Falla TS2769 soporte|39,150|23|29,734|
|4con defaults/contactos preservados|PASS/PASS/PASS|39,150|10|29,734|
|4con defaults y compatibilidad numérica heredada|PASS/PASS/PASS|39,150|0|29,724|

130esquemas exportados y1,407expresiones,1,537entradas incluyendo aliases/campos; no1,537contratos independientes. Todas las entradas evaluadas y al menos un caso válido en3. Los resultados finales siguen devolviendo salida1/compatibilityPassed=false: errores públicos y excepciones fiscales no se han resuelto. Cero diferencias semánticas en un laboratorio **no autoriza publicar ni equivale a compatibilidad total**.

## Clasificación de cada observación
Cambios intencionales de Zod pueden ser simultáneamente incompatibles con un contrato. La columna error preexistente no atribuye un fallo comercial a un entero grande sin probar su endpoint. BigInt se trata aparte. Fixture versionado con input/salida y clasificación completa: tests/fixtures/c5-zod-semantic-cases.json y zod/classification-23.json.

|ID|Observación|Intencional Zod|Contrato incompatible|Error preexistente|Validación sensible|Adaptación/estado|
|---|---|---|---|---|---|---|
|ZOD-001|PATCH vacío|Sí|Sí|No confirmado|Datos/habilitaciones|defaults, equivalente|
|ZOD-002|PATCH vacío generado|Sí|Sí|No confirmado|Datos/habilitaciones|defaults, equivalente|
|ZOD-003|PATCH document=undefined|Sí|Sí|No confirmado|Datos/habilitaciones|defaults, equivalente|
|ZOD-004|PATCH position=undefined|Sí|Sí|No confirmado|Datos/habilitaciones|defaults, equivalente|
|ZOD-005|PATCH phone=undefined|Sí|Sí|No confirmado|Datos/habilitaciones|defaults, equivalente|
|ZOD-006|PATCH email=undefined|Sí|Sí|No confirmado|Datos/habilitaciones|defaults, equivalente|
|ZOD-007|PATCH isPrimary=undefined|Sí|Sí|No confirmado|Datos/habilitaciones|defaults, equivalente|
|ZOD-008|PATCH canRequest=undefined|Sí|Sí|No confirmado|Datos/habilitaciones|defaults, equivalente|
|ZOD-009|PATCH canReceiveGoods=undefined|Sí|Sí|No confirmado|Datos/habilitaciones|defaults, equivalente|
|ZOD-010|PATCH canReceiveInvoices=undefined|Sí|Sí|No confirmado|Datos/habilitaciones|defaults, equivalente|
|ZOD-011|Soporte sin context|Sí|Sí|No confirmado|Contrato soporte|defaults, equivalente|
|ZOD-012|Celda/union: Infinity|Sí|Sí|No confirmado|Numérica/comercial|legado equivale; política pendiente|
|ZOD-013|Celda numérica: Infinity|Sí|Sí|No confirmado|Numérica/comercial|legado equivale; política pendiente|
|ZOD-014|Valor de celda/union: Infinity|Sí|Sí|No confirmado|Numérica/comercial|legado equivale; política pendiente|
|ZOD-015|Valor de celda numérica: Infinity|Sí|Sí|No confirmado|Numérica/comercial|legado equivale; política pendiente|
|ZOD-016|Ancho de columna: Infinity|Sí|Sí|No confirmado|Numérica/comercial|legado equivale; política pendiente|
|ZOD-017|Nota fiscal amountCents: entero inseguro|Sí|Sí|No confirmado|Numérica/comercial|legado equivale; política pendiente|
|ZOD-018|Ticket impresión issuedAt inseguro|Sí|Sí|No confirmado|Numérica/comercial|legado equivale; política pendiente|
|ZOD-019|Ticket impresión expiresAt inseguro|Sí|Sí|No confirmado|Numérica/comercial|legado equivale; política pendiente|
|ZOD-020|Paginación empresas: entero inseguro|Sí|Sí|No confirmado|Numérica/comercial|legado equivale; política pendiente|
|ZOD-021|Paginación auditoría: entero inseguro|Sí|Sí|No confirmado|Numérica/comercial|legado equivale; política pendiente|
|ZOD-022|Soporte/context (AST)|Sí|Sí|No confirmado|Contrato soporte|defaults, equivalente|
|ZOD-023|Contexto omitido (AST)|Sí|Sí|No confirmado|Contrato soporte|defaults, equivalente|

## Adaptaciones y tipos
13observaciones corresponden a defaults:10de PATCH de contactos y3de soporte (incluyen aliases). La copia4reutiliza cada campo de customerContactInputSchema, retira su default con removeDefault y luego lo hace optional; no duplica la validación de nombres/teléfonos ni rellena flags del representante. Soporte usa prefault({}) para procesar defaults internos, en vez de devolver{}sin parsear. Esto resuelve también TS2769. Las formas resultantes preservan las salidas3en toda la matriz; contratos, API y web compilaron.

Las10restantes son5observaciones Infinity en exportaciones y5de enteros inseguros en notas fiscales, claims de impresión y paginación. La variante legacy demuestra cómo conservar aceptación anterior en4, pero conserva valores peligrosos; es un **contrafactual de equivalencia, no recomendación de producción**. Ningún dato real fue convertido ni se endureció silenciosamente una regla.

Propuesta preferida: adaptar los13defaults y aprobar explícitamente límites finitos/enteros seguros en los10casos numéricos, con contratos y pruebas de API. No usar una compatibilidad legacy general por comodidad. Si hay un consumidor legítimo afectado, caracterizarlo con datos sintéticos y decidir una compatibilidad acotada. La variante defaults permite ver exactamente esas10diferencias antes de decidir.

## API y mensajes de error
App.ts mantiene actualmente400/VALIDATION_ERROR, mensaje general español, details.flatten yrequestId. El cliente web propio conserva message/code y no se encontró consumo de fieldErrors; eso no garantiza que integraciones externas no lo usen. La matriz registra diferencias de messages/issues/flatten: no deben aceptarse silenciosamente.

Elegir y aprobar antes de migrar: preservar mediante un normalizador probado el contrato público, o versionar/documentar los cambios de mensajes/códigos internos. Se añadió una prueba que congela el flatten de soporte3; sería incorrecto borrarla para hacer pasar4. El error genérico español y el sobre HTTP deben conservarse. No se creó un normalizador incompleto que prometa compatibilidad de29milobservaciones sin demostrarla.

## BigInt: impacto real independiente
Con la API real y PostgreSQL temporal NOSUPERUSER/NOBYPASSRLS se probaron:
- Sesión sintética legítima:200en auth/me.
- Sin sesión:401; sin fiscal.manage:403, antes de parsear el payload.
- PUT /v1/fiscal/traditional-sequences/B01 con sequenceFrom no numérico:500/INTERNAL_ERROR.
- PUT /v1/fiscal/sequences/31 equivalente:500/INTERNAL_ERROR.

En ambos500, los conteos de secuencias tradicionales/electrónicas y ventas permanecieron0. No reserva/avanceNCF, emisión, proveedor externo ni corrupción de datos. Causa: el refinamiento ejecuta BigInt sobre un string ya inválido por regex, lanza SyntaxError en lugar deZodError y llega al fallback500. Se reproduce en3y4; no es regresión de esta actualización.

**Sigue sin corregirse en código productivo**, porque se autorizó investigar por separado. Propuesta de unidad siguiente: comprobar que los tres campos cumplen formato antes de convertirlos aBigInt; dejar que los errores de formato existentes produzcan400. Conservar comparaciones/rangos/ceros iniciales y probar válidos/límites más los dos endpoints. El cambio500→400es deliberado y debe aprobarse; no reescribir migraciones, tablas ni secuencias. Las pruebas actuales que esperan500son de caracterización del defecto, no una compuerta que declare sana esa respuesta.

## Exposición Zod de disponibilidad, ensayo acotado
El esquema real de exports/excel admite una colección cells con max60. Un proceso aislado por variante, límite128MB y10s, evaluó61y3,000elementos sintéticos inválidos. Para3,000: payload9,048B, Zod3genera18,001issues y4.6.7uno. La ruta real solo exige autenticar y tiene bodyLimit25MiB. El tamaño de la solicitud no mitiga por sí solo este caso. Se reprodujo amplificación del esquema, **no un DoS/OOM ni una petición contra el servidor**. Datos, mediciones y script en bounded-exposure-probe.json/bounded-probe.cjs; tiempos/memoria son una observación, no benchmark de carga.

El aviso Zod3por tanto no se descarta como herramienta dev o paquete sin consumidor. Hasta migrar a la rama parcheada o demostrar mitigación de los consumidores relevantes, permanece abierto.

## Comandos y límites reproducibles
```sh
node scripts/prepare-zod-characterization.cjs /temporal/zod4/package
# El comando imprime LAB y falla de forma esperada con4sin adaptar.
node scripts/c5-zod-candidate.cjs "$LAB/zod-lab-4" defaults
node node_modules/typescript/bin/tsc -p "$LAB/zod-lab-4/packages/contracts/tsconfig.json"
node node_modules/typescript/bin/tsc -p "$LAB/zod-lab-4/apps/api/tsconfig.json" --noEmit
node node_modules/typescript/bin/tsc -p "$LAB/zod-lab-4/apps/web/tsconfig.json" --noEmit
node scripts/characterize-zod.cjs "$PWD" "$LAB/zod-lab-3" "$LAB/zod-lab-4" "$LAB/defaults-result.json" defaults
# Repetir apply/compilación/matriz con legacy para el contrafactual numérico.
```
Los adaptadores rechazan destinos fuera del temporal propio del laboratorio. Nunca apuntar apply al worktree. La salida de la matriz también debe ser externa. Las reglas/fixtures son específicas de3.25.76y4.6.7. La matriz es acotada, no exhaustiva; resultados de error/excepciones no son PASS.

Pruebas añadidas de producto actual:26unitarias y4PG/API, ejecutadas en full850/850. No se ejecutó PG/RLS ni E2E conZod4; los candidatos solo acreditan tipos y la matriz. Toda migración definitiva requiere esa validación adicional y aprobación.

## Decisiones antes de migrar y reversa
1. Aprobar adaptaciones de contactos/soporte y política explícita para números no finitos/inseguros.
2. Aprobar contrato de errores públicos y corrección BigInt separada.
3. Ejecutar candidato elegido con PG/RLS/API/importaciones/E2E sintéticos; no sustituirlo por tipos verdes.
4. Solo entonces autorizar actualizar manifiestos/lock. Respaldo de esta unidad conserva los actuales; volver a3reabriría su aviso, sin tocar datos ni protecciones C5.

Fuentes: [guía oficial4](https://zod.dev/v4/changelog), [aviso Zod](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5). Clasificación y resultados proceden del código y experimentos propios.
