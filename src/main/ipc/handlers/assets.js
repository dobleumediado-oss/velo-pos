// ══════════════════════════════════════════════
// ipc/handlers/assets.js — Activos fijos (IPC)
// Extraído de main.js. Mantiene los mismos canales, validaciones y respuestas.
// ══════════════════════════════════════════════
'use strict';

function registerAssetHandlers({ ipcMain, fixedAssetsRepo, audit, requireAccountingRole, noAcctRole }) {
  ipcMain.handle('assets:getAll', async (_, { status } = {}) => {
    try { return { ok: true, data: fixedAssetsRepo.getAll({ status }) }; }
    catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('assets:getById', async (_, { id } = {}) => {
    try { return { ok: true, data: fixedAssetsRepo.getById(id) }; }
    catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('assets:getSummary', async () => {
    try { return { ok: true, data: fixedAssetsRepo.summary() }; }
    catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('assets:create', async (_, { data, requestUserId } = {}) => {
    try {
      if (!requireAccountingRole(requestUserId)) return noAcctRole;
      if (!data?.name?.trim()) return { ok: false, error: 'El nombre es obligatorio' };
      if (!(data.cost > 0)) return { ok: false, error: 'El costo debe ser mayor a cero' };
      const r = fixedAssetsRepo.create(data);
      audit(requestUserId, '', 'activo_creado', 'fixed_assets', r.id, data.name);
      return { ok: true, ...r };
    } catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('assets:update', async (_, { id, data, requestUserId } = {}) => {
    try {
      if (!requireAccountingRole(requestUserId)) return noAcctRole;
      return fixedAssetsRepo.update(id, data || {});
    } catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('assets:dispose', async (_, { id, reason, requestUserId } = {}) => {
    try {
      if (!requireAccountingRole(requestUserId)) return noAcctRole;
      if (!reason?.trim()) return { ok: false, error: 'El motivo de la baja es obligatorio' };
      return fixedAssetsRepo.dispose({ id, reason, userId: requestUserId });
    } catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('assets:runDepreciation', async (_, { period, requestUserId } = {}) => {
    try {
      if (!requireAccountingRole(requestUserId)) return noAcctRole;
      return { ok: true, ...fixedAssetsRepo.runDepreciation({ period, userId: requestUserId }) };
    } catch (e) { return { ok: false, error: e.message }; }
  });
}

module.exports = { registerAssetHandlers };
