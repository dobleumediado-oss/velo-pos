'use strict';

// Panel «Inteligencia» del inventario TECH: indicadores calculados por el servidor
// (inventoryFinance:overview). Aquí solo se presentan. Sin permiso de costos el servidor no
// envía montos; lo que no se puede calcular se muestra como «Información insuficiente».
(function () {
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const userId = () => (window._currentUser || JSON.parse(sessionStorage.getItem('vp_user') || 'null'))?.id;
  const money = n => (n == null ? '—' : (typeof fmt === 'function' ? fmt(Number(n)) : `RD$ ${Number(n).toFixed(2)}`));
  const num = n => (n == null ? '—' : Number(n).toLocaleString('es-DO'));
  const pct = n => (n == null ? '—' : `${n}%`);
  let state = { days: 90, data: null, inline: null };

  const kpi = (label, value, sub, tone) => `<div class="metric" style="min-width:150px"><div class="met-label">${esc(label)}</div>
    <div class="met-val" ${tone ? `style="color:var(--${tone})"` : ''}>${value}</div>${sub ? `<div class="ts">${sub}</div>` : ''}</div>`;
  const lock = '<span title="Requiere permiso para ver costos">🔒</span>';
  const insufficient = reason => `<div class="alrt b" style="margin:6px 0"><div class="alrt-dot b"></div><div class="alrt-sub"><strong>Información insuficiente.</strong> ${esc(reason)}.</div></div>`;
  const itemButtons = items => (items || []).map(i => `<button type="button" class="btn btn-out btn-sm" data-iip-find="${esc(i.code || i.name)}" title="Ver en el inventario">${esc(i.name)}${i.daysSinceLastSale != null ? ` <span class="ts">· ${i.daysSinceLastSale} d sin venta</span>` : ''}</button>`).join(' ') || '<span class="ts">Ninguno.</span>';
  const section = (title, body, open) => `<details ${open ? 'open' : ''} style="border:1px solid var(--line);border-radius:10px;padding:10px 12px;margin:8px 0"><summary style="cursor:pointer;font-weight:700">${esc(title)}</summary><div style="margin-top:10px">${body}</div></details>`;
  const table = (head, rows) => `<table style="width:100%;border-collapse:collapse;font-size:12px"><thead><tr>${head.map(h => `<th style="text-align:left;padding:4px">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr style="border-top:0.5px solid var(--line2)">${r.map(c => `<td style="padding:5px 4px">${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;

  function render() {
    const d = state.data; const v = d.valuation; const f = v.financial; const q = v.quality; const r = d.rotation; const a = d.aging;
    const noRot = r.noRotation?.count;
    const below = d.belowCostSales?.count;
    const main = f.visible
      ? [kpi('Capital invertido', money(f.capitalInvested), 'Costo registrado de lo disponible'), kpi('Valor comercial', money(f.commercialValueNet), 'Precio de lista sin impuestos'),
         kpi('Beneficio potencial', money(f.potentialProfit), 'No es ganancia realizada', f.potentialProfit < 0 ? 'red' : ''), kpi('Margen potencial', pct(f.marginPct), `Markup ${pct(f.markupPct)}`)]
      : [`<div class="alrt b" style="flex:1"><div class="alrt-dot b"></div><div class="alrt-sub">🔒 Capital, valor comercial y márgenes requieren el permiso «Ver costos y márgenes».</div></div>`];
    const secondary = [kpi('Referencias activas', num(v.references), `${num(v.referencesOut)} agotadas`), kpi('Unidades físicas', num(v.physicalUnits), 'Piezas y equipos disponibles'),
      kpi('Sin rotación', r.noRotation ? `<a href="#" data-iip-toggle="rot" style="color:inherit;text-decoration:underline dotted" title="Ver detalle de rotación">${num(noRot)}</a>` : '—', `en ${state.days} días`), kpi('Ventas bajo costo', f.visible ? num(below) : lock, f.visible ? `en ${state.days} días` : '')].join('');

    const qList = (title, list, hint) => list && list.items ? `<div style="margin:8px 0"><div style="font-weight:600">${esc(title)} <span class="ts">(${list.count})</span></div><div class="ts">${esc(hint)}</div><div style="margin-top:4px">${itemButtons(list.items)}</div></div>` : '';
    const quality = `${qList('Costo incompleto', q.costIncomplete, 'Tienen existencias pero costo en cero: su margen no es confiable.')}${qList('Sin precio de venta', q.noPrice, 'Tienen existencias pero no precio.')}
      ${f.visible ? qList('Margen negativo', q.negativeMargin, 'Precio neto menor que el costo.') + qList('Sin margen', q.noMargin, 'Precio neto igual al costo.') : ''}
      ${q.belowTarget?.status === 'insufficient' && f.visible ? insufficient(q.belowTarget.reason) : ''}`;
    const aging = `<div class="ts" style="margin-bottom:6px">Equipos con IMEI/serial disponibles: ${num(a.serialized.totalUnits)} · antigüedad promedio ${a.serialized.averageDays == null ? '—' : a.serialized.averageDays + ' días'}</div>
      ${table(['Rango', 'Equipos', ...(f.visible ? ['Capital'] : [])], [...a.serialized.buckets, ...(a.serialized.withoutDate ? [a.serialized.withoutDate] : [])].map(b => [esc(b.label), num(b.units), ...(f.visible ? [money(b.capital)] : [])]))}
      ${insufficient(a.fungible.reason)}`;
    let rotation;
    if (r.status === 'insufficient') rotation = insufficient(r.reason);
    else rotation = `${r.period.partial ? `<div class="alrt a"><div class="alrt-dot a"></div><div class="alrt-sub">Solo hay ${r.period.coveredDays} día(s) de ventas desde ${esc(String(r.period.since).slice(0, 10))}; las velocidades usan ese período.</div></div>` : ''}
      <div class="ts" style="margin:6px 0">Clasificación ABC por ventas netas: A ${num(r.abc.a)} · B ${num(r.abc.b)} · C ${num(r.abc.c)} · sin ventas ${num(r.abc.withoutSales)}</div>
      <div style="font-weight:600;margin-top:8px">Sin rotación en ${state.days} días (${num(r.noRotation.count)})</div><div style="margin-top:4px">${itemButtons(r.noRotation.items)}</div>
      <div style="font-weight:600;margin-top:10px">Alta rotación disponible (${num(r.highRotation.count)})</div><div style="margin-top:4px">${itemButtons(r.highRotation.items)}</div>
      <div style="font-weight:600;margin-top:10px">Cobertura de 14 días o menos</div><div style="margin-top:4px">${(r.lowCoverage || []).length ? table(['Producto', 'En stock', 'Cobertura'], r.lowCoverage.map(i => [esc(i.name), num(i.stock), `${i.coverageDays} d`])) : '<span class="ts">Ninguno.</span>'}</div>
      ${insufficient(r.turnover.reason)}`;
    const brands = f.visible && f.byBrand?.length ? table(['Marca', 'Unidades', 'Capital', '% del capital'], f.byBrand.map(b => [esc(b.brand), num(b.units), money(b.capital), pct(b.capitalSharePct)])) : '';
    const belowTable = f.visible ? (d.belowCostSales.count ? table(['Factura', 'Producto', 'Cant.', 'Precio neto', 'Costo', 'Pérdida'], d.belowCostSales.items.map(i => [esc(i.number), esc(i.product), num(i.qty), money(i.netPrice), money(i.cost), money(i.loss)])) : '<span class="ts">Ninguna venta por debajo del costo en el período.</span>') : '';

    return `<div class="modal-title">Inteligencia de inventario</div>
      <div class="modal-sub">${esc(v.basis)}</div>
      <div class="flex" style="gap:8px;align-items:center;margin:10px 0"><label class="lbl" for="iip-days" style="margin:0">Período</label>
        <select class="inp" id="iip-days" style="width:auto">${[30, 90, 180, 365].map(n => `<option value="${n}" ${n === state.days ? 'selected' : ''}>${n} días</option>`).join('')}</select>
        <span class="ts">Actualizado ${esc(String(d.generatedAt).slice(0, 16))}</span></div>
      <div class="metrics" style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:10px">${main.join('')}</div>
      <div class="metrics" style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:6px">${secondary}</div>
      ${section('Calidad de datos', quality || '<span class="ts">Sin observaciones.</span>', true)}
      ${section('Antigüedad del inventario', aging)}
      ${section('Rotación y cobertura', rotation, false).replace('<details ', '<details id="iip-rot" ')}
      ${f.visible ? section('Concentración del capital por marca', brands || '<span class="ts">Sin datos.</span>') : ''}
      ${f.visible ? section('Ventas por debajo del costo', belowTable) : ''}
      ${state.inline ? '' : '<div class="modal-foot"><button class="btn btn-out" id="iip-close">Cerrar</button></div>'}`;
  }

  function paint() {
    if (state.inline) state.inline.innerHTML = `<div class="card" style="padding:16px">${render()}</div>`;
    else openModal(render(), 'inv-mobile-modal');
    document.getElementById('iip-close')?.addEventListener('click', closeModal);
    document.getElementById('iip-days')?.addEventListener('change', e => load(Number(e.target.value)));
    document.querySelector('[data-iip-toggle="rot"]')?.addEventListener('click', e => { e.preventDefault(); const el = document.getElementById('iip-rot'); if (el) { el.open = true; el.scrollIntoView({ block: 'nearest' }); } });
    document.querySelectorAll('[data-iip-find]').forEach(btn => btn.addEventListener('click', () => {
      if (state.inline && typeof window.openSmartInventory === 'function') { window.openSmartInventory({ view: 'productos', search: btn.dataset.iipFind }); return; }
      closeModal();
      const input = document.querySelector('#inv-product-filters input');
      if (input) { input.value = btn.dataset.iipFind; input.dispatchEvent(new Event('input', { bubbles: true })); input.scrollIntoView({ block: 'center' }); }
    }));
  }

  async function load(days) {
    state.days = days || state.days;
    const res = await window.api.inventoryFinance.overview({ requestUserId: userId(), days: state.days }).catch(e => ({ ok: false, error: e.message }));
    if (!res?.ok) { if (typeof toast === 'function') toast(res?.error || 'No se pudo calcular la inteligencia de inventario', 'err'); return; }
    state.data = res.data; paint();
  }

  window.openInventoryIntelligence = () => { state.inline = null; return load(state.days); };
  // Misma información dentro de la página (área «Inteligencia» del inventario).
  window.renderInventoryIntelligence = wrap => { state.inline = wrap; return load(state.days); };
})();
