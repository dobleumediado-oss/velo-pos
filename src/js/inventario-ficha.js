'use strict';

// Ficha 360° de un equipo con IMEI/serial. Solo presenta lo que entrega el servidor
// (productUnits:profile): lo no registrado se muestra como «—», nunca como cero, y los
// costos aparecen únicamente si el servidor los incluyó (permiso «Ver costos y márgenes»).
(function () {
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const userId = () => (window._currentUser || JSON.parse(sessionStorage.getItem('vp_user') || 'null'))?.id;
  const money = n => (n == null ? '—' : (typeof fmt === 'function' ? fmt(Number(n)) : `RD$ ${Number(n).toFixed(2)}`));
  const val = v => (v == null || v === '' ? '—' : esc(v));
  const day = v => (v ? esc(String(v).slice(0, 16)) : '—');
  const row = (label, value) => `<div><div class="lbl">${esc(label)}</div><div>${value}</div></div>`;
  const badge = (text, tone) => `<span class="badge ${tone || 'n'}">${esc(text)}</span>`;
  const empty = text => `<div class="ts" style="padding:8px 0">${esc(text)}</div>`;
  const table = (head, rows) => `<table style="width:100%;border-collapse:collapse;font-size:12px"><thead><tr>${head.map(h => `<th style="text-align:left;padding:4px">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table>`;
  const tr = cells => `<tr style="border-top:0.5px solid var(--line2)">${cells.map(c => `<td style="padding:5px 4px">${c}</td>`).join('')}</tr>`;

  const TABS = [
    { key: 'resumen', label: 'Resumen' }, { key: 'especificaciones', label: 'Especificaciones' },
    { key: 'reparaciones', label: 'Diagnóstico y reparaciones' }, { key: 'costos', label: 'Costos y rentabilidad' },
    { key: 'movimientos', label: 'Movimientos' }, { key: 'garantia', label: 'Garantía' },
    { key: 'comercial', label: 'Historial comercial' }, { key: 'auditoria', label: 'Auditoría' },
  ];

  const panes = {
    resumen(d) {
      const u = d.unit;
      const tone = u.state === 'disponible' ? 'g' : ['vendido', 'en_garantia'].includes(u.state) ? 'n' : 'a';
      return `<div class="g2" style="gap:12px">
        ${row('Producto', `${val(u.product.name)} <span class="ts">${val(u.product.code)}</span>`)}
        ${row('Estado', badge(u.stateLabel, tone) + (u.missing ? ' ' + badge('Faltante en conteo', 'r') : ''))}
        ${row('IMEI', val(u.imei))}${u.imei2 ? row('IMEI secundario', val(u.imei2)) : ''}${row('Serial', val(u.serial))}
        ${row('Condición', val([d.specs.condition, d.specs.grade && `Grado ${d.specs.grade}`].filter(Boolean).join(' · ') || null))}
        ${row('Equipo', val([d.specs.capacity, d.specs.color].filter(Boolean).join(' · ') || null))}
        ${row('Sucursal', u.location ? val(u.location.branch) : '<span class="ts">Inventario por sucursal sin activar</span>')}
        ${row('Recibido', day(u.receivedAt))}
        ${row('Proveedor', val(d.commercial.purchase?.supplier))}
        ${row('Reserva', u.reservation ? `${val(u.reservation.customer)} · vence ${day(u.reservation.expiresAt)}` : '—')}
        ${row('Última venta', d.commercial.sales[0] ? `${val(d.commercial.sales[0].number)} · ${day(d.commercial.sales[0].date)}` : '—')}
      </div>
      ${u.blockedBy ? `<div class="alrt a" style="margin-top:12px"><div class="alrt-dot a"></div><div class="alrt-sub">${esc(u.blockedBy)}.</div></div>` : ''}
      ${u.reservation ? `<div class="alrt b" style="margin-top:12px"><div class="alrt-dot b"></div><div class="alrt-sub">Reservado para <strong>${esc(u.reservation.customer)}</strong> hasta ${day(u.reservation.expiresAt)}.</div></div>` : ''}
      <div class="flex" style="gap:8px;margin-top:14px;flex-wrap:wrap">${typeof window.openUnitLifecycle === 'function' ? '<button class="btn btn-out btn-sm" id="uf-state">Cambiar estado</button>' : ''}
        ${typeof window.printUnitLabels === 'function' ? '<button class="btn btn-out btn-sm" id="uf-label">Imprimir etiqueta</button>' : ''}
        ${typeof window.openUnitReservation === 'function' && (u.state === 'disponible' || u.reservation) ? `<button class="btn btn-out btn-sm" id="uf-reserve">${u.reservation ? 'Ver reserva' : 'Reservar para un cliente'}</button>` : ''}</div>`;
    },
    especificaciones(d) {
      const s = d.specs;
      return `<div class="g2" style="gap:12px">${row('Condición', val(s.condition))}${row('Grado', val(s.grade))}${row('Color', val(s.color))}${row('Capacidad', val(s.capacity))}
        ${row('Salud de batería', s.batteryHealth == null ? '—' : `${s.batteryHealth}%`)}${row('Capacidad de batería', s.batteryCapacityMah == null ? '—' : `${s.batteryCapacityMah} mAh`)}
        ${row('Acondicionamiento', val(s.refurbStatus))}${row('Marca / modelo', val([d.unit.product.brand, d.unit.product.model].filter(Boolean).join(' · ') || null))}</div>
        <div style="margin-top:12px">${row('Descripción para factura', val(s.saleDescription))}</div>
        ${(s.advanced || []).length ? `<div style="margin-top:12px"><div class="lbl">Registro avanzado</div><div class="g2" style="gap:8px">${s.advanced.map(a => row(a.label, val(a.value))).join('')}</div></div>` : ''}
        <div style="margin-top:12px">${row('Observaciones', val(s.notes))}</div>
        <div class="ts" style="margin-top:12px">Solo se muestran datos registrados; lo que no se capturó aparece como «—».</div>`;
    },
    reparaciones(d) {
      if (!d.repairs.length) return empty('Este equipo no tiene órdenes de servicio.');
      return table(['Orden', 'Estado', 'Problema / diagnóstico', 'Fecha'], d.repairs.map(r => tr([val(r.number), val(r.workflow_status),
        `${val(r.problem)}${r.diagnosis ? `<div class="ts">${esc(r.diagnosis)}</div>` : ''}${r.parent_order_id ? '<div class="ts">Reingreso por garantía</div>' : ''}`, day(r.created_at)])));
    },
    costos(d) {
      const c = d.costs;
      if (!c.visible) return '<div class="alrt b"><div class="alrt-dot b"></div><div class="alrt-sub">🔒 Costos y márgenes requieren el permiso «Ver costos y márgenes».</div></div>';
      const sales = d.commercial.sales.filter(s => s.netPrice != null && !s.cancelled);
      return `<div class="g2" style="gap:12px">${row('Costo registrado', money(c.unitCost))}${row('Precio de lista (con impuestos)', money(c.listPriceGross))}
        ${row('Precio de lista (sin impuestos)', money(c.listPriceNet))}${row('Beneficio potencial', money(c.potentialProfit))}
        ${row('Margen potencial', c.marginPct == null ? '—' : `${c.marginPct}%`)}${row('Markup potencial', c.markupPct == null ? '—' : `${c.markupPct}%`)}</div>
        <div class="ts" style="margin:8px 0">${esc(c.note)} El costo registrado no incluye reparaciones ni gastos adicionales (aún no se capitalizan por equipo).</div>
        ${sales.length ? `<div style="font-weight:700;margin:12px 0 6px">Ventas realizadas</div>${table(['Factura', 'Precio neto', 'Costo al vender', 'Ganancia realizada'],
          sales.map(s => tr([val(s.number), money(s.netPrice), money(s.costAtSale), money(s.realizedProfit)])))}` : ''}`;
    },
    movimientos(d) {
      const ev = d.movements.events.map(e => tr([day(e.created_at), `<strong>${esc(e.from_label ? e.from_label + ' → ' : '')}${esc(e.to_label)}</strong>`, val(e.reason), val(e.user_name)]));
      const tf = d.movements.transfers.map(t => tr([day(t.created_at), `${esc(t.from_branch)} → ${esc(t.to_branch)}`, val(t.reason), val(t.user_name)]));
      return `${ev.length ? table(['Fecha', 'Cambio de estado', 'Motivo', 'Usuario'], ev) : empty('Sin cambios de estado registrados.')}
        ${tf.length ? `<div style="font-weight:700;margin:14px 0 6px">Traslados entre sucursales</div>${table(['Fecha', 'Ruta', 'Motivo', 'Usuario'], tf)}` : ''}`;
    },
    garantia(d) {
      const w = d.warranty; const state = s => (s === 'vigente' ? badge('Vigente', 'g') : s === 'vencida' ? badge('Vencida', 'r') : '<span class="ts">Sin garantía registrada</span>');
      return `<div class="g2" style="gap:12px">${row('Garantía del proveedor', `${day(w.supplierUntil)} ${state(w.supplierState)}`)}${row('Garantía al cliente', `${day(w.customerUntil)} ${state(w.customerState)}`)}
        ${row('Reclamaciones registradas', String(w.claims))}</div>
        <div class="ts" style="margin-top:12px">La garantía al cliente empieza en la venta, nunca en la compra. Exclusiones, documentos y reclamaciones detalladas aún no se registran por equipo.</div>`;
    },
    comercial(d) {
      const c = d.commercial;
      const sales = c.sales.length ? table(['Factura', 'Cliente', 'Fecha', 'Estado'], c.sales.map(s => tr([val(s.number), val(s.customer), day(s.date), s.cancelled ? badge('Anulada', 'r') : val(s.status)]))) : empty('Este equipo no se ha vendido.');
      return `<div class="g2" style="gap:12px">${row('Compra', c.purchase ? `${c.purchase.orderId ? `OC #${esc(c.purchase.orderId)} · ` : ''}${val(c.purchase.supplier)} · ${day(c.purchase.date)}` : '—')}
        ${row('Recibido como parte de pago', c.tradeIn ? `${val(c.tradeIn.sellerName)} · ${day(c.tradeIn.date)}` : '—')}</div>
        <div style="font-weight:700;margin:14px 0 6px">Ventas</div>${sales}`;
    },
    auditoria(d) {
      return d.audit.length ? table(['Fecha', 'Acción', 'Detalle', 'Usuario'], d.audit.map(a => tr([day(a.created_at), val(a.action), val(a.detail), val(a.user_name)]))) : empty('Sin acciones auditadas para este equipo.');
    },
  };

  function paint(ctx, data, tab) {
    const body = TABS.some(t => t.key === tab) ? tab : 'resumen';
    openModal(`<div class="modal-title">Ficha del equipo</div>
      <div class="modal-sub">${esc(ctx.title)} · <strong>${esc(data.unit.stateLabel)}</strong></div>
      <div class="tabs" role="tablist" style="margin:12px 0;flex-wrap:wrap;width:100%">${TABS.map(t => `<button type="button" role="tab" aria-selected="${t.key === body}" class="tab ${t.key === body ? 'on' : ''}" data-ficha-tab="${t.key}">${esc(t.label)}</button>`).join('')}</div>
      <div id="uf-body" style="min-height:180px;max-height:52vh;overflow:auto">${panes[body](data)}</div>
      <div class="modal-foot"><button class="btn btn-out" id="uf-close">Cerrar</button></div>`, 'inv-mobile-modal');
    document.querySelectorAll('[data-ficha-tab]').forEach(btn => btn.addEventListener('click', () => paint(ctx, data, btn.dataset.fichaTab)));
    document.getElementById('uf-close')?.addEventListener('click', () => { closeModal(); if (typeof ctx.onClose === 'function') ctx.onClose(); });
    document.getElementById('uf-label')?.addEventListener('click', () => window.printUnitLabels([ctx.unitId], { onClose: () => window.openUnitProfile(ctx) }));
    document.getElementById('uf-reserve')?.addEventListener('click', () => window.openUnitReservation({ unitId: ctx.unitId, title: ctx.title, reservation: data.unit.reservation, onClose: () => window.openUnitProfile(ctx) }));
    document.getElementById('uf-state')?.addEventListener('click', () => window.openUnitLifecycle({ unitId: ctx.unitId, title: ctx.title, onClose: () => window.openUnitProfile(ctx) }));
  }

  window.openUnitProfile = async function openUnitProfile(ctx) {
    const res = await window.api.productUnitProfile.get({ requestUserId: userId(), unitId: ctx.unitId }).catch(e => ({ ok: false, error: e.message }));
    if (!res?.ok) { if (typeof toast === 'function') toast(res?.error || 'No se pudo abrir la ficha del equipo', 'err'); return; }
    paint(ctx, res.data, ctx.tab || 'resumen');
  };
})();
