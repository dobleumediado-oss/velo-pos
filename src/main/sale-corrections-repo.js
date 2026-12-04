'use strict';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const SALE_CORRECTION_PERMISSIONS = Object.freeze([
  'sales.view',
  'sales.correct',
  'sales.change_date',
  'sales.edit_internal_data',
  'sales.request_return',
  'sales.approve_return',
  'sales.issue_credit_note',
  'sales.issue_debit_note',
  'sales.cancel',
  'sales.replace_invoice',
  'sales.refund',
  'sales.override_closed_cash',
  'sales.override_closed_period',
  'sales.view_audit',
]);

function _tableExists(db, table) {
  return !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table);
}

function _columns(db, table) {
  return _tableExists(db, table)
    ? db.prepare(`PRAGMA table_info(${table})`).all().map(row => row.name)
    : [];
}

function _addColumn(db, table, column, definition) {
  if (!_tableExists(db, table) || _columns(db, table).includes(column)) return;
  db.prepare(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`).run();
}

/**
 * Esquema idempotente. Se invoca en cada initDB para que bases temporales y
 * herramientas que no ejecutan versioning también tengan la semántica nueva.
 */
function ensureSaleCorrectionsSchema(db) {
  if (!db || !_tableExists(db, 'sales')) return;

  [
    ['original_sale_date', 'TEXT'],
    ['sale_date', 'TEXT'],
    ['fiscal_issued_at', 'TEXT'],
    ['date_modified_at', 'TEXT'],
    ['date_modified_by', 'INTEGER'],
    ['date_change_reason', "TEXT DEFAULT ''"],
    ['updated_at', 'TEXT'],
    ['revision', 'INTEGER NOT NULL DEFAULT 0'],
    ['administrative_data', "TEXT NOT NULL DEFAULT '{}'"],
    ['correction_kind', "TEXT NOT NULL DEFAULT ''"],
  ].forEach(([column, definition]) => _addColumn(db, 'sales', column, definition));

  _addColumn(db, 'inventory_movements', 'operational_sale_date', 'TEXT');
  _addColumn(db, 'inventory_movements', 'correction_id', 'INTEGER');

  const hasEcfDocuments = _tableExists(db, 'ecf_documents');
  const fiscalTrigger = db.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name='trg_sales_fiscal_when_ncf_issued'").get();
  const replaceFiscalTrigger = hasEcfDocuments && fiscalTrigger && !fiscalTrigger.sql.includes('ecf_documents');
  db.transaction(() => db.exec(`
    ${replaceFiscalTrigger ? 'DROP TRIGGER trg_sales_fiscal_when_ncf_issued;' : ''}
    CREATE TABLE IF NOT EXISTS sale_corrections (
      id                 INTEGER PRIMARY KEY AUTOINCREMENT,
      sale_id            INTEGER NOT NULL REFERENCES sales(id),
      action             TEXT NOT NULL,
      status             TEXT NOT NULL DEFAULT 'applied'
                           CHECK(status IN ('requested','approved','applied','rejected')),
      reason             TEXT NOT NULL,
      requested_by       INTEGER NOT NULL REFERENCES users(id),
      authorized_by      INTEGER REFERENCES users(id),
      cash_session_id    INTEGER REFERENCES cash_sessions(id),
      branch_id          INTEGER,
      terminal_id        TEXT DEFAULT '',
      idempotency_key    TEXT NOT NULL UNIQUE,
      before_data        TEXT NOT NULL,
      after_data         TEXT NOT NULL,
      affected_modules   TEXT NOT NULL DEFAULT '[]',
      metadata           TEXT NOT NULL DEFAULT '{}',
      created_at         TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );

    CREATE TABLE IF NOT EXISTS sale_date_history (
      id                 INTEGER PRIMARY KEY AUTOINCREMENT,
      sale_id            INTEGER NOT NULL REFERENCES sales(id),
      correction_id      INTEGER NOT NULL REFERENCES sale_corrections(id),
      original_sale_date TEXT NOT NULL,
      previous_sale_date TEXT NOT NULL,
      new_sale_date      TEXT NOT NULL,
      fiscal_issued_at   TEXT,
      reason             TEXT NOT NULL,
      changed_by         INTEGER NOT NULL REFERENCES users(id),
      authorized_by      INTEGER REFERENCES users(id),
      created_at         TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );

    CREATE TABLE IF NOT EXISTS sale_correction_role_permissions (
      role        TEXT NOT NULL,
      permission  TEXT NOT NULL,
      allowed     INTEGER NOT NULL DEFAULT 1 CHECK(allowed IN (0,1)),
      PRIMARY KEY(role, permission)
    );

    CREATE TABLE IF NOT EXISTS commission_adjustments (
      id                    INTEGER PRIMARY KEY AUTOINCREMENT,
      sale_id               INTEGER NOT NULL REFERENCES sales(id),
      correction_id         INTEGER NOT NULL REFERENCES sale_corrections(id),
      commission_run_id     INTEGER,
      salesperson_id        INTEGER,
      previous_sale_date    TEXT NOT NULL,
      new_sale_date         TEXT NOT NULL,
      commission_amount     REAL NOT NULL DEFAULT 0,
      original_run_status   TEXT DEFAULT '',
      status                TEXT NOT NULL DEFAULT 'pending'
                              CHECK(status IN ('pending','applied','settled','voided')),
      reason                TEXT NOT NULL,
      created_by            INTEGER NOT NULL REFERENCES users(id),
      created_at            TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );

    CREATE TABLE IF NOT EXISTS sale_correction_documents (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      correction_id  INTEGER NOT NULL REFERENCES sale_corrections(id),
      sale_id        INTEGER NOT NULL REFERENCES sales(id),
      document_role  TEXT NOT NULL
                       CHECK(document_role IN ('credit','supplemental_invoice')),
      created_at     TEXT NOT NULL DEFAULT (datetime('now','localtime')),
      UNIQUE(correction_id,sale_id)
    );

    CREATE INDEX IF NOT EXISTS idx_sales_sale_date
      ON sales(sale_date);
    CREATE INDEX IF NOT EXISTS idx_sales_original_type_status
      ON sales(original_sale_id,type,status);
    CREATE INDEX IF NOT EXISTS idx_sales_fiscal_issued
      ON sales(fiscal_issued_at);
    CREATE INDEX IF NOT EXISTS idx_sale_corrections_sale
      ON sale_corrections(sale_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_sale_date_history_sale
      ON sale_date_history(sale_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_inventory_operational_date
      ON inventory_movements(operational_sale_date);
    CREATE INDEX IF NOT EXISTS idx_commission_adjustments_sale
      ON commission_adjustments(sale_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_sale_correction_documents_correction
      ON sale_correction_documents(correction_id, sale_id);
    CREATE INDEX IF NOT EXISTS idx_sale_correction_documents_sale
      ON sale_correction_documents(sale_id, correction_id);

    CREATE TRIGGER IF NOT EXISTS trg_sales_dates_after_insert
    AFTER INSERT ON sales
    WHEN NEW.original_sale_date IS NULL OR NEW.sale_date IS NULL OR NEW.updated_at IS NULL
    BEGIN
      UPDATE sales
      SET original_sale_date=COALESCE(NEW.original_sale_date,date(NEW.created_at)),
          sale_date=COALESCE(NEW.sale_date,date(NEW.created_at)),
          updated_at=COALESCE(NEW.updated_at,NEW.created_at,datetime('now','localtime'))
      WHERE id=NEW.id;
    END;

    CREATE TRIGGER IF NOT EXISTS trg_sales_fiscal_after_insert
    AFTER INSERT ON sales
    WHEN TRIM(COALESCE(NEW.ncf,''))<>'' AND NEW.fiscal_issued_at IS NULL
    BEGIN
      UPDATE sales
      SET fiscal_issued_at=COALESCE(NEW.created_at,datetime('now','localtime'))
      WHERE id=NEW.id;
    END;

    CREATE TRIGGER IF NOT EXISTS trg_sales_fiscal_when_ncf_issued
    AFTER UPDATE OF ncf ON sales
    WHEN TRIM(COALESCE(OLD.ncf,''))=''
      AND TRIM(COALESCE(NEW.ncf,''))<>''
      AND NEW.fiscal_issued_at IS NULL
      ${hasEcfDocuments ? 'AND NOT EXISTS (SELECT 1 FROM ecf_documents e WHERE e.sale_id=NEW.id)' : ''}
    BEGIN
      UPDATE sales
      SET fiscal_issued_at=datetime('now','localtime')
      WHERE id=NEW.id;
    END;

    CREATE TRIGGER IF NOT EXISTS trg_sales_original_date_immutable
    BEFORE UPDATE OF original_sale_date ON sales
    WHEN OLD.original_sale_date IS NOT NULL
      AND NEW.original_sale_date IS NOT OLD.original_sale_date
    BEGIN
      SELECT RAISE(ABORT, 'original_sale_date es inmutable');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_sales_created_at_immutable
    BEFORE UPDATE OF created_at ON sales
    WHEN NEW.created_at IS NOT OLD.created_at
    BEGIN
      SELECT RAISE(ABORT, 'created_at es inmutable');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_sales_fiscal_date_immutable
    BEFORE UPDATE OF fiscal_issued_at ON sales
    WHEN OLD.fiscal_issued_at IS NOT NULL
      AND NEW.fiscal_issued_at IS NOT OLD.fiscal_issued_at
    BEGIN
      SELECT RAISE(ABORT, 'fiscal_issued_at es inmutable');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_sale_corrections_no_update
    BEFORE UPDATE ON sale_corrections
    BEGIN
      SELECT RAISE(ABORT, 'El historial de correcciones es inmutable');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_sale_corrections_no_delete
    BEFORE DELETE ON sale_corrections
    BEGIN
      SELECT RAISE(ABORT, 'El historial de correcciones es inmutable');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_sale_date_history_no_update
    BEFORE UPDATE ON sale_date_history
    BEGIN
      SELECT RAISE(ABORT, 'El historial de fechas es inmutable');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_sale_date_history_no_delete
    BEFORE DELETE ON sale_date_history
    BEGIN
      SELECT RAISE(ABORT, 'El historial de fechas es inmutable');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_sale_correction_documents_no_update
    BEFORE UPDATE ON sale_correction_documents
    BEGIN
      SELECT RAISE(ABORT, 'Los documentos de una corrección son inmutables');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_sale_correction_documents_no_delete
    BEFORE DELETE ON sale_correction_documents
    BEGIN
      SELECT RAISE(ABORT, 'Los documentos de una corrección son inmutables');
    END;
  `))();

  const now = db.prepare("SELECT datetime('now','localtime') value").get().value;
  db.prepare(`
    UPDATE sales
    SET original_sale_date=COALESCE(NULLIF(original_sale_date,''),date(created_at)),
        sale_date=COALESCE(NULLIF(sale_date,''),date(created_at)),
        updated_at=COALESCE(updated_at,created_at,?)
    WHERE original_sale_date IS NULL OR original_sale_date=''
       OR sale_date IS NULL OR sale_date=''
       OR updated_at IS NULL
  `).run(now);

  const managedEcf = hasEcfDocuments
    ? 'AND NOT EXISTS (SELECT 1 FROM ecf_documents e WHERE e.sale_id=sales.id)'
    : '';
  if (_tableExists(db, 'ncf_log')) {
    db.prepare(`
      UPDATE sales
      SET fiscal_issued_at=COALESCE(
        (SELECT nl.issued_at FROM ncf_log nl
         WHERE nl.sale_id=sales.id ORDER BY nl.id LIMIT 1),
        created_at
      )
      WHERE TRIM(COALESCE(ncf,''))<>'' AND fiscal_issued_at IS NULL ${managedEcf}
    `).run();
  }
  if (_tableExists(db, 'ecf_log')) {
    db.prepare(`
      UPDATE sales
      SET fiscal_issued_at=COALESCE(
        (SELECT el.emitido_at FROM ecf_log el
         WHERE el.sale_id=sales.id ORDER BY el.id LIMIT 1),
        fiscal_issued_at,
        created_at
      )
      WHERE EXISTS(SELECT 1 FROM ecf_log el WHERE el.sale_id=sales.id)
        AND fiscal_issued_at IS NULL ${managedEcf}
    `).run();
  }
  if (_tableExists(db, 'inventory_movements')) {
    db.prepare(`
      UPDATE inventory_movements
      SET operational_sale_date=(
        SELECT s.sale_date FROM sales s WHERE s.id=inventory_movements.sale_id
      )
      WHERE sale_id IS NOT NULL
        AND (operational_sale_date IS NULL OR operational_sale_date='')
    `).run();
  }

  const grant = db.prepare(`
    INSERT INTO sale_correction_role_permissions(role,permission,allowed)
    VALUES(?,?,1) ON CONFLICT(role,permission) DO NOTHING
  `);
  const manager = [
    'sales.view', 'sales.correct', 'sales.change_date',
    'sales.edit_internal_data', 'sales.request_return',
    'sales.approve_return', 'sales.issue_credit_note',
    'sales.issue_debit_note', 'sales.cancel', 'sales.replace_invoice', 'sales.refund',
    'sales.override_closed_cash', 'sales.view_audit',
  ];
  const cashier = ['sales.view', 'sales.request_return'];
  SALE_CORRECTION_PERMISSIONS.forEach(permission => grant.run('superadmin', permission));
  manager.forEach(permission => grant.run('admin', permission));
  cashier.forEach(permission => grant.run('cajero', permission));

  db.prepare(`
    INSERT INTO settings(key,value) VALUES('sales_allow_future_date','0')
    ON CONFLICT(key) DO NOTHING
  `).run();
}

function _validDate(value) {
  const clean = String(value || '').trim();
  if (!DATE_RE.test(clean)) return '';
  const parsed = new Date(`${clean}T12:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === clean
    ? clean
    : '';
}

function _json(value, fallback) {
  try {
    const parsed = JSON.parse(value);
    return parsed == null ? fallback : parsed;
  } catch {
    return fallback;
  }
}

function _serialize(value) {
  return JSON.stringify(value == null ? {} : value);
}

function _snapshot(sale) {
  return {
    id: sale.id,
    document_number: sale.document_number,
    document_number_fmt: sale.document_number_fmt,
    numero_factura: sale.numero_factura,
    numero_factura_fmt: sale.numero_factura_fmt,
    ncf: sale.ncf || '',
    type: sale.type,
    status: sale.status,
    customer_id: sale.customer_id,
    customer_name: sale.customer_name,
    customer_rnc: sale.customer_rnc,
    subtotal: sale.subtotal,
    discount_pct: sale.discount_pct,
    discount_amt: sale.discount_amt,
    tax_pct: sale.tax_pct,
    tax_amt: sale.tax_amt,
    total: sale.total,
    payment_method: sale.payment_method,
    cash_session_id: sale.cash_session_id,
    salesperson_id: sale.salesperson_id,
    created_at: sale.created_at,
    original_sale_date: sale.original_sale_date,
    sale_date: sale.sale_date,
    fiscal_issued_at: sale.fiscal_issued_at,
    revision: sale.revision || 0,
    administrative_data: _json(sale.administrative_data, {}),
  };
}

function createSaleCorrectionsRepo({
  getDb, salesRepo, returnsRepo, cashRepo, financialAccountsRepo,
}) {
  const db = () => getDb();
  const round2 = value => Math.round((Number(value) || 0) * 100) / 100;

  function paymentSummary(saleId) {
    return db().prepare(`
      SELECT COUNT(*) count,COALESCE(SUM(
        CASE WHEN EXISTS(
          SELECT 1 FROM payment_allocations pa0 WHERE pa0.payment_id=payments.id
        ) THEN COALESCE((
          SELECT SUM(pa.amount) FROM payment_allocations pa
          WHERE pa.payment_id=payments.id AND pa.sale_id=?
        ),0) ELSE amount END
      ),0) total
      FROM payments
      WHERE COALESCE(status,'active')='active' AND (
        (sale_id=? AND NOT EXISTS(
          SELECT 1 FROM payment_allocations pa0 WHERE pa0.payment_id=payments.id
        )) OR EXISTS(
          SELECT 1 FROM payment_allocations pa
          WHERE pa.payment_id=payments.id AND pa.sale_id=?
        )
      )
    `).get(saleId, saleId, saleId);
  }

  // Corregir una factura es modificar esa misma factura. Solo un impedimento
  // real lo impide: un comprobante fiscal ya emitido (la DGII no permite
  // alterarlo), una operación con efectos que no se pueden rehacer en sitio o
  // un cierre contable. Todo lo demás se ajusta sobre el documento original sin
  // emitir ningún documento nuevo.
  function directAmendmentEligibility(root, fiscal, user) {
    const reasons = [];
    const method = String(root.payment_method || '').toLowerCase();
    if (method === 'mixto') reasons.push('MIXED_PAYMENT');
    if (String(root.ncf || '').trim() || fiscal || root.fiscal_issued_at) reasons.push('FISCAL_ISSUED');
    if (Number(root.trade_in_amount || 0) > 0 || Number(root.prepaid_amount || 0) > 0) reasons.push('HAS_PREPAYMENT');
    if (String(root.import_source || '').trim() || root.source_balance != null) reasons.push('HISTORICAL_IMPORT');
    // Una diferencia en moneda extranjera exigiría recalcular la tasa histórica
    // del cobro; esa corrección sigue el flujo compensatorio.
    if (String(root.payment_currency || 'DOP').toUpperCase() !== 'DOP') reasons.push('FOREIGN_CURRENCY');
    if (root.cash_session_id) {
      const cash = db().prepare('SELECT status FROM cash_sessions WHERE id=?').get(root.cash_session_id);
      // La caja del día ya cuadrada no se reescribe: la diferencia se cobra o
      // se devuelve en la caja abierta, y eso exige permiso de administrador.
      if (cash?.status === 'closed' && !hasPermission(user, 'sales.override_closed_cash')) {
        reasons.push('CLOSED_CASH');
      }
    }
    if (closedPeriodForDate(root.sale_date)) reasons.push('CLOSED_ACCOUNTING_PERIOD');
    const related = db().prepare(`
      SELECT COUNT(*) count FROM sales
      WHERE original_sale_id=? AND status!='cancelled'
        AND (type='devolucion' OR correction_kind IN ('product_addition','debit_note'))
    `).get(root.id);
    if (Number(related?.count || 0) > 0) reasons.push('HAS_COMPENSATING_DOCUMENT');
    const serialized = db().prepare(`
      SELECT COUNT(*) count FROM sale_items si
      LEFT JOIN products p ON p.id=si.product_id
      WHERE si.sale_id=? AND (
        si.product_id IS NULL OR si.product_unit_id IS NOT NULL OR COALESCE(p.serialized,0)=1
      )
    `).get(root.id);
    if (Number(serialized?.count || 0) > 0) reasons.push('HAS_SERIALIZED_UNITS');
    if (_tableExists(db(), 'delivery_note_invoice_links')) {
      const linked = db().prepare('SELECT COUNT(*) count FROM delivery_note_invoice_links WHERE invoice_id=?').get(root.id);
      if (Number(linked?.count || 0) > 0) reasons.push('HAS_DELIVERY_NOTE');
    }
    if (commissionLinks(root.id).length) reasons.push('HAS_COMMISSION_RUN');
    return {
      eligible: reasons.length === 0,
      reasons,
    };
  }

  function userById(userId) {
    return db().prepare('SELECT id,name,role,active FROM users WHERE id=?').get(Number(userId));
  }

  function hasPermission(userOrId, permission) {
    const user = typeof userOrId === 'object' ? userOrId : userById(userOrId);
    if (!user || user.active === 0 || !SALE_CORRECTION_PERMISSIONS.includes(permission)) return false;
    return !!db().prepare(`
      SELECT 1 FROM sale_correction_role_permissions
      WHERE role=? AND permission=? AND allowed=1
    `).get(user.role, permission);
  }

  function requirePermission(user, permission) {
    if (!hasPermission(user, permission)) {
      const error = new Error(`Permiso requerido: ${permission}`);
      error.code = 'FORBIDDEN';
      throw error;
    }
  }

  function closedCashForDate(date) {
    return db().prepare(`
      SELECT id,cajero,open_date,close_date,status
      FROM cash_sessions
      WHERE status='closed'
        AND date(?) BETWEEN date(open_date) AND date(COALESCE(close_date,open_date))
      ORDER BY id DESC LIMIT 1
    `).get(date);
  }

  function closedPeriodForDate(date) {
    if (!_tableExists(db(), 'accounting_periods')) return null;
    return db().prepare(`
      SELECT id,name,date_from,date_to,status
      FROM accounting_periods
      WHERE status='cerrado' AND date_from<=? AND date_to>=?
      ORDER BY id DESC LIMIT 1
    `).get(date, date);
  }

  function commissionLinks(saleId) {
    if (!_tableExists(db(), 'seller_commission_lines')) return [];
    return db().prepare(`
      SELECT l.id line_id,l.commission_run_id,l.sale_date,l.commission_amount,
             r.salesperson_id,r.date_from,r.date_to,r.status run_status
      FROM seller_commission_lines l
      JOIN seller_commission_runs r ON r.id=l.commission_run_id
      WHERE l.source_type='sistema' AND l.source_id=?
        AND r.status!='anulado'
      ORDER BY r.id
    `).all(saleId);
  }

  function ecfState(saleId) {
    if (_tableExists(db(), 'ecf_documents')) {
      const managed = db().prepare(`
        SELECT e.status AS estado,s.fiscal_issued_at AS emitido_at,e.encf
        FROM ecf_documents e JOIN sales s ON s.id=e.sale_id WHERE e.sale_id=?
      `).get(saleId);
      if (managed) return managed;
    }
    if (!_tableExists(db(), 'ecf_log')) return null;
    return db().prepare(`
      SELECT estado,emitido_at,encf
      FROM ecf_log WHERE sale_id=? ORDER BY id DESC LIMIT 1
    `).get(saleId);
  }

  function impact(saleId, newSaleDate, userId) {
    const sale = db().prepare('SELECT * FROM sales WHERE id=?').get(Number(saleId));
    if (!sale) throw new Error('Venta no encontrada');
    const user = userById(userId);
    if (!user) throw new Error('Usuario no encontrado');
    const date = newSaleDate ? _validDate(newSaleDate) : sale.sale_date;
    if (!date) throw new Error('Fecha inválida');
    const cash = sale.cash_session_id
      ? db().prepare('SELECT id,cajero,open_date,close_date,status FROM cash_sessions WHERE id=?').get(sale.cash_session_id)
      : null;
    const targetClosedCash = closedCashForDate(date);
    const targetClosedPeriod = closedPeriodForDate(date);
    const ecf = ecfState(sale.id);
    const commissions = commissionLinks(sale.id);
    const payments = db().prepare(`
      SELECT COUNT(*) count,
             COALESCE(SUM(
               CASE WHEN EXISTS(
                 SELECT 1 FROM payment_allocations pa0 WHERE pa0.payment_id=payments.id
               ) THEN COALESCE((
                 SELECT pa.amount FROM payment_allocations pa
                 WHERE pa.payment_id=payments.id AND pa.sale_id=?
               ),0) ELSE amount END
             ),0) total,
             MAX(created_at) last_payment_at
      FROM payments
      WHERE COALESCE(status,'active')='active'
        AND (
          (
            sale_id=?
            AND NOT EXISTS(
              SELECT 1 FROM payment_allocations pa0 WHERE pa0.payment_id=payments.id
            )
          )
          OR EXISTS(
            SELECT 1 FROM payment_allocations pa
            WHERE pa.payment_id=payments.id AND pa.sale_id=?
          )
        )
    `).get(sale.id, sale.id, sale.id);
    const returns = db().prepare(`
      SELECT COUNT(*) count,COALESCE(SUM(total),0) total
      FROM sales
      WHERE original_sale_id=? AND type='devolucion' AND status!='cancelled'
    `).get(sale.id);
    const inventory = db().prepare(`
      SELECT COUNT(*) count,COALESCE(SUM(ABS(qty)),0) units
      FROM inventory_movements WHERE sale_id=?
    `).get(sale.id);
    const accounting = _tableExists(db(), 'accounting_entries')
      ? db().prepare(`
          SELECT COUNT(*) count,
                 SUM(CASE WHEN status='confirmado' THEN 1 ELSE 0 END) confirmed
          FROM accounting_entries
          WHERE source_module IN ('venta','devolucion') AND source_id=?
        `).get(sale.id)
      : { count: 0, confirmed: 0 };
    const reconciledFinancial = _tableExists(db(), 'financial_movements') &&
      _columns(db(), 'financial_movements').includes('reconciled')
      ? db().prepare(`
          SELECT COUNT(*) count FROM financial_movements
          WHERE reference_type='sale' AND reference_id=? AND reconciled=1
        `).get(sale.id)
      : { count: 0 };

    const warnings = [];
    if (targetClosedCash) {
      warnings.push({
        code: 'CLOSED_CASH',
        severity: 'high',
        message: `La fecha pertenece a la caja cerrada #${targetClosedCash.id}. El cierre y sus movimientos no serán modificados.`,
        requiresPermission: 'sales.override_closed_cash',
        permitted: hasPermission(user, 'sales.override_closed_cash'),
      });
    }
    if (targetClosedPeriod) {
      warnings.push({
        code: 'CLOSED_ACCOUNTING_PERIOD',
        severity: 'high',
        message: `El período contable "${targetClosedPeriod.name}" está cerrado. Los asientos contabilizados conservarán su fecha.`,
        requiresPermission: 'sales.override_closed_period',
        permitted: hasPermission(user, 'sales.override_closed_period'),
      });
    }
    if (ecf) {
      warnings.push({
        code: 'FISCAL_DATE_IMMUTABLE',
        severity: 'high',
        message: `El e-CF está ${ecf.estado || 'emitido'}; su fecha fiscal permanecerá en ${String(sale.fiscal_issued_at || ecf.emitido_at || '').slice(0, 10)}.`,
        permitted: true,
      });
    } else if (sale.ncf) {
      warnings.push({
        code: 'NCF_DATE_IMMUTABLE',
        severity: 'medium',
        message: 'El NCF y su fecha de emisión fiscal permanecerán sin cambios.',
        permitted: true,
      });
    }
    commissions.forEach(link => {
      warnings.push({
        code: `COMMISSION_${String(link.run_status).toUpperCase()}`,
        severity: link.run_status === 'pagado' ? 'high' : 'medium',
        message: link.run_status === 'borrador'
          ? 'La venta se moverá o retirará del corte de comisión en borrador para recalcularlo.'
          : `La comisión está ${link.run_status}; se conservará y se generará un ajuste de período.`,
        permitted: true,
      });
    });
    if (returns.count) {
      warnings.push({
        code: 'HAS_CREDIT_NOTE',
        severity: 'medium',
        message: `La factura tiene ${returns.count} devolución(es)/nota(s) de crédito relacionadas; no se alterarán.`,
        permitted: true,
      });
    }
    if (sale.payment_method === 'credito') {
      warnings.push({
        code: 'CREDIT_DUE_DATE_PRESERVED',
        severity: 'medium',
        message: 'La fecha de vencimiento y los abonos aplicados permanecerán sin cambios; cualquier recálculo requiere un proceso separado.',
        permitted: true,
      });
    }
    if (reconciledFinancial.count) {
      warnings.push({
        code: 'RECONCILED_PAYMENT_PRESERVED',
        severity: 'high',
        message: 'La factura tiene un movimiento financiero conciliado. La conciliación y la fecha del cobro no serán modificadas.',
        permitted: true,
      });
    }

    return {
      sale: { ...sale, administrative_data: _json(sale.administrative_data, {}) },
      permissions: SALE_CORRECTION_PERMISSIONS.filter(permission => hasPermission(user, permission)),
      cash,
      targetClosedCash,
      targetClosedPeriod,
      fiscal: ecf,
      payments,
      returns,
      inventory,
      accounting,
      reconciledFinancial,
      commissions,
      warnings,
      modules: [
        { id: 'sales', label: 'Ventas y reportes comerciales', effect: 'Se moverán a la nueva fecha operativa.' },
        { id: 'inventory', label: 'Inventario histórico', effect: 'Solo cambia la referencia operativa; el movimiento físico conserva su fecha real.' },
        { id: 'payments', label: 'Pagos y caja', effect: 'No cambian fechas ni cierres.' },
        { id: 'accounting', label: 'Contabilidad', effect: 'Los asientos existentes conservan su fecha de contabilización.' },
        { id: 'fiscal', label: 'NCF / e-CF', effect: 'El comprobante y la fecha fiscal no cambian.' },
        { id: 'commissions', label: 'Comisiones', effect: 'Se recalcula el borrador o se crea un ajuste si ya fue aprobado/pagado.' },
      ],
    };
  }

  function _recalculateCommissionRun(runId) {
    db().prepare(`
      UPDATE seller_commission_runs
      SET sales_total=COALESCE((SELECT SUM(sale_amount) FROM seller_commission_lines WHERE commission_run_id=?),0),
          margin_total=COALESCE((SELECT SUM(MAX(0,sale_amount-cost_amount)) FROM seller_commission_lines WHERE commission_run_id=?),0),
          commission_total=COALESCE((SELECT SUM(commission_amount) FROM seller_commission_lines WHERE commission_run_id=?),0)
      WHERE id=?
    `).run(runId, runId, runId, runId);
  }

  function changeDate({
    saleId, newSaleDate, reason, userId, authorizedByUserId,
    expectedRevision, idempotencyKey, terminalId, ipAddress,
  }) {
    const date = _validDate(newSaleDate);
    if (!date) throw new Error('Selecciona una fecha válida');
    const cleanReason = String(reason || '').trim().slice(0, 500);
    if (cleanReason.length < 5) throw new Error('El motivo es obligatorio y debe ser específico');
    const key = String(idempotencyKey || '').trim().slice(0, 120);
    if (key.length < 12) throw new Error('Clave de idempotencia inválida');

    const requester = userById(userId);
    if (!requester) throw new Error('Usuario solicitante no encontrado');
    requirePermission(requester, 'sales.correct');
    requirePermission(requester, 'sales.change_date');
    const authorizer = userById(authorizedByUserId || userId);
    if (!authorizer) throw new Error('Usuario autorizador no encontrado');
    requirePermission(authorizer, 'sales.change_date');

    const existing = db().prepare('SELECT * FROM sale_corrections WHERE idempotency_key=?').get(key);
    if (existing) {
      if (Number(existing.sale_id) !== Number(saleId) || existing.action !== 'change_sale_date') {
        throw new Error('La clave de idempotencia ya fue utilizada para otra operación');
      }
      return {
        idempotent: true,
        correctionId: existing.id,
        data: db().prepare('SELECT * FROM sales WHERE id=?').get(existing.sale_id),
        warnings: _json(existing.metadata, {}).warnings || [],
      };
    }

    const result = db().transaction(() => {
      const duplicate = db().prepare('SELECT * FROM sale_corrections WHERE idempotency_key=?').get(key);
      if (duplicate) {
        return {
          idempotent: true,
          correctionId: duplicate.id,
          data: db().prepare('SELECT * FROM sales WHERE id=?').get(duplicate.sale_id),
          warnings: _json(duplicate.metadata, {}).warnings || [],
        };
      }

      const sale = db().prepare('SELECT * FROM sales WHERE id=?').get(Number(saleId));
      if (!sale) throw new Error('Venta no encontrada');
      if (sale.type !== 'factura') throw new Error('Solo las facturas emitidas usan este flujo de corrección');
      if (sale.status !== 'completed') throw new Error('La factura anulada o devuelta totalmente no puede cambiar de fecha');
      if (date === sale.sale_date) throw new Error('La nueva fecha es igual a la fecha operativa actual');
      if (expectedRevision != null && Number(expectedRevision) !== Number(sale.revision || 0)) {
        const error = new Error('La factura fue modificada por otro usuario. Recarga el detalle antes de continuar.');
        error.code = 'CONFLICT';
        throw error;
      }

      const allowFuture = db().prepare("SELECT value FROM settings WHERE key='sales_allow_future_date'").get()?.value === '1';
      const today = db().prepare("SELECT date('now','localtime') value").get().value;
      if (date > today && !allowFuture) throw new Error('La configuración actual no permite mover facturas a fechas futuras');

      const details = impact(sale.id, date, requester.id);
      const blocking = details.warnings.find(warning => warning.requiresPermission && !warning.permitted);
      if (blocking) throw new Error(`${blocking.message} Permiso requerido: ${blocking.requiresPermission}`);
      if (details.targetClosedCash) requirePermission(authorizer, 'sales.override_closed_cash');
      if (details.targetClosedPeriod) requirePermission(authorizer, 'sales.override_closed_period');

      const before = _snapshot(sale);
      const previousDate = sale.sale_date || String(sale.created_at || '').slice(0, 10);
      const affectedModules = ['sales', 'commercial_reports', 'inventory_operational_history'];
      if (details.commissions.length) affectedModules.push('commissions');
      const now = db().prepare("SELECT datetime('now','localtime') value").get().value;

      const update = db().prepare(`
        UPDATE sales
        SET sale_date=?,
            date_modified_at=?,
            date_modified_by=?,
            date_change_reason=?,
            updated_at=?,
            revision=revision+1
        WHERE id=? AND revision=?
      `).run(date, now, requester.id, cleanReason, now, sale.id, sale.revision || 0);
      if (update.changes !== 1) {
        const error = new Error('La factura fue modificada por otro usuario. Recarga el detalle antes de continuar.');
        error.code = 'CONFLICT';
        throw error;
      }

      if (_tableExists(db(), 'inventory_movements')) {
        db().prepare(`
          UPDATE inventory_movements SET operational_sale_date=?
          WHERE sale_id=?
        `).run(date, sale.id);
      }

      const commissionChanges = [];
      for (const link of details.commissions) {
        if (link.run_status === 'borrador') {
          if (date >= link.date_from && date <= link.date_to) {
            db().prepare('UPDATE seller_commission_lines SET sale_date=? WHERE id=?').run(date, link.line_id);
            commissionChanges.push({ runId: link.commission_run_id, action: 'moved_in_draft', amount: link.commission_amount });
          } else {
            db().prepare('DELETE FROM seller_commission_lines WHERE id=?').run(link.line_id);
            commissionChanges.push({ runId: link.commission_run_id, action: 'removed_from_draft', amount: link.commission_amount });
          }
          _recalculateCommissionRun(link.commission_run_id);
        }
      }

      const afterSale = db().prepare('SELECT * FROM sales WHERE id=?').get(sale.id);
      const after = _snapshot(afterSale);
      const metadata = {
        warnings: details.warnings,
        ipAddress: String(ipAddress || '').slice(0, 80),
        paymentDatesPreserved: true,
        cashClosuresPreserved: true,
        accountingDatesPreserved: true,
        fiscalDatePreserved: true,
        commissionChanges,
      };
      const correction = db().prepare(`
        INSERT INTO sale_corrections(
          sale_id,action,status,reason,requested_by,authorized_by,cash_session_id,
          terminal_id,idempotency_key,before_data,after_data,affected_modules,metadata
        ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)
      `).run(
        sale.id, 'change_sale_date', 'applied', cleanReason,
        requester.id, authorizer.id, sale.cash_session_id || null,
        String(terminalId || '').slice(0, 120), key,
        _serialize(before), _serialize(after), _serialize(affectedModules), _serialize(metadata)
      );
      const correctionId = Number(correction.lastInsertRowid);

      for (const link of details.commissions) {
        if (link.run_status === 'aprobado' || link.run_status === 'pagado') {
          db().prepare(`
            INSERT INTO commission_adjustments(
              sale_id,correction_id,commission_run_id,salesperson_id,
              previous_sale_date,new_sale_date,commission_amount,
              original_run_status,status,reason,created_by
            ) VALUES(?,?,?,?,?,?,?,?,'pending',?,?)
          `).run(
            sale.id, correctionId, link.commission_run_id, link.salesperson_id,
            previousDate, date, link.commission_amount || 0,
            link.run_status, cleanReason, requester.id
          );
        }
      }

      db().prepare(`
        INSERT INTO sale_date_history(
          sale_id,correction_id,original_sale_date,previous_sale_date,new_sale_date,
          fiscal_issued_at,reason,changed_by,authorized_by
        ) VALUES(?,?,?,?,?,?,?,?,?)
      `).run(
        sale.id, correctionId, sale.original_sale_date || previousDate,
        previousDate, date, sale.fiscal_issued_at || null,
        cleanReason, requester.id, authorizer.id
      );

      db().prepare(`
        INSERT INTO audit_logs(user_id,user_name,action,entity,entity_id,detail,created_at)
        VALUES(?,?,?,?,?,?,?)
      `).run(
        requester.id, requester.name, 'fecha_operativa_venta_cambiada',
        'sales', sale.id,
        _serialize({
          correctionId,
          previousSaleDate: previousDate,
          newSaleDate: date,
          originalSaleDate: sale.original_sale_date,
          fiscalIssuedAt: sale.fiscal_issued_at,
          reason: cleanReason,
          authorizedBy: authorizer.id,
        }),
        now
      );

      return {
        idempotent: false,
        correctionId,
        data: afterSale,
        warnings: details.warnings,
      };
    })();

    return result;
  }

  function updateAdministrativeData({
    saleId, values, reason, userId, expectedRevision, idempotencyKey, terminalId,
  }) {
    const requester = userById(userId);
    if (!requester) throw new Error('Usuario no encontrado');
    requirePermission(requester, 'sales.correct');
    requirePermission(requester, 'sales.edit_internal_data');
    const cleanReason = String(reason || '').trim().slice(0, 500);
    if (cleanReason.length < 5) throw new Error('El motivo es obligatorio');
    const key = String(idempotencyKey || '').trim().slice(0, 120);
    if (key.length < 12) throw new Error('Clave de idempotencia inválida');
    const allowed = ['internal_note', 'order_reference', 'purchase_order', 'driver', 'route',
      'delivery_info', 'admin_comment', 'tags', 'non_fiscal_contact'];
    const patch = {};
    allowed.forEach(field => {
      if (Object.prototype.hasOwnProperty.call(values || {}, field)) {
        patch[field] = String(values[field] == null ? '' : values[field]).trim().slice(0, field === 'delivery_info' ? 1000 : 500);
      }
    });
    if (!Object.keys(patch).length) throw new Error('No hay información administrativa para guardar');

    return db().transaction(() => {
      const existing = db().prepare('SELECT * FROM sale_corrections WHERE idempotency_key=?').get(key);
      if (existing) {
        return { idempotent: true, correctionId: existing.id, data: db().prepare('SELECT * FROM sales WHERE id=?').get(existing.sale_id) };
      }
      const sale = db().prepare('SELECT * FROM sales WHERE id=?').get(Number(saleId));
      if (!sale) throw new Error('Venta no encontrada');
      if (sale.status === 'cancelled') throw new Error('Una factura anulada no admite cambios administrativos');
      if (expectedRevision != null && Number(expectedRevision) !== Number(sale.revision || 0)) {
        const error = new Error('La factura fue modificada por otro usuario. Recarga el detalle.');
        error.code = 'CONFLICT';
        throw error;
      }
      const before = _snapshot(sale);
      const admin = { ..._json(sale.administrative_data, {}), ...patch };
      const now = db().prepare("SELECT datetime('now','localtime') value").get().value;
      const changed = db().prepare(`
        UPDATE sales SET administrative_data=?,updated_at=?,revision=revision+1
        WHERE id=? AND revision=?
      `).run(_serialize(admin), now, sale.id, sale.revision || 0);
      if (changed.changes !== 1) throw new Error('La factura fue modificada por otro usuario. Recarga el detalle.');
      const updated = db().prepare('SELECT * FROM sales WHERE id=?').get(sale.id);
      const correction = db().prepare(`
        INSERT INTO sale_corrections(
          sale_id,action,status,reason,requested_by,authorized_by,cash_session_id,
          terminal_id,idempotency_key,before_data,after_data,affected_modules,metadata
        ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)
      `).run(
        sale.id, 'update_administrative_data', 'applied', cleanReason,
        requester.id, requester.id, sale.cash_session_id || null,
        String(terminalId || '').slice(0, 120), key,
        _serialize(before), _serialize(_snapshot(updated)),
        _serialize(['sales_administration']), _serialize({ changedFields: Object.keys(patch) })
      );
      db().prepare(`
        INSERT INTO audit_logs(user_id,user_name,action,entity,entity_id,detail,created_at)
        VALUES(?,?,?,?,?,?,?)
      `).run(
        requester.id, requester.name, 'datos_administrativos_venta_cambiados',
        'sales', sale.id,
        _serialize({ correctionId: Number(correction.lastInsertRowid), changedFields: Object.keys(patch), reason: cleanReason }),
        now
      );
      return { idempotent: false, correctionId: Number(correction.lastInsertRowid), data: updated };
    })();
  }

  function productCorrectionModel(saleId, userId) {
    const user = userById(userId);
    if (!user) throw new Error('Usuario no encontrado');
    requirePermission(user, 'sales.correct');

    const selected = db().prepare('SELECT * FROM sales WHERE id=?').get(Number(saleId));
    if (!selected) throw new Error('Factura no encontrada');
    const rootId = selected.correction_kind === 'product_addition' && selected.original_sale_id
      ? Number(selected.original_sale_id)
      : Number(selected.id);
    const root = db().prepare('SELECT * FROM sales WHERE id=?').get(rootId);
    if (!root || root.type !== 'factura') throw new Error('Solo se corrigen productos de una factura');
    if (root.status === 'cancelled') throw new Error('La factura anulada no admite correcciones');

    const sourceSales = db().prepare(`
      SELECT * FROM sales
      WHERE id=?
         OR (
           original_sale_id=?
           AND type='factura'
           AND correction_kind='product_addition'
           AND status!='cancelled'
         )
      ORDER BY CASE WHEN id=? THEN 0 ELSE 1 END, created_at, id
    `).all(root.id, root.id, root.id);

    const lines = [];
    for (const source of sourceSales) {
      const sourceLines = db().prepare(`
        SELECT
          MIN(si.id) sale_item_id,
          si.product_id,
          MAX(si.product_code) product_code,
          MAX(si.product_name) product_name,
          SUM(si.qty) original_qty,
          SUM(COALESCE(si.net_subtotal,si.unit_price*si.qty)) net_subtotal,
          SUM(COALESCE(si.tax_amt,0)) tax_amt,
          CASE WHEN SUM(si.qty)>0
            THEN SUM(si.unit_price*si.qty)/SUM(si.qty)
            ELSE 0 END unit_price,
          MAX(si.unit_cost) unit_cost,
          MAX(si.taxable) taxable,
          MAX(si.tax_pct) tax_pct,
          COALESCE((
            SELECT SUM(rsi.qty)
            FROM sales ret
            JOIN sale_items rsi ON rsi.sale_id=ret.id
            WHERE ret.type='devolucion'
              AND ret.original_sale_id=?
              AND ret.status!='cancelled'
              AND rsi.product_id=si.product_id
          ),0) returned_qty
        FROM sale_items si
        WHERE si.sale_id=?
        GROUP BY si.product_id
        ORDER BY MIN(si.id)
      `).all(source.id, source.id);
      for (const line of sourceLines) {
        const currentQty = Math.max(0, Number(line.original_qty || 0) - Number(line.returned_qty || 0));
        if (currentQty <= 0) continue;
        lines.push({
          ...line,
          source_sale_id: source.id,
          source_document_number: source.document_number_fmt || source.numero_factura_fmt || `#${source.id}`,
          source_kind: source.id === root.id ? 'original' : 'supplemental_invoice',
          current_qty: currentQty,
        });
      }
    }

    const products = db().prepare(`
      SELECT id,code,barcode,name,cost,price,wholesale,taxable,tax_pct,stock,unit
      FROM products WHERE active=1 ORDER BY name,id
    `).all();
    const fiscal = ecfState(root.id);
    const directAmendment = directAmendmentEligibility(root, fiscal, user);
    const warnings = [];
    if (fiscal) {
      warnings.push({
        code: 'FISCAL_DOCUMENT_PRESERVED',
        severity: 'high',
        message: 'El e-CF original permanecerá intacto. Los aumentos quedarán respaldados internamente y la operación se mostrará como una sola factura Ajustada.',
      });
    } else if (root.ncf) {
      warnings.push({
        code: 'NCF_PRESERVED',
        severity: 'medium',
        message: 'El NCF original permanecerá intacto. Las reducciones generarán nota de crédito y los aumentos quedarán como respaldo interno de la factura Ajustada.',
      });
    }
    if (root.payment_method === 'mixto') {
      warnings.push({
        code: 'MIXED_PAYMENT',
        severity: 'medium',
        message: 'Para los aumentos debes escoger un método simple; las reducciones conservan la trazabilidad del pago original.',
      });
    }
    if (directAmendment.eligible) {
      const settlement = String(root.payment_method || '').toLowerCase() === 'credito'
        ? 'El saldo pendiente del cliente se ajusta por la diferencia.'
        : 'La diferencia se cobra o se devuelve por caja, sin emitir otro recibo.';
      warnings.unshift({
        code: 'DIRECT_AMENDMENT',
        severity: 'info',
        message: `Esta factura no tiene comprobante fiscal: se corregirá sobre sí misma, sin crear otra factura ni una devolución. ${settlement}`.trim(),
      });
    }

    return {
      root: { ...root, administrative_data: _json(root.administrative_data, {}) },
      selectedSaleId: selected.id,
      lines,
      products,
      warnings,
      correctionMode: directAmendment.eligible ? 'direct_amendment' : 'compensating_documents',
      directAmendment,
      permissions: SALE_CORRECTION_PERMISSIONS.filter(permission => hasPermission(user, permission)),
    };
  }

  function correctProducts({
    saleId, lines, addedItems, reason, userId, expectedRevision,
    idempotencyKey, terminalId, session, additionPaymentMethod,
    correctionIntent = 'reduction_only',
  }) {
    if (!salesRepo || !returnsRepo) throw new Error('El servicio de corrección de productos no está disponible');
    const requester = userById(userId);
    if (!requester) throw new Error('Usuario no encontrado');
    requirePermission(requester, 'sales.correct');
    const cleanReason = String(reason || '').trim().replace(/\s+/g, ' ').slice(0, 500);
    if (cleanReason.length < 5) throw new Error('El motivo es obligatorio y debe ser específico');
    const key = String(idempotencyKey || '').trim().slice(0, 120);
    if (key.length < 12) throw new Error('Clave de idempotencia inválida');
    const intent = String(correctionIntent || 'reduction_only').trim().toLowerCase();
    if (!['reduction_only', 'addition_only', 'mixed'].includes(intent)) {
      throw new Error('Tipo de corrección de productos inválido');
    }

    const selectedForKey = db().prepare(`
      SELECT id,original_sale_id,correction_kind FROM sales WHERE id=?
    `).get(Number(saleId));
    if (!selectedForKey) throw new Error('Factura no encontrada');
    const requestedRootId = selectedForKey.correction_kind === 'product_addition' &&
      selectedForKey.original_sale_id
      ? Number(selectedForKey.original_sale_id)
      : Number(selectedForKey.id);
    const existing = db().prepare('SELECT * FROM sale_corrections WHERE idempotency_key=?').get(key);
    if (existing) {
      if (existing.action !== 'correct_products' || Number(existing.sale_id) !== requestedRootId) {
        throw new Error('La clave de idempotencia ya fue utilizada para otra operación');
      }
      const metadata = _json(existing.metadata, {});
      return {
        idempotent: true,
        correctionId: existing.id,
        returnIds: metadata.returnIds || [],
        additionSaleId: metadata.additionSaleId || null,
        creditTotal: metadata.creditTotal || 0,
        additionTotal: metadata.additionTotal || 0,
        overpayment: metadata.overpayment || 0,
      };
    }

    const beforeModel = productCorrectionModel(saleId, requester.id);
    const beforeRoot = beforeModel.root;
    if (expectedRevision != null && Number(expectedRevision) !== Number(beforeRoot.revision || 0)) {
      const error = new Error('La factura fue modificada por otro usuario. Recarga la corrección antes de continuar.');
      error.code = 'CONFLICT';
      throw error;
    }

    const requestedLines = new Map();
    for (const row of Array.isArray(lines) ? lines : []) {
      const sourceSaleId = Number(row?.sourceSaleId);
      const productId = Number(row?.productId);
      const targetQty = Number(row?.targetQty);
      const targetUnitPrice = row?.targetUnitPrice == null || row?.targetUnitPrice === ''
        ? null : Number(row.targetUnitPrice);
      if (!Number.isInteger(sourceSaleId) || !Number.isInteger(productId) ||
          !Number.isInteger(targetQty) || targetQty < 0 || targetQty > 999999) {
        throw new Error('Hay una cantidad de producto inválida');
      }
      if (targetUnitPrice != null &&
          (!Number.isFinite(targetUnitPrice) || targetUnitPrice < 0 || targetUnitPrice > 999999999)) {
        throw new Error('Hay un precio de producto inválido');
      }
      const lineKey = `${sourceSaleId}:${productId}`;
      if (requestedLines.has(lineKey)) throw new Error('Hay una línea de producto duplicada');
      requestedLines.set(lineKey, {
        targetQty,
        targetUnitPrice: targetUnitPrice == null ? null : round2(targetUnitPrice),
      });
    }

    const reductionsBySale = new Map();
    const additionRows = [];
    let hasPriceChange = false;
    let hasQuantityReduction = false;
    let hasQuantityAddition = false;
    for (const current of beforeModel.lines) {
      const lineKey = `${current.source_sale_id}:${current.product_id}`;
      const requested = requestedLines.get(lineKey);
      const targetQty = requested
        ? requested.targetQty
        : Number(current.current_qty);
      const delta = targetQty - Number(current.current_qty);
      const originalQty = Number(current.original_qty || 0);
      const snapshotTotal = Number(current.net_subtotal || 0) + Number(current.tax_amt || 0);
      const historicalUnitPrice = originalQty > 0 && snapshotTotal >= 0
        ? round2(snapshotTotal / originalQty)
        : round2(current.unit_price || 0);
      const priceChanged = requested?.targetUnitPrice != null &&
        Math.abs(requested.targetUnitPrice - historicalUnitPrice) > 0.005;
      if (priceChanged) {
        hasPriceChange = true;
        // Un comprobante fiscal o una operación ya comprometida no se puede
        // reescribir. Sustituir su precio requiere acreditar la línea vigente
        // completa y respaldar la cantidad final al precio corregido. El efecto
        // neto de inventario sigue siendo únicamente targetQty-currentQty.
        if (Number(current.current_qty) > 0) {
          const group = reductionsBySale.get(Number(current.source_sale_id)) || [];
          group.push({ product_id: Number(current.product_id), qty: Number(current.current_qty) });
          reductionsBySale.set(Number(current.source_sale_id), group);
        }
        if (targetQty > 0) {
          additionRows.push({
            product_id: Number(current.product_id),
            qty: targetQty,
            unit_price: requested.targetUnitPrice,
            taxable: current.taxable,
            tax_pct: current.tax_pct,
            price_source: 'corrected',
            existing_line: true,
            price_replacement: true,
          });
        }
        continue;
      }
      if (delta < 0) {
        hasQuantityReduction = true;
        const group = reductionsBySale.get(Number(current.source_sale_id)) || [];
        group.push({ product_id: Number(current.product_id), qty: Math.abs(delta) });
        reductionsBySale.set(Number(current.source_sale_id), group);
      } else if (delta > 0) {
        hasQuantityAddition = true;
        additionRows.push({
          product_id: Number(current.product_id),
          qty: delta,
          unit_price: requested?.targetUnitPrice ?? historicalUnitPrice,
          taxable: current.taxable,
          tax_pct: current.tax_pct,
          price_source: 'historical',
          existing_line: true,
        });
      }
    }

    for (const row of Array.isArray(addedItems) ? addedItems : []) {
      const productId = Number(row?.productId);
      const qty = Number(row?.qty);
      const unitPrice = Number(row?.unitPrice);
      if (!Number.isInteger(productId) || !Number.isInteger(qty) || qty <= 0 || qty > 999999) {
        throw new Error('Hay un producto agregado con cantidad inválida');
      }
      if (!Number.isFinite(unitPrice) || unitPrice < 0 || unitPrice > 999999999) {
        throw new Error('Hay un producto agregado con precio inválido');
      }
      additionRows.push({
        product_id: productId,
        qty,
        unit_price: Math.round(unitPrice * 100) / 100,
        price_source: 'current_or_authorized',
        existing_line: false,
      });
      hasQuantityAddition = true;
    }

    // La intención controla cambios reales de cantidad. Una sustitución técnica
    // por cambio de precio puede necesitar ambos respaldos sin convertirse en
    // una adición o devolución comercial para el cliente.
    if (intent === 'reduction_only' && hasQuantityAddition) {
      throw new Error('Esta corrección es una reducción y no puede generar aumentos ni otra factura');
    }
    if (intent === 'addition_only' && hasQuantityReduction) {
      throw new Error('Esta corrección es un aumento y no puede reducir productos');
    }

    if (!reductionsBySale.size && !additionRows.length && !hasPriceChange) {
      throw new Error('No hay cambios de productos para aplicar');
    }

    if (beforeModel.directAmendment?.eligible) {
      return db().transaction(() => {
        const duplicate = db().prepare('SELECT * FROM sale_corrections WHERE idempotency_key=?').get(key);
        if (duplicate) {
          const metadata = _json(duplicate.metadata, {});
          return {
            idempotent: true,
            correctionId: duplicate.id,
            directAmendment: true,
            returnIds: [], additionSaleId: null,
            creditTotal: metadata.creditTotal || 0,
            additionTotal: metadata.additionTotal || 0,
            netDifference: metadata.netDifference || 0,
          };
        }
        const lockedRoot = db().prepare('SELECT * FROM sales WHERE id=?').get(beforeRoot.id);
        if (!lockedRoot || Number(lockedRoot.revision || 0) !== Number(beforeRoot.revision || 0)) {
          const error = new Error('La factura fue modificada por otro usuario. Recarga la corrección antes de continuar.');
          error.code = 'CONFLICT';
          throw error;
        }
        const stillEligible = directAmendmentEligibility(
          lockedRoot,
          ecfState(lockedRoot.id),
          requester
        );
        if (!stillEligible.eligible) {
          const error = new Error('La factura recibió un pago, documento fiscal o vínculo mientras se corregía. Recarga antes de continuar.');
          error.code = 'CONFLICT';
          throw error;
        }

        const discountPct = Math.max(0, Math.min(99.99, Number(lockedRoot.discount_pct || 0)));
        const discountFactor = 1 - (discountPct / 100);
        const desiredByProduct = new Map();
        for (const current of beforeModel.lines) {
          const lineKey = `${current.source_sale_id}:${current.product_id}`;
          const requested = requestedLines.get(lineKey);
          const qty = requested ? requested.targetQty : Number(current.current_qty || 0);
          if (!qty) continue;
          const originalQty = Number(current.original_qty || 0);
          const originalFinal = originalQty > 0
            ? round2((Number(current.net_subtotal || 0) + Number(current.tax_amt || 0)) / originalQty)
            : round2(current.unit_price || 0);
          desiredByProduct.set(Number(current.product_id), {
            product_id: Number(current.product_id), qty,
            final_price: requested?.targetUnitPrice ?? originalFinal,
            taxable: Number(current.taxable) === 0 ? 0 : 1,
            tax_pct: Math.max(0, Number(current.tax_pct || 0)),
          });
        }
        for (const row of additionRows) {
          if (row.existing_line) continue;
          if (desiredByProduct.has(Number(row.product_id))) {
            const current = desiredByProduct.get(Number(row.product_id));
            current.qty += Number(row.qty || 0);
            current.final_price = round2(row.unit_price);
          } else {
            desiredByProduct.set(Number(row.product_id), {
              product_id: Number(row.product_id), qty: Number(row.qty),
              final_price: round2(row.unit_price), taxable: row.taxable, tax_pct: row.tax_pct,
            });
          }
        }
        const desired = [...desiredByProduct.values()];
        if (!desired.length) throw new Error('La factura debe conservar al menos un producto');

        const oldItems = db().prepare('SELECT * FROM sale_items WHERE sale_id=? ORDER BY id').all(lockedRoot.id);
        const oldQty = new Map();
        oldItems.forEach(item => oldQty.set(Number(item.product_id),
          (oldQty.get(Number(item.product_id)) || 0) + Number(item.qty || 0)));
        const prepared = desired.map(row => {
          const product = db().prepare(`
            SELECT id,code,name,cost,taxable,tax_pct,stock,active,COALESCE(serialized,0) serialized
            FROM products WHERE id=?
          `).get(row.product_id);
          if (!product || product.active !== 1 || product.serialized) {
            throw new Error('Uno de los productos no está disponible para corrección directa');
          }
          const addedQty = Number(row.qty) - Number(oldQty.get(product.id) || 0);
          if (addedQty > Number(product.stock || 0)) {
            throw new Error(`Stock disponible insuficiente para "${product.name}"`);
          }
          const finalPrice = round2(row.final_price);
          const storedPrice = round2(finalPrice / discountFactor);
          const lineFinal = round2(finalPrice * row.qty);
          const taxable = row.taxable == null ? (Number(product.taxable) === 0 ? 0 : 1) : (Number(row.taxable) === 0 ? 0 : 1);
          const taxPct = taxable ? Math.max(0, Math.min(100, Number(row.tax_pct ?? product.tax_pct) || 0)) : 0;
          const net = taxable && taxPct > 0 ? round2(lineFinal / (1 + taxPct / 100)) : lineFinal;
          return {
            product_id: product.id, product_code: product.code, product_name: product.name,
            unit_cost: round2(product.cost), unit_price: storedPrice, qty: Number(row.qty),
            subtotal: round2(storedPrice * row.qty), taxable, tax_pct: taxPct,
            tax_amt: round2(lineFinal - net), net_subtotal: net, line_final: lineFinal,
          };
        });

        const itemTotal = round2(prepared.reduce((sum, row) => sum + row.line_final, 0));
        const taxAmt = round2(prepared.reduce((sum, row) => sum + row.tax_amt, 0));
        const grossSubtotal = round2(prepared.reduce((sum, row) => sum + row.subtotal, 0));
        const discountAmt = round2(grossSubtotal - itemTotal);
        // Los cargos adicionales no cambian al corregir artículos, pero forman
        // parte del desglose: su neto va al subtotal y su ITBIS al impuesto, o
        // el documento corregido dejaría de cumplir subtotal + ITBIS = total.
        const chargeParts = _tableExists(db(), 'sale_charges')
          ? db().prepare(`SELECT COALESCE(SUM(amount),0) amount,
              COALESCE(SUM(CASE WHEN COALESCE(net_subtotal,0)>0 THEN net_subtotal ELSE amount END),0) net,
              COALESCE(SUM(tax_amt),0) tax
              FROM sale_charges WHERE sale_id=?`).get(lockedRoot.id)
          : null;
        const charges = round2(chargeParts ? chargeParts.amount : (lockedRoot.additional_charges_total || 0));
        const chargesNet = round2(chargeParts ? chargeParts.net : charges);
        const chargesTax = round2(chargeParts ? chargeParts.tax : 0);
        const newTotal = round2(itemTotal + charges);
        const newSubtotal = round2(itemTotal - taxAmt + chargesNet);
        const newTaxAmt = round2(taxAmt + chargesTax);
        const delta = round2(newTotal - Number(lockedRoot.total || 0));

        // El dinero sigue al método real de la factura: el crédito mueve el saldo
        // del cliente y un cobro ya recibido mueve la caja. En ningún caso se
        // emite un documento nuevo por la diferencia.
        const method = String(lockedRoot.payment_method || '').toLowerCase();
        const isCredit = method === 'credito';
        const paidTotal = round2(Number(paymentSummary(lockedRoot.id).total || 0));
        let newBalance = null;
        if (isCredit) {
          const customer = db().prepare('SELECT balance,credit_limit FROM customers WHERE id=?').get(lockedRoot.customer_id);
          if (!customer) throw new Error('Cliente no encontrado');
          if (paidTotal > 0.005 && newTotal < paidTotal - 0.005) {
            throw new Error(
              `Esta factura ya tiene RD$${paidTotal.toFixed(2)} cobrados en abonos. ` +
              'Puedes reducirla hasta ese monto; para bajar más, primero devuelve el excedente al cliente.'
            );
          }
          newBalance = round2(Number(customer.balance || 0) + delta);
          if (newBalance < -0.005) throw new Error('La corrección produciría un balance de cliente inconsistente');
          if (delta > 0.005 && Number(customer.credit_limit || 0) > 0 &&
              newBalance > Number(customer.credit_limit) + 0.005) {
            throw new Error('La corrección supera el límite de crédito disponible del cliente');
          }
        }
        const originalSession = lockedRoot.cash_session_id
          ? db().prepare('SELECT id,status FROM cash_sessions WHERE id=?').get(lockedRoot.cash_session_id)
          : null;
        const originalSessionOpen = !!originalSession && originalSession.status !== 'closed';
        // La caja del día original se reutiliza mientras siga abierta; si ya
        // cerró, la diferencia entra o sale por la caja abierta de hoy.
        const settlementSessionId = originalSessionOpen
          ? Number(originalSession.id)
          : (session?.id ? Number(session.id) : null);
        const settlesCash = !isCredit && Math.abs(delta) > 0.005;
        // Sacar dinero de la caja sigue siendo un reembolso aunque no se emita
        // ningún documento por él.
        if (settlesCash && delta < 0) requirePermission(requester, 'sales.refund');
        if (settlesCash && !settlementSessionId) {
          throw new Error(delta > 0
            ? 'Debes abrir la caja para cobrar la diferencia de esta corrección'
            : 'Debes abrir la caja para devolver la diferencia de esta corrección');
        }

        const movementIds = [];
        const newQty = new Map(prepared.map(row => [row.product_id, row.qty]));
        const allProductIds = new Set([...oldQty.keys(), ...prepared.map(row => row.product_id)]);
        for (const productId of allProductIds) {
          const beforeQty = Number(oldQty.get(productId) || 0);
          const afterQty = Number(newQty.get(productId) || 0);
          const stockDelta = beforeQty - afterQty;
          if (!stockDelta) continue;
          if (require('../../lib/inventory-terminal-branch').branchModeActive(db())) {
            // Inventario por sucursal: el ajuste va a la sucursal comprobada de la salida
            // original; si no hay trazabilidad, toda la corrección se revierte.
            const stockLib = require('../../lib/inventory-branch-stock');
            const applied = stockLib.applyBranchStockDelta(db(), {
              productId, branchId: stockLib.saleStockBranch(db(), Number(lockedRoot.id), productId),
              delta: stockDelta, type: 'ajuste',
              reason: `Corrección de factura ${lockedRoot.document_number_fmt || '#' + lockedRoot.id}: ${cleanReason}`,
              saleId: lockedRoot.id, userId: requester.id,
            });
            db().prepare('UPDATE inventory_movements SET operational_sale_date=? WHERE id=?').run(lockedRoot.sale_date, applied.movementId);
            movementIds.push(applied.movementId);
            continue;
          }
          const product = db().prepare('SELECT stock FROM products WHERE id=?').get(productId);
          const stockBefore = Number(product?.stock || 0);
          const stockAfter = stockBefore + stockDelta;
          if (stockAfter < 0) throw new Error('Stock insuficiente para aplicar la corrección');
          db().prepare("UPDATE products SET stock=?,updated_at=datetime('now','localtime') WHERE id=?")
            .run(stockAfter, productId);
          const movement = db().prepare(`
            INSERT INTO inventory_movements(
              product_id,type,qty,qty_before,qty_after,reason,sale_id,user_id,operational_sale_date
            ) VALUES(?,'ajuste',?,?,?,?,?,?,?)
          `).run(productId, stockDelta, stockBefore, stockAfter,
            `Corrección de factura ${lockedRoot.document_number_fmt || '#' + lockedRoot.id}: ${cleanReason}`,
            lockedRoot.id, requester.id, lockedRoot.sale_date);
          movementIds.push(Number(movement.lastInsertRowid));
        }

        db().prepare('DELETE FROM sale_items WHERE sale_id=?').run(lockedRoot.id);
        const insertItem = db().prepare(`
          INSERT INTO sale_items(
            sale_id,product_id,product_code,product_name,unit_cost,unit_price,qty,subtotal,
            taxable,tax_pct,tax_amt,net_subtotal,product_unit_id
          ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,NULL)
        `);
        prepared.forEach(row => insertItem.run(
          lockedRoot.id,row.product_id,row.product_code,row.product_name,row.unit_cost,row.unit_price,
          row.qty,row.subtotal,row.taxable,row.tax_pct,row.tax_amt,row.net_subtotal
        ));
        const changed = db().prepare(`
          UPDATE sales SET subtotal=?,discount_amt=?,tax_amt=?,total=?,charges_in_subtotal=1,
            revision=revision+1,updated_at=datetime('now','localtime')
          WHERE id=? AND revision=?
        `).run(newSubtotal, discountAmt, newTaxAmt, newTotal, lockedRoot.id, lockedRoot.revision || 0);
        if (changed.changes !== 1) {
          const error = new Error('La factura fue modificada por otro usuario. Recarga la corrección antes de continuar.');
          error.code = 'CONFLICT';
          throw error;
        }
        if (isCredit) {
          db().prepare("UPDATE customers SET balance=?,updated_at=datetime('now','localtime') WHERE id=?")
            .run(Math.max(0, newBalance), lockedRoot.customer_id);
        }
        const totalsSessionId = originalSessionOpen
          ? Number(originalSession.id)
          : (settlesCash ? settlementSessionId : null);
        if (totalsSessionId) {
          db().prepare('UPDATE cash_sessions SET sales_total=MAX(0,ROUND(sales_total+?,2)) WHERE id=?')
            .run(delta, totalsSessionId);
        }
        let cashMovementId = null;
        if (settlesCash) {
          const reference = lockedRoot.document_number_fmt || `#${lockedRoot.id}`;
          cashMovementId = cashRepo.addMovement({
            sessionId: settlementSessionId,
            type: delta > 0 ? 'venta' : 'devolucion',
            amount: delta,
            method,
            referenceId: lockedRoot.id,
            description: delta > 0
              ? `Corrección factura ${reference} · cobro adicional`
              : `Corrección factura ${reference} · devolución al cliente`,
            userId: requester.id,
          });
          // El cobro que entró por una cuenta bancaria o de tarjeta se corrige
          // en esa misma cuenta, nunca en efectivo.
          if (lockedRoot.financial_account_id && method !== 'efectivo' && financialAccountsRepo) {
            financialAccountsRepo.addMovement({
              accountId: lockedRoot.financial_account_id,
              type: delta > 0 ? 'venta' : 'retiro',
              amount: delta,
              description: `Corrección factura ${reference}`,
              referenceType: 'sale',
              referenceId: lockedRoot.id,
              method,
              userId: requester.id,
            });
            db().prepare('UPDATE sales SET account_amount=ROUND(COALESCE(account_amount,0)+?,2) WHERE id=?')
              .run(delta, lockedRoot.id);
          }
        }

        const afterModel = productCorrectionModel(lockedRoot.id, requester.id);
        const creditTotal = delta < 0 ? Math.abs(delta) : 0;
        const additionTotal = delta > 0 ? delta : 0;
        const metadata = {
          directAmendment: true, returnIds: [], additionSaleId: null,
          creditTotal, additionTotal, overpayment: 0, netDifference: delta,
          correctionIntent: intent, previousTotal: Number(lockedRoot.total || 0), newTotal,
          priceChanged: hasPriceChange, originalFiscalDocumentPreserved: false,
          paymentMethod: method, settledInCash: settlesCash,
          cashMovementId, cashSessionId: settlementSessionId,
          previousPaidTotal: paidTotal,
        };
        const correction = db().prepare(`
          INSERT INTO sale_corrections(
            sale_id,action,status,reason,requested_by,authorized_by,cash_session_id,
            terminal_id,idempotency_key,before_data,after_data,affected_modules,metadata
          ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)
        `).run(
          lockedRoot.id,'correct_products','applied',cleanReason,requester.id,requester.id,
          session?.id || lockedRoot.cash_session_id || null,String(terminalId || '').slice(0,120),key,
          _serialize({ sale:_snapshot(lockedRoot), items:oldItems }),
          _serialize({ sale:_snapshot(afterModel.root), items:prepared }),
          _serialize(['sales','inventory','accounts_receivable','accounting','reports']),
          _serialize(metadata)
        );
        const correctionId = Number(correction.lastInsertRowid);
        if (movementIds.length) {
          const placeholders = movementIds.map(() => '?').join(',');
          db().prepare(`UPDATE inventory_movements SET correction_id=? WHERE id IN (${placeholders})`)
            .run(correctionId, ...movementIds);
        }
        const now = db().prepare("SELECT datetime('now','localtime') value").get().value;
        db().prepare(`
          INSERT INTO audit_logs(user_id,user_name,action,entity,entity_id,detail,created_at)
          VALUES(?,?,?,?,?,?,?)
        `).run(requester.id,requester.name,'factura_corregida_en_sitio','sales',lockedRoot.id,
          _serialize({ correctionId,reason:cleanReason,...metadata }),now);
        return {
          idempotent:false,correctionId,directAmendment:true,returnIds:[],additionSaleId:null,
          creditTotal,additionTotal,overpayment:0,netDifference:delta,data:afterModel.root,
        };
      })();
    }
    if (reductionsBySale.size) {
      requirePermission(requester, 'sales.request_return');
      requirePermission(requester, 'sales.issue_credit_note');
      const reductionNeedsCash = [...reductionsBySale.keys()].some(sourceSaleId => {
        const source = db().prepare('SELECT payment_method FROM sales WHERE id=?').get(sourceSaleId);
        return ['efectivo','mixto'].includes(String(source?.payment_method || '').toLowerCase());
      });
      if (reductionNeedsCash && !session?.id) {
        throw new Error('Debes tener la caja abierta para entregar el reembolso en efectivo');
      }
    }
    if (additionRows.length) {
      requirePermission(requester, 'sales.issue_debit_note');
    }

    const allowedMethods = new Set(['efectivo', 'tarjeta', 'transferencia', 'credito']);
    let method = String(additionPaymentMethod || beforeRoot.payment_method || 'efectivo').toLowerCase();
    if (!allowedMethods.has(method)) method = 'efectivo';
    if (additionRows.length && method !== 'credito' && !session?.id) {
      throw new Error('Debes tener la caja abierta para cobrar los productos agregados');
    }
    if (additionRows.length && method === 'credito' && Number(beforeRoot.customer_id) === 1) {
      throw new Error('Consumidor Final no puede recibir un aumento vinculado a crédito');
    }

    return db().transaction(() => {
      const duplicate = db().prepare('SELECT * FROM sale_corrections WHERE idempotency_key=?').get(key);
      if (duplicate) {
        if (duplicate.action !== 'correct_products' || Number(duplicate.sale_id) !== Number(beforeRoot.id)) {
          throw new Error('La clave de idempotencia ya fue utilizada para otra operación');
        }
        const metadata = _json(duplicate.metadata, {});
        return {
          idempotent: true,
          correctionId: duplicate.id,
          returnIds: metadata.returnIds || [],
          additionSaleId: metadata.additionSaleId || null,
          creditTotal: metadata.creditTotal || 0,
          additionTotal: metadata.additionTotal || 0,
          overpayment: metadata.overpayment || 0,
        };
      }
      const lockedRoot = db().prepare('SELECT * FROM sales WHERE id=?').get(beforeRoot.id);
      if (!lockedRoot || Number(lockedRoot.revision || 0) !== Number(beforeRoot.revision || 0)) {
        const error = new Error('La factura fue modificada por otro usuario. Recarga la corrección antes de continuar.');
        error.code = 'CONFLICT';
        throw error;
      }

      const returnIds = [];
      let creditTotal = 0;
      let overpayment = 0;
      for (const [sourceSaleId, returnItems] of reductionsBySale.entries()) {
        const result = returnsRepo.create({
          originalSaleId: sourceSaleId,
          items: returnItems,
          session,
          user: requester,
          reason: `Corrección de productos: ${cleanReason}`,
        });
        returnIds.push(Number(result.returnId));
        creditTotal = Math.round((creditTotal + Number(result.total || 0)) * 100) / 100;
        overpayment = Math.round((overpayment + Number(result.overpayment || 0)) * 100) / 100;
      }

      let additionSaleId = null;
      let additionTotal = 0;
      if (additionRows.length) {
        const prepared = additionRows.map(row => {
          const product = db().prepare(`
            SELECT id,code,name,cost,price,wholesale,taxable,tax_pct,stock,active
            FROM products WHERE id=?
          `).get(row.product_id);
          if (!product || product.active !== 1) throw new Error('Uno de los productos agregados no existe o está inactivo');
          return {
            product_id: product.id,
            product_code: product.code,
            product_name: product.name,
            unit_cost: Number(product.cost || 0),
            unit_price: Number(row.unit_price),
            taxable: row.taxable ?? product.taxable,
            tax_pct: row.tax_pct ?? product.tax_pct,
            qty: row.qty,
          };
        });
        const addition = salesRepo.create({
          session: session?.id ? session : null,
          customer: {
            id: beforeRoot.customer_id,
            name: beforeRoot.customer_name,
            rnc: beforeRoot.customer_rnc,
            customer_type: beforeRoot.customer_type,
            trade_name: beforeRoot.customer_trade_name,
            address: beforeRoot.customer_address,
            phone: beforeRoot.customer_phone,
            email: beforeRoot.customer_email,
            contact_id: beforeRoot.customer_contact_id,
            contact: beforeRoot.customer_contact_id ? {
              id: beforeRoot.customer_contact_id,
              name: beforeRoot.customer_contact_name,
              document: beforeRoot.customer_contact_document,
              role: beforeRoot.customer_contact_role,
              phone: beforeRoot.customer_contact_phone,
              email: beforeRoot.customer_contact_email,
            } : null,
            preserve_customer_snapshot: true,
            preserve_contact_snapshot: true,
          },
          items: prepared,
          payment: {
            method,
            priceMode: beforeRoot.price_mode || 'retail',
            financialAccountId: method === 'transferencia' || method === 'tarjeta'
              ? beforeRoot.financial_account_id || null : null,
            exchangeRate: beforeRoot.exchange_rate || 1,
            cardBrand: method === 'tarjeta' ? beforeRoot.card_brand || '' : '',
            cardLast4: method === 'tarjeta' ? beforeRoot.card_last4 || '' : '',
            reference: `Corrección factura ${beforeRoot.document_number_fmt || beforeRoot.id}`,
            salespersonId: beforeRoot.salesperson_id || null,
          },
          user: requester,
          type: 'factura',
          trustedCustomerSnapshot: true,
        });
        additionSaleId = Number(addition.saleId);
        additionTotal = Number(addition.total || 0);
        db().prepare(`
          UPDATE sales
          SET original_sale_id=?,correction_kind='product_addition',
              notes=?,updated_at=datetime('now','localtime')
          WHERE id=?
        `).run(
          beforeRoot.id,
          `Aumento vinculado por corrección de productos · ${cleanReason}`,
          additionSaleId
        );
      }

      const revisionUpdate = db().prepare(`
        UPDATE sales
        SET revision=revision+1,updated_at=datetime('now','localtime')
        WHERE id=? AND revision=?
      `).run(beforeRoot.id, beforeRoot.revision || 0);
      if (revisionUpdate.changes !== 1) {
        const error = new Error('La factura fue modificada por otro usuario. Recarga la corrección antes de continuar.');
        error.code = 'CONFLICT';
        throw error;
      }

      const afterModel = productCorrectionModel(beforeRoot.id, requester.id);
      const beforeData = {
        sale: _snapshot(beforeRoot),
        effective_items: beforeModel.lines.map(row => ({
          source_sale_id: row.source_sale_id,
          product_id: row.product_id,
          product_name: row.product_name,
          qty: row.current_qty,
          unit_price: row.unit_price,
        })),
      };
      const afterData = {
        sale: _snapshot(afterModel.root),
        effective_items: afterModel.lines.map(row => ({
          source_sale_id: row.source_sale_id,
          product_id: row.product_id,
          product_name: row.product_name,
          qty: row.current_qty,
          unit_price: row.unit_price,
        })),
      };
      const metadata = {
        returnIds,
        additionSaleId,
        creditTotal,
        additionTotal,
        overpayment,
        netDifference: Math.round((additionTotal - creditTotal) * 100) / 100,
        paymentMethod: additionRows.length ? method : null,
        correctionIntent: intent,
        originalFiscalDocumentPreserved: true,
      };
      const correction = db().prepare(`
        INSERT INTO sale_corrections(
          sale_id,action,status,reason,requested_by,authorized_by,cash_session_id,
          terminal_id,idempotency_key,before_data,after_data,affected_modules,metadata
        ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)
      `).run(
        beforeRoot.id, 'correct_products', 'applied', cleanReason,
        requester.id, requester.id, session?.id || beforeRoot.cash_session_id || null,
        String(terminalId || '').slice(0, 120), key,
        _serialize(beforeData), _serialize(afterData),
        _serialize(['sales','inventory','payments','accounts_receivable','accounting','fiscal','reports']),
        _serialize(metadata)
      );
      const correctionId = Number(correction.lastInsertRowid);
      const linkDocument = db().prepare(`
        INSERT INTO sale_correction_documents(correction_id,sale_id,document_role)
        VALUES(?,?,?)
      `);
      returnIds.forEach(id => linkDocument.run(correctionId, id, 'credit'));
      if (additionSaleId) linkDocument.run(correctionId, additionSaleId, 'supplemental_invoice');

      const generatedIds = [...returnIds, ...(additionSaleId ? [additionSaleId] : [])];
      if (generatedIds.length && _tableExists(db(), 'inventory_movements')) {
        const markInventory = db().prepare('UPDATE inventory_movements SET correction_id=? WHERE sale_id=?');
        generatedIds.forEach(id => markInventory.run(correctionId, id));
      }
      const now = db().prepare("SELECT datetime('now','localtime') value").get().value;
      db().prepare(`
        INSERT INTO audit_logs(user_id,user_name,action,entity,entity_id,detail,created_at)
        VALUES(?,?,?,?,?,?,?)
      `).run(
        requester.id, requester.name, 'productos_venta_corregidos', 'sales', beforeRoot.id,
        _serialize({ correctionId, reason: cleanReason, ...metadata }), now
      );

      return {
        idempotent: false,
        correctionId,
        returnIds,
        additionSaleId,
        creditTotal,
        additionTotal,
        overpayment,
        netDifference: metadata.netDifference,
        data: afterModel.root,
      };
    })();
  }

  function monetaryCreditModel(saleId, userId) {
    const user = userById(userId);
    if (!user) throw new Error('Usuario no encontrado');
    requirePermission(user, 'sales.correct');
    requirePermission(user, 'sales.issue_credit_note');

    const selected = db().prepare('SELECT * FROM sales WHERE id=?').get(Number(saleId));
    if (!selected) throw new Error('Factura no encontrada');
    const rootId = selected.correction_kind === 'product_addition' && selected.original_sale_id
      ? Number(selected.original_sale_id)
      : Number(selected.id);
    const root = db().prepare('SELECT * FROM sales WHERE id=?').get(rootId);
    if (!root || root.type !== 'factura') throw new Error('Solo se emiten notas de crédito sobre facturas');
    if (root.status === 'cancelled') throw new Error('La factura anulada no admite notas de crédito');

    const activeCredits = db().prepare(`
      SELECT COALESCE(SUM(total),0) total
      FROM sales
      WHERE type='devolucion' AND original_sale_id=? AND status!='cancelled'
    `).get(root.id);
    const creditedTotal = Math.round(Number(activeCredits?.total || 0) * 100) / 100;
    const availableCredit = Math.round(
      Math.max(0, Number(root.total || 0) - creditedTotal) * 100
    ) / 100;
    const warnings = [{
      code: 'NO_INVENTORY_MOVEMENT',
      severity: 'info',
      message: 'Esta nota de crédito ajusta dinero e impuestos; no agrega ni retira productos del inventario.',
    }];
    if (root.ncf) {
      warnings.push({
        code: 'ORIGINAL_FISCAL_DOCUMENT_PRESERVED',
        severity: 'medium',
        message: 'La factura y su NCF permanecerán intactos. La nota de crédito quedará vinculada al comprobante original.',
      });
    }

    return {
      root: { ...root, administrative_data: _json(root.administrative_data, {}) },
      creditedTotal,
      availableCredit,
      warnings,
      permissions: SALE_CORRECTION_PERMISSIONS.filter(permission => hasPermission(user, permission)),
    };
  }

  function createMonetaryCredit({
    saleId, amount, reason, userId, expectedRevision,
    idempotencyKey, terminalId, session,
  }) {
    if (!returnsRepo) throw new Error('El servicio de notas de crédito no está disponible');
    const requester = userById(userId);
    if (!requester) throw new Error('Usuario no encontrado');
    requirePermission(requester, 'sales.correct');
    requirePermission(requester, 'sales.issue_credit_note');

    const cleanReason = String(reason || '').trim().replace(/\s+/g, ' ').slice(0, 500);
    if (cleanReason.length < 5) throw new Error('El motivo es obligatorio y debe ser específico');
    const creditAmount = Math.round(Number(amount) * 100) / 100;
    if (!Number.isFinite(creditAmount) || creditAmount <= 0) {
      throw new Error('El importe de la nota de crédito debe ser mayor que cero');
    }
    const key = String(idempotencyKey || '').trim().slice(0, 120);
    if (key.length < 12) throw new Error('Clave de idempotencia inválida');

    const selected = db().prepare('SELECT id,original_sale_id,correction_kind FROM sales WHERE id=?')
      .get(Number(saleId));
    if (!selected) throw new Error('Factura no encontrada');
    const rootId = selected.correction_kind === 'product_addition' && selected.original_sale_id
      ? Number(selected.original_sale_id)
      : Number(selected.id);
    const existing = db().prepare('SELECT * FROM sale_corrections WHERE idempotency_key=?').get(key);
    if (existing) {
      if (existing.action !== 'create_monetary_credit' || Number(existing.sale_id) !== rootId) {
        throw new Error('La clave de idempotencia ya fue utilizada para otra operación');
      }
      const metadata = _json(existing.metadata, {});
      return {
        idempotent: true,
        correctionId: existing.id,
        returnIds: metadata.creditNoteId ? [metadata.creditNoteId] : [],
        creditTotal: metadata.creditTotal || 0,
        additionTotal: 0,
        netDifference: -(metadata.creditTotal || 0),
        creditKind: 'monetary',
        inventoryMoved: false,
      };
    }

    const model = monetaryCreditModel(rootId, requester.id);
    if (expectedRevision != null && Number(expectedRevision) !== Number(model.root.revision || 0)) {
      const error = new Error('La factura fue modificada por otro usuario. Recarga la corrección antes de continuar.');
      error.code = 'CONFLICT';
      throw error;
    }
    if (creditAmount > Number(model.availableCredit || 0) + 0.005) {
      throw new Error(
        `El importe supera el saldo disponible para acreditar. Disponible: RD$${Number(model.availableCredit || 0).toFixed(2)}`
      );
    }
    if (['efectivo', 'mixto'].includes(String(model.root.payment_method || '').toLowerCase()) && !session?.id) {
      throw new Error('Debes tener la caja abierta para entregar el reembolso en efectivo');
    }

    return db().transaction(() => {
      const duplicate = db().prepare('SELECT * FROM sale_corrections WHERE idempotency_key=?').get(key);
      if (duplicate) {
        if (duplicate.action !== 'create_monetary_credit' || Number(duplicate.sale_id) !== rootId) {
          throw new Error('La clave de idempotencia ya fue utilizada para otra operación');
        }
        const metadata = _json(duplicate.metadata, {});
        return {
          idempotent: true,
          correctionId: duplicate.id,
          returnIds: metadata.creditNoteId ? [metadata.creditNoteId] : [],
          creditTotal: metadata.creditTotal || 0,
          additionTotal: 0,
          netDifference: -(metadata.creditTotal || 0),
          creditKind: 'monetary',
          inventoryMoved: false,
        };
      }
      const lockedRoot = db().prepare('SELECT * FROM sales WHERE id=?').get(rootId);
      if (!lockedRoot || Number(lockedRoot.revision || 0) !== Number(model.root.revision || 0)) {
        const error = new Error('La factura fue modificada por otro usuario. Recarga la corrección antes de continuar.');
        error.code = 'CONFLICT';
        throw error;
      }

      const credit = returnsRepo.create({
        originalSaleId: rootId,
        items: [],
        monetaryAmount: creditAmount,
        monetaryLabel: 'Descuento o ajuste monetario posterior',
        allowEcfNote: true,
        session,
        user: requester,
        reason: cleanReason,
      });

      const revisionUpdate = db().prepare(`
        UPDATE sales
        SET revision=revision+1,updated_at=datetime('now','localtime')
        WHERE id=? AND revision=?
      `).run(rootId, model.root.revision || 0);
      if (revisionUpdate.changes !== 1) {
        const error = new Error('La factura fue modificada por otro usuario. Recarga la corrección antes de continuar.');
        error.code = 'CONFLICT';
        throw error;
      }

      const updated = db().prepare('SELECT * FROM sales WHERE id=?').get(rootId);
      const metadata = {
        creditNoteId: Number(credit.returnId),
        creditTotal: Number(credit.total || creditAmount),
        creditKind: 'monetary',
        inventoryMoved: false,
        originalFiscalDocumentPreserved: true,
      };
      const correction = db().prepare(`
        INSERT INTO sale_corrections(
          sale_id,action,status,reason,requested_by,authorized_by,cash_session_id,
          terminal_id,idempotency_key,before_data,after_data,affected_modules,metadata
        ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)
      `).run(
        rootId, 'create_monetary_credit', 'applied', cleanReason,
        requester.id, requester.id, session?.id || model.root.cash_session_id || null,
        String(terminalId || '').slice(0, 120), key,
        _serialize(_snapshot(model.root)), _serialize(_snapshot(updated)),
        _serialize(['sales','payments','accounts_receivable','cash','accounting','fiscal','reports']),
        _serialize(metadata)
      );
      const correctionId = Number(correction.lastInsertRowid);
      db().prepare(`
        INSERT INTO sale_correction_documents(correction_id,sale_id,document_role)
        VALUES(?,?,'credit')
      `).run(correctionId, credit.returnId);
      const now = db().prepare("SELECT datetime('now','localtime') value").get().value;
      db().prepare(`
        INSERT INTO audit_logs(user_id,user_name,action,entity,entity_id,detail,created_at)
        VALUES(?,?,?,?,?,?,?)
      `).run(
        requester.id, requester.name, 'nota_credito_monetaria_registrada', 'sales', rootId,
        _serialize({ correctionId, reason: cleanReason, ...metadata }), now
      );

      return {
        idempotent: false,
        correctionId,
        returnIds: [Number(credit.returnId)],
        creditTotal: metadata.creditTotal,
        additionTotal: 0,
        netDifference: -metadata.creditTotal,
        creditKind: 'monetary',
        inventoryMoved: false,
        data: updated,
      };
    })();
  }

  // ── Cambiar el método de pago entre medios de contado ─────────────────────
  // Corrige cómo se cobró una factura (efectivo, tarjeta o transferencia) sin
  // alterar su total, su comprobante ni la fecha real del cobro. La caja ya
  // cuadrada no se reescribe: solo se corrige el movimiento mientras la caja de
  // la venta sigue abierta.
  const CASH_METHODS = ['efectivo', 'tarjeta', 'transferencia'];

  function _paymentMethodChangeState(sale, user) {
    const reasons = [];
    const method = String(sale.payment_method || '').toLowerCase();
    if (sale.type !== 'factura' || sale.status !== 'completed') reasons.push('NOT_ACTIVE');
    if (!CASH_METHODS.includes(method)) reasons.push('NOT_CASH_METHOD');
    if (String(sale.payment_currency || 'DOP').toUpperCase() !== 'DOP') reasons.push('FOREIGN_CURRENCY');
    if (ecfState(sale.id)) reasons.push('ECF_ISSUED');
    const credits = db().prepare(`
      SELECT COUNT(*) count FROM sales
      WHERE original_sale_id=? AND type='devolucion' AND status!='cancelled'
    `).get(sale.id);
    if (Number(credits?.count || 0) > 0) reasons.push('HAS_CREDIT_NOTE');
    if (Number(paymentSummary(sale.id)?.count || 0) > 0) reasons.push('HAS_PAYMENTS');
    if (closedPeriodForDate(sale.sale_date)) reasons.push('CLOSED_ACCOUNTING_PERIOD');
    const bankMovements = _saleBankMovements(sale.id);
    if (bankMovements.some(row => Number(row.reconciled || 0) === 1)) reasons.push('RECONCILED');
    const cash = sale.cash_session_id
      ? db().prepare('SELECT id,status FROM cash_sessions WHERE id=?').get(sale.cash_session_id)
      : null;
    const cashClosed = cash?.status === 'closed';
    if (cashClosed && !hasPermission(user, 'sales.override_closed_cash')) reasons.push('CLOSED_CASH');
    return { reasons, method, cash, cashClosed, bankMovements };
  }

  function _saleBankMovements(saleId) {
    if (!_tableExists(db(), 'financial_movements')) return [];
    return db().prepare(`
      SELECT * FROM financial_movements
      WHERE reference_type='sale' AND reference_id=? AND type='venta'
        AND COALESCE(status,'activo')!='anulado'
      ORDER BY id
    `).all(saleId);
  }

  const PAYMENT_CHANGE_REASON_TEXT = {
    NOT_ACTIVE: 'La factura no está activa.',
    NOT_CASH_METHOD: 'Solo se cambia entre efectivo, tarjeta y transferencia; el pago mixto y el crédito no aplican.',
    FOREIGN_CURRENCY: 'El cobro se hizo en moneda extranjera.',
    ECF_ISSUED: 'El e-CF ya fue emitido con su forma de pago.',
    HAS_CREDIT_NOTE: 'La factura tiene notas de crédito o devoluciones reembolsadas por el método original.',
    HAS_PAYMENTS: 'La factura tiene abonos registrados.',
    CLOSED_ACCOUNTING_PERIOD: 'El período contable de la factura está cerrado.',
    RECONCILED: 'El cobro ya fue conciliado en el banco.',
    CLOSED_CASH: 'La caja de la venta ya cerró; requiere el permiso sales.override_closed_cash.',
  };

  function paymentMethodChangeModel(saleId, userId) {
    const user = userById(userId);
    if (!user) throw new Error('Usuario no encontrado');
    requirePermission(user, 'sales.correct');
    const sale = db().prepare('SELECT * FROM sales WHERE id=?').get(Number(saleId));
    if (!sale) throw new Error('Factura no encontrada');
    const state = _paymentMethodChangeState(sale, user);
    const accounts = _tableExists(db(), 'financial_accounts')
      ? db().prepare(`
          SELECT id,name,type,bank_name,currency FROM financial_accounts
          WHERE active=1 AND type IN ('banco','tarjeta') AND UPPER(COALESCE(currency,'DOP'))='DOP'
          ORDER BY type,name
        `).all()
      : [];
    return {
      sale: { ...sale, administrative_data: _json(sale.administrative_data, {}) },
      amount: round2(Number(sale.total || 0) - Number(sale.trade_in_amount || 0) - Number(sale.prepaid_amount || 0)),
      eligible: state.reasons.length === 0,
      reasons: state.reasons.map(code => ({ code, message: PAYMENT_CHANGE_REASON_TEXT[code] || code })),
      cashClosed: state.cashClosed,
      accounts,
      methods: CASH_METHODS,
    };
  }

  function changePaymentMethod({
    saleId, newMethod, financialAccountId, cardBrand, cardLast4, reference,
    reason, userId, expectedRevision, idempotencyKey, terminalId,
  }) {
    const requester = userById(userId);
    if (!requester) throw new Error('Usuario no encontrado');
    requirePermission(requester, 'sales.correct');
    const cleanReason = String(reason || '').trim().replace(/\s+/g, ' ').slice(0, 500);
    if (cleanReason.length < 5) throw new Error('El motivo es obligatorio y debe ser específico');
    const key = String(idempotencyKey || '').trim().slice(0, 120);
    if (key.length < 12) throw new Error('Clave de idempotencia inválida');
    const target = String(newMethod || '').toLowerCase();
    if (!CASH_METHODS.includes(target)) throw new Error('Método de pago no válido');
    const brand = String(cardBrand || '').trim().slice(0, 40);
    const last4 = String(cardLast4 || '').replace(/\D/g, '').slice(-4);
    const cleanReference = String(reference || '').trim().slice(0, 120);
    if (target === 'tarjeta' && !brand) throw new Error('Indica la marca de la tarjeta');

    const previousResult = row => {
      const metadata = _json(row.metadata, {});
      return { idempotent: true, correctionId: row.id, ...metadata };
    };

    return db().transaction(() => {
      const duplicate = db().prepare('SELECT * FROM sale_corrections WHERE idempotency_key=?').get(key);
      if (duplicate) {
        if (duplicate.action !== 'change_payment_method' || Number(duplicate.sale_id) !== Number(saleId)) {
          throw new Error('La clave de idempotencia ya fue utilizada para otra operación');
        }
        return previousResult(duplicate);
      }
      const sale = db().prepare('SELECT * FROM sales WHERE id=?').get(Number(saleId));
      if (!sale) throw new Error('Factura no encontrada');
      if (expectedRevision != null && Number(expectedRevision) !== Number(sale.revision || 0)) {
        const error = new Error('La factura fue modificada por otro usuario. Recarga la corrección antes de continuar.');
        error.code = 'CONFLICT';
        throw error;
      }
      const state = _paymentMethodChangeState(sale, requester);
      if (state.reasons.length) {
        throw new Error(PAYMENT_CHANGE_REASON_TEXT[state.reasons[0]] || 'Esta factura no admite cambiar el método de pago');
      }

      let account = null;
      if (target === 'transferencia') {
        account = db().prepare('SELECT * FROM financial_accounts WHERE id=?').get(Number(financialAccountId));
        if (!account || !account.active || account.type !== 'banco') {
          throw new Error('Selecciona la cuenta bancaria que recibió la transferencia');
        }
      } else if (target === 'tarjeta') {
        account = financialAccountId
          ? db().prepare('SELECT * FROM financial_accounts WHERE id=?').get(Number(financialAccountId))
          : null;
        if (financialAccountId && (!account || !account.active || !['tarjeta', 'banco'].includes(account.type))) {
          throw new Error('La cuenta que recibe el pago con tarjeta no existe o está inactiva');
        }
        if (!account) {
          const cards = db().prepare(`
            SELECT * FROM financial_accounts
            WHERE active=1 AND type='tarjeta' AND UPPER(COALESCE(currency,'DOP'))='DOP' ORDER BY id
          `).all();
          const needle = brand.toLowerCase();
          account = cards.find(row => `${row.name || ''} ${row.bank_name || ''}`.toLowerCase().includes(needle)) || cards[0] || null;
        }
      }
      if (account && String(account.currency || 'DOP').toUpperCase() !== 'DOP') {
        throw new Error('La cuenta debe estar en pesos dominicanos');
      }
      const sameAccount = Number(account?.id || 0) === Number(sale.financial_account_id || 0);
      if (target === state.method && sameAccount) {
        throw new Error('La factura ya tiene ese método de pago');
      }

      const amount = round2(Number(sale.total || 0) - Number(sale.trade_in_amount || 0) - Number(sale.prepaid_amount || 0));
      const label = sale.document_number_fmt || sale.numero_factura_fmt || `#${sale.id}`;

      // Caja: con la caja abierta se corrige el movimiento para que el cuadre
      // de hoy espere el método real. Una caja cerrada conserva su cuadre.
      let cashMovementsUpdated = 0;
      if (state.cash && !state.cashClosed) {
        cashMovementsUpdated = db().prepare(`
          UPDATE cash_movements SET method=?
          WHERE type='venta' AND reference_id=? AND cash_session_id=?
        `).run(target, sale.id, state.cash.id).changes;
      }

      // Bancos: se anula el cobro en la cuenta anterior y se registra en la nueva.
      const cancelledMovements = [];
      for (const movement of state.bankMovements) {
        financialAccountsRepo.cancelMovement(movement.id, requester.id,
          `Cambio de método de pago ${label}: ${cleanReason}`);
        cancelledMovements.push(Number(movement.id));
      }
      let newMovementId = null;
      if (account && amount > 0.005) {
        newMovementId = Number(financialAccountsRepo.addMovement({
          accountId: account.id, type: 'venta', amount,
          description: `Venta ${label}${brand ? ` · ${brand}` : ''} (corrección de método)`,
          referenceType: 'sale', referenceId: sale.id,
          method: target, userId: requester.id, notes: cleanReference,
        }).movementId);
      }

      db().prepare(`
        UPDATE sales SET
          payment_method=?,financial_account_id=?,account_amount=?,exchange_rate=1,payment_currency='DOP',
          card_brand=?,card_last4=?,payment_reference=?,
          revision=revision+1,updated_at=datetime('now','localtime')
        WHERE id=? AND revision=?
      `).run(
        target, account?.id || null, account ? amount : 0,
        target === 'tarjeta' ? brand : '', target === 'tarjeta' ? last4 : '',
        cleanReference || (target === 'efectivo' ? '' : sale.payment_reference || ''),
        sale.id, sale.revision || 0
      );
      const updated = db().prepare('SELECT * FROM sales WHERE id=?').get(sale.id);
      const metadata = {
        previousMethod: state.method,
        newMethod: target,
        previousAccountId: sale.financial_account_id || null,
        newAccountId: account?.id || null,
        amount,
        cashSessionId: state.cash?.id || null,
        cashSessionClosed: state.cashClosed,
        cashMovementsUpdated,
        cancelledBankMovements: cancelledMovements,
        newBankMovementId: newMovementId,
      };
      const correction = db().prepare(`
        INSERT INTO sale_corrections(
          sale_id,action,status,reason,requested_by,authorized_by,cash_session_id,
          terminal_id,idempotency_key,before_data,after_data,affected_modules,metadata
        ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)
      `).run(
        sale.id, 'change_payment_method', 'applied', cleanReason,
        requester.id, requester.id, state.cash?.id || null,
        String(terminalId || '').slice(0, 120), key,
        _serialize(_snapshot(sale)), _serialize(_snapshot(updated)),
        _serialize(['sales', 'cash', 'banks', 'accounting', 'reports']),
        _serialize(metadata)
      );
      const correctionId = Number(correction.lastInsertRowid);
      db().prepare(`
        INSERT INTO audit_logs(user_id,user_name,action,entity,entity_id,detail,created_at)
        VALUES(?,?,?,?,?,?,datetime('now','localtime'))
      `).run(
        requester.id, requester.name, 'metodo_pago_cambiado', 'sales', sale.id,
        _serialize({ correctionId, reason: cleanReason, ...metadata })
      );
      return { idempotent: false, correctionId, ...metadata, data: updated };
    })();
  }

  // ── Nota de débito / cargo posterior ─────────────────────────────────────
  // Cobra un monto adicional sobre una factura emitida sin alterarla: nace un
  // documento propio (NDB) con B03 cuando la factura tiene NCF, que se cobra al
  // momento o queda en la cuenta del cliente.
  const DEBIT_SETTLEMENTS = ['credito', 'efectivo', 'tarjeta', 'transferencia'];

  function _debitNoteFiscal(root) {
    if (ecfState(root.id)) {
      return { ncfType: 'E33', willIssueNcf: true, message: `Se emitirá una nota de débito electrónica E33 que modifica el e-CF ${root.ncf}.` };
    }
    if (!String(root.ncf || '').trim()) {
      return { ncfType: '', willIssueNcf: false, message: 'La factura no tiene NCF: la nota de débito saldrá como documento interno.' };
    }
    const fiscalOn = db().prepare("SELECT value FROM settings WHERE key='fiscal_enabled'").get()?.value === '1';
    const hasSequence = fiscalOn && _tableExists(db(), 'ncf_sequences') && !!db().prepare(`
      SELECT 1 FROM ncf_sequences
      WHERE type='B03' AND active=1 AND current<to_num
        AND (expiry_date IS NULL OR TRIM(expiry_date)='' OR date(expiry_date)>=date('now','localtime'))
      LIMIT 1
    `).get();
    return hasSequence
      ? { ncfType: 'B03', willIssueNcf: true, message: `Se emitirá un B03 que modifica el NCF ${root.ncf}.` }
      : { ncfType: 'B03', willIssueNcf: false, message: 'No hay un rango B03 vigente en el Panel NCF: la nota saldrá sin NCF. Registra el rango antes de emitirla si el cliente necesita el comprobante.' };
  }

  function debitNoteModel(saleId, userId) {
    const user = userById(userId);
    if (!user) throw new Error('Usuario no encontrado');
    requirePermission(user, 'sales.correct');
    requirePermission(user, 'sales.issue_debit_note');
    const root = db().prepare('SELECT * FROM sales WHERE id=?').get(Number(saleId));
    if (!root) throw new Error('Factura no encontrada');
    if (root.type !== 'factura' || root.status !== 'completed') {
      throw new Error('La nota de débito solo se emite sobre una factura activa');
    }
    if (root.correction_kind === 'debit_note') throw new Error('No se emite una nota de débito sobre otra nota de débito');
    const ecf = ecfState(root.id);
    if (ecf && !['Aceptado', 'Aceptado Condicional'].includes(ecf.estado)) {
      throw new Error('El e-CF aún no está aceptado por la DGII. Consulta su estado antes de emitir la nota de débito.');
    }
    const previous = db().prepare(`
      SELECT id,document_number_fmt,ncf,total,created_at FROM sales
      WHERE original_sale_id=? AND correction_kind='debit_note' AND status!='cancelled'
      ORDER BY id
    `).all(root.id);
    const accounts = _tableExists(db(), 'financial_accounts')
      ? db().prepare(`
          SELECT id,name,type,bank_name,currency FROM financial_accounts
          WHERE active=1 AND type IN ('banco','tarjeta') AND UPPER(COALESCE(currency,'DOP'))='DOP'
          ORDER BY type,name
        `).all()
      : [];
    const defaultTaxPct = Number(db().prepare(`
      SELECT COALESCE(MAX(tax_pct),0) pct FROM sale_items WHERE sale_id=? AND COALESCE(taxable,1)=1
    `).get(root.id)?.pct || 0);
    return {
      root: { ...root, administrative_data: _json(root.administrative_data, {}) },
      fiscal: _debitNoteFiscal(root),
      previous,
      accounts,
      defaultTaxPct,
      canUseCredit: Number(root.customer_id || 1) !== 1,
      settlements: DEBIT_SETTLEMENTS,
    };
  }

  function createDebitNote({
    saleId, amount, concept, taxable = true, settlement, financialAccountId,
    cardBrand, cardLast4, reference, reason, userId, idempotencyKey, terminalId, session,
  }) {
    if (!salesRepo) throw new Error('El servicio de ventas no está disponible');
    const requester = userById(userId);
    if (!requester) throw new Error('Usuario no encontrado');
    requirePermission(requester, 'sales.correct');
    requirePermission(requester, 'sales.issue_debit_note');
    const cleanReason = String(reason || '').trim().replace(/\s+/g, ' ').slice(0, 500);
    if (cleanReason.length < 5) throw new Error('El motivo es obligatorio y debe ser específico');
    const cleanConcept = String(concept || '').trim().replace(/\s+/g, ' ').slice(0, 120);
    if (cleanConcept.length < 3) throw new Error('Indica el concepto del cargo');
    const debitAmount = round2(amount);
    if (!(debitAmount > 0) || debitAmount > 99999999) throw new Error('El importe de la nota de débito debe ser mayor que cero');
    const method = String(settlement || '').toLowerCase();
    if (!DEBIT_SETTLEMENTS.includes(method)) throw new Error('Indica cómo se cobra la nota de débito');
    const key = String(idempotencyKey || '').trim().slice(0, 120);
    if (key.length < 12) throw new Error('Clave de idempotencia inválida');

    const previousResult = row => ({ idempotent: true, correctionId: row.id, ..._json(row.metadata, {}) });
    const earlier = db().prepare('SELECT * FROM sale_corrections WHERE idempotency_key=?').get(key);
    if (earlier) {
      if (earlier.action !== 'create_debit_note' || Number(earlier.sale_id) !== Number(saleId)) {
        throw new Error('La clave de idempotencia ya fue utilizada para otra operación');
      }
      return previousResult(earlier);
    }

    const model = debitNoteModel(saleId, requester.id);
    const root = model.root;
    if (method === 'credito' && !model.canUseCredit) {
      throw new Error('Consumidor Final no tiene cuenta por cobrar: cobra la nota de débito al momento');
    }
    if (method !== 'credito' && !session?.id) throw new Error('Abre la caja antes de cobrar la nota de débito');
    const taxPct = taxable ? (model.defaultTaxPct > 0 ? model.defaultTaxPct : 18) : 0;
    // Sobre un e-CF, la nota E33 debe poder emitirse antes de cobrar nada: saldo, rango y plazos.
    if (ecfState(root.id)) {
      require('../../database').ecfNotesRepo.preflight({ saleId: root.id, type: 'E33', code: 3, amount: debitAmount });
    }

    return db().transaction(() => {
      const duplicate = db().prepare('SELECT * FROM sale_corrections WHERE idempotency_key=?').get(key);
      if (duplicate) return previousResult(duplicate);

      const created = salesRepo.create({
        session: method === 'credito' ? (session || null) : session,
        customer: {
          id: root.customer_id || 1,
          name: root.customer_name, rnc: root.customer_rnc || '',
          phone: root.customer_phone || '', phone_type: root.customer_phone_type || 'telefono',
          address: root.customer_address || '', email: root.customer_email || '',
        },
        items: [{
          kind: 'service', non_stock: true, product_id: null,
          product_code: 'ND', product_name: `Nota de débito · ${cleanConcept}`,
          unit_cost: 0, unit_price: debitAmount, qty: 1,
          taxable: taxPct > 0 ? 1 : 0, tax_pct: taxPct,
        }],
        payment: {
          method,
          financialAccountId: method === 'transferencia' ? financialAccountId : null,
          cardBrand: method === 'tarjeta' ? String(cardBrand || '').trim() : '',
          cardLast4: method === 'tarjeta' ? String(cardLast4 || '').replace(/\D/g, '').slice(-4) : '',
          reference: String(reference || '').trim().slice(0, 120),
          notes: `Nota de débito de ${root.document_number_fmt || root.numero_factura_fmt || '#' + root.id}: ${cleanReason}`,
          salespersonId: root.salesperson_id || null,
          priceMode: root.price_mode || 'retail',
        },
        user: { id: requester.id, name: requester.name, role: requester.role },
        type: 'factura',
        debitNote: { originalSaleId: root.id },
      });

      const note = db().prepare('SELECT * FROM sales WHERE id=?').get(created.saleId);
      db().prepare(`
        UPDATE sales SET revision=revision+1,updated_at=datetime('now','localtime') WHERE id=?
      `).run(root.id);
      const updated = db().prepare('SELECT * FROM sales WHERE id=?').get(root.id);
      const metadata = {
        debitNoteId: Number(note.id),
        debitNoteNumber: note.document_number_fmt || '',
        debitNoteNcf: note.ncf || '',
        debitTotal: Number(note.total || debitAmount),
        taxAmount: Number(note.tax_amt || 0),
        settlement: method,
        concept: cleanConcept,
        originalFiscalDocumentPreserved: true,
      };
      const correction = db().prepare(`
        INSERT INTO sale_corrections(
          sale_id,action,status,reason,requested_by,authorized_by,cash_session_id,
          terminal_id,idempotency_key,before_data,after_data,affected_modules,metadata
        ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)
      `).run(
        root.id, 'create_debit_note', 'applied', cleanReason,
        requester.id, requester.id, session?.id || null,
        String(terminalId || '').slice(0, 120), key,
        _serialize(_snapshot(root)), _serialize(_snapshot(updated)),
        _serialize(['sales', method === 'credito' ? 'accounts_receivable' : 'cash', 'accounting', 'fiscal', 'reports']),
        _serialize(metadata)
      );
      const correctionId = Number(correction.lastInsertRowid);
      db().prepare(`
        INSERT INTO sale_correction_documents(correction_id,sale_id,document_role)
        VALUES(?,?,'supplemental_invoice')
      `).run(correctionId, note.id);
      db().prepare(`
        INSERT INTO audit_logs(user_id,user_name,action,entity,entity_id,detail,created_at)
        VALUES(?,?,?,?,?,?,datetime('now','localtime'))
      `).run(
        requester.id, requester.name, 'nota_debito_emitida', 'sales', root.id,
        _serialize({ correctionId, reason: cleanReason, ...metadata })
      );
      return { idempotent: false, correctionId, ...metadata, sale: created };
    })();
  }

  // ── Sustituir factura ─────────────────────────────────────────────────────
  // Rehace una factura con otro cliente, RNC o comprobante. En una sola
  // transacción: se emite la factura nueva desde el POS, una nota de crédito
  // (B04 si la original tenía NCF) devuelve toda la original al inventario y
  // el dinero ya recibido pasa a la factura nueva.
  //   · Contado: la nota reembolsa por el método original y la nueva se cobra
  //     por el mismo método; en caja o banco solo se mueve la diferencia.
  //   · Crédito: la nota baja la cuenta por cobrar, la nueva la sube y los
  //     abonos se trasladan a la factura nueva.
  const REPLACEMENT_REASON_TEXT = {
    NOT_ACTIVE: 'La factura no está activa.',
    DERIVED_DOCUMENT: 'Esta factura es un documento derivado (nota de débito o documento de aumento).',
    HAS_CREDIT_NOTE: 'La factura ya tiene devoluciones o notas de crédito.',
    HAS_DEBIT_NOTE: 'La factura tiene una nota de débito vigente.',
    MIXED_PAYMENT: 'La factura se cobró con pago mixto.',
    FOREIGN_CURRENCY: 'La factura se cobró en moneda extranjera.',
    HAS_PREPAYMENT: 'La factura tiene un equipo usado o un anticipo aplicado.',
    ECF_ISSUED: 'La factura es un e-CF emitido.',
    CLOSED_ACCOUNTING_PERIOD: 'El período contable de la factura está cerrado.',
    HAS_SERIALIZED_UNITS: 'La factura tiene equipos con IMEI o serial.',
    HAS_DELIVERY_NOTE: 'La factura está enlazada a un conduce.',
    NO_ITEMS: 'La factura no tiene artículos que devolver.',
  };

  function _replacementState(root) {
    const reasons = [];
    const method = String(root.payment_method || '').toLowerCase();
    if (root.type !== 'factura' || root.status !== 'completed') reasons.push('NOT_ACTIVE');
    if (['debit_note', 'product_addition'].includes(root.correction_kind)) reasons.push('DERIVED_DOCUMENT');
    const related = db().prepare(`
      SELECT
        SUM(CASE WHEN type='devolucion' THEN 1 ELSE 0 END) credits,
        SUM(CASE WHEN correction_kind='debit_note' THEN 1 ELSE 0 END) debits
      FROM sales WHERE original_sale_id=? AND status!='cancelled'
    `).get(root.id);
    if (Number(related?.credits || 0) > 0) reasons.push('HAS_CREDIT_NOTE');
    if (Number(related?.debits || 0) > 0) reasons.push('HAS_DEBIT_NOTE');
    if (method === 'mixto') reasons.push('MIXED_PAYMENT');
    if (String(root.payment_currency || 'DOP').toUpperCase() !== 'DOP') reasons.push('FOREIGN_CURRENCY');
    if (Number(root.trade_in_amount || 0) > 0 || Number(root.prepaid_amount || 0) > 0) reasons.push('HAS_PREPAYMENT');
    if (ecfState(root.id)) reasons.push('ECF_ISSUED');
    if (closedPeriodForDate(root.sale_date)) reasons.push('CLOSED_ACCOUNTING_PERIOD');
    const lines = db().prepare(`
      SELECT si.*,COALESCE(p.serialized,0) serialized FROM sale_items si
      LEFT JOIN products p ON p.id=si.product_id WHERE si.sale_id=? ORDER BY si.id
    `).all(root.id);
    if (lines.some(line => line.product_unit_id || Number(line.serialized) === 1)) reasons.push('HAS_SERIALIZED_UNITS');
    if (!lines.length) reasons.push('NO_ITEMS');
    if (_tableExists(db(), 'delivery_note_invoice_links')) {
      const linked = db().prepare('SELECT COUNT(*) count FROM delivery_note_invoice_links WHERE invoice_id=?').get(root.id);
      if (Number(linked?.count || 0) > 0) reasons.push('HAS_DELIVERY_NOTE');
    }
    return { reasons, method, lines };
  }

  function replacementModel(saleId, userId) {
    const user = userById(userId);
    if (!user) throw new Error('Usuario no encontrado');
    requirePermission(user, 'sales.correct');
    requirePermission(user, 'sales.replace_invoice');
    const root = db().prepare('SELECT * FROM sales WHERE id=?').get(Number(saleId));
    if (!root) throw new Error('Factura no encontrada');
    const state = _replacementState(root);
    const charges = _tableExists(db(), 'sale_charges')
      ? db().prepare('SELECT description,amount FROM sale_charges WHERE sale_id=? ORDER BY id').all(root.id)
      : [];
    return {
      root: { ...root, administrative_data: _json(root.administrative_data, {}) },
      eligible: state.reasons.length === 0,
      reasons: state.reasons.map(code => ({ code, message: REPLACEMENT_REASON_TEXT[code] || code })),
      items: state.lines,
      charges,
      paidApplied: salesRepo.paymentApplicationsTotal(root.id),
      creditNoteWillBeFiscal: !!String(root.ncf || '').trim(),
    };
  }

  function substituteInvoice({ originalSaleId, reason, saleData, userId, terminalId }) {
    const requester = userById(userId);
    if (!requester) throw new Error('Usuario no encontrado');
    requirePermission(requester, 'sales.correct');
    requirePermission(requester, 'sales.replace_invoice');
    const cleanReason = String(reason || '').trim().replace(/\s+/g, ' ').slice(0, 500);
    if (cleanReason.length < 5) throw new Error('El motivo de la sustitución es obligatorio y debe ser específico');
    const operationId = String(saleData?.operationId || '').trim();
    if (operationId.length < 8) throw new Error('La sustitución requiere una clave de operación');
    const key = `replace-invoice:${Number(originalSaleId)}:${operationId}`.slice(0, 120);

    return db().transaction(() => {
      const earlier = db().prepare('SELECT * FROM sale_corrections WHERE idempotency_key=?').get(key);
      if (earlier) {
        const metadata = _json(earlier.metadata, {});
        const confirmation = salesRepo.getConfirmationById(metadata.replacementSaleId, { idempotent: true });
        return { ...confirmation, idempotent: true, substitution: metadata };
      }
      const root = db().prepare('SELECT * FROM sales WHERE id=?').get(Number(originalSaleId));
      if (!root) throw new Error('La factura a sustituir no existe');
      const state = _replacementState(root);
      if (state.reasons.length) {
        throw new Error(REPLACEMENT_REASON_TEXT[state.reasons[0]] || 'Esta factura no se puede sustituir');
      }
      const payment = { ...(saleData.payment || {}) };
      const newMethod = String(payment.method || '').toLowerCase();
      if (state.method === 'credito' && newMethod !== 'credito') {
        throw new Error('Una factura a crédito se sustituye por otra factura a crédito');
      }
      if (state.method !== 'credito' && newMethod !== state.method) {
        throw new Error(`Cobra la factura nueva por el mismo método de la original (${state.method}) para que el dinero ya recibido se aplique`);
      }
      if (state.method === 'transferencia' &&
          Number(payment.financialAccountId || 0) !== Number(root.financial_account_id || 0)) {
        throw new Error('Usa la misma cuenta bancaria de la factura original');
      }
      if (state.method === 'efectivo' && !saleData.session?.id) {
        throw new Error('Abre la caja antes de sustituir una factura cobrada en efectivo');
      }
      // La factura nueva no combina la sustitución con otros flujos documentales.
      const mixedFlow = ['replacesSaleId', 'sourceQuoteId', 'sourceConduceId', 'checkoutOrderId', 'prepaidServiceOrderId']
        .some(field => Number(payment[field] || 0) > 0) || !!payment.tradeIn;
      if (mixedFlow) throw new Error('La sustitución no se combina con cotizaciones, conduces, anticipos ni equipos usados');
      if (Number(payment.initialPaymentAmount || 0) > 0) {
        throw new Error('La sustitución traslada los abonos de la factura original; no registres un pago inicial');
      }

      const paidApplied = salesRepo.paymentApplicationsTotal(root.id);
      const customerId = Number(root.customer_id || 1);
      const sameCustomer = Number(saleData.customer?.id || 1) === customerId;
      if (state.method === 'credito' && !sameCustomer && paidApplied > 0.005) {
        throw new Error('Los abonos pertenecen al cliente original: para cambiar de cliente, primero anula o reaplica esos abonos');
      }
      const balanceBefore = state.method === 'credito' && customerId !== 1 && sameCustomer
        ? round2(db().prepare('SELECT balance FROM customers WHERE id=?').get(customerId)?.balance || 0)
        : null;

      // 1. Nota de crédito por toda la factura original: los artículos vuelven
      //    al inventario (la factura nueva puede volver a venderlos) y, si quedan
      //    cargos o redondeos, un ajuste monetario acredita el remanente.
      const creditIds = [];
      const creditUser = { id: requester.id, name: requester.name, role: requester.role };
      const creditReason = `Sustitución de ${root.document_number_fmt || '#' + root.id}: ${cleanReason}`;
      const itemCredit = returnsRepo.create({
        originalSaleId: root.id,
        items: state.lines.map(line => ({ sale_item_id: line.id, product_id: line.product_id, qty: line.qty })),
        session: saleData.session || null,
        user: creditUser,
        reason: creditReason,
      });
      creditIds.push(Number(itemCredit.returnId));
      const remainder = round2(Number(root.total || 0) - Number(itemCredit.total || 0));
      if (remainder > 0.005) {
        const chargeCredit = returnsRepo.create({
          originalSaleId: root.id,
          items: [],
          monetaryAmount: remainder,
          monetaryLabel: 'Cargos adicionales de la factura sustituida',
          session: saleData.session || null,
          user: creditUser,
          reason: creditReason,
        });
        creditIds.push(Number(chargeCredit.returnId));
      }

      // 2. Factura nueva, con las mismas validaciones y autorizaciones del POS.
      const created = salesRepo.create({
        ...saleData,
        payment,
        type: 'factura',
        user: { id: requester.id, name: requester.name, role: requester.role },
      });
      const replacement = db().prepare('SELECT * FROM sales WHERE id=?').get(created.saleId);
      if (state.method === 'credito' && paidApplied > Number(replacement.total || 0) + 0.005) {
        throw new Error(`La factura nueva (RD$${Number(replacement.total).toFixed(2)}) no puede ser menor que lo ya abonado (RD$${paidApplied.toFixed(2)})`);
      }
      // 3. La nota de crédito no deja el saldo por debajo de cero; con abonos
      //    eso perdería lo pagado. El saldo final es exacto: anterior − original + nueva.
      if (balanceBefore !== null) {
        const expected = round2(balanceBefore - Number(root.total || 0) + Number(replacement.total || 0));
        db().prepare("UPDATE customers SET balance=?,updated_at=datetime('now') WHERE id=?")
          .run(Math.max(0, expected), customerId);
      }

      const moved = state.method === 'credito'
        ? salesRepo.movePaymentApplications(root.id, replacement.id)
        : { count: 0, total: 0, paymentIds: [] };

      db().prepare(`
        UPDATE sales SET revision=revision+1,updated_at=datetime('now','localtime') WHERE id=?
      `).run(root.id);
      const updated = db().prepare('SELECT * FROM sales WHERE id=?').get(root.id);
      const creditDocs = creditIds.map(id => db().prepare('SELECT id,document_number_fmt,ncf,total FROM sales WHERE id=?').get(id));
      const metadata = {
        replacementSaleId: Number(replacement.id),
        replacementNumber: replacement.document_number_fmt || '',
        replacementNcf: replacement.ncf || '',
        replacementTotal: Number(replacement.total || 0),
        creditNoteIds: creditIds,
        creditNotes: creditDocs.map(doc => ({ id: doc.id, number: doc.document_number_fmt || '', ncf: doc.ncf || '', total: doc.total })),
        creditTotal: round2(creditDocs.reduce((sum, doc) => sum + Number(doc.total || 0), 0)),
        paymentsMoved: moved.total,
        settlement: state.method,
      };
      const correction = db().prepare(`
        INSERT INTO sale_corrections(
          sale_id,action,status,reason,requested_by,authorized_by,cash_session_id,
          terminal_id,idempotency_key,before_data,after_data,affected_modules,metadata
        ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)
      `).run(
        root.id, 'replace_invoice', 'applied', cleanReason,
        requester.id, requester.id, saleData.session?.id || null,
        String(terminalId || '').slice(0, 120), key,
        _serialize(_snapshot(root)), _serialize(_snapshot(updated)),
        _serialize(['sales', 'inventory', state.method === 'credito' ? 'accounts_receivable' : 'cash', 'accounting', 'fiscal', 'reports']),
        _serialize(metadata)
      );
      const correctionId = Number(correction.lastInsertRowid);
      const addDocument = db().prepare(`
        INSERT INTO sale_correction_documents(correction_id,sale_id,document_role) VALUES(?,?,?)
      `);
      creditIds.forEach(id => addDocument.run(correctionId, id, 'credit'));
      addDocument.run(correctionId, replacement.id, 'supplemental_invoice');
      const addAudit = db().prepare(`
        INSERT INTO audit_logs(user_id,user_name,action,entity,entity_id,detail,created_at)
        VALUES(?,?,?,?,?,?,datetime('now','localtime'))
      `);
      addAudit.run(requester.id, requester.name, 'factura_sustituida', 'sales', root.id,
        _serialize({ correctionId, reason: cleanReason, ...metadata }));
      addAudit.run(requester.id, requester.name, 'factura_sustituta_emitida', 'sales', replacement.id,
        _serialize({ correctionId, substitutes: root.document_number_fmt || root.id, reason: cleanReason }));
      return { ...created, idempotent: false, correctionId, substitution: metadata };
    })();
  }

  function history(saleId, userId) {
    const user = userById(userId);
    if (!user) throw new Error('Usuario no encontrado');
    requirePermission(user, 'sales.view_audit');
    const sale = db().prepare('SELECT * FROM sales WHERE id=?').get(Number(saleId));
    if (!sale) throw new Error('Venta no encontrada');
    const corrections = db().prepare(`
      SELECT sc.*,ru.name requested_by_name,au.name authorized_by_name
      FROM sale_corrections sc
      LEFT JOIN users ru ON ru.id=sc.requested_by
      LEFT JOIN users au ON au.id=sc.authorized_by
      WHERE sc.sale_id=?
      ORDER BY sc.created_at DESC,sc.id DESC
    `).all(sale.id).map(row => ({
      ...row,
      before_data: _json(row.before_data, {}),
      after_data: _json(row.after_data, {}),
      affected_modules: _json(row.affected_modules, []),
      metadata: _json(row.metadata, {}),
    }));
    const dateHistory = db().prepare(`
      SELECT h.*,cu.name changed_by_name,au.name authorized_by_name
      FROM sale_date_history h
      LEFT JOIN users cu ON cu.id=h.changed_by
      LEFT JOIN users au ON au.id=h.authorized_by
      WHERE h.sale_id=?
      ORDER BY h.created_at DESC,h.id DESC
    `).all(sale.id);
    const relatedDocuments = db().prepare(`
      SELECT s.id,s.type,s.status,s.total,s.ncf,s.sale_date,s.created_at,
             s.document_number_fmt,s.numero_factura_fmt,s.correction_kind,
             CASE
               WHEN s.type='devolucion' THEN 'credit'
               WHEN s.correction_kind='product_addition' THEN 'supplemental_invoice'
               ELSE ''
             END document_role
      FROM sales s
      WHERE s.original_sale_id=?
         OR EXISTS(
           SELECT 1
           FROM sale_correction_documents scd
           JOIN sale_corrections sc ON sc.id=scd.correction_id
           WHERE sc.sale_id=? AND scd.sale_id=s.id
         )
      ORDER BY created_at,id
    `).all(sale.id, sale.id);
    const payments = db().prepare(`
      SELECT payments.id,
             CASE WHEN EXISTS(
               SELECT 1 FROM payment_allocations pa0 WHERE pa0.payment_id=payments.id
             ) THEN COALESCE((
               SELECT pa.amount FROM payment_allocations pa
               WHERE pa.payment_id=payments.id AND pa.sale_id=?
             ),0) ELSE payments.amount END amount,
             payments.amount payment_total,method,created_at,document_number_fmt
      FROM payments
      WHERE COALESCE(status,'active')='active'
        AND (
          (
            sale_id=?
            AND NOT EXISTS(
              SELECT 1 FROM payment_allocations pa0 WHERE pa0.payment_id=payments.id
            )
          )
          OR EXISTS(
            SELECT 1 FROM payment_allocations pa
            WHERE pa.payment_id=payments.id AND pa.sale_id=?
          )
        )
      ORDER BY created_at,id
    `).all(sale.id, sale.id, sale.id);
    const commissionAdjustments = _tableExists(db(), 'commission_adjustments')
      ? db().prepare('SELECT * FROM commission_adjustments WHERE sale_id=? ORDER BY created_at,id').all(sale.id)
      : [];
    const auditEvents = db().prepare(`
      SELECT id,action,detail,user_name,created_at
      FROM audit_logs
      WHERE entity='sales' AND entity_id=?
      ORDER BY created_at,id
    `).all(sale.id);
    const accountingEntries = _tableExists(db(), 'accounting_entries')
      ? db().prepare(`
          SELECT id,number,date,concept,status,source_module,created_at
          FROM accounting_entries
          WHERE source_id=? AND source_module IN ('venta','devolucion')
          ORDER BY created_at,id
        `).all(sale.id)
      : [];
    return {
      sale: { ...sale, administrative_data: _json(sale.administrative_data, {}) },
      corrections,
      dateHistory,
      relatedDocuments,
      payments,
      commissionAdjustments,
      auditEvents,
      accountingEntries,
    };
  }

  return {
    permissions: SALE_CORRECTION_PERMISSIONS,
    hasPermission,
    impact,
    changeDate,
    updateAdministrativeData,
    productCorrectionModel,
    correctProducts,
    monetaryCreditModel,
    createMonetaryCredit,
    paymentMethodChangeModel,
    changePaymentMethod,
    debitNoteModel,
    createDebitNote,
    replacementModel,
    substituteInvoice,
    history,
  };
}

module.exports = {
  SALE_CORRECTION_PERMISSIONS,
  ensureSaleCorrectionsSchema,
  createSaleCorrectionsRepo,
};
