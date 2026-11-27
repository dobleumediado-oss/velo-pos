# C5 · Caracterización Zod3.25.76 →4.6.7, sin migración

> **Corte histórico.** Este informe conserva la primera matriz de 23 diferencias y el estado del bridge en Electron 41.7.1. La continuación ya fijó Desktop y bridge en Electron 43.8.13 y redujo las diferencias semánticas a diez en el laboratorio con adaptaciones de contactos y soporte. El estado vigente, la propuesta numérica y el análisis BigInt están en [42-C5-ZOD-RESOLUTION.md](42-C5-ZOD-RESOLUTION.md). Zod productivo continúa en 3.25.76; no se aplicó la migración definitiva.

25 noviembre 2026. **La migración definitiva NO se aplicó.** Manifiestos, lockfile y fuente productiva Cloud se conservan; Zod3.25.76 sigue instalado. Electron del bridge sigue41.7.1. Los candidatos y adaptaciones se ejecutaron en temporales externos, sin importar la aplicación ni configuración real durante la matriz de esquemas.

## Inventario y método
`c5-dependency-results/zod/comparison.json` enumera los89archivos consumidores inspeccionados,54con importación directa de Zod, inferencias, usos parse/safeParse y rutas. Incluye contratos compartidos, configuración, rutas/services/lib API, tipos web y el error HTTP público de app.ts. El bridge no posee tsconfig/typecheck propio y no se encontró consumidor Zod/contratos JS allí; no se inventa una comprobación de tipos para él.

Se evaluaron130esquemas exportados y1,407expresiones de construcción (incluyen campos anidados, aliases y el helper genérico optionalEnv instanciado con string; no son1,407contratos públicos independientes). Fueron1,537entradas comparadas y39,150observaciones, con casos válidos, inválidos, ausencia/null, defaults, strings/formatos, desconocidos, coerción, enteros seguros/no seguros, Infinity/NaN, arrays, límites, refinamientos y flatten/issues. Todas las entradas tuvieron al menos un caso válido enZod3 y ninguna quedó bloqueada para evaluación. El generador es acotado (arrays hasta151, strings grandes limitadas), no es ensayo DoS ni prueba exhaustiva de todas las combinaciones.

La matriz encontró23observaciones semánticas diferentes y29,734diferencias de errores; incluye repeticiones del mismo esquema como export y expresión. **No son23bugs independientes ni29milregresiones de negocio.** Los casos sintéticos y muestras están en el JSON, no contienen datos reales. La matriz no conecta BD ni emite comprobantes.

## Incompatibilidades encontradas
| Cambio | Fuente afectada | Riesgo y adaptación requerida |
|---|---|---|
| Defaults dentro de partial/optional se rellenan | contracts/src/index.ts customerContactUpdateSchema; API routes/parties.ts PATCH contacts | Un PATCH vacío en3produce{}; en4inserta document/position/phone/email vacíos e isPrimary/canRequest/canReceiveGoods/canReceiveInvoices por defecto. El update hace spread del resultado: podría borrar campos o cambiar permisos del representante. Crear forma PATCH sin defaults antes de optional; no confiar en partial sobre la forma de creación. |
| default({}) retorna sin completar el objeto y falla TS2769 | contracts/src/index.ts318 supportRequestSchema; API routes/support.ts | El contexto faltante deja de llenar cinco strings; tipo requerido incompatible. Candidato: prefault({}) para conservar parse de los defaults internos. No se aplicó en producción. |
| number/int y finitud son más estrictos | API routes/exports.ts, fiscal.ts303, printing-bridge.ts20 y contratos de paginación/auditoría | En los casos extremos4rechaza valores que3aceptaba. Definir límites explícitos y revisar consumidores/contratos; no habilitar enteros inseguros para silenciar diferencias. Importaciones históricas y notas fiscales necesitan pruebas específicas antes de cambiar reglas. |
| Códigos/mensajes/estructura issues cambian | API app.ts86–87 y consumidores de VALIDATION_ERROR/details | flatten existe, pero sus textos y algunas causas cambian. Congelar o versionar contrato HTTP y mensajes visibles; no asumir equivalencia porque ambas rechazan. La matriz registra issues, paths y flatten. |

Se inspeccionaron record, enums, preprocess, transform, refine/superRefine, defaults y tipos inferidos. No se encontró el patrón de record con un solo argumento en las fuentes actuales; los records relevantes ya usan clave/valor. No se aplicaron cambios genéricos de guías a patrones que el proyecto no usa.

## Fallo funcional preexistente independiente
`fiscalSequenceInputSchema` y `traditionalFiscalSequenceInputSchema`: sequenceFrom no numérico (p.ej. cadena sintética inválida) puede llegar a BigInt desde superRefine y lanzar excepción en **ambas versiones**, en vez de devolver solo un ZodError. La matriz conserva cuatroentradas con esta observación (doscontratos, repetidos como AST/export). Es un hallazgo preexistente de validación; no es introducido por Electron ni por una migración aplicada. No se modificaron reglas fiscales ni secuencias. El impacto HTTP exacto de este payload no se reprodujo contra el endpoint; requiere prueba negativa de API y corrección separada antes de cualquier cambio que dependa de este comportamiento.

## Pruebas ejecutadas
- Laboratorio3: typecheck contratos/API/web PASS;659tests PASS y161omitidos de PG/RLS.
- Laboratorio4 sin adaptar: typecheck contratos **FAIL TS2769**; API/web individuales PASS usando declaraciones emitidas en el laboratorio, lo cual NO equivale a build del workspace aprobado;659tests PASS y161omitidos. Que pasen no detectaba el PATCH destructivo.
- Matriz final:39,150casos,23diferencias semánticas; excepciones fiscales registradas, no clasificadas como PASS.
- Prototipo aislado:9/9casos preservan la salida3para PATCH de contactos sin defaults y contexto de soporte con prefault. Script y resultado en adaptation-proof.*; ninguna adaptación entra en fuente productiva.
- Cloud real del worktree, aún con3: quick659PASS/161omitidas; full820PASS/0omitidas, incluyendo154PG/RLS previas+7C5, lint/typecheck/build/API, cluster apagado.

Las primeras comparaciones de la sesión anterior sufrieron dos pruebas SMTP con EPERM del sandbox; al ejecutarse en loopback permitido pasaron. La repetición durable completa de ambos laboratorios ya registra659PASS/0FAIL/161omitidas por versión. También se corrigió el empaquetado del laboratorio (dependencias locales y JSON estático faltantes); esos fallos de preparación no se atribuyeron al producto.

**No se ejecutaron154PG/RLS ni E2E conZod4.** Sí se ejecutaron con la versión productiva3 en full. No se declara cobertura total ni migración lista.

## Reproducción sin tocar dependencias del proyecto
Descargar el tarball exacto4.6.7 en un directorio temporal, con npmrc limpios y sin credenciales; extraerlo allí. Desde Cloud:
```sh
node scripts/prepare-zod-characterization.cjs /ruta/temporal/zod4/package --with-tests
```
Salida esperada actualmente: código1 por incompatibilidad de tipos en contratos y diferencias de la matriz, informes de cada paso y comparison.json. La herramienta crea sus propios temporales, excluye archivos ocultos, .env, datos/cache/build/node_modules del copiado, usa dependencias existentes mediante enlaces y sustituye Zod solamente en las dos copias. No ejecuta npm install en el worktree. El runner de pruebas bloquea red externa; SMTP usa loopback. Para persistir resultados, copiar solo informes revisados a docs/refactoring, no .env, node_modules, BD ni fuentes de reversa.

`characterize-zod.cjs` permite repetir solo la matriz sobre los dos laboratorios. La salida debe ser temporal externa; luego se revisa y copia. La última matriz amplió los casos dentro de objetos; `expanded-execution.json` registra hash de herramienta/resultado. El generador usa metadata interna de3.25.76 y está acotado a estas versiones exactas; no es un analizador universal.

## Estrategia propuesta y reversa, pendiente de aprobación
1. Congelar con pruebas de API los PATCH parciales, soporte, errores y límites de importaciones/notas fiscales; resolver o aislar el fallo BigInt sin cambiar numeración ni cálculos.
2. En una rama de trabajo, adaptar forma PATCH sin defaults y prefault de soporte. El prototipo de9casos acredita solo esos comportamientos, no todos los consumidores.
3. Decidir compatibilidad de errores públicos y números extremos. Mantener roles, autoridad de sesión y reglas comerciales; no aceptar defaults que cambien permisos.
4. Solo con aprobación, actualizar los consumidores de manera coordinada a4.6.7, compilar todos los workspaces y repetir matriz, quick/full con PG/RLS, tests de API, importación y E2E comercial sintéticos. Examinar avisos nuevos del lock.
5. Reversa: restaurar únicamente manifiestos/lock y adaptaciones de esta futura unidad desde su respaldo revisado, reinstalar y repetir perfiles. No reponer fuentes anteriores a C5 ni restaurar bases; no hay migración de BD autorizada. Mientras no se actualice, el aviso de agotamiento de memoria deZod3sigue abierto; no se declara mitigado por límites generales sin prueba específica.

Fuentes: [guía oficial Zod4](https://zod.dev/v4/changelog), [aviso de colecciones sobredimensionadas](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5). Inventario, casos, logs, tipos y prototipo se conservan junto a este documento.


La matriz final declara evaluationCompleted=true y compatibilityPassed=false, con salida1; terminar el análisis no es aprobar compatibilidad. El informe inicial execution.json conserva la ejecución previa a esta compuerta explícita; expanded-execution.json acredita la repetición final de39,150casos con la herramienta definitiva.
