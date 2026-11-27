# C5 — Política numérica y errores Zod pendiente de aprobación

26 de noviembre de 2026. **Propuesta documental, no aplicada.** Cloud conserva Zod 3.25.76. La corrección de formato anterior a BigInt no migra Zod ni endurece contratos numéricos. La matriz previa de 39,150 casos no se repitió: se reutilizan fixtures e informe 42.

## Diez diferencias numéricas restantes

| ID del fixture | Contrato | Diferencia 3 frente a 4 | Política propuesta |
|---|---|---|---|
| ZOD-012 | Celda de exportación, unión | 3 acepta Infinity; 4 rechaza | Todo valor numérico debe ser finito; preservar strings/boolean/null de la unión. |
| ZOD-013 | Celda numérica de exportación | Igual | Rechazar ±Infinity y NaN en entradas internas; no convertir a cero o string. |
| ZOD-014 | Valor de celda, unión | Igual | Igual a ZOD-012, incluida representación de error estable. |
| ZOD-015 | Valor de celda numérica | Igual | Igual a ZOD-013. |
| ZOD-016 | Ancho de columna | Igual | Finito, conservando rango y fracciones actuales; no imponer integer sin analizar su contrato. |
| ZOD-017 | Nota fiscal amountCents | 3 acepta entero inseguro; 4 rechaza | Number.isSafeInteger más límites comerciales existentes; sin redondear, convertir montos a BigInt ni alterar cálculos fiscales. |
| ZOD-018 | Claim issuedAt de impresión | Igual | Entero seguro; conservar unidad temporal actual y reglas de validez. |
| ZOD-019 | Claim expiresAt de impresión | Igual | Entero seguro; conservar unidad y relaciones temporales/firmas. |
| ZOD-020 | Paginación de empresas | Igual | Entero seguro antes de calcular offsets; preservar defaults, coerciones y límites actuales. |
| ZOD-021 | Paginación de auditoría | Igual | Igual a ZOD-020; comprobar también multiplicación de offset segura. |

Los IDs son observaciones, no necesariamente diez esquemas independientes. Infinity no viaja como número JSON válido, pero sí puede llegar a funciones internas/coerciones; no se debe asumir exposición HTTP igual en todos ellos. Los enteros fuera de ±9,007,199,254,740,991 pueden perder precisión antes de validarse: rechazarlos, sin intentar reconstruir dígitos perdidos. Las secuencias fiscales continúan siendo strings de ocho/diez dígitos; no se convierten en números JSON. El defecto BigInt se corrige por formato previo, conservando reglas válidas.

Antes de aplicar esta política: probar ±Infinity/NaN, valores de borde seguro, enteros inseguros, fracciones, strings coercibles, null, undefined, defaults y valores fiscales válidos en cada consumidor; aprobar explícitamente los cambios de aceptación/rechazo. No trasladar un endurecimiento de Zod 4 como supuesto cambio técnico inocuo. La variante de laboratorio legacy conserva aceptación insegura y no se recomienda como solución productiva.

## Mensajes públicos

El adaptador HTTP vigente expone 400 / VALIDATION_ERROR, mensaje español genérico, details.formErrors/fieldErrors y requestId. La caracterización previa observó **29,734 diferencias de error** con defaults adaptados; **29,724** con compatibilidad numérica heredada. Cambian mensajes, códigos y detalles de issues/union y representación de tipos/límites; preservar semántica válida no asegura equivalencia de errores. Los conteos son observaciones de la matriz, no clientes o endpoints afectados.

Ejemplo vigente fiscal: formato inválido produce fieldErrors[campo]=['Invalid']; no se ha traducido a la salida de Zod 4. Propuesta: definir un catálogo público estable por campo/código, pruebas doradas de envelope, rutas y mensajes, incluyendo uniones, opcionales y defaults. Un límite de errores para mitigar abuso debe declararse en ese contrato. No cambiar mensajes ni quitar detalles silenciosamente; los consumidores externos requieren revisión y aprobación.

## Tipos y migración futura

El TS2769 de soporte se resolvió en el candidato aislado con prefault({}); la adaptación de defaults/contactos preservó 13 diferencias y tipos de contratos/API/web aprobaron en laboratorio. No se instaló ese candidato en Cloud ni se declara PG/E2E con Zod 4. Nueva propuesta de migración solo después de aprobar números, mensajes y control de recursos; conservar lock/fixtures de 3 para reversa. El cierre del defecto BigInt es independiente de esta aprobación.
