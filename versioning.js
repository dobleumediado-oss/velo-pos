// ══════════════════════════════════════════════
// versioning.js — Control de versiones y
//                 migraciones automáticas de DB
// Corre SOLO en el main process de Electron
// ══════════════════════════════════════════════

const fs   = require('fs');
const path = require('path');
const { ensureSalespeopleSchema } = require('./src/main/salespeople-repo');
const { ensureCheckoutOrdersSchema } = require('./src/main/checkout-orders-repo');
const { ensureSaleCorrectionsSchema } = require('./src/main/sale-corrections-repo');
const { repairCancelledPaymentInflation } = require('./lib/pending-invoices');
const { reconcileCashSessionTotals } = require('./lib/cash-session-totals');
const { localDateStr } = require('./lib/dates');
const { repairLegacyNcfData, recoverMalformedNcfEvidence } = require('./lib/ncf-sequences');

// ── Versión centralizada — siempre desde package.json ──
// Nunca hardcodeada aquí. Así package.json es la única fuente de verdad.
const APP_VERSION = require('./package.json').version;

function backupBeforeLegacyNcfNormalization(db, dataDir) {
  const migrationId = '1.35.2-normalize-legacy-ncf';
  const applied = db.prepare(
    'SELECT 1 FROM db_migrations WHERE version=?'
  ).get(migrationId);
  if (applied) return null;

  const hasTable = table => !!db.prepare(
    "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?"
  ).get(table);
  const malformedSales = hasTable('sales') ? db.prepare(`
    SELECT COUNT(*) c FROM sales
    WHERE UPPER(TRIM(COALESCE(ncf,''))) LIKE 'B%' AND length(TRIM(ncf))<>11
  `).get().c : 0;
  const malformedSequences = hasTable('ncf_sequences') ? db.prepare(`
    SELECT COUNT(*) c FROM ncf_sequences
    WHERE type LIKE 'B%' AND (prefix!=type OR from_num>99999999 OR to_num>99999999 OR current>99999999)
  `).get().c : 0;
  if (!malformedSales && !malformedSequences) return null;

  const backupDir = path.join(dataDir, 'backups');
  fs.mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = path.join(backupDir, `velo_pre_ncf_normalization_${stamp}.db`);
  // VACUUM INTO usa la API de SQLite sobre la conexión abierta: incluye WAL y
  // produce un archivo consistente antes de tocar cualquier dato fiscal.
  const escapedPath = backupPath.replace(/'/g, "''");
  db.exec(`VACUUM INTO '${escapedPath}'`);
  console.log('[BACKUP] Respaldo previo a normalización NCF:', path.basename(backupPath));
  return backupPath;
}

function backupBeforeMalformedNcfRecovery(db, dataDir) {
  const migrationId = '1.36.1-recover-malformed-ncf-evidence';
  const applied = db.prepare('SELECT 1 FROM db_migrations WHERE version=?').get(migrationId);
  if (applied) return null;
  const hasAudit = db.prepare(
    "SELECT 1 FROM sqlite_master WHERE type='table' AND name='ncf_normalization_log'"
  ).get();
  if (!hasAudit) return null;
  const affected = db.prepare(`
    SELECT COUNT(*) c FROM ncf_normalization_log
    WHERE reason LIKE 'Normalización NCF serie B:%'
      AND source_table IN ('sales','ncf_log')
      AND field_name IN ('ncf','modifies_ncf')
      AND length(TRIM(old_value))>11
  `).get().c;
  const malformed = ['sales', 'ncf_log'].reduce((total, table) => {
    const exists = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table);
    return total + (exists ? db.prepare(
      `SELECT COUNT(*) c FROM ${table} WHERE length(TRIM(COALESCE(ncf,'')))>11`
    ).get().c : 0);
  }, 0);
  if (!affected && !malformed) return null;

  const backupDir = path.join(dataDir, 'backups');
  fs.mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = path.join(backupDir, `velo_pre_ncf_recovery_${stamp}.db`);
  db.exec(`VACUUM INTO '${backupPath.replace(/'/g, "''")}'`);
  console.log('[BACKUP] Respaldo previo a recuperación NCF:', path.basename(backupPath));
  return backupPath;
}

// Retira de los libros vigentes cualquier asiento de abono cuyo recibo ya fue
// anulado. Algunas instalaciones antiguas alcanzaron a anular el recibo pero no
// el asiento cuando la app se cerró antes de completar el hook contable.
// El documento y sus líneas permanecen para Auditoría; solo dejan de afectar
// balances y reportes, igual que una anulación realizada en la versión actual.
function reconcileCancelledPaymentAccounting(db) {
  const has = table => db.prepare(
    "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?"
  ).get(table);
  if (!has('payments') || !has('accounting_entries') ||
      !has('accounting_entry_lines') || !has('accounting_accounts')) {
    return { voidedEntries: 0, rebuiltAccounts: 0 };
  }

  const resolutionGuard = has('sale_cancellation_payment_lines') &&
    has('sale_cancellation_payment_resolutions') ? `
      AND NOT EXISTS(
        SELECT 1
        FROM sale_cancellation_payment_lines l
        JOIN sale_cancellation_payment_resolutions r ON r.id=l.resolution_id
        JOIN accounting_entries ae
          ON ae.source_module='anulacion_abono_factura'
         AND ae.source_id=r.id AND ae.status='confirmado'
        WHERE l.payment_id=p.id
      )` : '';
  const stale = db.prepare(`
    SELECT e.id,e.source_id,p.document_number_fmt,p.numero_recibo
    FROM accounting_entries e
    JOIN payments p ON p.id=e.source_id
    WHERE e.source_module='abono'
      AND e.status='confirmado'
      AND COALESCE(p.status,'active')='cancelled'
      ${resolutionGuard}
  `).all();

  const voidEntry = db.prepare(`
    UPDATE accounting_entries
    SET status='anulado',reversed_by=NULL,reversal_of=NULL,updated_at=datetime('now')
    WHERE id=?
  `);
  const auditInsert = has('audit_logs') ? db.prepare(`
    INSERT INTO audit_logs(user_id,user_name,action,entity,entity_id,detail)
    VALUES(NULL,'Sistema','asiento_anulado_conciliacion','accounting_entries',?,?)
  `) : null;
  stale.forEach(row => {
    voidEntry.run(row.id);
    auditInsert?.run(
      row.id,
      `Abono anulado ${row.document_number_fmt || row.numero_recibo || '#' + row.source_id}`
    );
  });

  // La columna balance es un cache del mayor. Reconstruirla desde las líneas
  // confirmadas evita residuos contables de cierres inesperados y es idempotente.
  const rebuilt = db.prepare(`
    UPDATE accounting_accounts
    SET balance=COALESCE((
      SELECT ROUND(SUM(l.debit-l.credit),2)
      FROM accounting_entry_lines l
      JOIN accounting_entries e ON e.id=l.entry_id
      WHERE l.account_id=accounting_accounts.id
        AND e.status='confirmado'
        AND e.source_module!='reverso'
    ),0),
    updated_at=datetime('now')
  `).run();
  return { voidedEntries: stale.length, rebuiltAccounts: rebuilt.changes || 0 };
}

// ── Migraciones por versión ───────────────────
// Cada migración corre UNA SOLA VEZ por cliente
// Se registra en la tabla db_migrations
const MIGRATIONS = [
  {
    version: '1.0.0',
    description: 'Esquema inicial',
    run(db) {
      // Ya creado por initDB() — no hacer nada
    }
  },
  {
    version: '1.0.1',
    description: 'Agregar campo address a customers',
    run(db) {
      try {
        db.exec(`ALTER TABLE customers ADD COLUMN address TEXT DEFAULT ''`);
      } catch {}
    }
  },
  {
    version: '1.0.2',
    description: 'Agregar campo description a products',
    run(db) {
      try {
        db.exec(`ALTER TABLE products ADD COLUMN description TEXT DEFAULT ''`);
      } catch {}
    }
  },
  {
    version: '1.0.3',
    description: 'Agregar cash_session_id a payments para cuadre de caja',
    run(db) {
      try {
        db.exec(`ALTER TABLE payments ADD COLUMN cash_session_id INTEGER REFERENCES cash_sessions(id)`);
      } catch {}
    }
  },
  {
    version: '1.0.4',
    description: 'Permitir rol superadmin en tabla users',
    run(db) {
      try {
        const currentSchema = db.prepare(
          "SELECT sql FROM sqlite_master WHERE type='table' AND name='users'"
        ).get()?.sql || '';
        if (/superadmin/i.test(currentSchema)) return;
        // SQLite no permite ALTER TABLE para cambiar CHECK constraints
        // Se recrea la tabla con la nueva restricción
        db.exec(`
          CREATE TABLE IF NOT EXISTS users_new (
            id         INTEGER PRIMARY KEY AUTOINCREMENT,
            name       TEXT NOT NULL,
            email      TEXT NOT NULL UNIQUE,
            password   TEXT NOT NULL,
            role       TEXT NOT NULL CHECK(role IN ('admin','cajero','superadmin')),
            avatar     TEXT DEFAULT '',
            active     INTEGER DEFAULT 1,
            created_at TEXT DEFAULT (datetime('now')),
            updated_at TEXT DEFAULT (datetime('now'))
          );
          INSERT INTO users_new SELECT * FROM users;
          DROP TABLE users;
          ALTER TABLE users_new RENAME TO users;
        `);
      } catch(e) {
        console.log('[MIGRATION 1.0.4] Skipped:', e.message);
      }
    }
  },
  {
    version: '1.0.5',
    description: 'Agregar columna ncf a sales y contador ncf_counter en settings',
    run(db) {
      try {
        db.exec(`ALTER TABLE sales ADD COLUMN ncf TEXT DEFAULT ''`);
      } catch {}
      try {
        const maxId = db.prepare(
          `SELECT MAX(id) as m FROM sales WHERE type='factura'`
        ).get()?.m || 0;
        db.prepare(`
          INSERT INTO settings(key,value)
          VALUES('ncf_counter', ?)
          ON CONFLICT(key) DO NOTHING
        `).run(String(maxId));
        db.prepare(`
          UPDATE sales SET ncf = 'B01' || printf('%08d', id)
          WHERE type='factura' AND (ncf IS NULL OR ncf='')
        `).run();
      } catch(e) {
        console.log('[MIGRATION 1.0.5] ncf_counter:', e.message);
      }
    }
  },
  {
    version: '1.0.6',
    description: 'Eliminar tabla users_new huerfana',
    run(db) {
      try {
        db.exec(`DROP TABLE IF EXISTS users_new`);
      } catch {}
    }
  },
  {
    version: '1.0.7',
    description: 'Agregar columna created_at a sales si no existe',
    run(db) {
      try {
        db.exec(`ALTER TABLE sales ADD COLUMN created_at TEXT DEFAULT (datetime('now'))`);
        console.log('[MIGRATION 1.0.7] created_at agregado a sales');
      } catch {}
      try {
        db.exec(`CREATE INDEX IF NOT EXISTS idx_sales_date ON sales(created_at)`);
      } catch {}
      try {
        db.exec(`ALTER TABLE sales ADD COLUMN ncf TEXT DEFAULT ''`);
      } catch {}
    }
  },
  {
    version: '1.0.8',
    description: 'Agregar ncf_counter y password_changed a settings si no existen',
    run(db) {
      try {
        db.prepare(`INSERT INTO settings(key,value) VALUES('ncf_counter','0') ON CONFLICT(key) DO NOTHING`).run();
        db.prepare(`INSERT INTO settings(key,value) VALUES('password_changed','0') ON CONFLICT(key) DO NOTHING`).run();
      } catch(e) {
        console.log('[MIGRATION 1.0.8]', e.message);
      }
    }
  },
  {
    version: '1.0.9',
    description: 'Agregar columna barcode a products para codigo de barras',
    run(db) {
      try {
        db.exec(`ALTER TABLE products ADD COLUMN barcode TEXT DEFAULT ''`);
        db.exec(`CREATE INDEX IF NOT EXISTS idx_products_barcode ON products(barcode)`);
        console.log('[MIGRATION 1.0.9] columna barcode agregada a products');
      } catch {}
    }
  },
  {
    version: '1.1.0',
    description: 'Crear tablas de proveedores y ordenes de compra',
    run(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS suppliers (
          id          INTEGER PRIMARY KEY AUTOINCREMENT,
          name        TEXT NOT NULL,
          contact     TEXT DEFAULT '',
          phone       TEXT DEFAULT '',
          email       TEXT DEFAULT '',
          rnc         TEXT DEFAULT '',
          address     TEXT DEFAULT '',
          notes       TEXT DEFAULT '',
          status      TEXT DEFAULT 'activo',
          created_at  TEXT DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS purchase_orders (
          id           INTEGER PRIMARY KEY AUTOINCREMENT,
          supplier_id  INTEGER REFERENCES suppliers(id),
          supplier_name TEXT DEFAULT '',
          status       TEXT DEFAULT 'pendiente'
                       CHECK(status IN ('pendiente','recibido','parcial','cancelado')),
          subtotal     REAL DEFAULT 0,
          tax_amt      REAL DEFAULT 0,
          total        REAL DEFAULT 0,
          notes        TEXT DEFAULT '',
          user_id      INTEGER REFERENCES users(id),
          cajero       TEXT DEFAULT '',
          received_at  TEXT,
          created_at   TEXT DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS purchase_items (
          id                INTEGER PRIMARY KEY AUTOINCREMENT,
          purchase_order_id INTEGER NOT NULL REFERENCES purchase_orders(id),
          product_id        INTEGER REFERENCES products(id),
          product_code      TEXT DEFAULT '',
          product_name      TEXT NOT NULL,
          unit_cost         REAL NOT NULL DEFAULT 0,
          qty_ordered       INTEGER NOT NULL DEFAULT 0,
          qty_received      INTEGER NOT NULL DEFAULT 0,
          subtotal          REAL DEFAULT 0
        );
      `);
      console.log('[MIGRATION 1.1.0] tablas suppliers y purchase_orders creadas');
    }
  },
  {
    version: '1.1.1',
    description: 'Agregar campo condition a products para productos usados/especiales',
    run(db) {
      try {
        db.exec(`ALTER TABLE products ADD COLUMN condition TEXT DEFAULT 'nuevo'`);
        console.log('[MIGRATION 1.1.1] campo condition agregado a products');
      } catch {}
    }
  },
  {
    version: '1.4.1',
    description: 'Agregar password_changed a users y barcode a products',
    run(db) {
      try {
        db.exec(`ALTER TABLE users ADD COLUMN password_changed TEXT DEFAULT '0'`);
        console.log('[MIGRATION 1.4.1] password_changed agregado a users');
      } catch {}
      try {
        db.exec(`ALTER TABLE products ADD COLUMN barcode TEXT DEFAULT ''`);
        console.log('[MIGRATION 1.4.1] barcode agregado a products');
      } catch {}
    }
  },
  {
    version: '1.4.2',
    description: 'Agregar settings de módulo de etiquetas de código de barras',
    run(db) {
      const ins = db.prepare(`INSERT OR IGNORE INTO settings(key,value) VALUES(?,?)`);
      ins.run('barcode_enabled', '0');
      ins.run('barcode_printer', '');
      ins.run('barcode_design',  '');
      console.log('[MIGRATION 1.4.2] settings de etiquetas agregados');
    }
  },
  {
    // Versiones 1.4.3 → 1.5.2 — solo mejoras de UI, sin cambios de schema.
    // Consolidadas en una sola entrada para no inflar db_migrations con
    // registros que no aportan información útil de base de datos.
    version: '1.5.2',
    description: 'UI: Dashboard Chart.js, WhatsApp, importador IA, updater, barcode designer',
    run(db) {
      console.log('[MIGRATION 1.5.2] UI y funcionalidades consolidadas — sin cambios de schema');
    }
  },
  {
    version: '1.5.3',
    description: 'Agregar fiscal_enabled — negocios sin RNC no ven NCF ni ITBIS',
    run(db) {
      // Si el negocio ya tiene RNC configurado, activar fiscal automáticamente
      // para no romper instalaciones existentes que sí lo usan.
      try {
        const rnc = db.prepare("SELECT value FROM settings WHERE key='biz_rnc'").get();
        const tieneRnc = rnc?.value && rnc.value.trim().length > 0;
        db.prepare(`INSERT OR IGNORE INTO settings(key,value) VALUES('fiscal_enabled',?)`).run(tieneRnc ? '1' : '0');
        console.log(`[MIGRATION 1.5.3] fiscal_enabled=${tieneRnc ? '1 (RNC detectado)' : '0 (sin RNC)'}`);
      } catch(e) {
        console.log('[MIGRATION 1.5.3]', e.message);
      }
    }
  },

  {
    version: '1.5.4',
    description: 'Módulo Gastos y Cuentas por Pagar — tablas, categorías y config',
    run(db) {
      try {
        // Crear tablas si no existen (idempotente)
        db.prepare(`CREATE TABLE IF NOT EXISTS expense_categories (
          id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL,
          parent_id INTEGER REFERENCES expense_categories(id),
          affects_profit INTEGER DEFAULT 1, requires_approval INTEGER DEFAULT 0,
          approval_limit REAL DEFAULT 0, requires_attachment INTEGER DEFAULT 0,
          active INTEGER DEFAULT 1, created_at TEXT DEFAULT (datetime('now')))`).run();

        db.prepare(`CREATE TABLE IF NOT EXISTS expenses (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          type TEXT NOT NULL DEFAULT 'gasto',
          category_id INTEGER REFERENCES expense_categories(id),
          description TEXT NOT NULL, supplier_id INTEGER REFERENCES suppliers(id),
          amount REAL NOT NULL DEFAULT 0, tax_amount REAL DEFAULT 0, discount REAL DEFAULT 0,
          total REAL NOT NULL DEFAULT 0, currency TEXT DEFAULT 'DOP',
          status TEXT DEFAULT 'pendiente',
          payment_method TEXT DEFAULT 'efectivo', payment_source TEXT DEFAULT 'caja',
          cash_session_id INTEGER REFERENCES cash_sessions(id),
          cash_movement_id INTEGER REFERENCES cash_movements(id),
          issue_date TEXT NOT NULL DEFAULT (date('now')), due_date TEXT,
          invoice_number TEXT, ncf TEXT, supplier_rnc TEXT, notes TEXT,
          user_id INTEGER REFERENCES users(id), approved_by INTEGER REFERENCES users(id),
          approved_at TEXT, cancelled_by INTEGER REFERENCES users(id),
          cancel_reason TEXT, cancelled_at TEXT, paid_amount REAL DEFAULT 0,
          created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now')))`).run();

        db.prepare(`CREATE TABLE IF NOT EXISTS expense_payments (
          id INTEGER PRIMARY KEY AUTOINCREMENT, expense_id INTEGER NOT NULL REFERENCES expenses(id),
          amount REAL NOT NULL, payment_method TEXT DEFAULT 'efectivo', payment_source TEXT DEFAULT 'caja',
          cash_session_id INTEGER REFERENCES cash_sessions(id),
          cash_movement_id INTEGER REFERENCES cash_movements(id),
          reference TEXT, notes TEXT, user_id INTEGER REFERENCES users(id),
          status TEXT DEFAULT 'pagado', cancelled_by INTEGER REFERENCES users(id),
          cancel_reason TEXT, created_at TEXT DEFAULT (datetime('now')))`).run();

        db.prepare(`CREATE TABLE IF NOT EXISTS recurring_expenses (
          id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL,
          supplier_id INTEGER REFERENCES suppliers(id),
          category_id INTEGER REFERENCES expense_categories(id),
          amount REAL NOT NULL DEFAULT 0, frequency TEXT DEFAULT 'mensual',
          day_of_period INTEGER DEFAULT 1, next_date TEXT, end_date TEXT,
          payment_method TEXT DEFAULT 'efectivo', payment_source TEXT DEFAULT 'caja',
          requires_approval INTEGER DEFAULT 0, auto_draft INTEGER DEFAULT 1,
          active INTEGER DEFAULT 1, user_id INTEGER REFERENCES users(id),
          created_at TEXT DEFAULT (datetime('now')))`).run();

        db.prepare(`CREATE TABLE IF NOT EXISTS expense_budgets (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          category_id INTEGER REFERENCES expense_categories(id),
          month TEXT NOT NULL, amount REAL NOT NULL DEFAULT 0,
          user_id INTEGER REFERENCES users(id), created_at TEXT DEFAULT (datetime('now')),
          UNIQUE(category_id, month))`).run();

        db.prepare(`CREATE TABLE IF NOT EXISTS expense_config (key TEXT PRIMARY KEY, value TEXT)`).run();

        // Índices
        db.prepare(`CREATE INDEX IF NOT EXISTS idx_expenses_status ON expenses(status)`).run();
        db.prepare(`CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(issue_date)`).run();
        db.prepare(`CREATE INDEX IF NOT EXISTS idx_exp_pay_expense ON expense_payments(expense_id)`).run();

        console.log('[MIGRATION 1.5.4] Módulo de gastos creado');
      } catch(e) {
        console.log('[MIGRATION 1.5.4]', e.message);
      }
    }
  },


  {
    version: '1.5.5',
    description: 'Módulos: Sucursales, Vehículos, Mantenimiento, Envíos, NCF Avanzado + switches',
    run(db) {
      try {
        db.prepare(`CREATE TABLE IF NOT EXISTS branches (
          id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL,
          address TEXT, phone TEXT, manager TEXT, active INTEGER DEFAULT 1,
          created_at TEXT DEFAULT (datetime('now')))`).run();

        db.prepare(`CREATE TABLE IF NOT EXISTS vehicles (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          type TEXT NOT NULL DEFAULT 'carro', brand TEXT NOT NULL, model TEXT NOT NULL,
          year INTEGER, plate TEXT, color TEXT,
          fuel_type TEXT DEFAULT 'gasolina', fuel_grade TEXT DEFAULT 'premium',
          km_per_gallon REAL DEFAULT 35, odometer REAL DEFAULT 0,
          status TEXT DEFAULT 'activo', notes TEXT,
          user_id INTEGER REFERENCES users(id),
          created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now')))`).run();

        db.prepare(`CREATE TABLE IF NOT EXISTS vehicle_maintenance (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          vehicle_id INTEGER NOT NULL REFERENCES vehicles(id),
          type TEXT NOT NULL, description TEXT, odometer_at REAL, next_odometer REAL,
          date_done TEXT NOT NULL DEFAULT (date('now')), next_date TEXT,
          cost REAL DEFAULT 0, workshop TEXT, notes TEXT,
          user_id INTEGER REFERENCES users(id),
          created_at TEXT DEFAULT (datetime('now')))`).run();

        db.prepare(`CREATE TABLE IF NOT EXISTS vehicle_maintenance_types (
          id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL,
          interval_km INTEGER DEFAULT 0, interval_days INTEGER DEFAULT 0,
          active INTEGER DEFAULT 1)`).run();

        db.prepare(`CREATE TABLE IF NOT EXISTS deliveries (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          sale_id INTEGER REFERENCES sales(id), customer_id INTEGER REFERENCES customers(id),
          vehicle_id INTEGER REFERENCES vehicles(id), driver_id INTEGER REFERENCES users(id),
          origin_address TEXT, dest_address TEXT NOT NULL,
          dest_lat REAL, dest_lng REAL, distance_km REAL,
          fuel_used REAL, fuel_cost REAL, delivery_fee REAL DEFAULT 0,
          status TEXT DEFAULT 'pendiente', scheduled_at TEXT, delivered_at TEXT,
          notes TEXT, user_id INTEGER REFERENCES users(id),
          created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now')))`).run();

        db.prepare(`CREATE TABLE IF NOT EXISTS ncf_sequences (
          id INTEGER PRIMARY KEY AUTOINCREMENT, type TEXT NOT NULL, prefix TEXT NOT NULL,
          from_num INTEGER NOT NULL, to_num INTEGER NOT NULL,
          current INTEGER NOT NULL DEFAULT 0, expiry_date TEXT,
          active INTEGER DEFAULT 1, alert_at INTEGER DEFAULT 50,
          created_at TEXT DEFAULT (datetime('now')))`).run();

        db.prepare(`CREATE TABLE IF NOT EXISTS ncf_log (
          id INTEGER PRIMARY KEY AUTOINCREMENT, ncf TEXT NOT NULL, type TEXT NOT NULL,
          sale_id INTEGER REFERENCES sales(id), customer_rnc TEXT,
          issued_at TEXT DEFAULT (datetime('now')))`).run();

        // Switches de módulos — INSERT OR IGNORE para no sobreescribir si ya existen.
        // Si el valor es inválido (no '0' ni '1'), resetear a '0' para evitar UI corrupta.
        const insS = db.prepare("INSERT OR IGNORE INTO settings(key,value) VALUES(?,?)");
        const fixS = db.prepare("UPDATE settings SET value='0' WHERE key=? AND value NOT IN ('0','1')");
        [
          ['module_sucursales','0'], ['module_vehiculos','0'],
          ['module_mantenimiento','0'], ['module_envios','0'],
          ['module_ncf_avanzado','0'], ['module_multi_negocio','0'],
          ['mod_envios_cajero','0'], ['mod_vehiculos_admin','1'],
          ['fuel_price_premium','293'], ['fuel_price_regular','276'],
          ['fuel_price_diesel','239'], ['fuel_last_updated',''], ['ors_api_key',''],
        ].forEach(([k,v]) => { insS.run(k,v); fixS.run(k); });

        console.log('[MIGRATION 1.5.5] Módulos Sucursales/Vehículos/Envíos/NCF creados');
      } catch(e) {
        console.log('[MIGRATION 1.5.5]', e.message);
      }
    }
  },

  // ── MÓDULO CONTABILIDAD Y BANCOS ─────────────────────────────────────────
  {
    version: '1.6.0',
    description: 'Módulo Bancos/Cuentas Financieras — tablas y cuenta Caja General inicial',
    run(db) {
      try {
        db.exec(`
          CREATE TABLE IF NOT EXISTS financial_accounts (
            id              INTEGER PRIMARY KEY AUTOINCREMENT,
            name            TEXT NOT NULL,
            type            TEXT NOT NULL DEFAULT 'caja'
                              CHECK(type IN ('caja','caja_chica','banco','tarjeta','transferencia','otro')),
            bank_name       TEXT DEFAULT '',
            account_number  TEXT DEFAULT '',
            currency        TEXT DEFAULT 'DOP',
            initial_balance REAL DEFAULT 0,
            current_balance REAL DEFAULT 0,
            description     TEXT DEFAULT '',
            active          INTEGER DEFAULT 1,
            user_id         INTEGER REFERENCES users(id),
            notes           TEXT DEFAULT '',
            created_at      TEXT DEFAULT (datetime('now')),
            updated_at      TEXT DEFAULT (datetime('now'))
          );

          CREATE TABLE IF NOT EXISTS financial_movements (
            id                  INTEGER PRIMARY KEY AUTOINCREMENT,
            financial_account_id INTEGER NOT NULL REFERENCES financial_accounts(id),
            type                TEXT NOT NULL
                                  CHECK(type IN ('deposito','retiro','transferencia_in',
                                    'transferencia_out','venta','gasto','abono_recibido',
                                    'pago_proveedor','apertura','ajuste')),
            amount              REAL NOT NULL,
            balance_before      REAL NOT NULL DEFAULT 0,
            balance_after       REAL NOT NULL DEFAULT 0,
            description         TEXT NOT NULL DEFAULT '',
            reference_type      TEXT DEFAULT '',
            reference_id        INTEGER,
            related_account_id  INTEGER REFERENCES financial_accounts(id),
            method              TEXT DEFAULT 'efectivo',
            notes               TEXT DEFAULT '',
            user_id             INTEGER REFERENCES users(id),
            status              TEXT DEFAULT 'activo' CHECK(status IN ('activo','anulado')),
            cancelled_by        INTEGER REFERENCES users(id),
            cancel_reason       TEXT,
            cancelled_at        TEXT,
            created_at          TEXT DEFAULT (datetime('now'))
          );

          CREATE INDEX IF NOT EXISTS idx_fin_mov_account ON financial_movements(financial_account_id);
          CREATE INDEX IF NOT EXISTS idx_fin_mov_type    ON financial_movements(type);
          CREATE INDEX IF NOT EXISTS idx_fin_mov_date    ON financial_movements(created_at);
          CREATE INDEX IF NOT EXISTS idx_fin_mov_ref     ON financial_movements(reference_type, reference_id);
        `);

        // Crear cuenta Caja General inicial si no existe
        const existing = db.prepare("SELECT COUNT(*) as c FROM financial_accounts").get().c;
        if (existing === 0) {
          const openSession = db.prepare("SELECT * FROM cash_sessions WHERE status='open' LIMIT 1").get();
          const currentCash = openSession ? (openSession.open_amount || 0) : 0;
          const r = db.prepare(`
            INSERT INTO financial_accounts(name, type, currency, initial_balance, current_balance, description, active)
            VALUES('Caja General', 'caja', 'DOP', 0, ?, 'Caja principal del negocio', 1)
          `).run(currentCash);
          if (currentCash > 0) {
            db.prepare(`
              INSERT INTO financial_movements(financial_account_id, type, amount, balance_before, balance_after, description)
              VALUES(?, 'apertura', ?, 0, ?, 'Balance inicial de caja')
            `).run(r.lastInsertRowid, currentCash, currentCash);
          }
          db.prepare(`
            INSERT INTO financial_accounts(name, type, currency, initial_balance, current_balance, description, active)
            VALUES('Banco Principal', 'banco', 'DOP', 0, 0, 'Cuenta bancaria principal', 1)
          `).run();
        }

        console.log('[MIGRATION 1.6.0] Módulo Bancos/Cuentas Financieras creado');
      } catch(e) {
        console.error('[MIGRATION 1.6.0]', e.message);
      }
    }
  },

  {
    version: '1.6.1',
    description: 'Módulo Contabilidad — catálogo de cuentas, asientos y configuración',
    run(db) {
      try {
        db.exec(`
          CREATE TABLE IF NOT EXISTS accounting_accounts (
            id          INTEGER PRIMARY KEY AUTOINCREMENT,
            code        TEXT UNIQUE NOT NULL,
            name        TEXT NOT NULL,
            type        TEXT NOT NULL
                          CHECK(type IN ('activo','pasivo','capital','ingreso','costo','gasto','impuesto')),
            subtype     TEXT DEFAULT '',
            parent_id   INTEGER REFERENCES accounting_accounts(id),
            description TEXT DEFAULT '',
            is_summary  INTEGER DEFAULT 0,
            balance     REAL DEFAULT 0,
            active      INTEGER DEFAULT 1,
            created_at  TEXT DEFAULT (datetime('now')),
            updated_at  TEXT DEFAULT (datetime('now'))
          );

          CREATE TABLE IF NOT EXISTS accounting_entries (
            id            INTEGER PRIMARY KEY AUTOINCREMENT,
            number        TEXT UNIQUE NOT NULL,
            date          TEXT NOT NULL,
            concept       TEXT NOT NULL,
            reference     TEXT DEFAULT '',
            source_module TEXT DEFAULT '',
            source_id     INTEGER,
            total_debit   REAL NOT NULL DEFAULT 0,
            total_credit  REAL NOT NULL DEFAULT 0,
            status        TEXT DEFAULT 'confirmado'
                            CHECK(status IN ('borrador','confirmado','anulado')),
            notes         TEXT DEFAULT '',
            user_id       INTEGER REFERENCES users(id),
            reversed_by   INTEGER REFERENCES accounting_entries(id),
            reversal_of   INTEGER REFERENCES accounting_entries(id),
            created_at    TEXT DEFAULT (datetime('now')),
            updated_at    TEXT DEFAULT (datetime('now'))
          );

          CREATE TABLE IF NOT EXISTS accounting_entry_lines (
            id          INTEGER PRIMARY KEY AUTOINCREMENT,
            entry_id    INTEGER NOT NULL REFERENCES accounting_entries(id),
            account_id  INTEGER NOT NULL REFERENCES accounting_accounts(id),
            description TEXT DEFAULT '',
            debit       REAL NOT NULL DEFAULT 0,
            credit      REAL NOT NULL DEFAULT 0,
            reference   TEXT DEFAULT '',
            created_at  TEXT DEFAULT (datetime('now'))
          );

          CREATE TABLE IF NOT EXISTS accounting_config (
            key        TEXT PRIMARY KEY,
            account_id INTEGER REFERENCES accounting_accounts(id),
            value      TEXT DEFAULT '',
            description TEXT DEFAULT '',
            updated_at  TEXT DEFAULT (datetime('now'))
          );

          CREATE TABLE IF NOT EXISTS accounting_periods (
            id         INTEGER PRIMARY KEY AUTOINCREMENT,
            name       TEXT NOT NULL,
            date_from  TEXT NOT NULL,
            date_to    TEXT NOT NULL,
            status     TEXT DEFAULT 'abierto' CHECK(status IN ('abierto','cerrado')),
            notes      TEXT DEFAULT '',
            created_at TEXT DEFAULT (datetime('now'))
          );

          CREATE INDEX IF NOT EXISTS idx_acc_entries_date   ON accounting_entries(date);
          CREATE INDEX IF NOT EXISTS idx_acc_entries_module ON accounting_entries(source_module, source_id);
          CREATE INDEX IF NOT EXISTS idx_acc_lines_entry    ON accounting_entry_lines(entry_id);
          CREATE INDEX IF NOT EXISTS idx_acc_lines_account  ON accounting_entry_lines(account_id);
          CREATE INDEX IF NOT EXISTS idx_acc_accounts_code  ON accounting_accounts(code);
          CREATE INDEX IF NOT EXISTS idx_acc_accounts_type  ON accounting_accounts(type);
        `);

        console.log('[MIGRATION 1.6.1] Módulo Contabilidad — tablas creadas');
      } catch(e) {
        console.error('[MIGRATION 1.6.1]', e.message);
      }
    }
  },

  {
    version: '1.6.2',
    description: 'Catálogo de cuentas inicial y mapeo contable para RD',
    run(db) {
      try {
        seedAccountingCatalog(db);
        console.log('[MIGRATION 1.6.2] Catálogo de cuentas y configuración contable creados');
      } catch(e) {
        console.error('[MIGRATION 1.6.2]', e.message);
      }
    }
  },
  {
    version: '1.6.3',
    description: 'Agregar module_contabilidad a settings',
    run(db) {
      try {
        const ins = db.prepare(`INSERT OR IGNORE INTO settings(key,value) VALUES(?,?)`);
        ins.run('module_contabilidad', '0');
        console.log('[MIGRATION 1.6.3] module_contabilidad agregado a settings');
      } catch(e) {
        console.error('[MIGRATION 1.6.3]', e.message);
      }
    }
  },

  {
    version: '1.6.4',
    description: 'Permisos por rol para cada módulo',
    run(db) {
      try {
        const ins = db.prepare(`INSERT OR IGNORE INTO settings(key,value) VALUES(?,?)`);
        // Por defecto todos los módulos son solo admin.
        // module_envios mantiene acceso cajero para compatibilidad con versiones anteriores.
        ins.run('module_gastos_roles',        'admin');
        ins.run('module_contabilidad_roles',  'admin');
        ins.run('barcode_enabled_roles',      'admin');
        ins.run('module_sucursales_roles',    'admin');
        ins.run('module_vehiculos_roles',     'admin');
        ins.run('module_mantenimiento_roles', 'admin');
        ins.run('module_envios_roles',        'admin,cajero');
        ins.run('module_ncf_avanzado_roles',  'admin');
        ins.run('fiscal_enabled_roles',       'admin');
        console.log('[MIGRATION 1.6.4] Permisos por rol creados');
      } catch(e) {
        console.error('[MIGRATION 1.6.4]', e.message);
      }
    }
  },
  {
    version: '1.6.5',
    description: 'Índices de rendimiento y seguridad adicionales',
    run(db) {
      try {
        // Índices para consultas de crédito y búsqueda de clientes
        db.exec(`
          CREATE INDEX IF NOT EXISTS idx_customers_status
            ON customers(status) WHERE active=1;

          CREATE INDEX IF NOT EXISTS idx_customers_balance
            ON customers(balance) WHERE active=1 AND balance > 0;

          CREATE INDEX IF NOT EXISTS idx_sales_customer_status
            ON sales(customer_id, status);

          CREATE INDEX IF NOT EXISTS idx_cash_user_status
            ON cash_sessions(user_id, status);

          CREATE INDEX IF NOT EXISTS idx_payments_date
            ON payments(created_at);

          CREATE INDEX IF NOT EXISTS idx_inv_movements_date
            ON inventory_movements(created_at);

          CREATE INDEX IF NOT EXISTS idx_audit_entity_ref
            ON audit_logs(entity, entity_id);
        `);
        console.log('[MIGRATION 1.6.5] Índices adicionales creados');
      } catch(e) {
        console.error('[MIGRATION 1.6.5]', e.message);
      }
    }
  },
  {
    version: '1.6.6',
    description: 'Índice de auditoría por entidad y referencia',
    run(db) {
      try {
        db.exec(`
          CREATE INDEX IF NOT EXISTS idx_audit_entity_ref
            ON audit_logs(entity, entity_id);
        `);
        console.log('[MIGRATION 1.6.6] Índice audit_entity_ref creado');
      } catch(e) {
        console.error('[MIGRATION 1.6.6]', e.message);
      }
    }
  },
  {
    version: '1.9.0',
    description: 'Corrige aviso de cambio de contraseña obligatorio que se disparaba siempre por un bug de lectura — marcar usuarios existentes como ya cambiada para no interrumpirlos de golpe',
    run(db) {
      try {
        // users.password_changed ya existe desde la migración 1.4.1, pero un bug
        // en el frontend nunca lo leía correctamente, así que en la práctica
        // nunca se actualizaba. Al corregir esa lectura, todo usuario existente
        // se vería forzado a cambiar contraseña en su próximo login.
        // Solo aplicar el backfill si el negocio ya tiene actividad real
        // (ventas registradas) — así no afecta una instalación recién
        // sembrada, donde admin/cajero SÍ deben cambiar su clave por defecto.
        const tieneVentas = db.prepare('SELECT COUNT(*) as c FROM sales').get().c > 0;
        if (tieneVentas) {
          db.prepare(`UPDATE users SET password_changed='1' WHERE password_changed IS NULL OR password_changed='0'`).run();
          console.log('[MIGRATION 1.9.0] Usuarios existentes marcados como password_changed=1');
        } else {
          console.log('[MIGRATION 1.9.0] Instalación nueva sin ventas — no se aplica backfill');
        }
      } catch(e) {
        console.error('[MIGRATION 1.9.0]', e.message);
      }
    }
  },
  {
    version: '1.9.6',
    description: 'Corrige nombre del cliente FRANCISCO ORTIZ → FRANCISCO YSAC ORTIZ ROSARIO',
    run(db) {
      try {
        const result = db.prepare(`
          UPDATE customers
          SET name = 'FRANCISCO YSAC ORTIZ ROSARIO'
          WHERE name = 'FRANCISCO ORTIZ'
            AND phone = '809-912-1199'
        `).run();
        if (result.changes > 0) {
          console.log('[MIGRATION 1.9.6] Cliente FRANCISCO ORTIZ renombrado a FRANCISCO YSAC ORTIZ ROSARIO');
        } else {
          console.log('[MIGRATION 1.9.6] Cliente ya tiene el nombre correcto o no existe — sin cambios');
        }
      } catch(e) {
        console.error('[MIGRATION 1.9.6]', e.message);
      }
    }
  },
  {
    version: '1.10.9',
    description: 'Repara catálogo contable vacío (re-siembra idempotente del plan de cuentas)',
    run(db) {
      try {
        // Algunas instalaciones quedaron con el catálogo contable vacío
        // (p.ej. tras "Resetear Datos", que borraba accounting_accounts sin
        // volver a sembrarlo, y como 1.6.2 ya figuraba aplicada no se regeneraba).
        // Esto lo reconstruye de forma idempotente: INSERT OR IGNORE, no duplica
        // ni borra, y NO toca datos importados (productos/ventas/clientes están
        // en otras tablas). En una instalación sana es un no-op.
        const before = db.prepare('SELECT COUNT(*) c FROM accounting_accounts').get().c;
        seedAccountingCatalog(db);
        const after = db.prepare('SELECT COUNT(*) c FROM accounting_accounts').get().c;
        console.log(`[MIGRATION 1.10.9] Catálogo contable: ${before} → ${after} cuentas`);
      } catch(e) {
        console.error('[MIGRATION 1.10.9]', e.message);
      }
    }
  },
  {
    version: '1.10.10',
    description: 'Módulo de Conduce / Nota de Entrega (delivery_notes) — documento de entrega, NO fiscal',
    run(db) {
      try {
        // Conduce = nota de entrega/despacho. NO es factura, NO genera NCF ni ITBIS,
        // NO crea cuenta por cobrar y (por decisión de arquitectura) NO mueve inventario
        // por sí mismo: el stock sale en la FACTURA, como en todo el sistema. El conduce
        // documenta la entrega y puede enlazarse a una factura para trazabilidad.
        // Arquitectura single-almacén (el inventario es global): sin warehouse_id.
        db.exec(`
          CREATE TABLE IF NOT EXISTS delivery_notes (
            id                  INTEGER PRIMARY KEY AUTOINCREMENT,
            number              TEXT UNIQUE NOT NULL,
            customer_id         INTEGER REFERENCES customers(id),
            customer_name       TEXT DEFAULT 'Consumidor Final',
            customer_rnc        TEXT DEFAULT '',
            branch_id           INTEGER REFERENCES branches(id),
            source_type         TEXT DEFAULT 'manual'
                                  CHECK(source_type IN ('manual','cotizacion','factura')),
            source_id           INTEGER,
            status              TEXT DEFAULT 'borrador'
                                  CHECK(status IN ('borrador','preparado','despachado','entregado','parcial','facturado','anulado','devuelto')),
            issue_date          TEXT DEFAULT (date('now','localtime')),
            dispatch_date       TEXT,
            received_date       TEXT,
            delivery_address    TEXT DEFAULT '',
            driver_name         TEXT DEFAULT '',
            vehicle_plate       TEXT DEFAULT '',
            received_by_name    TEXT DEFAULT '',
            received_by_document TEXT DEFAULT '',
            notes               TEXT DEFAULT '',
            invoice_id          INTEGER REFERENCES sales(id),
            created_by          INTEGER REFERENCES users(id),
            dispatched_by       INTEGER REFERENCES users(id),
            received_by_user_id INTEGER REFERENCES users(id),
            cancelled_by        INTEGER REFERENCES users(id),
            cancellation_reason TEXT DEFAULT '',
            created_at          TEXT DEFAULT (datetime('now','localtime')),
            updated_at          TEXT DEFAULT (datetime('now','localtime'))
          );

          CREATE TABLE IF NOT EXISTS delivery_note_items (
            id               INTEGER PRIMARY KEY AUTOINCREMENT,
            delivery_note_id INTEGER NOT NULL REFERENCES delivery_notes(id),
            product_id       INTEGER REFERENCES products(id),
            sku              TEXT DEFAULT '',
            description      TEXT NOT NULL,
            unit             TEXT DEFAULT 'und',
            requested_qty    REAL NOT NULL DEFAULT 0,
            delivered_qty    REAL NOT NULL DEFAULT 0,
            pending_qty      REAL NOT NULL DEFAULT 0,
            lot_number       TEXT DEFAULT '',
            serial_number    TEXT DEFAULT '',
            notes            TEXT DEFAULT '',
            created_at       TEXT DEFAULT (datetime('now','localtime')),
            updated_at       TEXT DEFAULT (datetime('now','localtime'))
          );

          CREATE TABLE IF NOT EXISTS delivery_note_invoice_links (
            id                    INTEGER PRIMARY KEY AUTOINCREMENT,
            delivery_note_id      INTEGER NOT NULL REFERENCES delivery_notes(id),
            delivery_note_item_id INTEGER REFERENCES delivery_note_items(id),
            invoice_id            INTEGER NOT NULL REFERENCES sales(id),
            product_id            INTEGER REFERENCES products(id),
            qty_linked            REAL NOT NULL DEFAULT 0,
            created_at            TEXT DEFAULT (datetime('now','localtime'))
          );

          CREATE INDEX IF NOT EXISTS idx_dn_status    ON delivery_notes(status);
          CREATE INDEX IF NOT EXISTS idx_dn_customer  ON delivery_notes(customer_id);
          CREATE INDEX IF NOT EXISTS idx_dn_source    ON delivery_notes(source_type, source_id);
          CREATE INDEX IF NOT EXISTS idx_dn_invoice   ON delivery_notes(invoice_id);
          CREATE INDEX IF NOT EXISTS idx_dni_note     ON delivery_note_items(delivery_note_id);
          CREATE INDEX IF NOT EXISTS idx_dnl_note     ON delivery_note_invoice_links(delivery_note_id);
          CREATE INDEX IF NOT EXISTS idx_dnl_invoice  ON delivery_note_invoice_links(invoice_id);
        `);

        // Módulo desactivado por defecto + permisos por rol (patrón del sistema).
        const ins = db.prepare(`INSERT OR IGNORE INTO settings(key,value) VALUES(?,?)`);
        ins.run('module_conduce',        '0');
        ins.run('module_conduce_roles',  'admin');
        // Mostrar precios de referencia en la impresión del conduce: apagado por defecto.
        ins.run('conduce_show_prices',   '0');

        console.log('[MIGRATION 1.10.10] Módulo de Conduce creado (tablas + settings)');
      } catch(e) {
        console.error('[MIGRATION 1.10.10]', e.message);
      }
    }
  },
  {
    version: '1.11.2',
    description: 'Bancos: columna transfer_group para enlazar y anular juntas las dos patas de una transferencia',
    run(db) {
      // Idempotente: PRAGMA para no re-ALTERar si la columna ya existe. Sin try/catch
      // que trague errores — si algo falla, el runner revierte y NO marca la migración
      // como aplicada (reintenta en el próximo arranque, sin dejar estado a medias).
      const cols = db.prepare("PRAGMA table_info(financial_movements)").all().map(c => c.name);
      if (!cols.includes('transfer_group')) {
        db.exec("ALTER TABLE financial_movements ADD COLUMN transfer_group TEXT");
        console.log('[MIGRATION 1.11.2] Columna transfer_group añadida a financial_movements');
      } else {
        console.log('[MIGRATION 1.11.2] transfer_group ya existía — sin cambios');
      }
      db.exec("CREATE INDEX IF NOT EXISTS idx_fin_mov_transfer_group ON financial_movements(transfer_group)");
    }
  },
  {
    version: '1.11.3',
    description: 'Fiscal: ncf_log.modifies_ncf — nota de crédito B04 referencia el NCF de la factura devuelta',
    run(db) {
      // Idempotente (PRAGMA guard). Sin try/catch que trague: si falla, el runner
      // revierte y no marca la migración → reintenta al próximo arranque.
      const cols = db.prepare("PRAGMA table_info(ncf_log)").all().map(c => c.name);
      if (!cols.includes('modifies_ncf')) {
        db.exec("ALTER TABLE ncf_log ADD COLUMN modifies_ncf TEXT");
        console.log('[MIGRATION 1.11.3] Columna modifies_ncf añadida a ncf_log');
      } else {
        console.log('[MIGRATION 1.11.3] modifies_ncf ya existía — sin cambios');
      }
    }
  },
  {
    version: '1.11.4',
    description: 'Fiscal: ncf_log.status/voided_at — marca NCF de factura anulada para el reporte 608',
    run(db) {
      // Idempotente (PRAGMA guard). status por defecto 'emitido' aplica también a
      // las filas existentes. Sin try/catch que trague: si falla, el runner revierte.
      const cols = db.prepare("PRAGMA table_info(ncf_log)").all().map(c => c.name);
      if (!cols.includes('status')) {
        db.exec("ALTER TABLE ncf_log ADD COLUMN status TEXT DEFAULT 'emitido'");
        console.log('[MIGRATION 1.11.4] Columna status añadida a ncf_log');
      }
      if (!cols.includes('voided_at')) {
        db.exec("ALTER TABLE ncf_log ADD COLUMN voided_at TEXT");
        console.log('[MIGRATION 1.11.4] Columna voided_at añadida a ncf_log');
      }
    }
  },
  {
    // NOTA: versión con sufijo a propósito. La rama feat/multi-terminal ya usa el
    // string '1.14.1' para otra migración (terminal_id); el runner compara la
    // versión por igualdad exacta, así que un '1.14.1' pelado se saltearía en las
    // BD que corrieron esa rama. El sufijo garantiza unicidad y que AMBAS apliquen
    // si las ramas se fusionan.
    version: '1.14.1-conciliacion',
    description: 'Bancos: conciliación bancaria — estado de conciliado en movimientos + tabla de líneas de extracto',
    run(db) {
      // Idempotente (PRAGMA guard). Sin try/catch que trague: si falla, el runner
      // revierte y no marca la migración → reintenta al próximo arranque.
      const cols = db.prepare("PRAGMA table_info(financial_movements)").all().map(c => c.name);
      if (!cols.includes('reconciled')) {
        db.exec("ALTER TABLE financial_movements ADD COLUMN reconciled INTEGER DEFAULT 0");
        console.log('[MIGRATION conciliacion] Columna reconciled añadida a financial_movements');
      }
      if (!cols.includes('reconciled_at')) {
        db.exec("ALTER TABLE financial_movements ADD COLUMN reconciled_at TEXT");
        console.log('[MIGRATION conciliacion] Columna reconciled_at añadida a financial_movements');
      }
      // Líneas del extracto bancario importado. amount con signo (+ ingreso, − egreso).
      db.exec(`
        CREATE TABLE IF NOT EXISTS bank_statement_lines (
          id                   INTEGER PRIMARY KEY AUTOINCREMENT,
          financial_account_id INTEGER NOT NULL REFERENCES financial_accounts(id),
          date                 TEXT NOT NULL DEFAULT '',
          description          TEXT NOT NULL DEFAULT '',
          amount               REAL NOT NULL DEFAULT 0,
          bank_ref             TEXT DEFAULT '',
          matched_movement_id  INTEGER REFERENCES financial_movements(id),
          status               TEXT DEFAULT 'pendiente'
                                 CHECK(status IN ('pendiente','conciliado','ignorado')),
          match_type           TEXT DEFAULT '',
          import_batch         TEXT DEFAULT '',
          created_at           TEXT DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_bsl_account ON bank_statement_lines(financial_account_id);
        CREATE INDEX IF NOT EXISTS idx_bsl_status  ON bank_statement_lines(status);
        CREATE INDEX IF NOT EXISTS idx_bsl_ref     ON bank_statement_lines(bank_ref);
      `);
      console.log('[MIGRATION conciliacion] Tabla bank_statement_lines creada');
    }
  },
  {
    // Sufijo a propósito para no colisionar con la serie 1.14.x de feat/multi-terminal
    // (el runner compara la versión por igualdad exacta). Ver nota en 1.14.1-conciliacion.
    version: '1.14.2-activos',
    description: 'Activos fijos: registro de activos + depreciación (línea recta)',
    run(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS fixed_assets (
          id                    INTEGER PRIMARY KEY AUTOINCREMENT,
          name                  TEXT NOT NULL,
          category              TEXT DEFAULT '',
          acquisition_date      TEXT NOT NULL DEFAULT (date('now')),
          cost                  REAL NOT NULL DEFAULT 0,
          salvage_value         REAL NOT NULL DEFAULT 0,
          useful_life_months    INTEGER NOT NULL DEFAULT 60,
          method                TEXT DEFAULT 'linea_recta',
          asset_code            TEXT DEFAULT '1201',
          depreciation_code     TEXT DEFAULT '6119',
          accumulated_code      TEXT DEFAULT '1203',
          accumulated           REAL NOT NULL DEFAULT 0,
          status                TEXT DEFAULT 'activo'
                                  CHECK(status IN ('activo','depreciado','dado_de_baja')),
          expense_id            INTEGER REFERENCES expenses(id),
          notes                 TEXT DEFAULT '',
          disposed_at           TEXT,
          dispose_reason        TEXT,
          created_at            TEXT DEFAULT (datetime('now')),
          updated_at            TEXT DEFAULT (datetime('now'))
        );
        CREATE TABLE IF NOT EXISTS depreciation_entries (
          id                  INTEGER PRIMARY KEY AUTOINCREMENT,
          fixed_asset_id      INTEGER NOT NULL REFERENCES fixed_assets(id),
          period              TEXT NOT NULL,
          amount              REAL NOT NULL DEFAULT 0,
          accounting_entry_id INTEGER,
          created_at          TEXT DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_fa_status ON fixed_assets(status);
        CREATE INDEX IF NOT EXISTS idx_dep_asset ON depreciation_entries(fixed_asset_id);
        CREATE UNIQUE INDEX IF NOT EXISTS idx_dep_asset_period ON depreciation_entries(fixed_asset_id, period);
      `);
      console.log('[MIGRATION activos] Tablas fixed_assets y depreciation_entries creadas');
    }
  },
  {
    version: '1.14.1',
    description: 'Multi-terminal: terminal_id en cash_sessions (caja por terminal)',
    run(db) {
      // Aditiva e idempotente (PRAGMA guard). NULL en filas existentes = compatible:
      // getOpen(terminalId) trata las sesiones legacy sin terminal_id como propias,
      // así NO se pierde ninguna caja abierta al actualizar. No toca montos ni cuadre.
      const cols = db.prepare("PRAGMA table_info(cash_sessions)").all().map(c => c.name);
      if (!cols.includes('terminal_id')) {
        db.exec("ALTER TABLE cash_sessions ADD COLUMN terminal_id TEXT");
        console.log('[MIGRATION 1.14.1] Columna terminal_id añadida a cash_sessions');
      }
    }
  },
  {
    version: '1.17.9',
    description: 'Contabilidad: enlazar historial de costo/precio con ajuste de inventario',
    run(db) {
      const cols = db.prepare('PRAGMA table_info(product_price_history)').all().map(c => c.name);
      if (!cols.includes('accounting_entry_id')) {
        db.exec('ALTER TABLE product_price_history ADD COLUMN accounting_entry_id INTEGER DEFAULT NULL');
      }
      if (!cols.includes('accounting_error')) {
        db.exec("ALTER TABLE product_price_history ADD COLUMN accounting_error TEXT DEFAULT ''");
      }
      db.exec('CREATE INDEX IF NOT EXISTS idx_price_hist_accounting ON product_price_history(accounting_entry_id)');
      seedAccountingCatalog(db);
      console.log('[MIGRATION 1.17.9] Historial de precios enlazado a contabilidad');
    }
  },
  {
    version: '1.21.0',
    description: 'Cuentas bancarias: subtipo (Ahorros/Corriente) + enlace venta↔cuenta financiera',
    run(db) {
      // Aditiva e idempotente (guard por PRAGMA). Corre después de que existen
      // financial_accounts (migración 1.6.0) y sales (createTables).
      const addCol = (table, col, def) => {
        const exists = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(table);
        if (!exists) return;
        const cols = db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name);
        if (!cols.includes(col)) {
          db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
          console.log(`[MIGRATION 1.21.0] ${table}.${col} agregada`);
        }
      };
      addCol('financial_accounts', 'account_subtype', "TEXT DEFAULT ''");
      addCol('sales', 'financial_account_id', 'INTEGER DEFAULT NULL');
    }
  },
  {
    version: '1.21.1',
    description: 'Contabilidad: sanear reversos técnicos y reconstruir saldos vigentes',
    run(db) {
      const hasEntries = db.prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='accounting_entries'"
      ).get();
      const hasAccounts = db.prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='accounting_accounts'"
      ).get();
      if (!hasEntries || !hasAccounts) return;

      // Versiones anteriores dejaban los reversos como confirmados e incluso
      // permitían reversar un reverso. Todos son contrapartidas técnicas de
      // operaciones ya anuladas y no deben actuar como asientos independientes.
      db.prepare("UPDATE accounting_entries SET status='anulado' WHERE source_module='reverso'").run();

      // El balance cacheado pudo quedar reactivado por cadenas REVERSO:REVERSO.
      // Se reconstruye desde la única fuente válida: asientos vigentes.
      db.prepare(`
        UPDATE accounting_accounts
        SET balance=COALESCE((
          SELECT SUM(l.debit-l.credit)
          FROM accounting_entry_lines l
          JOIN accounting_entries e ON e.id=l.entry_id
          WHERE l.account_id=accounting_accounts.id
            AND e.status='confirmado'
            AND e.source_module!='reverso'
        ),0), updated_at=datetime('now')
      `).run();
      console.log('[MIGRATION 1.21.1] Reversos saneados y saldos contables reconstruidos');
    }
  },
  {
    version: '1.21.2',
    description: 'Contabilidad simple: eliminar asientos de reverso heredados',
    run(db) {
      const hasEntries = db.prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='accounting_entries'"
      ).get();
      const hasLines = db.prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='accounting_entry_lines'"
      ).get();
      const hasAccounts = db.prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='accounting_accounts'"
      ).get();
      if (!hasEntries || !hasLines || !hasAccounts) return;

      // Asegurar que todo asiento que alguna vez fue objeto de un reverso quede
      // anulado antes de retirar las contrapartidas técnicas antiguas.
      db.prepare(`
        UPDATE accounting_entries SET status='anulado'
        WHERE id IN (
          SELECT reversal_of FROM accounting_entries
          WHERE source_module='reverso' AND reversal_of IS NOT NULL
        )
      `).run();

      // Romper enlaces autorreferenciales, borrar detalle y finalmente cabeceras.
      db.prepare('UPDATE accounting_entries SET reversed_by=NULL,reversal_of=NULL').run();
      db.prepare(`DELETE FROM accounting_entry_lines
                  WHERE entry_id IN (SELECT id FROM accounting_entries WHERE source_module='reverso')`).run();
      const removed = db.prepare("DELETE FROM accounting_entries WHERE source_module='reverso'").run().changes;

      db.prepare(`
        UPDATE accounting_accounts
        SET balance=COALESCE((
          SELECT SUM(l.debit-l.credit)
          FROM accounting_entry_lines l
          JOIN accounting_entries e ON e.id=l.entry_id
          WHERE l.account_id=accounting_accounts.id AND e.status='confirmado'
        ),0),updated_at=datetime('now')
      `).run();
      console.log(`[MIGRATION 1.21.2] ${removed} reverso(s) eliminado(s); saldos reconstruidos`);
    }
  },
  {
    version: '1.21.3',
    description: 'Ventas multimoneda y detalle profesional de pagos con tarjeta',
    run(db) {
      const exists = db.prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='sales'"
      ).get();
      if (!exists) return;
      const addCol = (name, definition) => {
        const cols = db.prepare('PRAGMA table_info(sales)').all().map(c => c.name);
        if (!cols.includes(name)) db.exec(`ALTER TABLE sales ADD COLUMN ${name} ${definition}`);
      };
      addCol('payment_currency', "TEXT DEFAULT 'DOP'");
      addCol('exchange_rate', 'REAL DEFAULT 1');
      addCol('account_amount', 'REAL DEFAULT 0');
      addCol('card_brand', "TEXT DEFAULT ''");
      addCol('card_last4', "TEXT DEFAULT ''");
      addCol('payment_reference', "TEXT DEFAULT ''");
      console.log('[MIGRATION 1.21.3] Moneda y datos de tarjeta agregados a ventas');
    }
  },
  {
    version: '1.21.4',
    description: 'Perfiles universales de impresión y soporte 2Connect 2C-LP427B de 108mm/203dpi',
    run(db) {
      const insert = db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO NOTHING');
      [
        ['printer_profile', ''], ['printer_width_mm', '80'], ['printer_dpi', '203'],
        ['barcode_printer_profile', ''], ['barcode_media_width_mm', '100'],
        ['barcode_printer_dpi', '203'], ['barcode_media_mode', 'gap'],
      ].forEach(([key, value]) => insert.run(key, value));
      console.log('[MIGRATION 1.21.4] Perfiles universales de impresión agregados');
    }
  },
  {
    version: '1.22.0',
    description: 'Módulo profesional de vendedores, comisiones, viáticos y nómina',
    run(db) {
      ensureSalespeopleSchema(db);
      const insert = db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO NOTHING');
      insert.run('module_vendedores', '1');
      insert.run('module_vendedores_roles', 'admin');
      console.log('[MIGRATION 1.22.0] Vendedores, comisiones, viáticos y nómina creados');
    }
  },
  {
    version: '1.24.1',
    description: 'Conservar el saldo individual de facturas históricas pendientes',
    run(db) {
      const cols = db.prepare('PRAGMA table_info(sales)').all().map(c => c.name);
      if (!cols.includes('source_balance')) {
        db.exec('ALTER TABLE sales ADD COLUMN source_balance REAL DEFAULT NULL');
      }
      db.exec('CREATE INDEX IF NOT EXISTS idx_payments_sale ON payments(sale_id)');
      console.log('[MIGRATION 1.24.1] Saldo individual de facturas históricas habilitado');
    }
  },
  {
    version: '1.25.0',
    description: 'Preventa y despacho con órdenes de cobro compartidas entre terminales',
    run(db) {
      ensureCheckoutOrdersSchema(db);
      const insert = db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO NOTHING');
      insert.run('checkout_reservation_minutes', '30');
      insert.run('checkout_notifications_sound', '1');
      insert.run('module_preventa', '1');
      insert.run('module_preventa_roles', 'admin,cajero');
      console.log('[MIGRATION 1.25.0] Órdenes de cobro y reservas de inventario habilitadas');
    }
  },
  {
    version: '1.26.1',
    description: 'Clientes persona/empresa, representantes y snapshots documentales',
    run(db) {
      const addCol = (table, col, def) => {
        const exists = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(table);
        if (!exists) return;
        const cols = db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name);
        if (!cols.includes(col)) db.prepare(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`).run();
      };
      db.exec(`
        CREATE TABLE IF NOT EXISTS customer_contacts (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          customer_id INTEGER NOT NULL REFERENCES customers(id),
          name TEXT NOT NULL, document TEXT DEFAULT '', role TEXT DEFAULT '',
          phone TEXT DEFAULT '', email TEXT DEFAULT '', is_primary INTEGER DEFAULT 0,
          can_order INTEGER DEFAULT 1, can_receive INTEGER DEFAULT 1,
          can_receive_invoices INTEGER DEFAULT 1, active INTEGER DEFAULT 1,
          created_at TEXT DEFAULT (datetime('now','localtime')),
          updated_at TEXT DEFAULT (datetime('now','localtime'))
        );
        CREATE INDEX IF NOT EXISTS idx_customer_contacts_customer ON customer_contacts(customer_id,active);
        CREATE INDEX IF NOT EXISTS idx_customer_contacts_name ON customer_contacts(name) WHERE active=1;
        CREATE UNIQUE INDEX IF NOT EXISTS idx_customer_contacts_primary
          ON customer_contacts(customer_id) WHERE active=1 AND is_primary=1;
      `);
      [
        ['customer_type', "TEXT DEFAULT 'person'"], ['trade_name', "TEXT DEFAULT ''"],
        ['billing_email', "TEXT DEFAULT ''"], ['preferred_price_mode', "TEXT DEFAULT 'retail'"],
        ['notes', "TEXT DEFAULT ''"],
      ].forEach(([c,d]) => addCol('customers', c, d));
      const snapshots = [
        ['customer_type', "TEXT DEFAULT 'person'"], ['customer_trade_name', "TEXT DEFAULT ''"],
        ['customer_address', "TEXT DEFAULT ''"], ['customer_phone', "TEXT DEFAULT ''"],
        ['customer_email', "TEXT DEFAULT ''"], ['customer_contact_id', 'INTEGER'],
        ['customer_contact_name', "TEXT DEFAULT ''"], ['customer_contact_document', "TEXT DEFAULT ''"],
        ['customer_contact_role', "TEXT DEFAULT ''"], ['customer_contact_phone', "TEXT DEFAULT ''"],
        ['customer_contact_email', "TEXT DEFAULT ''"],
      ];
      snapshots.forEach(([c,d]) => addCol('sales', c, d));
      [['customer_contact_id','INTEGER'],['customer_contact_name',"TEXT DEFAULT ''"],
       ['customer_contact_document',"TEXT DEFAULT ''"],['customer_contact_role',"TEXT DEFAULT ''"],
       ['customer_contact_phone',"TEXT DEFAULT ''"],['customer_contact_email',"TEXT DEFAULT ''"]]
        .forEach(([c,d]) => addCol('payments', c, d));
      db.exec('CREATE INDEX IF NOT EXISTS idx_payments_customer_contact ON payments(customer_contact_id)');
      ensureCheckoutOrdersSchema(db);
      [['customer_contact_id','INTEGER'],['customer_contact_name',"TEXT DEFAULT ''"],
       ['customer_contact_role',"TEXT DEFAULT ''"],['customer_contact_phone',"TEXT DEFAULT ''"]]
        .forEach(([c,d]) => addCol('deliveries', c, d));
      [['customer_contact_id','INTEGER'],['customer_contact_name',"TEXT DEFAULT ''"],
       ['customer_contact_document',"TEXT DEFAULT ''"],['customer_contact_role',"TEXT DEFAULT ''"],
       ['customer_contact_phone',"TEXT DEFAULT ''"],['customer_contact_email',"TEXT DEFAULT ''"],
       ['customer_branch_id','INTEGER'],['customer_branch_name',"TEXT DEFAULT ''"],
       ['customer_branch_code',"TEXT DEFAULT ''"],['customer_branch_address',"TEXT DEFAULT ''"],
       ['customer_branch_phone',"TEXT DEFAULT ''"]]
        .forEach(([c,d]) => addCol('delivery_notes', c, d));
      console.log('[MIGRATION 1.26.1] Empresas, representantes y snapshots habilitados');
    }
  },
  {
    version: '1.28.0',
    description: 'Mejoras integrales de POS: teléfonos múltiples, cargos, conversión USD y fecha documental',
    run(db) {
      const addCol = (table, col, def) => {
        const exists = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(table);
        if (!exists) return;
        const cols = db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name);
        if (!cols.includes(col)) db.prepare(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`).run();
      };
      db.exec(`
        CREATE TABLE IF NOT EXISTS customer_phones (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
          phone_type TEXT NOT NULL DEFAULT 'telefono'
            CHECK(phone_type IN ('telefono','celular','flota')),
          phone TEXT NOT NULL,is_primary INTEGER NOT NULL DEFAULT 0,
          active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT DEFAULT (datetime('now','localtime')),
          updated_at TEXT DEFAULT (datetime('now','localtime'))
        );
        CREATE INDEX IF NOT EXISTS idx_customer_phones_customer ON customer_phones(customer_id,active);
        CREATE INDEX IF NOT EXISTS idx_customer_phones_phone ON customer_phones(phone) WHERE active=1;
        CREATE UNIQUE INDEX IF NOT EXISTS idx_customer_phones_primary
          ON customer_phones(customer_id) WHERE active=1 AND is_primary=1;
        CREATE TABLE IF NOT EXISTS sale_charges (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          sale_id INTEGER NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
          description TEXT NOT NULL,amount REAL NOT NULL CHECK(amount >= 0),
          created_at TEXT DEFAULT (datetime('now','localtime'))
        );
        CREATE INDEX IF NOT EXISTS idx_sale_charges_sale ON sale_charges(sale_id);
      `);
      addCol('sales', 'customer_phone_type', "TEXT DEFAULT 'telefono'");
      addCol('sales', 'additional_charges_total', 'REAL DEFAULT 0');
      addCol('sales', 'display_currency', "TEXT DEFAULT 'DOP'");
      addCol('sales', 'display_exchange_rate', 'REAL DEFAULT 1');
      addCol('sales', 'display_amount', 'REAL DEFAULT 0');
      db.prepare(`
        INSERT INTO customer_phones(customer_id,phone_type,phone,is_primary)
        SELECT c.id,'telefono',TRIM(c.phone),1 FROM customers c
        WHERE TRIM(COALESCE(c.phone,''))<>''
          AND NOT EXISTS (SELECT 1 FROM customer_phones p WHERE p.customer_id=c.id AND p.active=1)
      `).run();
      const insert = db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO NOTHING');
      insert.run('printer_destinations', '[]');
      console.log('[MIGRATION 1.28.0] Flujos avanzados de venta habilitados');
    }
  },
  {
    version: '1.30.0-sale-corrections',
    description: 'Corrección controlada de facturas: fechas separadas, permisos e historial inmutable',
    run(db) {
      ensureSaleCorrectionsSchema(db);
      console.log('[MIGRATION 1.30.0-sale-corrections] Correcciones controladas habilitadas');
    }
  },
  {
    version: '1.30.0-product-corrections',
    description: 'Corrección de productos: notas de crédito, facturas complementarias y documentos enlazados',
    run(db) {
      ensureSaleCorrectionsSchema(db);
      console.log('[MIGRATION 1.30.0-product-corrections] Corrección de productos habilitada');
    }
  },
  {
    version: '1.32.1-payment-allocations',
    description: 'Distribución de un recibo de abono entre múltiples facturas',
    run(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS payment_allocations (
          id                     INTEGER PRIMARY KEY AUTOINCREMENT,
          payment_id             INTEGER NOT NULL REFERENCES payments(id),
          sale_id                INTEGER NOT NULL REFERENCES sales(id),
          amount                 REAL NOT NULL CHECK(amount > 0),
          invoice_balance_before REAL NOT NULL DEFAULT 0,
          invoice_balance_after  REAL NOT NULL DEFAULT 0,
          created_at             TEXT DEFAULT (datetime('now','localtime')),
          UNIQUE(payment_id, sale_id)
        );
        CREATE INDEX IF NOT EXISTS idx_payment_allocations_payment
          ON payment_allocations(payment_id);
        CREATE INDEX IF NOT EXISTS idx_payment_allocations_sale
          ON payment_allocations(sale_id);
      `);
      console.log('[MIGRATION 1.32.1-payment-allocations] Abonos multi-factura habilitados');
    }
  },
  {
    version: '1.34.1-reconcile-cancelled-payments',
    description: 'Reconciliar balances inflados por abonos anulados',
    run(db) {
      const repairs = repairCancelledPaymentInflation(db);
      repairs.forEach(repair => {
        console.log(
          `[MIGRATION 1.34.1] CxC reparada: ${repair.customerName || '#' + repair.customerId} ` +
          `${repair.previousBalance.toFixed(2)} → ${repair.repairedBalance.toFixed(2)} ` +
          `(${repair.cancelledCount} abono(s) anulado(s))`
        );
      });
      console.log(
        `[MIGRATION 1.34.1] ${repairs.length} balance(s) conciliado(s) desde documentos vigentes`
      );
    }
  },
  {
    version: '1.34.2-reconcile-cash-session-totals',
    description: 'Recalcular totales de caja desde facturas vigentes',
    run(db) {
      const result = reconcileCashSessionTotals(db);
      result.repairs.forEach(repair => {
        console.log(
          `[MIGRATION 1.34.2] Caja #${repair.sessionId}: ` +
          `${repair.previousTotal.toFixed(2)} (${repair.previousCount}) → ` +
          `${repair.repairedTotal.toFixed(2)} (${repair.repairedCount})`
        );
      });
      console.log(
        `[MIGRATION 1.34.2] ${result.repaired}/${result.checked} sesión(es) conciliada(s)`
      );
    }
  },
  {
    version: '1.34.3-reconcile-cancelled-payment-accounting',
    description: 'Retirar de libros los asientos residuales de abonos anulados',
    run(db) {
      const result = reconcileCancelledPaymentAccounting(db);
      console.log(
        `[MIGRATION 1.34.3] ${result.voidedEntries} asiento(s) de abono anulado retirado(s); ` +
        `${result.rebuiltAccounts} cuenta(s) reconstruida(s)`
      );
    }
  },
  {
    version: '1.34.4-payment-lifecycle-hardening',
    description: 'Abonos atómicos: caja, bancos, documentos, impresión e índices',
    run(db) {
      const addColumn = (table, column, definition) => {
        const exists = db.prepare(
          "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?"
        ).get(table);
        if (!exists) return;
        const columns = db.prepare(`PRAGMA table_info(${table})`).all().map(row => row.name);
        if (!columns.includes(column)) {
          db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
        }
      };
      addColumn('payments', 'financial_account_id', 'INTEGER');
      addColumn('payments', 'payment_currency', "TEXT DEFAULT 'DOP'");
      addColumn('payments', 'exchange_rate', 'REAL DEFAULT 1');
      addColumn('payments', 'account_amount', 'REAL DEFAULT 0');
      addColumn('payments', 'payment_reference', "TEXT DEFAULT ''");
      addColumn('cash_movements', 'payment_id', 'INTEGER');
      addColumn('print_jobs', 'invalidated_at', 'TEXT');
      addColumn('print_jobs', 'invalidation_reason', "TEXT DEFAULT ''");
      db.exec(`
        CREATE INDEX IF NOT EXISTS idx_payments_status_customer_created
          ON payments(status,customer_id,created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_payments_session_status_created
          ON payments(cash_session_id,status,created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_payments_financial_account
          ON payments(financial_account_id,status);
        CREATE INDEX IF NOT EXISTS idx_cash_movements_payment
          ON cash_movements(payment_id,cash_session_id,type);
        CREATE INDEX IF NOT EXISTS idx_cash_movements_session_created
          ON cash_movements(cash_session_id,created_at,id);
        CREATE INDEX IF NOT EXISTS idx_print_jobs_reference
          ON print_jobs(type,reference_id,created_at DESC);
        UPDATE document_issues
        SET status='cancelled'
        WHERE kind='abono' AND source_type='payment'
          AND EXISTS(
            SELECT 1 FROM payments p
            WHERE CAST(p.id AS TEXT)=document_issues.source_id
              AND COALESCE(p.status,'active')='cancelled'
          );
        UPDATE print_jobs
        SET invalidated_at=COALESCE(invalidated_at,datetime('now','localtime')),
            invalidation_reason=CASE
              WHEN TRIM(COALESCE(invalidation_reason,''))='' THEN 'Abono anulado'
              ELSE invalidation_reason END
        WHERE type IN ('abono','payment')
          AND EXISTS(
            SELECT 1 FROM payments p
            WHERE p.id=print_jobs.reference_id
              AND COALESCE(p.status,'active')='cancelled'
          );
      `);
      console.log('[MIGRATION 1.34.4] Ciclo de vida de abonos reforzado');
    }
  },
  {
    version: '1.35.2-normalize-legacy-ncf',
    description: 'Normalizar NCF serie B y reparar secuencias con el tipo duplicado',
    run(db) {
      const result = repairLegacyNcfData(db);
      console.log(
        `[MIGRATION 1.35.2] NCF normalizados: ${result.sales} factura(s), ` +
        `${result.log} registro(s), ${result.references} referencia(s), ` +
        `${result.sequences} secuencia(s); ${result.conflicts.length} conflicto(s)`
      );
      if (result.conflicts.length) {
        console.warn('[MIGRATION 1.35.2] Conflictos NCF pendientes:', result.conflicts);
      }
    }
  },
  {
    version: '1.36.1-recover-malformed-ncf-evidence',
    description: 'Restaurar evidencia NCF mal formada y recalcular secuencias desde documentos válidos',
    run(db) {
      const result = recoverMalformedNcfEvidence(db);
      console.log(
        `[MIGRATION 1.36.1] Evidencia NCF restaurada: ${result.sales} factura(s), ` +
        `${result.log} registro(s), ${result.references} referencia(s); ` +
        `${result.sequences} secuencia(s) conciliada(s); ${result.conflicts.length} conflicto(s)`
      );
      if (result.conflicts.length) {
        console.warn('[MIGRATION 1.36.1] Conflictos NCF pendientes:', result.conflicts);
      }
    }
  },
  {
    version: '1.38.3-crm-cerebro',
    description: 'CRM Cerebro (F0): tablas base para scoring de clientes, interacciones, etiquetas y enriquecimiento web de productos. Módulo apagado por defecto.',
    run(db) {
      db.exec(`
        -- Caché de scoring RFM+ por cliente. Se recalcula desde sales/payments;
        -- guardar el resultado evita recomputar en cada apertura del panel.
        CREATE TABLE IF NOT EXISTS customer_scores (
          customer_id     INTEGER PRIMARY KEY REFERENCES customers(id) ON DELETE CASCADE,
          recency_days    INTEGER DEFAULT NULL,
          frequency       INTEGER NOT NULL DEFAULT 0,
          monetary        REAL    NOT NULL DEFAULT 0,
          margin          REAL    NOT NULL DEFAULT 0,
          trend           REAL    NOT NULL DEFAULT 0,
          payment_score   REAL    NOT NULL DEFAULT 0,
          rfm_score       INTEGER NOT NULL DEFAULT 0,
          segment         TEXT    NOT NULL DEFAULT 'nuevo',
          computed_at     TEXT    DEFAULT (datetime('now','localtime'))
        );
        CREATE INDEX IF NOT EXISTS idx_customer_scores_segment ON customer_scores(segment);

        -- Bitácora de contactos del CRM (WhatsApp/llamada/nota). Alimenta el
        -- historial de "Contactar hoy" y evita re-contactar al mismo cliente.
        CREATE TABLE IF NOT EXISTS customer_interactions (
          id           INTEGER PRIMARY KEY AUTOINCREMENT,
          customer_id  INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
          kind         TEXT NOT NULL DEFAULT 'nota'
                         CHECK(kind IN ('nota','whatsapp','llamada','visita','recordatorio')),
          reason       TEXT DEFAULT '',
          message      TEXT DEFAULT '',
          user_id      INTEGER REFERENCES users(id),
          created_at   TEXT DEFAULT (datetime('now','localtime'))
        );
        CREATE INDEX IF NOT EXISTS idx_customer_interactions_customer ON customer_interactions(customer_id, created_at);

        -- Etiquetas libres para segmentar clientes a mano, junto al scoring auto.
        CREATE TABLE IF NOT EXISTS crm_tags (
          id     INTEGER PRIMARY KEY AUTOINCREMENT,
          name   TEXT NOT NULL,
          color  TEXT DEFAULT '#0f766e',
          active INTEGER NOT NULL DEFAULT 1
        );
        CREATE UNIQUE INDEX IF NOT EXISTS idx_crm_tags_name ON crm_tags(name) WHERE active=1;
        CREATE TABLE IF NOT EXISTS customer_tag_map (
          customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
          tag_id      INTEGER NOT NULL REFERENCES crm_tags(id) ON DELETE CASCADE,
          PRIMARY KEY (customer_id, tag_id)
        );

        -- Caché offline del enriquecimiento web de productos (código de barras).
        -- Una vez traído de la web, queda local para siempre (patrón banner:getRates).
        CREATE TABLE IF NOT EXISTS product_enrichment (
          product_id  INTEGER PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE,
          source      TEXT DEFAULT '',
          web_name    TEXT DEFAULT '',
          web_brand   TEXT DEFAULT '',
          web_category TEXT DEFAULT '',
          image_url   TEXT DEFAULT '',
          specs_json  TEXT DEFAULT '',
          fetched_at  TEXT DEFAULT (datetime('now','localtime'))
        );
      `);
      console.log('[MIGRATION 1.38.3-crm-cerebro] Tablas base del CRM Cerebro creadas (módulo apagado por defecto)');
    }
  },
  {
    version: '1.38.4-crm-inventory-care',
    description: 'CRM Cerebro F2b: salud física del inventario — atributos de caducidad y mantenimiento por producto, con plantillas por categoría.',
    run(db) {
      const addCol = (table, col, def) => {
        const exists = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(table);
        if (!exists) return;
        const cols = db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name);
        if (!cols.includes(col)) db.prepare(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`).run();
      };
      // Atributos físicos por producto. Opcionales: si quedan en su default, el
      // producto no genera alertas (la mayoría del metal no caduca ni se engrasa).
      addCol('products', 'perishable',        'INTEGER DEFAULT 0');
      addCol('products', 'shelf_life_months', 'INTEGER DEFAULT NULL');
      addCol('products', 'expiry_date',       'TEXT DEFAULT NULL');
      addCol('products', 'care_type',         "TEXT DEFAULT ''");   // '', 'engrasar', 'rotar', 'revisar_carga', 'otro'
      addCol('products', 'care_every_months', 'INTEGER DEFAULT NULL');
      addCol('products', 'last_care_at',      'TEXT DEFAULT NULL');
      addCol('products', 'storage_note',      "TEXT DEFAULT ''");

      // Plantillas por categoría: se configuran una vez y se aplican a todos los
      // productos de esa categoría, para no llenar miles a mano.
      db.exec(`
        CREATE TABLE IF NOT EXISTS crm_category_care (
          category          TEXT PRIMARY KEY,
          perishable        INTEGER DEFAULT 0,
          shelf_life_months INTEGER DEFAULT NULL,
          care_type         TEXT DEFAULT '',
          care_every_months INTEGER DEFAULT NULL,
          storage_note      TEXT DEFAULT '',
          updated_at        TEXT DEFAULT (datetime('now','localtime'))
        );
      `);
      console.log('[MIGRATION 1.38.4-crm-inventory-care] Atributos de caducidad/mantenimiento y plantillas de categoría listos');
    }
  },
  {
    version: '1.40.3-asiento-numero-factura',
    description: 'Los asientos de venta/devolución citan el número visible de la factura (00002386 / FAC-…) en lugar del id técnico de la fila. Solo corrige el texto del concepto y de las líneas; jamás toca montos, cuentas ni fechas.',
    run(db) {
      const has = (t) => db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(t);
      if (!has('accounting_entries') || !has('accounting_entry_lines') || !has('sales')) return;
      const cols = db.prepare('PRAGMA table_info(sales)').all().map(c => c.name);
      if (!cols.includes('numero_factura_fmt') && !cols.includes('document_number_fmt')) return;

      // Número visible de una factura a partir de su fila (nunca el id técnico).
      const invoiceLabel = (saleId) => {
        if (!saleId) return '';
        const s = db.prepare('SELECT numero_factura_fmt,document_number_fmt FROM sales WHERE id=?').get(saleId);
        if (!s) return '';
        return String(s.numero_factura_fmt || '').trim() || String(s.document_number_fmt || '').trim() || '';
      };

      const entries = db.prepare(`
        SELECT id, source_module, source_id, concept
        FROM accounting_entries
        WHERE source_module IN ('venta','devolucion') AND source_id IS NOT NULL
      `).all();

      const updEntry = db.prepare('UPDATE accounting_entries SET concept=? WHERE id=?');
      const updLine  = db.prepare('UPDATE accounting_entry_lines SET description=? WHERE id=?');
      let fixed = 0;

      const tx = db.transaction(() => {
        for (const e of entries) {
          // Token del id técnico realmente presente en el texto. En ventas es el
          // propio source_id; en devoluciones se usó la factura original.
          let token = `#${e.source_id}`;
          let invNo = '';
          if (e.source_module === 'venta') {
            invNo = invoiceLabel(e.source_id);
          } else {
            const ret = db.prepare('SELECT original_sale_id FROM sales WHERE id=?').get(e.source_id);
            const originalId = ret && ret.original_sale_id ? ret.original_sale_id : e.source_id;
            token = `#${originalId}`;
            invNo = invoiceLabel(originalId) || invoiceLabel(e.source_id);
          }
          // Sin número visible confiable, o el texto no contiene el token: no se toca.
          if (!invNo) continue;

          let touched = false;
          const lines = db.prepare('SELECT id,description FROM accounting_entry_lines WHERE entry_id=?').all(e.id);
          for (const l of lines) {
            if (l.description && l.description.includes(token)) {
              updLine.run(l.description.split(token).join(invNo), l.id);
              touched = true;
            }
          }
          if (e.concept && e.concept.includes(token)) {
            updEntry.run(e.concept.split(token).join(invNo), e.id);
            touched = true;
          }
          if (touched) fixed++;
        }
      });
      tx();
      console.log(`[MIGRATION 1.40.3-asiento-numero-factura] Asientos con número de factura corregido: ${fixed}`);
    }
  },
  {
    version: '1.41.0-product-units-serialized',
    description: 'VELO SUITE: inventario serializado (opcional). Agrega products.serialized (default 0) y la tabla product_units para rastrear equipos por IMEI/serial. Aditivo e inerte para auto-repuestos (serialized=0): product_units queda vacía y el flujo de venta no cambia. Lo consume VELO TECH POS (R5).',
    run(db) {
      // Flag por producto: 0 = fungible (stock numérico, auto-repuestos);
      // 1 = serializado (cada unidad se rastrea en product_units, TECH).
      const cols = db.prepare('PRAGMA table_info(products)').all().map(c => c.name);
      if (!cols.includes('serialized')) {
        db.prepare('ALTER TABLE products ADD COLUMN serialized INTEGER DEFAULT 0').run();
      }
      // Cada unidad física de un producto serializado. Para auto-repuestos queda
      // vacía; el stock sigue saliendo del campo numérico products.stock.
      db.exec(`
        CREATE TABLE IF NOT EXISTS product_units (
          id             INTEGER PRIMARY KEY AUTOINCREMENT,
          product_id     INTEGER NOT NULL REFERENCES products(id),
          imei           TEXT,
          serial         TEXT,
          condition      TEXT DEFAULT 'nuevo',       -- nuevo | usado | reacondicionado
          status         TEXT DEFAULT 'en_stock'
                           CHECK(status IN ('en_stock','reservado','vendido','servicio','devuelto')),
          unit_cost      REAL DEFAULT 0,             -- cada equipo tiene su propio costo
          color          TEXT DEFAULT '',
          capacity       TEXT DEFAULT '',
          warranty_until TEXT,
          sale_id        INTEGER REFERENCES sales(id),
          received_at    TEXT DEFAULT (datetime('now','localtime')),
          sold_at        TEXT,
          notes          TEXT DEFAULT ''
        );
        CREATE UNIQUE INDEX IF NOT EXISTS idx_product_units_imei
          ON product_units(imei) WHERE imei IS NOT NULL AND TRIM(imei)<>'';
        CREATE INDEX IF NOT EXISTS idx_product_units_lookup
          ON product_units(product_id, status);
      `);
      console.log('[MIGRATION 1.41.0-product-units-serialized] Inventario serializado listo (apagado por defecto)');
    }
  },
  {
    version: '1.41.0-sale-item-unit-link',
    description: 'VELO SUITE: enlaza cada línea de venta con la unidad serializada vendida (sale_items.product_unit_id). Aditivo: NULL para toda venta fungible existente (auto-repuestos), que no cambia.',
    run(db) {
      const cols = db.prepare('PRAGMA table_info(sale_items)').all().map(c => c.name);
      if (!cols.includes('product_unit_id')) {
        db.prepare('ALTER TABLE sale_items ADD COLUMN product_unit_id INTEGER REFERENCES product_units(id)').run();
      }
      console.log('[MIGRATION 1.41.0-sale-item-unit-link] sale_items.product_unit_id listo');
    }
  },
  {
    version: '1.41.0-service-orders',
    description: 'VELO TECH POS R6: órdenes de servicio y sus partidas. Migración aditiva e inerte para VELO POS.',
    run(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS service_orders (
          id             INTEGER PRIMARY KEY AUTOINCREMENT,
          number         TEXT UNIQUE NOT NULL,
          customer_id    INTEGER REFERENCES customers(id),
          customer_name  TEXT NOT NULL DEFAULT 'Consumidor Final',
          device_desc    TEXT NOT NULL,
          imei           TEXT DEFAULT '',
          problem        TEXT NOT NULL,
          diagnosis      TEXT DEFAULT '',
          quote_amount   REAL NOT NULL DEFAULT 0,
          status         TEXT NOT NULL DEFAULT 'recepcion'
                           CHECK(status IN ('recepcion','diagnostico','presupuesto','aprobado','reparando','listo','entregado','cancelado')),
          technician_id  INTEGER REFERENCES users(id),
          received_by    INTEGER REFERENCES users(id),
          sale_id        INTEGER REFERENCES sales(id),
          approved_at    TEXT,
          delivered_at   TEXT,
          notes          TEXT DEFAULT '',
          created_at     TEXT DEFAULT (datetime('now','localtime')),
          updated_at     TEXT DEFAULT (datetime('now','localtime'))
        );
        CREATE TABLE IF NOT EXISTS service_order_items (
          id               INTEGER PRIMARY KEY AUTOINCREMENT,
          service_order_id INTEGER NOT NULL REFERENCES service_orders(id) ON DELETE CASCADE,
          kind             TEXT NOT NULL CHECK(kind IN ('parte','mano_obra')),
          product_id       INTEGER REFERENCES products(id),
          description      TEXT NOT NULL,
          qty              INTEGER NOT NULL DEFAULT 1,
          unit_price       REAL NOT NULL DEFAULT 0,
          unit_cost        REAL NOT NULL DEFAULT 0,
          taxable          INTEGER NOT NULL DEFAULT 1,
          tax_pct          REAL NOT NULL DEFAULT 18,
          created_at       TEXT DEFAULT (datetime('now','localtime'))
        );
        CREATE INDEX IF NOT EXISTS idx_service_orders_status ON service_orders(status, created_at);
        CREATE INDEX IF NOT EXISTS idx_service_orders_imei ON service_orders(imei);
        CREATE INDEX IF NOT EXISTS idx_service_order_items_order ON service_order_items(service_order_id);
      `);
      console.log('[MIGRATION 1.41.0-service-orders] Órdenes de servicio listas (módulo TECH)');
    }
  },
  {
    version: '1.41.0-trade-in-warranty',
    description: 'VELO TECH POS R7: compra de usados como parte de pago y garantía consultable por IMEI.',
    run(db) {
      const saleCols = db.prepare('PRAGMA table_info(sales)').all().map(c => c.name);
      if (!saleCols.includes('trade_in_amount')) db.prepare('ALTER TABLE sales ADD COLUMN trade_in_amount REAL NOT NULL DEFAULT 0').run();
      if (!saleCols.includes('trade_in_unit_id')) db.prepare('ALTER TABLE sales ADD COLUMN trade_in_unit_id INTEGER REFERENCES product_units(id)').run();
      db.exec(`
        CREATE TABLE IF NOT EXISTS trade_ins (
          id              INTEGER PRIMARY KEY AUTOINCREMENT,
          sale_id         INTEGER UNIQUE NOT NULL REFERENCES sales(id),
          customer_id     INTEGER REFERENCES customers(id),
          product_id      INTEGER NOT NULL REFERENCES products(id),
          product_unit_id INTEGER UNIQUE NOT NULL REFERENCES product_units(id),
          allowance       REAL NOT NULL CHECK(allowance > 0),
          status          TEXT NOT NULL DEFAULT 'aplicado' CHECK(status IN ('aplicado','cancelado')),
          created_by      INTEGER REFERENCES users(id),
          created_at      TEXT DEFAULT (datetime('now','localtime'))
        );
        CREATE INDEX IF NOT EXISTS idx_trade_ins_customer ON trade_ins(customer_id, created_at);
      `);
      console.log('[MIGRATION 1.41.0-trade-in-warranty] Trade-in y garantía por IMEI listos');
    }
  },
  {
    version: '1.42.0-service-workshop',
    description: 'VELO TECH POS: taller profesional con recepción del equipo, trazabilidad, presupuestos versionados, reservas de piezas, control de calidad, técnicos y garantía de reparación.',
    run(db) {
      const addColumn = (table, name, definition) => {
        const cols = db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name);
        if (!cols.includes(name)) db.prepare(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`).run();
      };
      [
        ['product_unit_id', 'INTEGER REFERENCES product_units(id)'],
        ['unit_previous_status', "TEXT DEFAULT ''"],
        ['parent_order_id', 'INTEGER REFERENCES service_orders(id)'],
        ['imei2', "TEXT DEFAULT ''"],
        ['serial', "TEXT DEFAULT ''"],
        ['brand', "TEXT DEFAULT ''"],
        ['model', "TEXT DEFAULT ''"],
        ['device_color', "TEXT DEFAULT ''"],
        ['workflow_status', "TEXT NOT NULL DEFAULT 'recepcion'"],
        ['service_type', "TEXT NOT NULL DEFAULT 'reparacion'"],
        ['priority', "TEXT NOT NULL DEFAULT 'normal'"],
        ['promised_at', 'TEXT'],
        ['intake_condition', "TEXT DEFAULT ''"],
        ['accessories_received', "TEXT DEFAULT '[]'"],
        ['intake_checklist', "TEXT DEFAULT '{}'"],
        ['privacy_consent', 'INTEGER NOT NULL DEFAULT 0'],
        ['approval_version', 'INTEGER NOT NULL DEFAULT 0'],
        ['approved_amount', 'REAL NOT NULL DEFAULT 0'],
        ['approval_method', "TEXT DEFAULT ''"],
        ['approved_by_name', "TEXT DEFAULT ''"],
        ['approval_notes', "TEXT DEFAULT ''"],
        ['quality_checklist', "TEXT DEFAULT '{}'"],
        ['quality_notes', "TEXT DEFAULT ''"],
        ['quality_checked_by', 'INTEGER REFERENCES users(id)'],
        ['quality_checked_at', 'TEXT'],
        ['service_warranty_days', 'INTEGER NOT NULL DEFAULT 0'],
        ['warranty_until', 'TEXT'],
        ['service_technician_id', 'INTEGER'],
      ].forEach(([name, definition]) => addColumn('service_orders', name, definition));
      [
        ['qty_reserved', 'INTEGER NOT NULL DEFAULT 0'],
        ['qty_consumed', 'INTEGER NOT NULL DEFAULT 0'],
        ['reservation_status', "TEXT NOT NULL DEFAULT 'none'"],
      ].forEach(([name, definition]) => addColumn('service_order_items', name, definition));

      db.exec(`
        UPDATE service_orders SET workflow_status=status
          WHERE workflow_status IS NULL OR TRIM(workflow_status)='';
        CREATE TABLE IF NOT EXISTS service_order_events (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          service_order_id INTEGER NOT NULL REFERENCES service_orders(id) ON DELETE CASCADE,
          event_type TEXT NOT NULL, from_status TEXT DEFAULT '', to_status TEXT DEFAULT '',
          title TEXT NOT NULL, detail TEXT DEFAULT '', user_id INTEGER REFERENCES users(id),
          user_name TEXT DEFAULT '', created_at TEXT DEFAULT (datetime('now','localtime'))
        );
        CREATE TABLE IF NOT EXISTS service_order_estimates (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          service_order_id INTEGER NOT NULL REFERENCES service_orders(id) ON DELETE CASCADE,
          version INTEGER NOT NULL, amount REAL NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'pendiente', decision_method TEXT DEFAULT '',
          decided_by_name TEXT DEFAULT '', decision_notes TEXT DEFAULT '', decided_at TEXT,
          snapshot_json TEXT NOT NULL DEFAULT '{}', created_by INTEGER REFERENCES users(id),
          created_at TEXT DEFAULT (datetime('now','localtime')),
          UNIQUE(service_order_id, version)
        );
        CREATE TABLE IF NOT EXISTS service_technicians (
          id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, phone TEXT DEFAULT '',
          specialty TEXT DEFAULT '', commission_pct REAL NOT NULL DEFAULT 0,
          linked_user_id INTEGER REFERENCES users(id), active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT DEFAULT (datetime('now','localtime'))
        );
        CREATE INDEX IF NOT EXISTS idx_service_orders_workflow ON service_orders(workflow_status, created_at);
        CREATE INDEX IF NOT EXISTS idx_service_events_order ON service_order_events(service_order_id, created_at);
        CREATE INDEX IF NOT EXISTS idx_service_estimates_order ON service_order_estimates(service_order_id, version);
        CREATE INDEX IF NOT EXISTS idx_service_items_reservation ON service_order_items(product_id, reservation_status);
      `);
      const settings = db.prepare('INSERT OR IGNORE INTO settings(key,value) VALUES(?,?)');
      settings.run('module_service_roles', 'admin,cajero');
      settings.run('service_default_warranty_days', '30');
      console.log('[MIGRATION 1.42.0-service-workshop] Taller profesional habilitado');
    }
  },
  {
    version: '1.43.0-service-customer-portal',
    description: 'VELO TECH POS: portal seguro para seguimiento, aprobación de presupuestos, notificaciones y garantía mediante Tailscale Funnel.',
    run(db) {
      const addColumn = (table, name, definition) => {
        const cols = db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name);
        if (!cols.includes(name)) db.prepare(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`).run();
      };
      [
        ['public_code_hash', "TEXT DEFAULT ''"],
        ['public_code_expires_at', 'TEXT'],
        ['public_attempts', 'INTEGER NOT NULL DEFAULT 0'],
        ['public_locked_until', 'TEXT'],
        ['public_decided_at', 'TEXT'],
      ].forEach(([name, definition]) => addColumn('service_order_estimates', name, definition));
      db.exec(`
        CREATE TABLE IF NOT EXISTS service_public_links (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          service_order_id INTEGER NOT NULL REFERENCES service_orders(id) ON DELETE CASCADE,
          public_id TEXT UNIQUE NOT NULL,
          enabled INTEGER NOT NULL DEFAULT 1,
          expires_at TEXT,
          access_count INTEGER NOT NULL DEFAULT 0,
          last_accessed_at TEXT,
          created_by INTEGER REFERENCES users(id),
          created_at TEXT DEFAULT (datetime('now','localtime')),
          revoked_at TEXT
        );
        CREATE TABLE IF NOT EXISTS service_order_notifications (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          service_order_id INTEGER NOT NULL REFERENCES service_orders(id) ON DELETE CASCADE,
          notification_type TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'pending',
          channel TEXT NOT NULL DEFAULT 'whatsapp',
          sent_by INTEGER REFERENCES users(id),
          sent_at TEXT,
          created_at TEXT DEFAULT (datetime('now','localtime')),
          UNIQUE(service_order_id, notification_type)
        );
        CREATE INDEX IF NOT EXISTS idx_service_public_links_order ON service_public_links(service_order_id, enabled);
        CREATE INDEX IF NOT EXISTS idx_service_notifications_status ON service_order_notifications(status, created_at);
      `);
      const setting = db.prepare('INSERT OR IGNORE INTO settings(key,value) VALUES(?,?)');
      setting.run('service_public_portal_enabled', '1');
      setting.run('service_public_port', '8787');
      setting.run('service_public_base_url', '');
      setting.run('service_public_link_days', '365');
      console.log('[MIGRATION 1.43.0-service-customer-portal] Portal de clientes listo');
    }
  },
  {
    version: '1.44.0-user-operational-permissions',
    description: 'Permisos por usuario para límite de ventas a crédito y administración exclusiva de inventario.',
    run(db) {
      const columns = new Set(db.prepare('PRAGMA table_info(users)').all().map(column => column.name));
      if (!columns.has('can_sell_credit')) {
        // Se mantiene habilitado en usuarios existentes para no bloquear una
        // operación que ya estaba autorizada antes de esta actualización.
        db.exec('ALTER TABLE users ADD COLUMN can_sell_credit INTEGER NOT NULL DEFAULT 1');
      }
      if (!columns.has('credit_limit_per_sale')) {
        db.exec('ALTER TABLE users ADD COLUMN credit_limit_per_sale REAL NOT NULL DEFAULT 0');
      }
      if (!columns.has('can_manage_inventory')) {
        db.exec('ALTER TABLE users ADD COLUMN can_manage_inventory INTEGER NOT NULL DEFAULT 0');
      }
      db.exec(`
        UPDATE users
        SET can_sell_credit=CASE WHEN can_sell_credit=0 THEN 0 ELSE 1 END,
            credit_limit_per_sale=MAX(0,ROUND(COALESCE(credit_limit_per_sale,0),2)),
            can_manage_inventory=CASE WHEN can_manage_inventory=1 THEN 1 ELSE 0 END
      `);
      console.log('[MIGRATION 1.44.0-user-operational-permissions] Permisos operativos por usuario listos');
    }
  },
  {
    version: '1.45.0-user-module-access-center',
    description: 'Centro profesional de acceso por usuario para todos los módulos y límites operativos.',
    run(db) {
      const columns = new Set(db.prepare('PRAGMA table_info(users)').all().map(column => column.name));
      if (!columns.has('module_permissions')) {
        db.exec("ALTER TABLE users ADD COLUMN module_permissions TEXT NOT NULL DEFAULT '{}'");
      }
      // Solo migra las excepciones que ya eran individuales. Los demás módulos
      // continúan heredando su política por rol, evitando cambios inesperados.
      const rows = db.prepare(`
        SELECT id,role,can_sell_credit,can_manage_inventory,module_permissions FROM users
      `).all();
      const update = db.prepare('UPDATE users SET module_permissions=? WHERE id=?');
      for (const row of rows) {
        let policy = {};
        try { policy = JSON.parse(row.module_permissions || '{}') || {}; } catch { policy = {}; }
        if (row.role === 'cajero') {
          if (!Object.prototype.hasOwnProperty.call(policy, 'credito')) policy.credito = row.can_sell_credit !== 0;
          if (!Object.prototype.hasOwnProperty.call(policy, 'inventario')) policy.inventario = row.can_manage_inventory === 1;
        }
        update.run(JSON.stringify(policy), row.id);
      }
      console.log('[MIGRATION 1.45.0-user-module-access-center] Políticas modulares por usuario listas');
    }
  },
  {
    version: '1.46.0-tech-premium-operations',
    description: 'VELO TECH POS: recepción serializada por compra, taller con evidencias/agenda/tiempos, abastecimiento, mensajería verificable, catálogo avanzado y continuidad operativa.',
    run(db) {
      const addColumn = (table, name, definition) => {
        const columns = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map(column => column.name));
        if (!columns.has(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`);
      };
      [
        ['purchase_order_id', 'INTEGER REFERENCES purchase_orders(id)'],
        ['purchase_item_id', 'INTEGER REFERENCES purchase_items(id)'],
        ['supplier_id', 'INTEGER REFERENCES suppliers(id)'],
        ['supplier_warranty_until', 'TEXT'],
        ['grade', "TEXT NOT NULL DEFAULT ''"],
        ['battery_health', 'INTEGER'],
        ['refurb_status', "TEXT NOT NULL DEFAULT ''"],
      ].forEach(([name, definition]) => addColumn('product_units', name, definition));
      addColumn('purchase_items', 'service_procurement_request_id', 'INTEGER');
      [
        ['provider_message_id', "TEXT DEFAULT ''"],
        ['provider_status', "TEXT DEFAULT ''"],
        ['provider_error', "TEXT DEFAULT ''"],
        ['provider_response', "TEXT DEFAULT ''"],
        ['updated_at', "TEXT DEFAULT (datetime('now','localtime'))"],
      ].forEach(([name, definition]) => addColumn('service_order_notifications', name, definition));

      db.exec(`
        CREATE UNIQUE INDEX IF NOT EXISTS idx_product_units_serial
          ON product_units(serial) WHERE serial IS NOT NULL AND TRIM(serial)<>'';
        CREATE INDEX IF NOT EXISTS idx_product_units_purchase
          ON product_units(purchase_order_id,purchase_item_id);

        CREATE TABLE IF NOT EXISTS service_order_evidence (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          service_order_id INTEGER NOT NULL REFERENCES service_orders(id) ON DELETE CASCADE,
          evidence_type TEXT NOT NULL CHECK(evidence_type IN ('recepcion','diagnostico','proceso','entrega','firma_cliente')),
          storage_path TEXT NOT NULL,
          mime_type TEXT NOT NULL,
          sha256 TEXT NOT NULL,
          original_name TEXT DEFAULT '',
          note TEXT DEFAULT '',
          captured_by INTEGER REFERENCES users(id),
          created_at TEXT DEFAULT (datetime('now','localtime'))
        );
        CREATE INDEX IF NOT EXISTS idx_service_evidence_order
          ON service_order_evidence(service_order_id,created_at);

        CREATE TABLE IF NOT EXISTS service_appointments (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          service_order_id INTEGER REFERENCES service_orders(id) ON DELETE SET NULL,
          customer_id INTEGER REFERENCES customers(id),
          customer_name TEXT NOT NULL DEFAULT '',
          customer_phone TEXT DEFAULT '',
          device_desc TEXT DEFAULT '',
          reason TEXT NOT NULL DEFAULT '',
          starts_at TEXT NOT NULL,
          ends_at TEXT,
          technician_id INTEGER REFERENCES service_technicians(id),
          status TEXT NOT NULL DEFAULT 'programada' CHECK(status IN ('programada','confirmada','en_curso','completada','cancelada','no_asistio')),
          notes TEXT DEFAULT '',
          created_by INTEGER REFERENCES users(id),
          created_at TEXT DEFAULT (datetime('now','localtime')),
          updated_at TEXT DEFAULT (datetime('now','localtime'))
        );
        CREATE INDEX IF NOT EXISTS idx_service_appointments_start
          ON service_appointments(starts_at,status);

        CREATE TABLE IF NOT EXISTS service_time_entries (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          service_order_id INTEGER NOT NULL REFERENCES service_orders(id) ON DELETE CASCADE,
          technician_id INTEGER NOT NULL REFERENCES service_technicians(id),
          started_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
          ended_at TEXT,
          duration_minutes INTEGER NOT NULL DEFAULT 0 CHECK(duration_minutes>=0),
          status TEXT NOT NULL DEFAULT 'running' CHECK(status IN ('running','stopped','voided')),
          notes TEXT DEFAULT '',
          created_by INTEGER REFERENCES users(id),
          created_at TEXT DEFAULT (datetime('now','localtime'))
        );
        CREATE UNIQUE INDEX IF NOT EXISTS idx_service_time_one_running
          ON service_time_entries(technician_id) WHERE status='running';
        CREATE INDEX IF NOT EXISTS idx_service_time_order
          ON service_time_entries(service_order_id,started_at);

        CREATE TABLE IF NOT EXISTS service_procurement_requests (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          service_order_id INTEGER NOT NULL REFERENCES service_orders(id) ON DELETE CASCADE,
          service_order_item_id INTEGER REFERENCES service_order_items(id) ON DELETE SET NULL,
          product_id INTEGER REFERENCES products(id),
          description TEXT NOT NULL,
          qty_requested INTEGER NOT NULL CHECK(qty_requested>0),
          qty_received INTEGER NOT NULL DEFAULT 0 CHECK(qty_received>=0),
          supplier_id INTEGER REFERENCES suppliers(id),
          purchase_order_id INTEGER REFERENCES purchase_orders(id),
          purchase_item_id INTEGER REFERENCES purchase_items(id),
          status TEXT NOT NULL DEFAULT 'solicitada' CHECK(status IN ('solicitada','ordenada','parcial','recibida','cancelada')),
          requested_by INTEGER REFERENCES users(id),
          created_at TEXT DEFAULT (datetime('now','localtime')),
          updated_at TEXT DEFAULT (datetime('now','localtime'))
        );
        CREATE INDEX IF NOT EXISTS idx_service_procurement_status
          ON service_procurement_requests(status,created_at);

        CREATE TABLE IF NOT EXISTS tech_device_models (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          device_type TEXT NOT NULL DEFAULT 'otro',
          brand TEXT NOT NULL,
          model TEXT NOT NULL,
          model_code TEXT DEFAULT '',
          active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT DEFAULT (datetime('now','localtime')),
          UNIQUE(brand,model,model_code)
        );
        CREATE TABLE IF NOT EXISTS tech_product_compatibility (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
          device_model_id INTEGER NOT NULL REFERENCES tech_device_models(id) ON DELETE CASCADE,
          compatibility_type TEXT NOT NULL DEFAULT 'compatible',
          notes TEXT DEFAULT '',
          UNIQUE(product_id,device_model_id)
        );

        CREATE TABLE IF NOT EXISTS continuity_events (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          event_type TEXT NOT NULL,
          status TEXT NOT NULL,
          destination TEXT DEFAULT '',
          checksum TEXT DEFAULT '',
          detail TEXT DEFAULT '',
          created_at TEXT DEFAULT (datetime('now','localtime'))
        );
        CREATE TABLE IF NOT EXISTS branch_sync_journal (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          branch_id INTEGER REFERENCES branches(id),
          terminal_id TEXT DEFAULT '',
          entity TEXT NOT NULL,
          entity_id TEXT NOT NULL,
          action TEXT NOT NULL,
          operation_id TEXT NOT NULL UNIQUE,
          payload_hash TEXT NOT NULL,
          committed_at TEXT DEFAULT (datetime('now','localtime'))
        );

        CREATE TABLE IF NOT EXISTS fiscal_withholdings (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          direction TEXT NOT NULL CHECK(direction IN ('received','made')),
          tax_kind TEXT NOT NULL CHECK(tax_kind IN ('itbis','isr','retribucion_complementaria','other')),
          source_type TEXT NOT NULL DEFAULT 'manual',
          source_id INTEGER,
          party_name TEXT DEFAULT '',
          party_rnc TEXT DEFAULT '',
          ncf TEXT DEFAULT '',
          document_date TEXT NOT NULL,
          base_amount REAL NOT NULL DEFAULT 0 CHECK(base_amount>=0),
          rate REAL NOT NULL DEFAULT 0 CHECK(rate>=0),
          amount REAL NOT NULL CHECK(amount>=0),
          status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','voided')),
          notes TEXT DEFAULT '',
          created_by INTEGER REFERENCES users(id),
          created_at TEXT DEFAULT (datetime('now','localtime'))
        );
        CREATE INDEX IF NOT EXISTS idx_fiscal_withholdings_period ON fiscal_withholdings(document_date,tax_kind,status);

        CREATE TABLE IF NOT EXISTS service_message_queue (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          service_order_id INTEGER REFERENCES service_orders(id) ON DELETE CASCADE,
          appointment_id INTEGER REFERENCES service_appointments(id) ON DELETE CASCADE,
          message_type TEXT NOT NULL,
          destination TEXT NOT NULL,
          message TEXT NOT NULL,
          scheduled_at TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','processing','submitted','failed','cancelled')),
          attempts INTEGER NOT NULL DEFAULT 0,
          provider_message_id TEXT DEFAULT '', provider_error TEXT DEFAULT '',
          submitted_at TEXT, updated_at TEXT DEFAULT (datetime('now','localtime'))
        );
        CREATE INDEX IF NOT EXISTS idx_service_message_due ON service_message_queue(status,scheduled_at);
      `);
      const setting = db.prepare('INSERT OR IGNORE INTO settings(key,value) VALUES(?,?)');
      [
        ['service_messaging_mode','assisted'],
        ['service_evidence_max_mb','8'],
        ['continuity_external_backup_enabled','0'],
        ['continuity_external_backup_path',''],
        ['continuity_last_restore_test',''],
      ].forEach(row => setting.run(...row));
      console.log('[MIGRATION 1.46.0-tech-premium-operations] Operación TECH premium lista');
    }
  },
  {
    version: '1.48.0-tech-device-lifecycle',
    description: 'VELO TECH POS: batería y descripción por unidad, garantía en recepción, compra documentada de equipos usados a particulares y contrato configurable.',
    run(db) {
      const addColumn = (table, name, definition) => {
        const columns = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map(column => column.name));
        if (!columns.has(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`);
      };
      addColumn('product_units', 'battery_capacity_mah', 'INTEGER');
      addColumn('product_units', 'sale_description', "TEXT NOT NULL DEFAULT ''");
      addColumn('service_orders', 'battery_health', 'INTEGER');
      addColumn('service_orders', 'battery_capacity_mah', 'INTEGER');
      db.exec(`
        CREATE TABLE IF NOT EXISTS tech_description_templates (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL,
          description TEXT NOT NULL,
          active INTEGER NOT NULL DEFAULT 1,
          created_by INTEGER REFERENCES users(id),
          created_at TEXT DEFAULT (datetime('now','localtime')),
          updated_at TEXT DEFAULT (datetime('now','localtime'))
        );
        CREATE TABLE IF NOT EXISTS tech_private_purchases (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          number TEXT UNIQUE NOT NULL,
          seller_name TEXT NOT NULL,
          seller_document TEXT NOT NULL,
          seller_phone TEXT NOT NULL,
          seller_address TEXT NOT NULL DEFAULT '',
          seller_email TEXT NOT NULL DEFAULT '',
          product_id INTEGER NOT NULL REFERENCES products(id),
          product_unit_id INTEGER UNIQUE NOT NULL REFERENCES product_units(id),
          device_name TEXT NOT NULL,
          brand TEXT NOT NULL DEFAULT '', model TEXT NOT NULL DEFAULT '',
          imei TEXT NOT NULL DEFAULT '', serial TEXT NOT NULL DEFAULT '',
          color TEXT NOT NULL DEFAULT '', capacity TEXT NOT NULL DEFAULT '',
          battery_health INTEGER, battery_capacity_mah INTEGER,
          physical_condition TEXT NOT NULL,
          sale_description TEXT NOT NULL DEFAULT '', accessories TEXT NOT NULL DEFAULT '[]',
          amount REAL NOT NULL CHECK(amount > 0),
          payment_method TEXT NOT NULL DEFAULT 'efectivo', payment_reference TEXT NOT NULL DEFAULT '',
          financial_account_id INTEGER REFERENCES financial_accounts(id),
          cash_session_id INTEGER REFERENCES cash_sessions(id),
          terms_snapshot TEXT NOT NULL,
          ownership_declared INTEGER NOT NULL DEFAULT 0,
          lawful_origin_declared INTEGER NOT NULL DEFAULT 0,
          seller_signature_name TEXT NOT NULL,
          business_signature_name TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'completada' CHECK(status IN ('completada','anulada')),
          created_by INTEGER REFERENCES users(id),
          created_at TEXT DEFAULT (datetime('now','localtime'))
        );
        CREATE INDEX IF NOT EXISTS idx_tech_private_purchases_created
          ON tech_private_purchases(created_at,status);
      `);
      const setting = db.prepare('INSERT OR IGNORE INTO settings(key,value) VALUES(?,?)');
      setting.run('tech_private_purchase_terms', 'EL VENDEDOR DECLARA SER PROPIETARIO LEGÍTIMO DEL EQUIPO, QUE SU PROCEDENCIA ES LÍCITA, QUE LOS DATOS E IDENTIFICADORES ENTREGADOS SON CORRECTOS Y QUE EL EQUIPO NO ESTÁ REPORTADO, BLOQUEADO, FINANCIADO NI SUJETO A RECLAMACIÓN DE TERCEROS. AUTORIZA AL NEGOCIO A VERIFICAR, REVISAR, REPARAR, REACONDICIONAR Y REVENDER EL EQUIPO. SI LA DECLARACIÓN RESULTA FALSA, EL VENDEDOR RESPONDERÁ POR LOS DAÑOS Y RECLAMACIONES QUE CORRESPONDAN. EL ESTADO FÍSICO, ACCESORIOS, PRECIO Y FORMA DE PAGO CONSTAN EN ESTE DOCUMENTO.');
      setting.run('service_default_warranty_days', '30');
      console.log('[MIGRATION 1.48.0-tech-device-lifecycle] Ciclo de equipos TECH listo');
    }
  },
  {
    version: '1.48.1-external-commission-expenses',
    description: 'Gastos: comisiones a personas externas con beneficiario identificado y recibo independiente.',
    run(db) {
      const addColumn = (table, name, definition) => {
        const exists = db.prepare(
          "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?"
        ).get(table);
        if (!exists) return;
        const columns = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map(column => column.name));
        if (!columns.has(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`);
      };
      for (const table of ['expenses', 'expense_payments']) {
        addColumn(table, 'beneficiary_name', "TEXT NOT NULL DEFAULT ''");
        addColumn(table, 'beneficiary_document', "TEXT NOT NULL DEFAULT ''");
        addColumn(table, 'beneficiary_phone', "TEXT NOT NULL DEFAULT ''");
      }

      const hasDocumentSequences = db.prepare(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='document_sequences'"
      ).get();
      if (hasDocumentSequences) {
        db.prepare(`
          INSERT INTO document_sequences(kind,prefix,current,pad_length)
          VALUES('pago_gasto_externo','RGE',0,6)
          ON CONFLICT(kind) DO NOTHING
        `).run();
      }

      const categoryTable = db.prepare(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='expense_categories'"
      ).get();
      if (categoryTable) {
        let parent = db.prepare(`
          SELECT id FROM expense_categories
          WHERE name='Servicios profesionales' COLLATE NOCASE AND parent_id IS NULL
          LIMIT 1
        `).get();
        if (!parent) {
          const inserted = db.prepare(`
            INSERT INTO expense_categories(name,parent_id,affects_profit,requires_approval,active)
            VALUES('Servicios profesionales',NULL,1,0,1)
          `).run();
          parent = { id: inserted.lastInsertRowid };
        }
        const commission = db.prepare(`
          SELECT id FROM expense_categories
          WHERE name='Comisiones externas' COLLATE NOCASE AND parent_id=?
          LIMIT 1
        `).get(parent.id);
        if (!commission) {
          db.prepare(`
            INSERT INTO expense_categories(name,parent_id,affects_profit,requires_approval,active)
            VALUES('Comisiones externas',?,1,0,1)
          `).run(parent.id);
        }
      }
      console.log('[MIGRATION 1.48.1-external-commission-expenses] Comisiones externas listas');
    }
  },
  {
    version: '1.48.2-pos-authorization-controls',
    description: 'POS: límites configurables para autorizar descuentos y reducciones manuales de precio.',
    run(db) {
      const setting = db.prepare('INSERT OR IGNORE INTO settings(key,value) VALUES(?,?)');
      [
        ['pos_discount_auth_limit_pct', '10'],
        ['pos_price_change_enabled', '1'],
        ['pos_price_max_reduction_amount', '0'],
      ].forEach(row => setting.run(...row));
      console.log('[MIGRATION 1.48.2-pos-authorization-controls] Controles de autorización del POS listos');
    }
  },
  {
    version: '1.48.3-pos-resilience-credit-controls',
    description: 'POS: umbrales de aumento de precio, asignación controlada de crédito y base para recuperación de tickets.',
    run(db) {
      const setting = db.prepare('INSERT OR IGNORE INTO settings(key,value) VALUES(?,?)');
      [
        ['pos_price_max_increase_amount', '0'],
        ['pos_cashier_auto_credit_limit_amount', '0'],
      ].forEach(row => setting.run(...row));
      console.log('[MIGRATION 1.48.3-pos-resilience-credit-controls] Umbrales ampliados del POS listos');
    }
  },
  {
    version: '1.48.4-conduce-charges-pos-conversion',
    description: 'Conduces: cargos adicionales persistentes y conversión trazable desde Punto de Venta.',
    run(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS delivery_note_charges (
          id               INTEGER PRIMARY KEY AUTOINCREMENT,
          delivery_note_id INTEGER NOT NULL REFERENCES delivery_notes(id),
          description      TEXT NOT NULL,
          amount           REAL NOT NULL DEFAULT 0,
          invoice_id       INTEGER REFERENCES sales(id),
          created_at       TEXT DEFAULT (datetime('now','localtime')),
          updated_at       TEXT DEFAULT (datetime('now','localtime'))
        );
        CREATE INDEX IF NOT EXISTS idx_dnc_note
          ON delivery_note_charges(delivery_note_id);
        CREATE INDEX IF NOT EXISTS idx_dnc_invoice
          ON delivery_note_charges(invoice_id);
      `);
      console.log('[MIGRATION 1.48.4-conduce-charges-pos-conversion] Cargos y conversión de conduces listos');
    }
  },
  {
    version: '1.49.5-income-receipt-currency',
    description: 'Recibos de ingreso: dinero recibido en dólares con su tasa, conservando el equivalente en pesos.',
    run(db) {
      const addColumn = (table, name, definition) => {
        const exists = db.prepare(
          "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?"
        ).get(table);
        if (!exists) return;
        const columns = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map(column => column.name));
        if (!columns.has(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`);
      };
      addColumn('cash_income_receipts', 'payment_currency', "TEXT NOT NULL DEFAULT 'DOP'");
      addColumn('cash_income_receipts', 'exchange_rate', 'REAL NOT NULL DEFAULT 1');
      addColumn('cash_income_receipts', 'currency_amount', 'REAL NOT NULL DEFAULT 0');
      const hasTable = db.prepare(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='cash_income_receipts'"
      ).get();
      if (hasTable) {
        // Los recibos anteriores se cobraron en pesos: su monto en moneda es el
        // mismo importe y la tasa es 1. Nunca se reinterpreta un histórico.
        db.prepare(`UPDATE cash_income_receipts
          SET payment_currency='DOP',exchange_rate=1,currency_amount=amount
          WHERE COALESCE(currency_amount,0)=0`).run();
      }
      console.log('[MIGRATION 1.49.5-income-receipt-currency] Recibos de ingreso en dólares listos');
    }
  },
  {
    version: '1.49.6-additional-charges-tax',
    description: 'Cargos adicionales: ITBIS configurable del negocio y cuenta propia de ingresos por servicios.',
    run(db) {
      const addColumn = (table, name, definition) => {
        const exists = db.prepare(
          "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?"
        ).get(table);
        if (!exists) return;
        const columns = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map(column => column.name));
        if (!columns.has(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`);
      };
      addColumn('sale_charges', 'taxable', 'INTEGER NOT NULL DEFAULT 0');
      addColumn('sale_charges', 'tax_pct', 'REAL NOT NULL DEFAULT 0');
      addColumn('sale_charges', 'net_subtotal', 'REAL NOT NULL DEFAULT 0');
      addColumn('sale_charges', 'tax_amt', 'REAL NOT NULL DEFAULT 0');
      if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='sale_charges'").get()) {
        // Un cargo ya emitido NO se reinterpreta: conserva su importe completo
        // como neto exento. Reinterpretarlo cambiaría el ITBIS de un documento
        // que ya se declaró.
        db.prepare(`UPDATE sale_charges
          SET taxable=0,tax_pct=0,net_subtotal=amount,tax_amt=0
          WHERE COALESCE(net_subtotal,0)=0`).run();
      }
      // Apagado por defecto: ninguna instalación existente cambia de conducta
      // al actualizar. Cada dueño lo enciende cuando lo decide con su contador.
      db.prepare("INSERT OR IGNORE INTO settings(key,value) VALUES('charges_taxable','0')").run();

      // Cuenta propia: un flete o una instalación no son venta de mercancía y
      // no deben ensuciar ese renglón del estado de resultados.
      const exists = db.prepare("SELECT id FROM accounting_accounts WHERE code='4105'").get();
      if (!exists && db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='accounting_accounts'").get()) {
        const parent = db.prepare("SELECT id FROM accounting_accounts WHERE code='41'").get();
        db.prepare(`INSERT INTO accounting_accounts(code,name,type,subtype,parent_id,description,is_summary,active)
          VALUES('4105','Ingresos por Servicios y Fletes','ingreso','operacional',?,
                 'Cargos adicionales facturados: envío, instalación, transporte y mano de obra',0,1)`)
          .run(parent?.id || null);
      }
      console.log('[MIGRATION 1.49.6-additional-charges-tax] Cargos adicionales con ITBIS configurable listos');
    }
  },
  {
    version: '1.50.3-income-receipt-customer',
    description: 'Recibo de ingreso: queda enlazado al cliente registrado cuando se elige uno.',
    run(db) {
      const exists = db.prepare(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='cash_income_receipts'"
      ).get();
      if (!exists) return;
      const columns = new Set(db.prepare('PRAGMA table_info(cash_income_receipts)').all().map(c => c.name));
      // Sin clave foránea a propósito: el recibo conserva nombre y documento
      // como copia, y no debe bloquear ni arrastrar la baja de un cliente.
      if (!columns.has('customer_id')) db.exec('ALTER TABLE cash_income_receipts ADD COLUMN customer_id INTEGER');
      console.log('[MIGRATION 1.50.3-income-receipt-customer] Recibos de ingreso enlazables a un cliente');
    }
  },
  {
    version: '1.50.4-sale-offers',
    description: 'Oferta en ventas: conserva por línea el regalo y el valor absorbido.',
    run(db) {
      const exists = db.prepare(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='sale_items'"
      ).get();
      if (!exists) return;
      const columns = new Set(db.prepare('PRAGMA table_info(sale_items)').all().map(column => column.name));
      if (!columns.has('offer_is_gift')) {
        db.exec('ALTER TABLE sale_items ADD COLUMN offer_is_gift INTEGER NOT NULL DEFAULT 0');
      }
      if (!columns.has('offer_original_amount')) {
        db.exec('ALTER TABLE sale_items ADD COLUMN offer_original_amount REAL NOT NULL DEFAULT 0');
      }
      if (!columns.has('offer_absorbed_amount')) {
        db.exec('ALTER TABLE sale_items ADD COLUMN offer_absorbed_amount REAL NOT NULL DEFAULT 0');
      }
      console.log('[MIGRATION 1.50.4-sale-offers] Trazabilidad de ofertas por línea lista');
    }
  },
  {
    version: '1.51.1-sale-cancellation-payments',
    description: 'Destino trazable de abonos al anular facturas.',
    run(db) {
      const has = table => !!db.prepare(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?"
      ).get(table);
      const addColumn = (table, name, definition) => {
        if (!has(table)) return;
        const columns = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map(row => row.name));
        if (!columns.has(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`);
      };
      addColumn('payments', 'original_amount', 'REAL DEFAULT NULL');
      addColumn('payments', 'original_account_amount', 'REAL DEFAULT NULL');
      addColumn('cash_movements', 'sale_cancellation_resolution_id', 'INTEGER DEFAULT NULL');
      db.exec(`
        CREATE TABLE IF NOT EXISTS sale_cancellation_payment_resolutions (
          id             INTEGER PRIMARY KEY AUTOINCREMENT,
          operation_id   TEXT NOT NULL UNIQUE,
          sale_id        INTEGER NOT NULL UNIQUE REFERENCES sales(id),
          customer_id    INTEGER NOT NULL REFERENCES customers(id),
          disposition    TEXT NOT NULL CHECK(disposition IN ('reapply','favor','void')),
          amount         REAL NOT NULL CHECK(amount > 0),
          target_sale_id INTEGER REFERENCES sales(id),
          reason         TEXT NOT NULL DEFAULT '',
          user_id        INTEGER REFERENCES users(id),
          user_name      TEXT NOT NULL DEFAULT '',
          detail         TEXT NOT NULL DEFAULT '',
          created_at     TEXT DEFAULT (datetime('now','localtime'))
        );
        CREATE TABLE IF NOT EXISTS sale_cancellation_payment_lines (
          id                    INTEGER PRIMARY KEY AUTOINCREMENT,
          resolution_id         INTEGER NOT NULL REFERENCES sale_cancellation_payment_resolutions(id),
          payment_id            INTEGER NOT NULL REFERENCES payments(id),
          amount                REAL NOT NULL CHECK(amount > 0),
          payment_amount_before REAL NOT NULL DEFAULT 0,
          payment_amount_after  REAL NOT NULL DEFAULT 0,
          target_sale_id        INTEGER REFERENCES sales(id),
          cash_session_id       INTEGER REFERENCES cash_sessions(id),
          cash_breakdown        TEXT NOT NULL DEFAULT '[]',
          created_at            TEXT DEFAULT (datetime('now','localtime')),
          UNIQUE(resolution_id,payment_id)
        );
        CREATE INDEX IF NOT EXISTS idx_sale_cancel_resolution_customer
          ON sale_cancellation_payment_resolutions(customer_id,created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_sale_cancel_lines_payment
          ON sale_cancellation_payment_lines(payment_id);
        CREATE INDEX IF NOT EXISTS idx_cash_movements_sale_cancel_resolution
          ON cash_movements(sale_cancellation_resolution_id);
      `);
      console.log('[MIGRATION 1.51.1-sale-cancellation-payments] Destino de abonos trazable listo');
    }
  },
  {
    version: '1.54.2-walk-in-credit',
    description: 'Compras de paso con abono y saldo exclusivo por factura',
    run(db) { require('./lib/walk-in-credit').ensureWalkInCreditSchema(db); },
  },
  {
    version: '1.55.0-inventory-count',
    description: 'Conteo físico masivo en borrador con confirmación por producto e IMEI',
    run(db) { require('./lib/inventory-count').ensureInventoryCountSchema(db); },
  },
  {
    version: '1.55.0-consignment-custody',
    description: 'Custodia física de artículos consignados, separada de inventario y ventas',
    run(db) { require('./lib/consignment-physical').ensureSchema(db); },
  },
  {
    version: '1.62.1-invoice-tax-toggle',
    description: 'ITBIS opcional por factura, sin alterar precios ni inventario.',
    run(db) {
      if (!db.prepare('PRAGMA table_info(sales)').all().some(col => col.name === 'tax_disabled')) {
        db.exec('ALTER TABLE sales ADD COLUMN tax_disabled INTEGER NOT NULL DEFAULT 0');
      }
      db.prepare("INSERT OR IGNORE INTO settings(key,value) VALUES('pos_invoice_tax_toggle','0')").run();
      require('./src/main/checkout-orders-repo').ensureCheckoutOrdersSchema(db);
    },
  },
  {
    version: '1.67.6-unit-advanced',
    description: 'Registro avanzado de equipos: IMEI secundario y atributos opcionales (SIM, región, operador, ubicación, estado de componentes). Aditiva.',
    run(db) { require('./lib/unit-attributes').ensureSchema(db); },
  },
  {
    version: '1.67.5-unit-reservations',
    description: 'Reservas de equipos por cliente con vencimiento y una sola reserva activa por equipo. Aditiva.',
    run(db) { require('./lib/unit-reservations').ensureSchema(db); },
  },
  {
    version: '1.67.4-inventory-table-prefs',
    description: 'Preferencias de tabla y vistas guardadas de inventario por usuario. Aditiva.',
    run(db) { require('./lib/inventory-table-prefs').ensureSchema(db); },
  },
  {
    version: '1.67.3-inventory-recommendations',
    description: 'Recomendaciones de inventario con estado (abierta, resuelta, descartada, pospuesta). Aditiva.',
    run(db) { require('./lib/inventory-recommendations').ensureSchema(db); },
  },
  {
    version: '1.67.2-unit-lifecycle',
    description: 'Ciclo de vida de equipos: estado interno opcional e historial de eventos. Aditiva; no reclasifica equipos existentes.',
    run(db) { require('./lib/unit-lifecycle').ensureSchema(db); },
  },
  {
    version: '1.67.1-inventory-branch-schema',
    description: 'Tablas del inventario por sucursal. Aditiva: no activa el modelo ni cambia existencias.',
    run(db) { require('./lib/inventory-branch-opening').ensureBranchSchema(db); },
  },
  {
    version: '1.66.6-ecf-range-active',
    description: 'Rangos e-NCF que se pueden desactivar sin borrarlos.',
    run(db) {
      // Aditiva: un rango desactivado deja de emitir y queda en el historial.
      const exists = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='ecf_sequences'").get();
      if (exists && !db.prepare('PRAGMA table_info(ecf_sequences)').all().some(col => col.name === 'active')) {
        db.exec('ALTER TABLE ecf_sequences ADD COLUMN active INTEGER NOT NULL DEFAULT 1');
      }
    },
  },
  {
    version: '1.68.2-ecf-sequence-types',
    description: 'Rangos e-NCF para E33, E34, E44 y E45. Recrea ecf_sequences conservando cada fila y su id.',
    run(db) { require('./lib/ecf-sequences-schema').ensureSequenceTypes(db); },
  },
  {
    version: '1.68.3-ecf-notes',
    description: 'Notas electrónicas E33/E34 sobre un e-CF aceptado. Tabla nueva; no toca las existentes.',
    run(db) { require('./lib/ecf-notes').ensureSchema(db); },
  },
];

// ══════════════════════════════════════════════
// CATÁLOGO CONTABLE (reutilizable e idempotente)
// ──────────────────────────────────────────────
// Siembra el plan de cuentas RD y su mapeo por defecto. Usa INSERT OR IGNORE
// y resuelve el parent por CÓDIGO (no por lastInsertRowid), así que es seguro
// llamarlo múltiples veces: nunca duplica ni borra, y no toca datos importados
// (productos, ventas, clientes, etc. viven en otras tablas). Se usa en:
//   · la migración inicial 1.6.2 (instalación nueva),
//   · la migración de reparación 1.10.9 (catálogo quedó vacío), y
//   · business:resetData (para no dejar el catálogo vacío tras un reset).
// Devuelve el total de cuentas resultante.
function seedAccountingCatalog(db) {
  const ins = db.prepare(
    `INSERT OR IGNORE INTO accounting_accounts(code, name, type, subtype, parent_id, description, is_summary, active)
     VALUES(?, ?, ?, ?, ?, ?, ?, 1)`
  );
  const idOf = (code) => {
    if (code == null) return null;
    const r = db.prepare('SELECT id FROM accounting_accounts WHERE code=?').get(String(code));
    return r ? r.id : null;
  };

  // [code, name, type, subtype, parentCode, description, is_summary]
  // Los padres van antes que los hijos → idOf(parentCode) siempre resuelve.
  const ACCOUNTS = [
    ['1','ACTIVOS','activo','',null,'Grupo activos',1],
    ['11','Activo Corriente','activo','corriente','1','',1],
    ['1101','Caja General','activo','efectivo','11','Efectivo en caja',0],
    ['1102','Caja Chica','activo','efectivo','11','Fondo de caja chica',0],
    ['1103','Bancos','activo','banco','11','Saldos en cuentas bancarias',0],
    ['1104','Cuentas por Cobrar','activo','cobrar','11','Ventas a crédito pendientes',0],
    ['1105','Inventario de Mercancías','activo','inventario','11','Mercancía disponible para venta',0],
    ['1106','ITBIS Acreditable','activo','impuesto','11','ITBIS pagado en compras recuperable',0],
    ['1107','Otros Activos Corrientes','activo','','11','',0],
    ['12','Activo No Corriente','activo','fijo','1','',1],
    ['1201','Mobiliario y Equipo','activo','fijo','12','',0],
    ['1202','Equipos de Cómputo','activo','fijo','12','',0],
    ['1203','Dep. Acumulada Mobiliario','activo','fijo','12','Cuenta contranatura (saldo acreedor)',0],
    ['2','PASIVOS','pasivo','',null,'Grupo pasivos',1],
    ['21','Pasivo Corriente','pasivo','corriente','2','',1],
    ['2101','Cuentas por Pagar','pasivo','pagar','21','Deudas con proveedores',0],
    ['2102','ITBIS por Pagar','pasivo','impuesto','21','ITBIS cobrado en ventas a remitir a DGII',0],
    ['2103','Retenciones por Pagar','pasivo','impuesto','21','Retenciones ISR a pagar',0],
    ['2104','Sueldos por Pagar','pasivo','','21','',0],
    ['2105','Otros Pasivos Corrientes','pasivo','','21','',0],
    ['22','Pasivo a Largo Plazo','pasivo','largo','2','',1],
    ['2201','Préstamos Bancarios','pasivo','prestamo','22','',0],
    ['3','CAPITAL','capital','',null,'Patrimonio del propietario',1],
    ['3101','Capital Social','capital','','3','Capital inicial del negocio',0],
    ['3102','Aportes del Propietario','capital','','3','',0],
    ['3103','Retiros del Propietario','capital','','3','Cuenta contranatura',0],
    ['3104','Utilidades Acumuladas','capital','','3','Utilidades de períodos anteriores',0],
    ['3105','Utilidad/Pérdida del Período','capital','','3','Resultado del período actual',0],
    ['4','INGRESOS','ingreso','',null,'Grupo ingresos',1],
    ['41','Ingresos Operacionales','ingreso','','4','',1],
    ['4101','Ventas de Mercancía','ingreso','ventas','41','',0],
    ['4102','Descuentos en Ventas','ingreso','descuento','41','Cuenta contranatura (reduce ingresos)',0],
    ['4103','Devoluciones en Ventas','ingreso','devolucion','41','Cuenta contranatura',0],
    ['4104','Otros Ingresos','ingreso','','41','',0],
    ['5','COSTOS','costo','',null,'Grupo costos',1],
    ['51','Costo de Ventas','costo','','5','',1],
    ['5101','Costo de Mercancía Vendida','costo','cogs','51','Costo directo de productos vendidos',0],
    ['5102','Compras de Mercancía','costo','','51','',0],
    ['5103','Devoluciones en Compras','costo','','51','Cuenta contranatura',0],
    ['6','GASTOS','gasto','',null,'Grupo gastos',1],
    ['61','Gastos Operacionales','gasto','','6','',1],
    ['6101','Alquiler de Local','gasto','','61','',0],
    ['6102','Electricidad','gasto','','61','',0],
    ['6103','Agua y Saneamiento','gasto','','61','',0],
    ['6104','Internet','gasto','','61','',0],
    ['6105','Teléfono','gasto','','61','',0],
    ['6106','Sueldos y Salarios','gasto','','61','',0],
    ['6107','Combustible','gasto','','61','',0],
    ['6108','Transporte y Mensajería','gasto','','61','',0],
    ['6109','Publicidad y Marketing','gasto','','61','',0],
    ['6110','Mantenimiento y Reparaciones','gasto','','61','',0],
    ['6111','Limpieza y Aseo','gasto','','61','',0],
    ['6112','Comisiones Bancarias','gasto','','61','',0],
    ['6113','Gastos de Tecnología','gasto','','61','',0],
    ['6114','Impuestos y Licencias','gasto','','61','',0],
    ['6115','Servicios Profesionales','gasto','','61','',0],
    ['6116','Incentivos y Bonificaciones','gasto','','61','',0],
    ['6117','Útiles y Materiales de Ofic.','gasto','','61','',0],
    ['6118','Seguros','gasto','','61','',0],
    ['6119','Depreciación','gasto','','61','',0],
    ['6120','Otros Gastos Operacionales','gasto','','61','',0],
    ['7','IMPUESTOS','impuesto','',null,'Grupo impuestos',1],
    ['7101','ITBIS Cobrado (Ventas)','impuesto','','7','ITBIS facturado en ventas',0],
    ['7102','ITBIS Pagado (Compras)','impuesto','','7','ITBIS en compras acreditable',0],
    ['7103','Retenciones ISR','impuesto','','7','',0],
  ];
  for (const [code, name, type, subtype, parentCode, desc, summary] of ACCOUNTS) {
    ins.run(code, name, type, subtype, idOf(parentCode), desc, summary);
  }

  const insConf = db.prepare(
    `INSERT OR IGNORE INTO accounting_config(key, account_id, description) VALUES(?, ?, ?)`
  );
  // [configKey, accountCode, description]
  const CONFIG = [
    ['account_cash','1101','Caja General → efectivo ventas y caja'],
    ['account_petty_cash','1102','Caja Chica → pagos menores'],
    ['account_bank','1103','Bancos → transferencias y depósitos'],
    ['account_ar','1104','Cuentas por Cobrar → ventas a crédito'],
    ['account_inventory','1105','Inventario → stock de mercancía'],
    ['account_tax_credit','1106','ITBIS pagado en compras'],
    ['account_vat_credit','1106','ITBIS acreditable en compras'],
    ['account_ap','2101','Cuentas por Pagar → compras a crédito'],
    ['account_tax_payable','2102','ITBIS cobrado en ventas → DGII'],
    ['account_capital','3101','Capital Social'],
    ['account_revenue','4101','Ventas de mercancía'],
    ['account_discount','4102','Descuentos en ventas'],
    ['account_returns','4103','Devoluciones en ventas'],
    ['account_other_rev','4104','Otros ingresos'],
    ['account_inventory_gain','4104','Ganancia por ajuste de inventario'],
    ['account_cogs','5101','Costo de mercancía vendida'],
    ['account_rent','6101','Alquiler'],
    ['account_elec','6102','Electricidad'],
    ['account_internet','6104','Internet'],
    ['account_salary','6106','Sueldos'],
    ['account_fuel','6107','Combustible'],
    ['account_other_exp','6120','Otros gastos'],
    ['account_expense','6120','Cuenta de gastos general'],
    ['account_inventory_loss','6120','Pérdida por ajuste de inventario'],
  ];
  for (const [key, code, desc] of CONFIG) insConf.run(key, idOf(code), desc);

  return db.prepare('SELECT COUNT(*) c FROM accounting_accounts').get().c;
}

// ══════════════════════════════════════════════
// INICIALIZAR SISTEMA DE VERSIONES
// ══════════════════════════════════════════════
function initVersioning(db, dataDir) {
  // Crear tabla de migraciones si no existe
  db.exec(`
    CREATE TABLE IF NOT EXISTS db_migrations (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      version     TEXT NOT NULL UNIQUE,
      description TEXT DEFAULT '',
      applied_at  TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS app_info (
      key   TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);

  db.prepare(`
    INSERT OR IGNORE INTO app_info(key, value)
    VALUES('installed_at', datetime('now'))
  `).run();

  // Antes de la migración fiscal se crea un respaldo consistente y recuperable.
  backupBeforeLegacyNcfNormalization(db, dataDir);
  backupBeforeMalformedNcfRecovery(db, dataDir);

  // Correr migraciones pendientes
  const migrationResult = runMigrations(db);

  // Guardar versión actual
  db.prepare(`
    INSERT INTO app_info(key, value)
    VALUES('app_version', ?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value
  `).run(APP_VERSION);


  // Crear backup automático si es primera vez hoy
  autoBackup(db, dataDir);

  console.log(`[VERSION] App v${APP_VERSION} lista`);
  return migrationResult;
}

// ══════════════════════════════════════════════
// CORRER MIGRACIONES PENDIENTES
// ══════════════════════════════════════════════
function runMigrations(db, migrations = MIGRATIONS) {
  const applied = db.prepare('SELECT version FROM db_migrations').all()
    .map(r => r.version);

  let count = 0;
  for (const migration of migrations) {
    if (applied.includes(migration.version)) continue;

    try {
      console.log(`[MIGRATION] Aplicando v${migration.version}: ${migration.description}`);
      // SEGURIDAD: envolver cada migración en transacción para atomicidad
      // Si la migración falla, la DB queda como estaba — no estado inconsistente
      const migTx = db.transaction(() => {
        migration.run(db);
        db.prepare(`
          INSERT OR IGNORE INTO db_migrations(version, description)
          VALUES(?, ?)
        `).run(migration.version, migration.description);
      });
      migTx();
      count++;
      console.log(`[MIGRATION] ✓ v${migration.version} aplicada`);
    } catch (e) {
      // Un esquema incompleto no puede habilitar escrituras ni avanzar la versión.
      console.error(`[MIGRATION] ✗ Error en v${migration.version}:`, e.message);
      console.error('[MIGRATION] Transacción revertida; arranque detenido');
      const failure = new Error(`No se pudo actualizar la base de datos (${migration.version}). El inicio se detuvo para proteger los datos.`, { cause:e });
      failure.code = 'MIGRATION_FAILED';
      failure.migrationVersion = migration.version;
      throw failure;
    }
  }

  if (count > 0) {
    console.log(`[MIGRATION] ${count} migración(es) aplicada(s)`);
  } else {
    console.log('[MIGRATION] Base de datos actualizada');
  }
  return { ok:true, applied:count, pending:0 };
}

// ══════════════════════════════════════════════
// BACKUP AUTOMÁTICO
// Se hace UNA VEZ POR DÍA al arrancar
// ══════════════════════════════════════════════
function autoBackup(db, dataDir) {
  try {
    const today = localDateStr();

    // Verificar si ya se hizo backup hoy
    const lastBackup = db.prepare(`
      SELECT value FROM app_info WHERE key='last_backup_date'
    `).get();

    if (lastBackup?.value === today) {
      console.log('[BACKUP] Ya se realizó backup hoy');
      return;
    }

    // Crear carpeta de backups
    const backupDir = path.join(dataDir, 'backups');
    if (!fs.existsSync(backupDir)) {
      fs.mkdirSync(backupDir, { recursive: true });
    }

    // Limpiar backups viejos (mantener últimos 30)
    cleanOldBackups(backupDir, 30);

    // Crear backup
    const backupName = `velo_${today}.db`;
    const backupPath = path.join(backupDir, backupName);
    const dbPath     = path.join(dataDir, 'velo.db');

    fs.copyFileSync(dbPath, backupPath);

    // Registrar fecha del último backup
    db.prepare(`
      INSERT INTO app_info(key, value)
      VALUES('last_backup_date', ?)
      ON CONFLICT(key) DO UPDATE SET value=excluded.value
    `).run(today);

    console.log(`[BACKUP] ✓ Backup automático: ${backupName}`);
  } catch (e) {
    console.error('[BACKUP] Error en backup automático:', e.message);
  }
}

// ── Limpiar backups viejos ────────────────────
function cleanOldBackups(backupDir, keep = 30) {
  try {
    const files = fs.readdirSync(backupDir)
      .filter(f => f.startsWith('velo_') && f.endsWith('.db'))
      .sort()
      .reverse();

    const toDelete = files.slice(keep);
    toDelete.forEach(f => {
      fs.unlinkSync(path.join(backupDir, f));
      console.log(`[BACKUP] Backup antiguo eliminado: ${f}`);
    });
  } catch (e) {
    console.error('[BACKUP] Error al limpiar backups:', e.message);
  }
}

// ══════════════════════════════════════════════
// BACKUP MANUAL (llamado desde IPC)
// ══════════════════════════════════════════════
async function createManualBackup(db, destPath) {
  if (!db || typeof db.backup !== 'function') {
    throw new Error('Conexión de base de datos no disponible para crear la copia');
  }
  const tempPath = path.join(path.dirname(destPath),
    `.${path.basename(destPath)}.${process.pid}.${Date.now()}.tmp`);
  try {
    // La API de SQLite incluye las transacciones confirmadas que aún estén en WAL.
    await db.backup(tempPath);
    const Database = require('better-sqlite3');
    const check = new Database(tempPath, { readonly: true, fileMustExist: true });
    try {
      if (check.pragma('quick_check', { simple: true }) !== 'ok') {
        throw new Error('La copia no superó la comprobación de integridad');
      }
    } finally {
      check.close();
    }
    fs.renameSync(tempPath, destPath);
    return destPath;
  } finally {
    if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
  }
}

// ══════════════════════════════════════════════
// RESTAURAR BACKUP (llamado desde IPC)
// ── IMPORTANTE: cierra la DB antes de copiar ──
// El caller (main.js) debe reiniciar la app después de llamar esto.
// ══════════════════════════════════════════════
function validateSqliteBackup(sourcePath) {
  if (!fs.existsSync(sourcePath)) throw new Error('Archivo de backup no encontrado');
  const Database = require('better-sqlite3');
  let candidate;
  try {
    candidate = new Database(sourcePath, { readonly: true, fileMustExist: true });
    if (candidate.pragma('integrity_check', { simple: true }) !== 'ok') {
      throw new Error('La copia tiene errores de integridad');
    }
  } catch (error) {
    throw new Error(`La copia no es una base SQLite íntegra: ${error.message}`);
  } finally {
    candidate?.close();
  }
  return true;
}

function restoreBackup(dataDir, sourcePath) {
  const dbPath      = path.join(dataDir, 'velo.db');
  const safetyPath  = path.join(dataDir, `velo_before_restore_${Date.now()}.db`);
  const stagingPath = path.join(dataDir, `.velo_restore_${process.pid}_${Date.now()}.tmp`);

  validateSqliteBackup(sourcePath);
  if (path.resolve(sourcePath) === path.resolve(dbPath)) {
    throw new Error('Selecciona una copia distinta de la base activa');
  }
  let oldMoved = false;
  try {
    // Preparar y comprobar el reemplazo antes de mover la base anterior.
    fs.copyFileSync(sourcePath, stagingPath, fs.constants.COPYFILE_EXCL);
    validateSqliteBackup(stagingPath);
    if (fs.existsSync(dbPath)) {
      fs.renameSync(dbPath, safetyPath);
      oldMoved = true;
    }
    try {
      fs.renameSync(stagingPath, dbPath);
    } catch (error) {
      if (oldMoved) fs.renameSync(safetyPath, dbPath);
      throw error;
    }
    return { ok: true, backupCreated: oldMoved ? safetyPath : null };
  } finally {
    if (fs.existsSync(stagingPath)) fs.unlinkSync(stagingPath);
  }
}

// ══════════════════════════════════════════════
// OBTENER INFO DE VERSIÓN
// ══════════════════════════════════════════════
function getVersionInfo(db, dataDir) {
  const backupDir = path.join(dataDir, 'backups');
  // Fix: fallback correcto a array vacío cuando no existe el directorio
  const backups = fs.existsSync(backupDir)
    ? fs.readdirSync(backupDir)
        .filter(f => f.startsWith('velo_') && f.endsWith('.db'))
        .sort().reverse()
    : [];

  const appInfo = {};
  try {
    db.prepare('SELECT key, value FROM app_info').all()
      .forEach(r => { appInfo[r.key] = r.value; });
  } catch (e) {
    console.log('[version:getInfo] app_info no disponible:', e.message);
  }

  let migrations = [];
  try {
    migrations = db.prepare(
      'SELECT * FROM db_migrations ORDER BY applied_at DESC'
    ).all();
  } catch (e) {
    console.log('[version:getInfo] db_migrations no disponible:', e.message);
  }

  const dbPath = path.join(dataDir, 'velo.db');
  const dbSizeBytes = fs.existsSync(dbPath)
    ? fs.statSync(dbPath).size : 0;
  const dbSize = dbSizeBytes > 1024*1024
    ? `${(dbSizeBytes/1024/1024).toFixed(1)} MB`
    : `${(dbSizeBytes/1024).toFixed(0)} KB`;

  return {
    appVersion:    APP_VERSION,
    installedAt:   appInfo.installed_at     || '—',
    lastBackup:    appInfo.last_backup_date || '—',
    backupsCount:  backups.length,
    backups:       backups.slice(0, 10),
    migrations,
    dbPath,
    dbSize,
    backupDir,
  };
}

// ══════════════════════════════════════════════
// BACKUP AUTOMÁTICO ASÍNCRONO (Fase 1)
// Usa la API db.backup() de better-sqlite3, que es asíncrona y consistente
// con WAL (hace checkpoint interno), por lo que NO bloquea las ventas ni
// deja transacciones fuera del respaldo. Guarda en backups/ con rotación.
// ══════════════════════════════════════════════
async function createAutoBackup(dataDir, db, keepLast = 10) {
  if (!db || typeof db.backup !== 'function') {
    throw new Error('Conexión de base de datos no disponible para backup');
  }
  const backupsDir = path.join(dataDir, 'backups');
  if (!fs.existsSync(backupsDir)) fs.mkdirSync(backupsDir, { recursive: true });

  const stamp = new Date().toISOString().replace(/[:.]/g, '-').split('T');
  const fileName = `velo_auto_${stamp[0]}_${stamp[1].slice(0, 6)}.db`;
  const destPath = path.join(backupsDir, fileName);

  // db.backup() devuelve una Promise; corre en background sin bloquear.
  await db.backup(destPath);

  // Rotación: conservar solo los últimos `keepLast` backups automáticos.
  try {
    const autos = fs.readdirSync(backupsDir)
      .filter(f => f.startsWith('velo_auto_') && f.endsWith('.db'))
      .map(f => ({ f, t: fs.statSync(path.join(backupsDir, f)).mtimeMs }))
      .sort((a, b) => b.t - a.t);
    autos.slice(keepLast).forEach(({ f }) => {
      try { fs.unlinkSync(path.join(backupsDir, f)); } catch {}
    });
  } catch {}

  return destPath;
}

module.exports = {
  APP_VERSION,
  initVersioning,
  runMigrations,
  reconcileCancelledPaymentAccounting,
  seedAccountingCatalog,
  createManualBackup,
  createAutoBackup,
  validateSqliteBackup,
  restoreBackup,
  getVersionInfo,
};
