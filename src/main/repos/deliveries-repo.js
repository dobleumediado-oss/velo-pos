'use strict';

// Envíos: usa la conexión del negocio activo, sin abrir bases ni cambiar contratos.
function createDeliveriesRepo({ getDb }) {
  return {
    getAll({ status, from, to } = {}) {
      // customer_name: prioridad al nombre libre guardado en el envío (cliente no
      // registrado); si está vacío, el nombre del cliente vinculado.
      let q = `SELECT d.*, v.brand, v.model, v.plate, v.km_per_gallon, v.fuel_grade,
        u.name as driver_name, COALESCE(NULLIF(d.customer_name,''), c.name) as customer_name
        FROM deliveries d
        LEFT JOIN vehicles v ON d.vehicle_id=v.id
        LEFT JOIN users u ON d.driver_id=u.id
        LEFT JOIN customers c ON d.customer_id=c.id WHERE 1=1`;
      const p = [];
      if (status) { q += ' AND d.status=?'; p.push(status); }
      if (from)   { q += ' AND d.created_at>=?'; p.push(from); }
      if (to)     { q += ' AND d.created_at<=?'; p.push(to); }
      q += ' ORDER BY d.created_at DESC';
      return getDb().prepare(q).all(...p);
    },
    getById(id) { return getDb().prepare('SELECT * FROM deliveries WHERE id=?').get(id); },
    create(data) {
      let contact = null;
      if (data.customer_contact_id && data.customer_id) {
        contact = getDb().prepare(`SELECT * FROM customer_contacts WHERE id=? AND customer_id=? AND active=1 AND can_receive=1`)
          .get(data.customer_contact_id, data.customer_id);
        if (!contact) throw new Error('El representante no pertenece a la empresa, está inactivo o no puede recibir mercancía');
      }
      let custBranch = null;
      if (data.customer_branch_id && data.customer_id) {
        custBranch = getDb().prepare(`SELECT * FROM customer_branches WHERE id=? AND customer_id=? AND active=1`)
          .get(data.customer_branch_id, data.customer_id);
        if (!custBranch) throw new Error('La sucursal no pertenece a la empresa o está inactiva');
      }
      return getDb().prepare(`INSERT INTO deliveries(
        sale_id,customer_id,customer_name,customer_contact_id,customer_contact_name,
        customer_contact_role,customer_contact_phone,
        customer_branch_id,customer_branch_name,customer_branch_code,customer_branch_address,customer_branch_phone,
        vehicle_id,driver_id,
        origin_address,dest_address,dest_lat,dest_lng,distance_km,fuel_used,fuel_cost,
        delivery_fee,delivery_type,carrier_name,carrier_stop,carrier_tracking,carrier_dest,
        status,scheduled_at,notes,user_id)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
        data.sale_id||null, data.customer_id||null, String(data.customer_name||'').trim(),
        contact?.id || null, contact?.name || '', contact?.role || '', contact?.phone || '',
        custBranch?.id || null, custBranch?.name || '', custBranch?.code || '', custBranch?.address || '', custBranch?.phone || '',
        data.vehicle_id||null, data.driver_id||null,
        data.origin_address||'', data.dest_address, data.dest_lat||null, data.dest_lng||null,
        data.distance_km||null, data.fuel_used||null, data.fuel_cost||null,
        data.delivery_fee||0, data.delivery_type||'propio', data.carrier_name||'',
        data.carrier_stop||'', data.carrier_tracking||'', data.carrier_dest||'',
        data.status||'pendiente', data.scheduled_at||null,
        data.notes||'', data.user_id||null).lastInsertRowid;
    },
    setExpense(id, expenseId) {
      getDb().prepare('UPDATE deliveries SET expense_id=? WHERE id=?').run(expenseId, id);
    },
    // Edición de campos operativos (no toca estado ni gasto vinculado; los campos
    // no enviados conservan su valor actual).
    update(id, data = {}) {
      const cur = this.getById(id);
      if (!cur) throw new Error('Envío no encontrado');
      getDb().prepare(`UPDATE deliveries SET dest_address=?, customer_id=?, customer_name=?,
        delivery_fee=?, carrier_tracking=?, carrier_stop=?, notes=?, scheduled_at=?,
        updated_at=datetime('now') WHERE id=?`).run(
        data.dest_address !== undefined ? String(data.dest_address || '').trim() : cur.dest_address,
        data.customer_id !== undefined ? (data.customer_id || null) : cur.customer_id,
        data.customer_name !== undefined ? String(data.customer_name || '').trim() : (cur.customer_name || ''),
        data.delivery_fee !== undefined ? (Number(data.delivery_fee) || 0) : cur.delivery_fee,
        data.carrier_tracking !== undefined ? String(data.carrier_tracking || '').trim() : (cur.carrier_tracking || ''),
        data.carrier_stop !== undefined ? String(data.carrier_stop || '').trim() : (cur.carrier_stop || ''),
        data.notes !== undefined ? String(data.notes || '') : (cur.notes || ''),
        data.scheduled_at !== undefined ? (data.scheduled_at || null) : cur.scheduled_at,
        id);
      return this.getById(id);
    },
    updateStatus(id, status, userId) {
      const current = this.getById(id);
      if (!current) throw new Error('Envío no encontrado');
      const transitions = {
        pendiente: ['en_camino', 'cancelado'],
        en_camino: ['entregado', 'cancelado'],
        entregado: ['cancelado'],
        cancelado: [],
      };
      if (!transitions[current.status]?.includes(status)) {
        const from = ({ pendiente: 'Pendiente', en_camino: 'En camino', entregado: 'Entregado', cancelado: 'Cancelado' })[current.status] || current.status;
        const to = ({ pendiente: 'Pendiente', en_camino: 'En camino', entregado: 'Entregado', cancelado: 'Cancelado' })[status] || status;
        throw new Error(`No se puede cambiar un envío de ${from} a ${to}`);
      }
      getDb().prepare(`UPDATE deliveries SET status=?,
        delivered_at=${status === 'entregado' ? "datetime('now')" : 'NULL'},
        updated_at=datetime('now') WHERE id=?`).run(status, id);
      return this.getById(id);
    },
    getSummary() {
      return getDb().prepare(`SELECT
        COUNT(CASE WHEN status='pendiente' THEN 1 END) AS pendiente,
        COUNT(CASE WHEN status='en_camino' THEN 1 END) AS en_camino,
        COUNT(CASE WHEN status='entregado' THEN 1 END) AS entregado,
        COALESCE(SUM(CASE WHEN status='entregado' THEN fuel_cost END),0) AS fuel_cost
        FROM deliveries`).get();
    },
  };
}

module.exports = { createDeliveriesRepo };
