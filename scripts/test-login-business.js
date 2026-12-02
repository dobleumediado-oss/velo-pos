'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require('node:path').join(__dirname, '../src/js/app.js'), 'utf8');
const start = source.indexOf("    sessionStorage.removeItem('vp_user');", source.indexOf('let identity = null;'));
const end = source.indexOf('    renderLogin();', start);
assert(start >= 0 && end > start);
async function check(id) {
  const CFG = { activeBusinessId: '', activeBusinessName: '' };
  let calls = 0;
  const context = { CFG, sessionStorage: { removeItem() {} }, window: { api: {
    settings: { getAll: async () => ({}) },
    business: { getActive: async () => { calls++; return { ok: true, data: id ? { id, name: 'Negocio sintético' } : null }; } },
  } } };
  await vm.runInNewContext('(async () => {' + source.slice(start, end) + '})()', context);
  assert.equal(calls, 1);
  assert.equal(CFG.activeBusinessId, id || '');
}
(async () => { await check('biz_synthetic'); await check(null); console.log('Selector al iniciar: negocio adicional y principal OK'); })().catch(e => { console.error(e); process.exitCode = 1; });
