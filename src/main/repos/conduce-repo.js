// ══════════════════════════════════════════════
// repos/conduce-repo.js — Conduces / notas de entrega
// Extraído de database.js siguiendo el patrón createXRepo({ getDb, ... }).
// Documento NO fiscal: no emite NCF, no cobra ITBIS, no mueve stock por sí solo.
// ══════════════════════════════════════════════
'use strict';

const { round2 } = require('../../../lib/money');
const { todayStr, nowStr } = require('../../../lib/dates');

function createConduceRepo({ getDb, tableExists, issueDocumentNumber, salesRepo }) {
  const db = getDb;
  // REPOSITORIO: CONDUCE / NOTA DE ENTREGA
  // ──────────────────────────────────────────────
  // Documento de entrega/despacho. NO fiscal: sin NCF, sin ITBIS, sin CxC, y NO
  // mueve inventario por sí mismo (el stock sale en la factura, como en todo el
  // sistema). Toda mutación valida el estado; permisos y auditoría se aplican en
  // los handlers (main.js). Arquitectura single-almacén: inventario global.
  // ══════════════════════════════════════════════
  return {
    _syncSequence() {
      const existingMax = db().prepare('SELECT number FROM delivery_notes ORDER BY id').all()
        .reduce((max, row) => {
          const n = parseInt(String(row.number || '').replace(/[^\d]/g, ''), 10);
          return Number.isFinite(n) ? Math.max(max, n) : max;
        }, 0);
      db().prepare(`
        UPDATE document_sequences
        SET current=MAX(current,?),updated_at=datetime('now','localtime')
        WHERE kind='conduce'
      `).run(existingMax);
    },

    // Vista previa del próximo correlativo; no consume el número hasta guardar.
    generateNumber() {
      this._syncSequence();
      const seq = db().prepare("SELECT * FROM document_sequences WHERE kind='conduce'").get();
      return `${seq.prefix}-${String(Number(seq.current || 0) + 1).padStart(Number(seq.pad_length) || 6, '0')}`;
    },

    // Transiciones de estado permitidas (documentales — el conduce no mueve stock).
    _transitions: {
      borrador:   ['preparado', 'despachado', 'anulado'],
      preparado:  ['despachado', 'borrador', 'anulado'],
      despachado: ['entregado', 'parcial', 'devuelto', 'anulado'],
      parcial:    ['entregado', 'devuelto', 'facturado'],
      entregado:  ['facturado', 'devuelto'],
      facturado:  ['devuelto'],
      anulado:    [],
      devuelto:   [],
    },
    canTransition(from, to) {
      if (from === to) return true;
      return (this._transitions[from] || []).includes(to);
    },

    _insertItems(noteId, items) {
      const ins = db().prepare(`
        INSERT INTO delivery_note_items
          (delivery_note_id, product_id, sku, description, unit,
           requested_qty, delivered_qty, pending_qty, lot_number, serial_number, notes)
        VALUES(?,?,?,?,?,?,?,?,?,?,?)
      `);
      for (const it of (items || [])) {
        const req = Number(it.requested_qty ?? it.qty ?? 0) || 0;
        const del = Number(it.delivered_qty ?? 0) || 0;
        ins.run(
          noteId, it.product_id || null, it.sku || it.product_code || '',
          it.description || it.product_name || it.name || '', it.unit || 'und',
          req, del, Math.max(0, req - del),
          it.lot_number || '', it.serial_number || '', it.notes || ''
        );
      }
    },

    _insertCharges(noteId, charges) {
      if (!tableExists('delivery_note_charges')) return;
      const ins = db().prepare(`
        INSERT INTO delivery_note_charges
          (delivery_note_id,description,amount,invoice_id)
        VALUES(?,?,?,?)
      `);
      (Array.isArray(charges) ? charges : []).map(row => ({
        description: String(row?.description || '').replace(/\s+/g, ' ').trim().slice(0, 120),
        amount: round2(Number(row?.amount) || 0),
        invoice_id: Number(row?.invoice_id) || null,
      })).filter(row => row.description && row.amount > 0 && row.amount <= 9999999)
        .slice(0, 20)
        .forEach(row => ins.run(noteId, row.description, row.amount, row.invoice_id));
    },

    create({ header = {}, items = [], charges = [], userId = null, trustedSnapshot = false }) {
      const tx = db().transaction(() => {
        this._syncSequence();
        const pendingKey = `pending:${Date.now()}:${Math.random().toString(36).slice(2)}`;
        const issued = issueDocumentNumber('conduce', 'delivery_note_pending', pendingKey);
        const number = issued.formatted_number;
        let account = null;
        if (header.customer_id && !(trustedSnapshot && header.preserve_contact_snapshot)) {
          account = db().prepare('SELECT * FROM customers WHERE id=? AND active=1').get(header.customer_id);
          if (!account) throw new Error('Cliente no encontrado o inactivo');
        }
        let contact = null;
        if (header.customer_contact_id && header.customer_id) {
          const stored = db().prepare('SELECT * FROM customer_contacts WHERE id=? AND customer_id=?')
            .get(header.customer_contact_id, header.customer_id);
          if (!stored) throw new Error('El representante no pertenece al cliente seleccionado');
          if (trustedSnapshot && header.preserve_contact_snapshot) {
            contact = {
              ...stored, name: header.customer_contact_name || stored.name,
              document: header.customer_contact_document || stored.document,
              role: header.customer_contact_role || stored.role,
              phone: header.customer_contact_phone || stored.phone,
              email: header.customer_contact_email || stored.email,
            };
          } else {
            const contactAccount = db().prepare('SELECT customer_type FROM customers WHERE id=?').get(header.customer_id);
            if (contactAccount?.customer_type !== 'company') throw new Error('Solo una empresa puede usar representantes');
            if (stored.active !== 1) throw new Error('El representante seleccionado está inactivo');
            if (stored.can_order !== 1) throw new Error('El representante no está autorizado para solicitar compras');
            contact = stored;
          }
        }
        // Sucursal de entrega del cliente (distinta de branch_id, que es la
        // sucursal del propio negocio).
        let custBranch = null;
        if (header.customer_branch_id && header.customer_id) {
          const storedB = db().prepare('SELECT * FROM customer_branches WHERE id=? AND customer_id=?')
            .get(header.customer_branch_id, header.customer_id);
          if (!storedB) throw new Error('La sucursal no pertenece al cliente seleccionado');
          if (trustedSnapshot && header.preserve_branch_snapshot) {
            custBranch = { ...storedB, name: header.customer_branch_name || storedB.name,
              code: header.customer_branch_code || storedB.code,
              address: header.customer_branch_address || storedB.address,
              phone: header.customer_branch_phone || storedB.phone };
          } else {
            if (storedB.active !== 1) throw new Error('La sucursal seleccionada está inactiva');
            custBranch = storedB;
          }
        }
        const r = db().prepare(`
          INSERT INTO delivery_notes
            (number, customer_id, customer_name, customer_rnc,
             customer_contact_id,customer_contact_name,customer_contact_document,
             customer_contact_role,customer_contact_phone,customer_contact_email,
             customer_branch_id,customer_branch_name,customer_branch_code,customer_branch_address,customer_branch_phone,branch_id,
             source_type, source_id, status, issue_date, delivery_address,
             driver_name, vehicle_plate, notes, invoice_id, created_by)
          VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
        `).run(
          number, header.customer_id || null, account?.name || header.customer_name || 'Consumidor Final',
          account?.rnc || header.customer_rnc || '', contact?.id || null, contact?.name || '', contact?.document || '',
          contact?.role || '', contact?.phone || '', contact?.email || '',
          custBranch?.id || null, custBranch?.name || '', custBranch?.code || '', custBranch?.address || '', custBranch?.phone || '',
          header.branch_id || null,
          header.source_type || 'manual', header.source_id || null,
          header.status || 'borrador', header.issue_date || todayStr(),
          header.delivery_address || '', header.driver_name || '',
          header.vehicle_plate || '', header.notes || '', header.invoice_id || null, userId
        );
        const id = r.lastInsertRowid;
        db().prepare(`
          UPDATE document_issues
          SET source_type='delivery_note',source_id=?
          WHERE kind='conduce' AND source_type='delivery_note_pending' AND source_id=?
        `).run(String(id), pendingKey);
        this._insertItems(id, items);
        this._insertCharges(id, charges);
        return id;
      });
      return tx();
    },

    getAll(filters = {}) {
      const where = ["dn.status!='anulado'"], params = [];
      if (filters.status)      { where.push('dn.status = ?');      params.push(filters.status); }
      if (filters.customer_id) { where.push('dn.customer_id = ?'); params.push(filters.customer_id); }
      if (filters.source_type) { where.push('dn.source_type = ?'); params.push(filters.source_type); }
      if (filters.from)        { where.push('dn.issue_date >= ?'); params.push(filters.from); }
      if (filters.to)          { where.push('dn.issue_date <= ?'); params.push(filters.to); }
      const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
      return db().prepare(`
        SELECT dn.*, u.name AS created_by_name,
               (SELECT COUNT(*) FROM delivery_note_items di WHERE di.delivery_note_id = dn.id) AS item_count
        FROM delivery_notes dn
        LEFT JOIN users u ON dn.created_by = u.id
        ${w}
        ORDER BY dn.issue_date DESC, dn.id DESC
        LIMIT ${Number(filters.limit) || 500}
      `).all(...params);
    },

    getById(id) {
      const dn = db().prepare('SELECT * FROM delivery_notes WHERE id=?').get(id);
      if (!dn) return null;
      dn.items         = db().prepare('SELECT * FROM delivery_note_items WHERE delivery_note_id=? ORDER BY id').all(id);
      dn.invoice_links = db().prepare('SELECT * FROM delivery_note_invoice_links WHERE delivery_note_id=? ORDER BY id').all(id);
      dn.charges       = tableExists('delivery_note_charges')
        ? db().prepare('SELECT * FROM delivery_note_charges WHERE delivery_note_id=? ORDER BY id').all(id)
        : [];
      return dn;
    },

    update(id, { header = {}, items = null, charges = null }) {
      const dn = db().prepare('SELECT * FROM delivery_notes WHERE id=?').get(id);
      if (!dn) throw new Error('Conduce no encontrado');
      // Antes de despachar el conduce es solo un plan de entrega. Después refleja
      // mercancía que salió y se corrige anulándolo y creando otro.
      if (!['borrador', 'preparado'].includes(dn.status)) {
        throw new Error('Solo se puede modificar un conduce en BORRADOR o PREPARADO');
      }
      const tx = db().transaction(() => {
        let account = null;
        let contact = null;
        if (header.customer_id) {
          account = db().prepare('SELECT * FROM customers WHERE id=? AND active=1').get(header.customer_id);
          if (!account) throw new Error('Cliente no encontrado o inactivo');
        }
        if (header.customer_contact_id) {
          if (!account || account.customer_type !== 'company') {
            throw new Error('Solo una empresa puede tener representante');
          }
          contact = db().prepare(`
            SELECT * FROM customer_contacts WHERE id=? AND customer_id=? AND active=1 AND can_order=1
          `).get(header.customer_contact_id, account.id);
          if (!contact) throw new Error('El representante no pertenece a la empresa, está inactivo o no puede solicitar compras');
        }
        let custBranch = null;
        if (header.customer_branch_id) {
          if (!account || account.customer_type !== 'company') {
            throw new Error('Solo una empresa puede tener sucursales');
          }
          custBranch = db().prepare('SELECT * FROM customer_branches WHERE id=? AND customer_id=? AND active=1')
            .get(header.customer_branch_id, account.id);
          if (!custBranch) throw new Error('La sucursal no pertenece a la empresa o está inactiva');
        }
        db().prepare(`
          UPDATE delivery_notes SET
            customer_id=?, customer_name=?, customer_rnc=?, customer_contact_id=?,
            customer_contact_name=?,customer_contact_document=?,customer_contact_role=?,
            customer_contact_phone=?,customer_contact_email=?,
            customer_branch_id=?,customer_branch_name=?,customer_branch_code=?,customer_branch_address=?,customer_branch_phone=?,branch_id=?,
            delivery_address=?, driver_name=?, vehicle_plate=?, notes=?,
            updated_at=datetime('now','localtime')
          WHERE id=?
        `).run(
          header.customer_id || null, account?.name || header.customer_name || 'Consumidor Final',
          account?.rnc || header.customer_rnc || '', contact?.id || null,
          contact?.name || '',contact?.document || '',contact?.role || '',
          contact?.phone || '',contact?.email || '',
          custBranch?.id || null, custBranch?.name || '', custBranch?.code || '', custBranch?.address || '', custBranch?.phone || '',
          header.branch_id || null,
          header.delivery_address || '', header.driver_name || '',
          header.vehicle_plate || '', header.notes || '', id
        );
        if (Array.isArray(items)) {
          db().prepare('DELETE FROM delivery_note_items WHERE delivery_note_id=?').run(id);
          this._insertItems(id, items);
        }
        if (Array.isArray(charges) && tableExists('delivery_note_charges')) {
          db().prepare('DELETE FROM delivery_note_charges WHERE delivery_note_id=?').run(id);
          this._insertCharges(id, charges);
        }
      });
      tx();
      return this.getById(id);
    },

    // Cambio de estado validado. `data` transporta campos según el destino.
    setStatus(id, newStatus, data = {}) {
      const dn = db().prepare('SELECT * FROM delivery_notes WHERE id=?').get(id);
      if (!dn) throw new Error('Conduce no encontrado');
      if (!this.canTransition(dn.status, newStatus)) {
        throw new Error(`Transición no permitida: ${dn.status} → ${newStatus}`);
      }
      const sets = ['status=?', "updated_at=datetime('now','localtime')"];
      const vals = [newStatus];
      if (newStatus === 'despachado') {
        sets.push('dispatch_date=?', 'dispatched_by=?');
        vals.push(data.dispatch_date || nowStr(), data.userId || null);
        if (data.driver_name != null)      { sets.push('driver_name=?');      vals.push(data.driver_name); }
        if (data.vehicle_plate != null)    { sets.push('vehicle_plate=?');    vals.push(data.vehicle_plate); }
        if (data.delivery_address != null) { sets.push('delivery_address=?'); vals.push(data.delivery_address); }
      }
      if (newStatus === 'entregado' || newStatus === 'parcial') {
        sets.push('received_date=?', 'received_by_user_id=?');
        vals.push(data.received_date || nowStr(), data.userId || null);
        if (data.received_by_name != null)     { sets.push('received_by_name=?');     vals.push(data.received_by_name); }
        if (data.received_by_document != null) { sets.push('received_by_document=?'); vals.push(data.received_by_document); }
      }
      const tx = db().transaction(() => {
        if (Array.isArray(data.deliveredItems)) {
          const upd = db().prepare("UPDATE delivery_note_items SET delivered_qty=?, pending_qty=?, updated_at=datetime('now','localtime') WHERE id=? AND delivery_note_id=?");
          for (const d of data.deliveredItems) {
            const row = db().prepare('SELECT requested_qty FROM delivery_note_items WHERE id=? AND delivery_note_id=?').get(d.itemId, id);
            if (!row) continue;
            const del = Math.max(0, Number(d.delivered_qty) || 0);
            upd.run(del, Math.max(0, (row.requested_qty || 0) - del), d.itemId, id);
          }
        }
        db().prepare(`UPDATE delivery_notes SET ${sets.join(', ')} WHERE id=?`).run(...vals, id);
      });
      tx();
      return this.getById(id);
    },

    cancel(id, { userId = null, reason = '' } = {}) {
      const dn = db().prepare('SELECT status FROM delivery_notes WHERE id=?').get(id);
      if (!dn) throw new Error('Conduce no encontrado');
      if (dn.status === 'anulado')   throw new Error('El conduce ya está anulado');
      if (dn.status === 'facturado') throw new Error('No se puede anular un conduce ya facturado — maneja primero la factura');
      if (!reason || !reason.trim()) throw new Error('Debes indicar un motivo de anulación');
      db().prepare(`
        UPDATE delivery_notes SET status='anulado', cancelled_by=?, cancellation_reason=?,
          updated_at=datetime('now','localtime') WHERE id=?
      `).run(userId, reason.trim(), id);
      return this.getById(id);
    },

    // ── Facturación desde conduce ────────────────────────────────
    // Cantidad ya facturada por línea (suma de enlaces).
    _invoicedByItem(conduceId) {
      const rows = db().prepare(`
        SELECT delivery_note_item_id AS iid, COALESCE(SUM(qty_linked),0) AS q
        FROM delivery_note_invoice_links WHERE delivery_note_id=? GROUP BY delivery_note_item_id
      `).all(conduceId);
      const map = {};
      rows.forEach(r => { map[r.iid] = r.q; });
      return map;
    },

    // Por cada línea: base facturable (lo entregado si se registró, si no lo solicitado),
    // lo ya facturado, y lo que resta por facturar.
    invoiceableLines(conduceId) {
      const dn = this.getById(conduceId);
      if (!dn) throw new Error('Conduce no encontrado');
      const inv = this._invoicedByItem(conduceId);
      return dn.items.map(it => {
        const base    = (it.delivered_qty && it.delivered_qty > 0) ? it.delivered_qty : it.requested_qty;
        const already = inv[it.id] || 0;
        return { ...it, base, already, invoiceable: Math.max(0, round2(base - already)) };
      });
    },

    // Crea una FACTURA desde el conduce reusando salesRepo (que descuenta stock
    // UNA sola vez). El conduce nunca descontó → cero doble descuento. Registra
    // los enlaces para impedir doble facturación y permitir facturación parcial.
    invoiceFromConduce({ conduceId, lines = null, payment = {}, session = null, user, priceMode = 'retail' }) {
      const dn = db().prepare('SELECT * FROM delivery_notes WHERE id=?').get(conduceId);
      if (!dn) throw new Error('Conduce no encontrado');
      if (!['despachado', 'entregado', 'parcial', 'facturado'].includes(dn.status)) {
        throw new Error('El conduce debe estar despachado o entregado para poder facturarse');
      }
      const avail = this.invoiceableLines(conduceId);
      const toInvoice = [];
      for (const a of avail) {
        let qty = a.invoiceable;
        if (Array.isArray(lines)) {
          const req = lines.find(l => Number(l.itemId) === a.id);
          if (!req) continue;
          qty = Number(req.qty) || 0;
        }
        if (qty <= 0) continue;
        if (qty > a.invoiceable + 1e-9) {
          throw new Error(`No puedes facturar ${qty} de "${a.description}" — disponible por facturar: ${a.invoiceable}`);
        }
        if (!a.product_id) throw new Error(`La línea "${a.description}" no tiene producto vinculado; no se puede facturar`);
        const prod = productsRepo.getById(a.product_id);
        if (!prod) throw new Error(`El producto de "${a.description}" ya no existe`);
        const price = priceMode === 'wholesale' ? (prod.wholesale || prod.price) : prod.price;
        toInvoice.push({ item: a, qty, prod, price });
      }
      if (!toInvoice.length) throw new Error('No hay cantidades pendientes por facturar en este conduce');

      // 1) Crear la factura (descuenta stock una sola vez — afectaStock=true)
      const saleRes = salesRepo.create({
        session,
        customer: {
          id: dn.customer_id || 1, name: dn.customer_name, rnc: dn.customer_rnc || '',
          contact_id: dn.customer_contact_id || null,
          preserve_customer_snapshot: true, preserve_contact_snapshot: true,
          customer_type: dn.customer_contact_id ? 'company' : undefined,
          contact: dn.customer_contact_id ? {
            id:dn.customer_contact_id,name:dn.customer_contact_name || '',
            document:dn.customer_contact_document || '',role:dn.customer_contact_role || '',
            phone:dn.customer_contact_phone || '',email:dn.customer_contact_email || '',
          } : null,
        },
        items: toInvoice.map(t => ({
          product_id: t.prod.id, product_code: t.prod.code, product_name: t.prod.name,
          unit_cost: t.prod.cost, unit_price: t.price, qty: t.qty,
          sourceConduceItemId: t.item.id,
        })),
        payment: {
          ...payment,
          method: payment.method || 'efectivo', disc: payment.disc || 0, priceMode,
          sourceConduceId: conduceId,
          // Sin carrito de por medio, la factura lleva todos los cargos pendientes.
          charges: tableExists('delivery_note_charges')
            ? db().prepare(`
                SELECT id AS source_conduce_charge_id,description,amount FROM delivery_note_charges
                WHERE delivery_note_id=? AND invoice_id IS NULL ORDER BY id
              `).all(conduceId)
            : [],
        },
        user,
        type: 'factura',
        trustedCustomerSnapshot: true,
      });
      const saleId = saleRes.saleId;

      return {
        saleId,
        documentKind: saleRes.documentKind,
        documentNumber: saleRes.documentNumber,
        documentNumberFmt: saleRes.documentNumberFmt,
        ncf: saleRes.ncf,
        total: saleRes.total,
        conduce: this.getById(conduceId),
      };
    },

    // Genera un conduce A PARTIR de una venta existente (cotización o factura).
    // cotización → conduce: para despachar lo cotizado (se factura después).
    // factura → conduce: la factura ya descontó stock; el conduce nace vinculado
    // y en estado 'facturado' (no se vuelve a facturar ni a descontar).
    createFromSale(saleId, { userId = null } = {}) {
      const sale = db().prepare('SELECT * FROM sales WHERE id=?').get(saleId);
      if (!sale) throw new Error('Venta/cotización no encontrada');
      if (sale.type === 'devolucion') throw new Error('No se puede generar un conduce de una devolución');
      // Idempotente: si ya existe un conduce (no anulado) para esta venta, se
      // devuelve el existente en vez de duplicar. Así el botón "Generar conduce"
      // puede pulsarse varias veces sin crear copias.
      const existing = db().prepare(
        "SELECT id FROM delivery_notes WHERE source_id=? AND source_type IN ('factura','cotizacion') AND status!='anulado' ORDER BY id DESC LIMIT 1"
      ).get(saleId);
      if (existing) return this.getById(existing.id);
      const items = db().prepare('SELECT * FROM sale_items WHERE sale_id=?').all(saleId);
      if (!items.length) throw new Error('La venta no tiene líneas');
      const sourceCharges = tableExists('sale_charges')
        ? db().prepare('SELECT description,amount FROM sale_charges WHERE sale_id=? ORDER BY id').all(saleId)
        : [];

      const id = this.create({
        header: {
          customer_id: sale.customer_id, customer_name: sale.customer_name,
          customer_rnc: sale.customer_rnc,
          customer_contact_id: sale.customer_contact_id || null,
          customer_contact_name: sale.customer_contact_name || '',
          customer_contact_document: sale.customer_contact_document || '',
          customer_contact_role: sale.customer_contact_role || '',
          customer_contact_phone: sale.customer_contact_phone || '',
          customer_contact_email: sale.customer_contact_email || '',
          preserve_contact_snapshot: true,
          preserve_customer_snapshot: true,
          source_type: sale.type === 'cotizacion' ? 'cotizacion' : 'factura',
          source_id: saleId,
          invoice_id: sale.type === 'factura' ? saleId : null,
        },
        items: items.map(it => ({
          product_id: it.product_id, product_code: it.product_code,
          description: it.product_name, unit: 'und', qty: it.qty,
        })),
        charges: sourceCharges.map(row => ({
          ...row,
          invoice_id: sale.type === 'factura' ? saleId : null,
        })),
        userId,
        trustedSnapshot: true,
      });

      // Si viene de una factura, ya está facturado: enlazar y marcar (no re-factura).
      if (sale.type === 'factura') {
        const linkTx = db().transaction(() => {
          const dn = this.getById(id);
          const insLink = db().prepare(`
            INSERT INTO delivery_note_invoice_links
              (delivery_note_id, delivery_note_item_id, invoice_id, product_id, qty_linked)
            VALUES(?,?,?,?,?)
          `);
          dn.items.forEach(di => insLink.run(id, di.id, saleId, di.product_id, di.requested_qty));
          db().prepare("UPDATE delivery_notes SET status='facturado' WHERE id=?").run(id);
        });
        linkTx();
      }
      return this.getById(id);
    },

    // ── Reportes ─────────────────────────────────────────────────
    // Agregaciones de solo lectura. Filtros opcionales: { from, to } por issue_date.
    reports(filters = {}) {
      const cond = ["status!='anulado'"], p = [];
      if (filters.from) { cond.push('issue_date >= ?'); p.push(filters.from); }
      if (filters.to)   { cond.push('issue_date <= ?'); p.push(filters.to); }
      const w = cond.length ? 'WHERE ' + cond.join(' AND ') : '';
      const list = (extra) => db().prepare(`
        SELECT dn.id, dn.number, dn.customer_name, dn.issue_date, dn.status, dn.source_type, dn.source_id,
               (SELECT COUNT(*) FROM delivery_note_items di WHERE di.delivery_note_id=dn.id) AS item_count
        FROM delivery_notes dn ${w ? w + ' AND' : 'WHERE'} ${extra} ORDER BY dn.id DESC LIMIT 500
      `).all(...p);

      return {
        byStatus: db().prepare(`SELECT status, COUNT(*) c FROM delivery_notes ${w} GROUP BY status`).all(...p),
        // Pendientes de facturar: despachados/entregados/parciales aún no facturados.
        pendientesFacturar:    list(`dn.status IN ('despachado','entregado','parcial')`),
        despachadosNoEntregados: list(`dn.status='despachado'`),
        entregadosNoFacturados:  list(`dn.status='entregado'`),
        porVendedor: db().prepare(`
          SELECT COALESCE(u.name,'—') AS vendedor, COUNT(*) c
          FROM delivery_notes dn LEFT JOIN users u ON dn.created_by=u.id
          ${w ? w + " AND" : "WHERE"} dn.status!='anulado' GROUP BY dn.created_by ORDER BY c DESC LIMIT 30
        `).all(...p),
        porCliente: db().prepare(`
          SELECT customer_name, COUNT(*) c
          FROM delivery_notes dn ${w ? w + " AND" : "WHERE"} status!='anulado'
          GROUP BY customer_id, customer_name ORDER BY c DESC LIMIT 30
        `).all(...p),
        topProductos: db().prepare(`
          SELECT di.description, SUM(di.requested_qty) qty, COUNT(DISTINCT di.delivery_note_id) conduces
          FROM delivery_note_items di JOIN delivery_notes dn ON di.delivery_note_id=dn.id
          ${w ? w + " AND" : "WHERE"} dn.status IN ('despachado','entregado','parcial','facturado')
          GROUP BY di.product_id, di.description ORDER BY qty DESC LIMIT 30
        `).all(...p),
      };
    },
  };
}

module.exports = { createConduceRepo };
