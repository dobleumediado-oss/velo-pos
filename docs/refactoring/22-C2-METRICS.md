# 22 — Métricas C2, 24 noviembre 2026

C2 completada; la refactorización integral sigue abierta. Base: estado recibido tras C1, no HEAD ni el inicio de DeepSeek. Conteo de saltos de línea (wc -l), mismo perímetro productivo de 19: seis JS raíz y JS recursivo de src/main, lib, src/js y src/verticals. Excluye pruebas, documentos, vendor, assets y HTML/CSS.

| Archivo | Inicio C2 | Cierre C2 | Reducción |
|---|---:|---:|---:|
| database.js | 13556 | 13451 | 105 |
| main.js | 10377 | 10340 | 37 |
| src/js/pos.js | 4859 | 4418 | 441 |
| Total tres monolitos | 28792 | 28209 | 583 |

| Producción JS | Inicio C2 | Cierre C2 | Delta |
|---|---:|---:|---:|
| Líneas | 100641 | 100690 | +49 |
| Archivos | 124 | 129 | +5 |
| Archivos >500 líneas | 43 | 43 | 0 |
| Archivos >1000 líneas | 27 | 27 | 0 |

## Traslado frente a simplificación
Los bloques originales seleccionados suman 594 líneas con terminador por bloque: 112 en cuatro lectores BD, 45 en ocho registros IPC y 437 en ocho funciones POS. Incluyen comentarios y separaciones internas; no se equiparan automáticamente a líneas eliminadas ni a la reducción de los monolitos. Se trasladaron además sus encabezados de sección. Las fachadas, imports, registradores y separaciones explican la diferencia entre bloques, módulos y reducción.

| Módulo nuevo | Líneas |
|---|---:|
| src/main/repos/product-catalog-read-repo.js | 121 |
| src/main/ipc/handlers/catalog-read.js | 59 |
| src/js/pos/catalog-view.js | 105 |
| src/js/pos/document-tabs-view.js | 51 |
| src/js/pos/cart-view.js | 296 |
| Total módulos | 632 |

La identidad contable es 632 líneas nuevas en módulos menos 583 retiradas de los tres monolitos = **49 líneas productivas netas añadidas**. No se afirma reducción neta global. No se eliminó ninguna función pública ni se comprimió código para cumplir metas.

Simplificaciones demostradas antes/después:
- getAll consulta una vez la existencia de product_units, frente a dos; no cambia la consulta ni el stock/costo efectivo.
- Dos diccionarios documentales de valores idénticos pasan a una constante compartida e inmutable. Se retira una declaración redundante de una línea; la otra se convierte en referencia.
- El título de pestaña obtiene el nombre una vez en lugar de repetir la conversión cuando existe cliente; posTicketTitle conserva su propia responsabilidad.
- renderCart recorre índices de mayor a menor sin map/reverse: elimina los objetos temporales por artículo y las dos copias de arreglo. Conserva orden, índices originales y huecos mediante `idx in inv.cart`. El nuevo bucle añade líneas; esto es simplificación operativa, no reducción textual.

No se midieron latencia, memoria, complejidad ciclomática ni cobertura porcentual. La grilla conserva find y su semántica de primera coincidencia; no se forzó un índice con equivalencia no demostrada. Los objetivos orientativos 1000/800/800 siguen lejanos: hacen falta más campañas y pruebas de efectos críticos, no una declaración de arquitectura terminada.

## Evidencia
Caracterizaciones, 88 comprobaciones, revisión y límites en 23-C2-PROGRESS.md. Métricas y comprobación textual reproducidas desde /private/tmp/velo-c2/final-review.py; resultados review-metrics.json. Estos temporales no son almacenamiento permanente: este documento conserva las cifras y el método.
