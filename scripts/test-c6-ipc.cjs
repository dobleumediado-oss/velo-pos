const assert = require('node:assert/strict');
const { createSessionAuthority } = require('../src/main/ipc-security');
const { registerCustomerReadHandlers } = require('../src/main/ipc/handlers/customer-read');
(async () => {
  let time = 1, reads = 0;
  const user = { id: 11, role: 'cajero', active: 1, password: 'synthetic-test-hash', module_permissions: '{}' };
  const event = { sender: { id: 1 } }, transport = { transport: 'ipc', event };
  const authority = createSessionAuthority({ readUser: id => id === user.id ? user : null,
    businessId: () => 'synthetic', localScope: () => 'synthetic', terminalId: () => 'synthetic',
    trustedEvent: source => source === event, now: () => time, ttlMs: 10 });
  const handlers = new Map();
  registerCustomerReadHandlers({ ipcMain: { handle(channel, callback) {
    assert(!handlers.has(channel));
    handlers.set(channel, async args => {
      const ticket = await authority.begin(channel, args, transport);
      return authority.complete(channel, await callback(event, ticket.args), ticket);
    });
  } }, withCustomerRead(operation) {
    reads++;
    return operation({ getAll: () => [{ id: 2 }], getContacts: id => [{ customer_id: id }], getBranches: id => [{ customer_id: id }] });
  } });
  for (const handler of handlers.values()) await assert.rejects(() => handler({ customerId: 2, requestUserId: 99 }), error => error.code === 'SESSION_REQUIRED');
  assert.equal(reads, 0);
  const login = await authority.begin('auth:login', {}, transport);
  await authority.complete('auth:login', { ok: true, user }, login);
  assert.deepEqual(await handlers.get('customers:getAll')({}), [{ id: 2 }]);
  assert.deepEqual(await handlers.get('customers:getContacts')({ customerId: 2 }), [{ customer_id: 2 }]);
  assert.deepEqual(await handlers.get('customers:getBranches')({ customerId: 2 }), [{ customer_id: 2 }]);
  for (const handler of handlers.values()) await assert.rejects(() => handler({ customerId: 2, requestUserId: 99 }), error => error.code === 'IDENTITY_MISMATCH');
  assert.equal(reads, 3);
  time = 12;
  await assert.rejects(() => handlers.get('customers:getAll')({}), error => error.code === 'SESSION_INVALID');
  assert.equal(reads, 3);
  console.log('PASS C6 IPC clientes: canales sin duplicados, sesión, lecturas legítimas, suplantación y expiración antes de repositorio');
})().catch(error => { console.error(error); process.exitCode = 1; });
