'use strict';

function registerTechDescriptionsHandlers({ _inventoryAuthorizedUser, audit, ipcMain, techDescriptionTemplatesRepo, getActiveVertical }) {
  ipcMain.handle('techDescriptions:save', async (_, data = {}) => {
    try {
      const reqUser = _inventoryAuthorizedUser(data.requestUserId);
      const active = getActiveVertical();
      if (active.id !== 'tech') throw new Error('Esta función solo está disponible en VELO TECH POS');
      const id = techDescriptionTemplatesRepo.save(data.data || {}, reqUser.id);
      audit(reqUser.id,reqUser.name,'descripcion_equipo_guardada','tech_description_templates',id,data.data?.name||'');
      return { ok:true,id,data:techDescriptionTemplatesRepo.list() };
    } catch (e) { return { ok:false,error:e.message }; }
  });

  ipcMain.handle('techDescriptions:list', async (_, data = {}) => {
    try {
      _inventoryAuthorizedUser(data.requestUserId);
      const active = getActiveVertical();
      if (active.id !== 'tech') throw new Error('Esta función solo está disponible en VELO TECH POS');
      return { ok:true,data:techDescriptionTemplatesRepo.list() };
    } catch (e) { return { ok:false,error:e.message }; }
  });

  ipcMain.handle('techDescriptions:delete', async (_, data = {}) => {
    try {
      const reqUser = _inventoryAuthorizedUser(data.requestUserId);
      const active = getActiveVertical();
      if (active.id !== 'tech') throw new Error('Esta función solo está disponible en VELO TECH POS');
      techDescriptionTemplatesRepo.remove(data.id);
      audit(reqUser.id,reqUser.name,'descripcion_equipo_eliminada','tech_description_templates',data.id,'');
      return { ok:true,data:techDescriptionTemplatesRepo.list() };
    } catch (e) { return { ok:false,error:e.message }; }
  });
}

module.exports = { registerTechDescriptionsHandlers };
