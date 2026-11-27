# Visión general — Velo POS Desktop

[← Volver a CLAUDE.md](../CLAUDE.md) · Relacionados: [Servidor](server-service.md) · [Multi-terminal](multi-terminal-sync.md) · [Flujos documentales](document-workflows.md) · [Clientes empresa](clientes-empresas.md) · [Contabilidad](accounting-module.md) · [Impresión](printing-module.md) · [Release](release-process.md)

Aplicación **Electron** de punto de venta (POS) **offline** para micro-negocios de República Dominicana (tiendas de auto repuestos, etc.). La versión exacta del runtime se consulta en `package.json` (43.8.13 durante C5).

## Stack
- **Electron 43.8.13 en C5** — `contextIsolation: true`, `nodeIntegration: false`; la fuente vigente de la versión es `package.json`.
- **better-sqlite3** — SQLite síncrono, modo WAL, foreign keys ON.
- **Patrón IPC**: el proceso main maneja toda la BD vía `ipcMain.handle()`; el renderer llama vía `contextBridge` → `window.api`.
- **preload.js** — puente seguro; solo se exponen las llamadas IPC de la whitelist.
- **Sistema de migraciones** en `versioning.js` — array `MIGRATIONS`, registrado en la tabla `db_migrations`.
- **Patrón repositorio** en `database.js` — objetos `xxxRepo` exportados por dominio.
- **Frontend vanilla JS** — helper `h()` para DOM, `openModal/closeModal`, `toast()`, `fmt()` para moneda. Sin frameworks.

## Convenciones clave
- **Activación de módulos** vía settings: `module_gastos='1'`, `module_contabilidad='1'`, etc., toggleados en `src/js/superadmin.js` (`modsDefs`).
- **Roles**: `admin`, `cajero`, `superadmin`.
- **Contexto RD**: ITBIS 18%, moneda DOP, NCF (comprobantes fiscales), cumplimiento DGII.
- **Preventa multi-terminal**: despacho prepara y reserva; caja cobra y genera la factura; despacho confirma la entrega. Ver [Preventa y Despacho](preventa-despacho.md).
- **Clientes empresariales**: una empresa concentra datos fiscales, crédito e historial; sus representantes identifican quién solicita o recibe sin crear cuentas separadas. Ver [Clientes empresa y representantes](clientes-empresas.md).
- **Numeración documental**: facturas al contado/crédito, cotizaciones, notas de crédito, abonos, recibos, conduces y reportes usan correlativos independientes. Ver [Flujos documentales](document-workflows.md).
- **Alcance operativo**: una instalación puede contener varios negocios aislados y
  varias terminales, sin modelar sucursales. En despliegues multi-terminal,
  **Velo POS Server Service** mantiene un worker SQLite independiente por negocio.

## Normalización de nombres de campo IPC (importante)
La BD a veces usa columnas distintas a lo que espera la UI. Los handlers en `main.js` normalizan:
- `financial_accounts.current_balance` → expuesto como `balance`
- `financial_accounts.active` → expuesto como `is_active` (boolean)
- Tipos de movimiento `deposito`/`retiro` → mostrados como `ingreso`/`egreso`

**Por qué:** mantiene el esquema de BD estable dándole a la UI semántica limpia.
