'use strict';
// ipcMain ya está protegido por la autoridad C5 en la composición de main.
function registerCustomerReadHandlers({ ipcMain, withCustomerRead }) {
  ipcMain.handle('customers:getAll', async () => withCustomerRead(repo => repo.getAll()));
  ipcMain.handle('customers:getContacts', async (_, { customerId }) => withCustomerRead(repo => repo.getContacts(customerId)));
  ipcMain.handle('customers:getBranches', async (_, { customerId }) => withCustomerRead(repo => repo.getBranches(customerId)));
}
module.exports = { registerCustomerReadHandlers };
