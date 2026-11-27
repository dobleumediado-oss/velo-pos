'use strict';
// Lectura ligada a una conexión explícita; no importa fachadas ni estado de Electron.
function createCustomerReadRepo(context) {
 const db = context.db;
 const tableExists = context.hasTable || (name => !!db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(name));
function contactsForCustomer(customerId) {
  return db.prepare(`
    SELECT * FROM customer_contacts
    WHERE customer_id=? AND active=1
    ORDER BY is_primary DESC,name COLLATE NOCASE
  `).all(customerId);
}
function branchesForCustomer(customerId) {
  if (!tableExists('customer_branches')) return [];
  return db.prepare(`
    SELECT * FROM customer_branches
    WHERE customer_id=? AND active=1
    ORDER BY is_primary DESC,name COLLATE NOCASE
  `).all(customerId);
}
function phonesForCustomer(customerId) {
  if (!tableExists('customer_phones')) return [];
  return db.prepare(`
    SELECT id,customer_id,phone_type,phone,is_primary,active
    FROM customer_phones
    WHERE customer_id=? AND active=1
    ORDER BY is_primary DESC,id
  `).all(customerId);
}
function groupByCustomer(rows) {
  const grouped = new Map();
  for (const row of rows) {
    const list = grouped.get(row.customer_id);
    if (list) list.push(row);
    else grouped.set(row.customer_id, [row]);
  }
  return grouped;
}
function customerRelationsIndex() {
  const contacts = groupByCustomer(db.prepare(`
    SELECT * FROM customer_contacts WHERE active=1
    ORDER BY customer_id,is_primary DESC,name COLLATE NOCASE
  `).all());
  const branches = tableExists('customer_branches') ? groupByCustomer(db.prepare(`
    SELECT * FROM customer_branches WHERE active=1
    ORDER BY customer_id,is_primary DESC,name COLLATE NOCASE
  `).all()) : new Map();
  const phones = tableExists('customer_phones') ? groupByCustomer(db.prepare(`
    SELECT id,customer_id,phone_type,phone,is_primary,active
    FROM customer_phones WHERE active=1
    ORDER BY customer_id,is_primary DESC,id
  `).all()) : new Map();
  return { contacts, branches, phones };
}
return {
getAll() {
    const rows = db.prepare('SELECT * FROM customers WHERE active=1 AND is_walk_in=0 ORDER BY name').all();
    if (!rows.length) return rows;
    const index = customerRelationsIndex();
    return rows.map(customer => ({
      ...customer,
      contacts: index.contacts.get(customer.id) || [],
      branches: index.branches.get(customer.id) || [],
      phones: index.phones.get(customer.id) || [],
    }));
  },
getById(id) {
    const customer = db.prepare('SELECT * FROM customers WHERE id=?').get(id);
    return customer ? {
      ...customer,
      contacts: contactsForCustomer(customer.id),
      branches: branchesForCustomer(customer.id),
      phones: phonesForCustomer(customer.id),
    } : null;
  },
getContacts: contactsForCustomer, getBranches: branchesForCustomer, getPhones: phonesForCustomer,
};
}
module.exports = { createCustomerReadRepo };
