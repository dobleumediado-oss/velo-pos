'use strict';

function registerBranchesHandlers({ _moduleAuthorizedUser, audit, authRepo, branchesRepo, ipcMain }) {
  ipcMain.handle('branches:getAll', async () => {
    try { return { ok:true, data: branchesRepo.getAll() }; } catch(e) { return { ok:false, error:e.message }; }
  });

  ipcMain.handle('branches:create', async (_, { data, requestUserId }) => {
    try {
      const u = _moduleAuthorizedUser(requestUserId, 'sucursales');
      const id = branchesRepo.create(data);
      audit(requestUserId, u.name, 'sucursal_creada', 'branches', id, data.name);
      return { ok:true, id };
    } catch(e) { return { ok:false, error:e.message }; }
  });

  ipcMain.handle('branches:update', async (_, { id, data, requestUserId }) => {
    try {
      const u = _moduleAuthorizedUser(requestUserId, 'sucursales');
      branchesRepo.update(id, data);
      return { ok:true };
    } catch(e) { return { ok:false, error:e.message }; }
  });

  ipcMain.handle('branches:delete', async (_, { id, requestUserId }) => {
    try {
      const u = authRepo.findById(requestUserId);
      if (!u || u.role !== 'superadmin') return { ok:false, error:'Solo superadmin' };
      branchesRepo.delete(id);
      return { ok:true };
    } catch(e) { return { ok:false, error:e.message }; }
  });
}

module.exports = { registerBranchesHandlers };
