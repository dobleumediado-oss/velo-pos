// ══════════════════════════════════════════════
// ipc/handlers/banking.js — Cuentas financieras y conciliación bancaria
// Extraído de main.js. Mismos canales, permisos, normalización y respuestas.
// ══════════════════════════════════════════════
'use strict';

function registerBankingHandlers({
  ipcMain, financialAccountsRepo, bankReconRepo, audit, getDb,
  requireAccountingRole, noAcctRole, normalizeFinAcct, normalizeFinMov,
}) {
  ipcMain.handle('financial:getAll', async () => {
    try {
      return { ok: true, data: financialAccountsRepo.getAll().map(normalizeFinAcct) };
    } catch (e) { return { ok: false, error: e.message }; }
  });

  ipcMain.handle('financial:getById', async (_, { id }) => {
    try {
      return { ok: true, data: normalizeFinAcct(financialAccountsRepo.getById(id)) };
    } catch (e) { return { ok: false, error: e.message }; }
  });

  ipcMain.handle('financial:create', async (_, { data, requestUserId }) => {
    try {
      if (!requireAccountingRole(requestUserId)) return noAcctRole;
      const id = financialAccountsRepo.create({ ...data, userId: requestUserId });
      audit.log(requestUserId, 'financial_account_create', `Cuenta creada: ${data.name}`);
      return { ok: true, data: { id } };
    } catch (e) { return { ok: false, error: e.message }; }
  });

  ipcMain.handle('financial:update', async (_, { id, data, requestUserId }) => {
    try {
      if (!requireAccountingRole(requestUserId)) return noAcctRole;
      financialAccountsRepo.update(id, data);
      audit.log(requestUserId, 'financial_account_update', `Cuenta actualizada: ${id}`);
      return { ok: true };
    } catch (e) { return { ok: false, error: e.message }; }
  });

  ipcMain.handle('financial:toggleActive', async (_, { id, active, requestUserId }) => {
    try {
      if (!requireAccountingRole(requestUserId)) return noAcctRole;
      financialAccountsRepo.toggleActive(id, active);
      audit.log(requestUserId, 'financial_account_toggle', `Cuenta ${active ? 'activada' : 'desactivada'}: ${id}`);
      return { ok: true };
    } catch (e) { return { ok: false, error: e.message }; }
  });

  ipcMain.handle('financial:getMovements', async (_, { accountId, from, to, limit }) => {
    try {
      const rows = financialAccountsRepo.getMovements(accountId, { from, to, limit });
      return { ok: true, data: rows.map(normalizeFinMov) };
    } catch (e) { return { ok: false, error: e.message }; }
  });

  ipcMain.handle('financial:addMovement', async (_, { data, requestUserId }) => {
    try {
      if (!requireAccountingRole(requestUserId)) return noAcctRole;
      // Map UI-friendly type names to DB enum values
      const typeMap = { ingreso: 'deposito', egreso: 'retiro' };
      const mov = financialAccountsRepo.addMovement({
        accountId:        data.account_id,
        type:             typeMap[data.type] || data.type,
        amount:           data.type === 'egreso' ? -Math.abs(data.amount) : Math.abs(data.amount),
        description:      data.description,
        referenceType:    data.reference_type || '',
        referenceId:      data.reference_id   || null,
        relatedAccountId: data.related_account_id || null,
        method:           data.method || 'efectivo',
        notes:            data.notes  || '',
        userId:           requestUserId,
      });
      audit.log(requestUserId, 'financial_movement', `Movimiento: ${data.type} ${data.amount} en cuenta ${data.account_id}`);
      return { ok: true, data: mov };
    } catch (e) { return { ok: false, error: e.message }; }
  });

  ipcMain.handle('financial:transfer', async (_, { data, requestUserId }) => {
    try {
      if (!requireAccountingRole(requestUserId)) return noAcctRole;
      const result = financialAccountsRepo.transfer({
        fromId:      data.from_account_id,
        toId:        data.to_account_id,
        amount:      data.amount,
        description: data.description,
        notes:       data.reference || data.notes || '',
        userId:      requestUserId,
      });
      audit.log(requestUserId, 'financial_transfer', `Transferencia ${data.amount} de cuenta ${data.from_account_id} a ${data.to_account_id}`);
      return { ok: true, data: result };
    } catch (e) { return { ok: false, error: e.message }; }
  });

  ipcMain.handle('financial:cancelMovement', async (_, { id, reason, requestUserId }) => {
    try {
      if (!requireAccountingRole(requestUserId)) return noAcctRole;
      financialAccountsRepo.cancelMovement(id, requestUserId, reason);
      audit.log(requestUserId, 'financial_movement_cancel', `Movimiento anulado: ${id}. Razón: ${reason}`);
      return { ok: true };
    } catch (e) { return { ok: false, error: e.message }; }
  });

  ipcMain.handle('financial:getSummary', async () => {
    try {
      const s   = financialAccountsRepo.getSummary();
      const db  = getDb();
      const now = new Date();
      const mo  = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}`;
      const incomeMonth  = db.prepare(`SELECT COALESCE(SUM(amount),0) as v FROM financial_movements WHERE type IN ('deposito','transferencia_in','venta','abono_recibido') AND strftime('%Y-%m',created_at)=? AND status='activo'`).get(mo)?.v || 0;
      const expenseMonth = db.prepare(`SELECT COALESCE(SUM(amount),0) as v FROM financial_movements WHERE type IN ('retiro','transferencia_out','gasto','pago_proveedor') AND strftime('%Y-%m',created_at)=? AND status='activo'`).get(mo)?.v || 0;
      return { ok: true, data: {
        total_active:         s.total  || 0,
        total_caja:           s.byCaja || 0,
        total_banco:          s.byBank || 0,
        total_income_month:   incomeMonth,
        total_expenses_month: expenseMonth,
      }};
    } catch (e) { return { ok: false, error: e.message }; }
  });

  // ══════════════════════════════════════════════
  // IPC — CONCILIACIÓN BANCARIA (Fase 5)
  // ══════════════════════════════════════════════
  // Lecturas abiertas al módulo; mutaciones exigen admin (defensa en profundidad).
  ipcMain.handle('bank:getReconciliation', async (_, { accountId } = {}) => {
    try { return { ok: true, data: bankReconRepo.getReconciliation(accountId) }; }
    catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('bank:importStatement', async (_, { accountId, lines, batch, requestUserId } = {}) => {
    try {
      if (!requireAccountingRole(requestUserId)) return noAcctRole;
      const r = bankReconRepo.importStatement({ accountId, lines, batch });
      audit(requestUserId, '', 'bank_statement_import', 'financial_accounts', accountId, `${r.inserted} líneas (${r.skipped} omitidas)`);
      return { ok: true, ...r };
    } catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('bank:autoMatch', async (_, { accountId, windowDays, requestUserId } = {}) => {
    try {
      if (!requireAccountingRole(requestUserId)) return noAcctRole;
      return { ok: true, ...bankReconRepo.autoMatch({ accountId, windowDays }) };
    } catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('bank:manualMatch', async (_, { lineId, movementId, requestUserId } = {}) => {
    try {
      if (!requireAccountingRole(requestUserId)) return noAcctRole;
      return bankReconRepo.manualMatch(lineId, movementId);
    } catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('bank:unmatch', async (_, { lineId, requestUserId } = {}) => {
    try {
      if (!requireAccountingRole(requestUserId)) return noAcctRole;
      return bankReconRepo.unmatch(lineId);
    } catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('bank:ignoreLine', async (_, { lineId, ignore, requestUserId } = {}) => {
    try {
      if (!requireAccountingRole(requestUserId)) return noAcctRole;
      return bankReconRepo.ignoreLine(lineId, ignore !== false);
    } catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('bank:clearBatch', async (_, { accountId, batch, requestUserId } = {}) => {
    try {
      if (!requireAccountingRole(requestUserId)) return noAcctRole;
      return { ok: true, ...bankReconRepo.clearBatch(accountId, batch) };
    } catch (e) { return { ok: false, error: e.message }; }
  });

  // ══════════════════════════════════════════════
  // IPC — CONTABILIDAD
  // ══════════════════════════════════════════════
}

module.exports = { registerBankingHandlers };
