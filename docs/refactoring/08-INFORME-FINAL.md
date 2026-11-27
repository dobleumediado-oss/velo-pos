# 08 — Informe final (PRELIMINAR)

> Actualización Codex: este documento conserva cortes históricos y contradicciones conocidas. Para el estado real recuperado, comandos y resultados posteriores, consultar [17-MODULE-PROGRESS.md](17-MODULE-PROGRESS.md). No interpretar sus PASS históricos como pruebas nuevas.

> **Este informe NO declara la refactorización terminada.** Documenta el estado al cierre de la
> fase de identificación, inventario y auditoría inicial. Ningún módulo está COMPLETADO.
> Se actualizará al cerrar cada fase.

---

## 1. Resumen

Se identificaron y separaron los dos productos reales:

- **Desktop:** VELO POS / VELO TECH **1.66.6** (tag `v1.66.6`, `a2e7e61`).
- **Cloud:** monorepo `velo-cloud.git` (`apps/web` Next.js, `apps/api` Fastify,
  `apps/bridge`, `packages/contracts`, PostgreSQL + RLS).

Se creó un worktree dedicado para Desktop desde el tag, sin tocar el árbol del dueño. Se levantó
el inventario de las 26 entradas del sidebar, los módulos Cloud fuera del sidebar, la matriz de
dependencias y los riesgos. **No se modificó código de producto.**

## 2. Arquitectura original (resumen)

- Desktop: Electron 41.7.1 + SQLite, IPC obligatorio, 463 handlers, 46 archivos de renderer
  global, 82 migraciones, 79 suites ad hoc.
- Cloud: Next.js + Fastify + PostgreSQL con RLS, 26 páginas de tenant, 13 de plataforma,
  36 claves de módulo y 70+ permisos, Vitest (integración con BD opcional).
- **No hay código compartido en runtime.** Se comparten reglas (dinero, ofertas, precios, fechas)
  reimplementadas en cada producto.

## 3. Arquitectura resultante

Aún no hay una arquitectura resultante: la misión está en fase de auditoría. El plan
(`04-PLAN-REFACTORIZACION.md`) define las fases F0–F8 y las fronteras objetivo:

- Desktop: repositorios extraídos por dominio, handlers por dominio, contrato IPC verificado,
  fechas de negocio únicas, renderer con fronteras por módulo.
- Cloud: páginas delgadas + hooks/servicios, contratos compartidos, paridad verificable.
- Entre plataformas: contratos documentados y corpus de pruebas común para reglas puras; sin
  paquete compartido hasta demostrar necesidad.

## 4. Módulos intervenidos

Ninguno de producto. Se añadieron dos pruebas transversales (contrato IPC y sidebar) y la
documentación `docs/refactoring/00`–`08`.

## 5. Archivos reorganizados

Ninguno de producto. Documentos nuevos: `00` a `08` en `docs/refactoring/`.

## 6. Duplicaciones detectadas (no eliminadas)

- Reglas de oferta, dinero, precio y fechas en Desktop y Cloud.
- Helpers de escape HTML (~20) y `round2` en Desktop.
- Formateo de moneda y fechas repetido en varios módulos.

No se unificó nada: hacerlo sin pruebas de equivalencia cambiaría cálculos o HTML.

## 7. Problemas corregidos

Ninguno de producto todavía, salvo **DC-1 corregido en F2**:

- **DC-1:** la fecha de negocio estaba en UTC en 1.66.6; corregida con un motor único
  (`America/Santo_Domingo`) que comparten main y renderer. No se reescribieron históricos.
  Confirmado por dos suites que fallaban de noche y ahora pasan.
- **AC-1/B-1:** rama Cloud confirmada (`ec1ae9d`), pendiente de crear el worktree y ejecutar F0.
- **B-2:** destino Desktop sin confirmar; los cambios están en `refactor/arquitectura-1.66.6`.

Protegido con pruebas nuevas: contrato IPC (incluye registros dinámicos), reglas del sidebar y
fecha de negocio.

## 8. Seguridad

- Cloud: RLS, cookie HttpOnly, Argon2id, Zod y tenant desde sesión están documentados y se
  revisaron en el árbol; **no se ejecutaron** las pruebas de aislamiento.
- Desktop: identidad por `requestUserId` del renderer (795 referencias), escape HTML
  inconsistente, CSP con `unsafe-inline`.
- Dependencias Desktop: 15 vulnerabilidades (9 altas). Cloud: pendiente de `npm audit`.
- No se abrió ni copió `data/velo.db`.

## 9. Optimizaciones

Ninguna. No se optimiza sin medición y sin pruebas.

## 10. Pruebas ejecutadas

| Validación | Resultado | Estado |
|---|---|---|
| Desktop `release:check` | OK, 59 módulos | VERIFICADO |
| Desktop `verify:packaging` | OK | VERIFICADO |
| Desktop `verify:marker` | drift en prosa (falso positivo) | VERIFICADO |
| Desktop suite completa (54) | **54 PASS · 0 FAIL** | VERIFICADO |
| Desktop suites extra de la compuerta (17) | **17 PASS · 0 FAIL** | VERIFICADO |
| Total de validaciones Desktop | **74/74 PASS** | VERIFICADO |
| Contrato IPC | 458 canales, 461 handlers, 46 módulos | VERIFICADO |
| Sidebar | 26 admin / 23 cajero, rutas y guards | VERIFICADO |
| Fecha de negocio | 22:00 RD = mismo día; main y renderer comparten motor | VERIFICADO |
| Cloud lint/typecheck/test/build | No ejecutados | NO EJECUTADO |
| Cloud RLS con PostgreSQL | Bloqueado | BLOQUEADO |

## 11. Problemas preexistentes no resueltos

- Autenticación por identidad del renderer (DC-3).
- Escape HTML/CSP (DC-4).
- Migración fallida silenciosa (DC-5).
- Dependencias vulnerables (DC-6).
- Renderer global (DC-7).
- Monolitos Desktop y Cloud.
- Paridad Cloud incompleta (bancos, contabilidad, vehículos, CxP, gastos con libros).

## 12. Riesgos pendientes

Ver `07-RIESGOS-Y-BLOQUEOS.md`: rama Cloud, rama Desktop, PostgreSQL, datos reales, fiscalidad,
migraciones, divergencia de worktrees y trabajo móvil en curso.

## 13. Cambios que requieren aprobación

1. Fechas de negocio en 1.66.6 (portar el motor aprobado).
2. Cualquier cambio en POS, Caja, NCF/e-CF o Contabilidad.
3. Actualización de dependencias.
4. Elección de rama Cloud y destino Desktop.
5. Publicación de tag/deploy (nunca desde esta misión sin el dueño).

## 14. Recomendaciones

1. Cerrar B-1/B-2 antes de escribir código.
2. Terminar F0 (línea base real de ambas plataformas).
3. Ejecutar F1 (contrato IPC + sidebar) y F2 (fechas) como primeras unidades de bajo riesgo.
4. No tocar POS/Caja/Fiscal hasta que Inventario, Impresión y Caja estén verificados.
5. Mantener este informe como preliminar hasta que exista al menos un módulo con pruebas y flujo
   de integración en verde.

## 15. Estado final de esta fase

- **Fase:** limpieza estructural C0–C2 (F0/F1/F2 conservadas y validadas).
- **Módulos COMPLETADOS:** 0 (el criterio exige flujo de integración y auditoría funcional por
  módulo; F2 y la limpieza son transversales).
- **Código de producto modificado:** fecha de negocio + 7 funciones muertas eliminadas +
  `fixedAssetsRepo` extraído a `src/main/repos/`.
- **Desktop:** **74/74 validaciones en verde**; worktree `refactor/arquitectura-1.66.6`.
- **Cloud:** rama autorizada `ec1ae9d`; sin worktree ni pruebas ejecutadas todavía.
- **Siguiente paso:** `conduceRepo` y confirmar B-2; después F0 Cloud.
