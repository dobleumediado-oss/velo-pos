# Propuesta pendiente de aprobación — dependencias C5

No aplicada. Ningún lock ni node_modules cambiado. Los parches de manifiesto son propuestas de versión, no actualizaciones verificadas ni pruebas de compatibilidad.

1. Electron42.11.16: Desktop package.json y Cloud apps/bridge/package.json. Es el salto mínimo de rama con parche publicado para GHSA-jr5w-w6x2-84p9;41.10.7 no basta para ese aviso. Revisar APIs y versiones Node/ABI; resolver lock reproduciblemente en worktrees, instalar runtime sin publicar, reconstruir SQLite para cada runtime correcto y repetir quick/full/ASAR/Electron. Windows permanece pendiente, nunca inferido desde macOS.
2. Zod4.6.7: API y contratos compartidos. Antes de aplicar, caracterizar entradas válidas/inválidas, defaults, coerciones, transformaciones y formato de errores con Zod3 actual. Comparar con4 en entorno aislado. No cambiar cálculos o reglas comerciales para adaptar validadores; si hay divergencia, presentar adaptador o alternativa de límites tempranos compatible. No prometer que un bodyLimit o rateLimit elimina la acumulación de errores sin probarlo. No instalar Zod4 en los worktrees antes de la aprobación.
3. Toolchain y transitivas: revisar en unidades separadas las versiones compatibles de updater/source-map-js y conjunto Vitest/coverage/tinypool. Dev no equivale a ausencia de riesgo. No audit fix --force, overrides de APIs incompatibles ni actualización mayor automática. Hasta resolver/mitigar, DEP-01 permanece abierto.

Alternativa descartada para Electron: bloquear todas las conexiones rompe licencia/actualización/integraciones y no es una mitigación aceptable para el producto. El aviso oficial no ofrece solución de aplicación. Conservar Electron41 solo permite mantener esta rama sin publicar; no cerrar su riesgo para producción.

Los archivos electron-proposed.patch y zod-proposed.patch de este directorio contienen únicamente propuestas de manifiestos sin secretos; no son el parche de reversa C5. El salto requiere autorización por la condición explícita del plan20 sobre cambios mayores no previstos. No autoriza commits/push/deploy ni C6/C7.
