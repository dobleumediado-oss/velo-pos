# 07 — Riesgos y bloqueos

> Actualización Codex: este documento conserva cortes históricos y contradicciones conocidas. Para el estado real recuperado, comandos y resultados posteriores, consultar [17-MODULE-PROGRESS.md](17-MODULE-PROGRESS.md). No interpretar sus PASS históricos como pruebas nuevas.

> Actualizar cuando cambie un bloqueo. No se avanza sobre un bloqueo abierto que afecte la
> unidad en curso.

---

## 1. Bloqueos

| ID | Bloqueo | Impacto | Qué se necesita | Estado |
|---|---|---|---|---|
| **B-1** | Rama autorizada de Cloud sin confirmar | No se puede crear línea base ni refactorizar Cloud | Confirmar `ec1ae9d` u otra rama y crear `refactor/arquitectura-cloud` | **ABIERTO** |
| **B-2** | Destino Desktop sin confirmar | Los cambios viven en `refactor/arquitectura-1.66.6`; falta saber si se integra ahí o en otra rama | Confirmar rama/PR de integración | **ABIERTO** |
| **B-3** | PostgreSQL migrado para RLS | Sin BD, Cloud solo prueba Vitest sin aislamiento real | Contenedor/local con `RUN_DB_TESTS=1` | **ABIERTO** |
| B-4 | Autorización para tocar POS/Caja/NCF/e-CF | Alto riesgo comercial/fiscal | Aprobación explícita por unidad (F4/F5) | PENDIENTE |

## 2. Riesgos técnicos

| ID | Riesgo | Evidencia | Mitigación |
|---|---|---|---|
| R-1 | Pérdida o fuga de datos reales | `data/velo.db` con clientes reales; regla AGENTS | Nunca abrir; bases temporales; no copiar datos a chats/servicios |
| R-2 | Alterar documentos fiscales | NCF/e-CF, secuencias, notas 33/34/43/44 | No tocar sin prueba y aprobación; conservar formatos y trazabilidad |
| R-3 | Migración destructiva | 82 migraciones sobre bases con años | Solo aditivas; probar con `test:suite-upgrade`; respaldo previo |
| R-4 | Divergencia Cloud/Desktop | 164 commits entre `main` y la rama revisada; 20+ worktrees | Fijar rama antes de auditar; no mezclar worktrees |
| R-5 | Checkout Cloud sucio | 49 archivos sin confirmar | No usarlo como fuente; usar rama limpia/worktree |
| R-6 | Refactor sobre versión ya publicada | `v1.66.6` existe como tag/release | Cambios en rama nueva; release solo con aprobación del dueño |
| R-7 | Dependencias vulnerables | `npm audit`: 15 (9 altas) en Desktop; Cloud sin auditar | Plan separado; rebuild + compuerta; no `audit fix --force` |
| R-8 | Fecha de negocio en UTC | Corregido en F2: motor `business-dates.js` y `todayStr()` local; 72/72 en verde | Vigilar filtros SQL `date('now','localtime')` en máquinas con zona mal configurada |
| R-9 | Sidebar no es autorización | Visibilidad por rol/flags; backend valida distinto | Probar que introducir ruta/URL no concede acceso |
| R-10 | Trabajo móvil Cloud en curso | Ramas `cloud-movil-t1..t5` (23 nov) | No integrar ni pisar; coordinar con B-1 |
| R-11 | Reglas duplicadas Desktop/Cloud | Ofertas, dinero, precios, fechas en dos bases de código | Corpus de pruebas común; no empaquetar hasta demostrar necesidad |
| R-12 | Pruebas dependientes del entorno | Electron ABI; PostgreSQL; umbrales de tiempo | `npm run rebuild`; contenedor; mediana en pruebas de performance |
| R-13 | Monolitos provocan conflictos | `main.js` 10.767, `database.js` 15.804, `pos/page.tsx` 108 KB | Unidades pequeñas; extracción mecánica; revisar diff |

## 3. Riesgos de proceso

- **R-14.** Auditar una rama y refactorizar otra produce conclusiones falsas. Toda cita debe
  indicar repo + commit.
- **R-15.** Marcar un módulo “completado” por compilar. El criterio exige pruebas y flujo de
  integración.
- **R-16.** Cambiar la forma de respuestas IPC/API “por limpieza”. El renderer y la web dependen
  de `{ ok, data|error }` y de los contratos actuales.
- **R-17.** Igualar Cloud y Desktop implementando funciones nuevas. Esta misión no desarrolla
  funcionalidad comercial.

## 4. Condiciones de parada

Detener la unidad y pedir aprobación si:

- se requiere migración destructiva o reescritura de tabla;
- cambia una regla comercial, fiscal o contable;
- cambia un contrato público (IPC, API, formato de documento);
- se necesita tocar datos reales;
- aparece un riesgo de seguridad importante sin mitigar;
- hay que publicar release, tag o deploy.

## 5. Decisiones pendientes del dueño

1. Rama autorizada de Cloud (B-1).
2. Rama de integración Desktop (B-2).
3. Alcance de la primera unidad de código: fechas (R-8) o contrato IPC/sidebar (F1).
4. Si se corrigen dependencias vulnerables en esta misión o en una rama de release aparte.
