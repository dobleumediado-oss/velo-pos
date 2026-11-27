# C5 — Plan de seguridad y autoridad

25 noviembre 2026. Plan B y comienzo C5 autorizados expresamente por Wilfer. C6/C7 no se ejecutan automáticamente. Bases sintéticas exclusivamente; sin commits, merges, pushes, tags ni despliegues. Base y worktrees iguales a18; backup de fuentes recibidas en /private/tmp/velo-c5.

## Arquitectura y Seguridad — diseño anterior al cambio

1. Una sesión en main, ligada al WebContents principal y a su frame/origen local exactos, representa al usuario local. No aceptar identidad de sessionStorage, requestUserId, userId, role ni objetos del renderer. Releer usuario activo, permisos y credencial al autorizar; sesiones con caducidad e invalidación por cierre, logout, cambio de contraseña o revocación. Identidad de terminal se obtiene de configuración main o del sobre RPC autenticado.
2. Login RPC emite token aleatorio por usuario/terminal/negocio. El proceso main cliente lo conserva, elimina del resultado que recibe renderer y lo agrega al sobre de transporte; servidor valida token/contexto, no solo accessKey/allowlist de terminal. Token no sirve en otro negocio/terminal. Restaurar UI consultando sesión main, nunca confiando en un usuario guardado.
3. Todas las entradas IPC/RPC se someten al límite común, incluidas familias extraídas y dinámicas. requestUserId es un dato de compatibilidad: debe coincidir con actor verificado y se completa desde este cuando falte. userId de compras/auditoría/impresión/logout se trata como actor; IDs de destinatarios/usuarios editados se conservan como recursos y sus permisos se siguen comprobando. No reemplazar IDs indiscriminadamente dentro del documento comercial.
4. Bootstrap previo al login es una excepción enumerada con proyecciones mínimas: versión, vertical, estado de licencia/conexión, selector de negocio/usuarios y marca visual. No entregar catálogo, clientes, movimientos, claves o hashes a un emisor sin sesión. Recuperación de conexión conserva su contraseña independiente y no habilita llamadas de negocio.
5. Administración del servicio necesita autoridad de usuario además de la clave compartida de terminal. La consola instalada usa prueba firmada, efímera, ligada a canal/payload/terminal, con secreto privado local del servicio; ni loopback ni requestUserId por sí solos autorizan. Validar antes de efectos del gateway y en el worker; rechazar repetición. Las rutas de negocio remotas usan sesión de usuario, no esta capacidad de consola.
6. La contraseña local bcrypt sigue funcionando para soporte. Se sustituirá el verificador universal compilado por acceso de soporte explícito por instalación y con caducidad, sin secreto en el repositorio. Registrar la incompatibilidad de la llave universal y no ejecutar acceso real.

## Desarrollo — unidades

- U1: módulo de sesión/política, pruebas negativas y matriz de canales; integración IPC/RPC/UI y pruebas del callback real. Detener si aparece regresión.
- U2: resultado de migración/arranque con propagación de fallos; esquema incompleto bloquea operación; conservar historial de migraciones y transacciones. Fallos solo en bases o dobles sintéticos.
- U3: avisos de dependencias por artefacto y alcanzabilidad, mitigaciones/correcciones compatibles; nada de audit fix --force o actualización mayor automática. Cloud auth/tenant/bypass revisados sin cambiar reglas si no hay defecto demostrado.

## QA y DevOps

Baseline Desktop quick antes de cambios:15/15. Probar emisor no válido, falta de sesión, expiración, revocación, IDs ajenos, terminal/negocio distintos, roles vigentes, cambio de contraseña, login fallido y logout/relogin. Preservar shape público y roles comerciales. Pruebas reales de interceptor y HTTP con datos inventados; no aceptar solo un test de helper. Verificar prelogin/login/restauración y contrato IPC.

Quick después de unidades relevantes; suites específicas de permisos/SQLite y Cloud PG si aplica; full de ambas plataformas al cierre. Entornos filtrados, guardas de red y BD temporales del runner. No publicar ni emitir fiscalmente. Windows/Actions/hardware y E2E comerciales continúan pendientes C7, sin declararlos realizados.

## Revisión, Documentación y reversa

Revisión comprueba todo el diff propio, la cobertura de registros estáticos/dinámicos y rutas locales/RPC/consola. Documentación guardará decisiones, resultados, tiempos, matriz y límites de cada autorización. Respaldo/manifest antes de cambios y parche exclusivo C5, sin reset ni restauración global. Final C5 requiere P0 cerrado y P1 resueltos o bloqueo exacto; no se inicia C6/C7.
