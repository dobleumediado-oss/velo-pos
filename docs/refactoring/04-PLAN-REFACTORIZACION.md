# 04 — Plan de refactorización por módulos

> Regla: una unidad de cambio verificable por vez. Nada se marca COMPLETADO sin pruebas
> ejecutadas. Cloud y Desktop avanzan por separado, con contratos documentados.

---

## 1. Condiciones previas (bloqueantes)

1. **B-1:** confirmar rama autorizada de Cloud. Propuesta: partir de `ec1ae9d`
   (`origin/codex/cloud-continuidad-migracion`) en una rama `refactor/arquitectura-cloud`.
2. **B-2:** confirmar que el Desktop de trabajo es `v1.66.6` (`a2e7e61`) y que la rama
   `refactor/arquitectura-1.66.6` es el destino de los cambios.
3. Confirmar que no se debe integrar trabajo en curso de las ramas móviles de Cloud
   (`cloud-movil-t1..t5`) durante esta refactorización.
4. Base de datos de prueba Cloud (PostgreSQL migrado) para `RUN_DB_TESTS=1`.

Sin 1–3 no se modifica Cloud. Sin 4, Cloud se valida solo con Vitest sin RLS.

## 2. Fases

### F0 — Línea base reproducible (Desktop + Cloud)

- Desktop: `npm run release:check`, `npm run test:tech-readiness`, `npm test`; registrar fallos
  preexistentes. (Entorno ya preparado: `npm ci` + `rebuild`.)
- Cloud: `npm run lint`, `typecheck`, `test`, `RUN_DB_TESTS=1 test`, `build`, `parity:check`.
- Congelar resultados en `06-PRUEBAS-REGRESION.md`.
- **Salida:** ningún cambio de código.

### F1 — Contratos y navegación (bajo riesgo)

- Prueba de contrato IPC (preload ↔ main) en Desktop.
- Prueba del sidebar: 26 entradas, visibilidad por rol/vertical/flags.
- Verificar que ocultar en sidebar no sustituye autorización de backend (Desktop y Cloud).
- **Módulos:** Sidebar, Configuración/Panel Dev.
- **Gate:** `release:check` + suites de permisos.

### F2 — Fechas, dinero y reglas puras compartidas

**Estado: COMPLETADO (2026-11-23).** Motor de fecha de negocio portado a 1.66.6; 72/72
validaciones en verde. Pendiente solo parametrizar filtros SQL `date('now','localtime')` en
máquinas con zona mal configurada.

- Portar a 1.66.6 el motor de fecha de negocio aprobado (`America/Santo_Domingo`) con prueba de
  instantes UTC fijos (DC-1). No reescribir históricos.
- Caracterizar `round2`, reparto de ofertas y cambio de precio contra el mismo corpus Desktop/Cloud.
- **Gate:** suites financieras + POS + caja + reportes; comparación de totales.

### F3 — Módulos de soporte con suites propias

Orden: **Centro de impresión → Inventario/Conteo → Clientes/CxC → Compras**.
- Extraer unidades cohesivas dentro de cada archivo, sin cambiar contratos.
- Pruebas: las suites existentes del dominio + flujo de integración.

### F4 — Núcleo transaccional (solo con F3 validada)

Orden: **Caja → POS → Ventas/Correcciones/Devoluciones → NCF/e-CF**.
- No se toca POS antes de Caja/Inventario/Impresión/NCF.
- Cada paso: venta de prueba, cierre de caja, devolución y asiento contable.
- **Gate:** `test:tech-readiness` + pruebas manuales guiadas (con datos sintéticos).

### F5 — Finanzas y reportes

**Contabilidad/Bancos → Gastos/Nómina → Reportes → Dashboard**.
- Integridad de asientos y cierres primero; reportes después.
- **Gate:** cuadre de asientos, balances y reportes contra datos sintéticos.

### F6 — TECH y verticales

**Servicio → IMEI/Unidades → Trade-in/Garantías → Vehículos/Mantenimiento → Envíos/Conduces**.
- Conservar la matriz `docs/pos-tech-matriz.md`: TECH se enciende por capacidad.
- **Gate:** suites TECH + flujo recepción → reparación → cobro → entrega.

### F7 — Cloud tenant

Orden por dependencia: **contratos/permisos → catálogo/inventario → clientes/CxC →
POS/caja → ventas/devoluciones → servicio → compras → gastos → reportes/impresión → fiscal**.
- Extraer componentes/hooks de páginas monolíticas sin cambiar endpoints.
- **Gate:** lint + typecheck + Vitest + build; RLS cuando haya PostgreSQL.

### F8 — Cloud plataforma y paridad

- `/control`, suscripciones, soporte, migración Desktop, e-CF plataforma.
- Actualizar `parity/` y `docs/velo-cloud-parity.md` solo con evidencia.
- **Gate:** auditoría de plataforma + sandbox VELO en verde.

## 3. Criterios de aceptación por unidad

1. Comportamiento comercial idéntico (prueba o caracterización).
2. Contratos IPC/API sin cambios no aprobados.
3. Permisos y aislamiento por tenant/negocio intactos.
4. Documentos fiscales y numeraciones intactos.
5. Suites del dominio + integración en verde.
6. `06-PRUEBAS-REGRESION.md` actualizado con comandos y resultados.
7. Sin datos reales de clientes en pruebas.

## 4. Qué NO se hará en esta misión

- Nuevas funcionalidades comerciales.
- Migraciones destructivas o reescritura de tablas con datos de clientes.
- Cambios de reglas fiscales o contables sin aprobación y evidencia.
- Igualar Cloud y Desktop creando funciones nuevas.
- Bundler/TypeScript en Desktop o reescritura del renderer.
- Publicar tags, releases o deploys.

## 5. Estimación de secuencia (no de tiempo)

```
F0 → F1 → F2 → F3 → F4 → F5
                  ↘ F6
Cloud: F0 → F1(permisos) → F7 → F8
```

Desktop y Cloud pueden avanzar en paralelo **solo** en F1/F2 (contratos y reglas puras). A partir
de F3, cada plataforma valida su propio flujo; no se comparte código sin decisión explícita.
