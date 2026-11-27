# C5 · DEP-01: runtime soportado y equivalencia Zod

> **Estado posterior al plan:** Electron 43.8.13 ya está instalado y fijado en Desktop y en el bridge Cloud; SQLite 12.11.1 fue reconstruido para ABI 148 y el `Info.plist` de Desktop declara macOS mínimo 12.0. La evidencia guardada reporta Desktop quick 21/21 y full 101/101; Cloud quick 685 PASS con 165 omitidas deliberadas y full 850/850. Los requisitos de compatibilidad macOS 12, las pruebas pendientes y la prohibición de migrar Zod sin aprobación permanecen intactos. Ver [41-C5-SUPPORTED-VALIDATION.md](41-C5-SUPPORTED-VALIDATION.md).

25 noviembre 2026. Continuación autorizada, no C6/C7. Sin commits, tags, push, merge, despliegue o publicación.

Arquitectura/Seguridad revisan soporte/APIs y clasifican riesgos; Desarrollo actualiza una dependencia/unidad; QA ejecuta caracterización, quick por unidad y full final; DevOps valida paquetes sin publicar; Revisión contrasta diff y hashes; Documentación preserva evidencia y relevo.

Electron45.5.0 oficial se confirmó estable, pero desde44 requiere macOS13. Wilfer indicó mantener macOS12 y evaluar43 soportado: candidato exacto43.8.13, tanto Desktop como bridge Cloud (incluido con aprobación explícita). Rama43 termina soporte tentativamente el5enero2027; no convertirlo en solución perpetua. Se comprobará Info.plist real, ABI SQLite, preload sandbox, IPC/RPC/sesiones, impresión, updater, concurrencia y empaquetado. Si hay incompatibilidad bloqueante, detener y revertir solo unidad dependencias.

Preload actual solo require('electron'); no depende de los shims eliminados en45. Se revisan cambios43/44/45 para plan futuro, sin modificar seguridad ni migraciones históricas. No se ejecuta Windows aquí ni se declara validado por pasar en macOS.

Línea base Desktop quick20/20 PASS (27.54s); hashes del cierre anterior coinciden en ambos worktrees. Respaldo privado durable: /Users/mac/.local/share/opencode/backups/c5-supported-20261125-k8tcpp4m. Copias de fuentes, manifiestos y dependencias, manifestSHA256;715archivos nativos/runtimes verificados. Prueba de recuperación del par42/SQLiteABI146 PASS sobre SQLite sintético. No datos, env ni claves de clientes. La restauración no puede reponer fuentes anteriores a las protecciones C5.

Zod permanece3.25.76. Se clasificarán las23observaciones individualmente, con adaptaciones exclusivamente en laboratorio4 y tests de equivalencia; corregir tipos en la copia candidata. No aceptar/rechazar valores distintos silenciosamente: números no finitos/inseguros y errores públicos requieren decisión explícita si no se preservan exactamente. BigInt se investiga con API sintética/PG aislado por separado, sin emitir ni reservar NCF ni cambiar producción.

Archivos previstos Desktop: manifiesto/lock, tests de compatibilidad y perfiles, workflows solo si exige preparar runtime. Cloud: bridge manifiesto/lock/tests aislados, herramientas Zod y nuevos tests de caracterización/impacto; fuente productiva Zod/API fiscal sin cambios. docs/refactoring, LESSONS y AI_HANDOFF se actualizan conservando historial.

Fuentes: https://releases.electronjs.org/release/v45.5.0 ; https://releases.electronjs.org/ ; https://releases.electronjs.org/schedule ; https://www.electronjs.org/docs/latest/breaking-changes/ . No copiar reglas genéricas donde el proyecto no usa la API afectada.
