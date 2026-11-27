'use strict';

function registerSuppliersHandlers({ _moduleAuthorizedUser, audit, ipcMain, suppliersRepo }) {
  ipcMain.handle('suppliers:getAll', async () => {
    try { return { ok: true, data: suppliersRepo.getAll() }; }
    catch(e) { return { ok: false, error: e.message }; }
  });

  ipcMain.handle('suppliers:create', async (_, { data, requestUserId }) => {
    try {
      const reqUser = _moduleAuthorizedUser(requestUserId, 'compras');
      if (!data?.name?.trim()) return { ok: false, error: 'El nombre del proveedor es requerido' };
      const id = suppliersRepo.create(data);
      audit(requestUserId, reqUser.name, 'proveedor_creado', 'suppliers', id, data.name);
      return { ok: true, id };
    } catch(e) { return { ok: false, error: e.message }; }
  });

  ipcMain.handle('suppliers:update', async (_, { id, data, requestUserId }) => {
    try {
      const reqUser = _moduleAuthorizedUser(requestUserId, 'compras');
      if (!id) return { ok: false, error: 'ID requerido' };
      if (!data?.name?.trim()) return { ok: false, error: 'El nombre del proveedor es requerido' };
      suppliersRepo.update(id, data);
      audit(requestUserId, reqUser.name, 'proveedor_editado', 'suppliers', id, data.name);
      return { ok: true };
    } catch(e) { return { ok: false, error: e.message }; }
  });

  ipcMain.handle('suppliers:delete', async (_, { id, requestUserId }) => {
    try {
      const reqUser = _moduleAuthorizedUser(requestUserId, 'compras');
      suppliersRepo.delete(id);
      audit(requestUserId, reqUser.name, 'proveedor_eliminado', 'suppliers', id, '');
      return { ok: true };
    } catch(e) { return { ok: false, error: e.message }; }
  });
}

module.exports = { registerSuppliersHandlers };
