# C5: resolución autorizada de bloqueos finales

26 noviembre2026. Arquitectura/Seguridad: reutilizar informes40–43 y hashes del último cierre, sin auditoría completa nueva. Desarrollo: guarda de formato8/10antes deBigInt; validación de campo original intacta, sin cambios de formatos/numeración/rangos ni migraciones. QA: pruebas de campos malformados y límites, HTTP400/VALIDATION_ERROR sin escrituras fiscales, regresión fiscal aislada. Después parches runtime compatibles por unidad, pruebas focalizadas y full en plataformas afectadas. DevOps: sin publicación, firma o deploy. Revisión: diff/hash/lock, datos/secretos. Documentación: política Zod pendiente y relevo.

Electron43.8.13 y Zod3.25.76 se conservan. No adaptar números ni errores deZod4en producción. No audit fix --force ni saltos mayores: cambios incompatibles se elevan antes de aplicarlos. No C6/C7 ni commits/merge/push/tags.

Respaldo durable y estado verificado: /Users/mac/.local/share/opencode/backups/c5-final-20261126-vj0wub_m . Incluye fuentes/manifiestos/locks y paquetes runtime afectados previos. El respaldo anterior de runtimes43/42permanece; no restaurar HEAD ni perder autoridadC5.

Dependencias candidatas, previa comprobación de metadata/rangos: updater6.8.3→6.8.11en Desktop/bridge, YAML4.3.0→4.3.2Desktop y source-map-js1.2.1→1.2.2Cloud; evaluar parches de brace-expansion/minimatch dentro de rangos existentes. Sin cambio comercial/API deliberado. Se comprobará el lock tras cada unidad y no se instalarán majors innecesarios.

Resultado ejecutado: informe 45 y política 46. Source-map-js terminó en 1.2.4 dentro del rango compatible. Se actualizó únicamente un override preexistente de brace-expansion a 1.1.22; no se agregaron overrides.
