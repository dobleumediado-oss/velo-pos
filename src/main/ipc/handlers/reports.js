'use strict';

function registerReportsHandlers({ _moduleAuthorizedUser, authRepo, ipcMain, reportsRepo }) {
  ipcMain.handle('reports:summary', async (_, {
    range, dateFrom, dateTo, priceMode, customerType, fullDetail, requestUserId
  }) => {
    try {
      _moduleAuthorizedUser(requestUserId, 'reportes');
      return {
        ok: true,
        data: reportsRepo.summary(range, dateFrom, dateTo, { priceMode, customerType, fullDetail: fullDetail === true }),
      };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('reports:paymentsHistory', async (_, { range, dateFrom, dateTo, requestUserId } = {}) => {
    try {
      _moduleAuthorizedUser(requestUserId, 'reportes');
      return { ok: true, data: reportsRepo.paymentsHistory({ range, dateFrom, dateTo }) };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('reports:priceChanges', async (_, { range, dateFrom, dateTo, limit, requestUserId } = {}) => {
    try {
      _moduleAuthorizedUser(requestUserId, 'reportes');
      return { ok: true, data: reportsRepo.priceChanges({ range, dateFrom, dateTo, limit }) };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('reports:lowStock', async () => {
    return reportsRepo.lowStock();
  });

  ipcMain.handle('reports:creditAlerts', async () => {
    return reportsRepo.creditAlerts();
  });

  ipcMain.handle('reports:dailyTrend', async (_, { days = 30, includeHistorical = true, requestUserId } = {}) => {
    try {
      const reqUser = authRepo.findById(requestUserId);
      if (!reqUser) return { ok: false, error: 'Usuario no válido' };
      const data = reportsRepo.dailyTrend({ days, includeHistorical });
      return { ok: true, data };
    } catch(e) {
      console.error('[reports:dailyTrend]', e.message);
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('reports:monthlyTrend', async (_, { months = 12, includeHistorical = true, requestUserId } = {}) => {
    try {
      const reqUser = authRepo.findById(requestUserId);
      if (!reqUser) return { ok: false, error: 'Usuario no válido' };
      const data = reportsRepo.monthlyTrend({ months, includeHistorical });
      return { ok: true, data };
    } catch(e) {
      console.error('[reports:monthlyTrend]', e.message);
      return { ok: false, error: e.message };
    }
  });
}

module.exports = { registerReportsHandlers };
