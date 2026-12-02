'use strict';

// Importación de equipos desde Excel o CSV: plantilla, vista previa por fila y confirmación. El servidor valida
// y ejecuta (inventoryImport); aquí solo se muestra. Nada se escribe hasta confirmar, y nunca se sobrescribe
// un modelo existente.
(function () {
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const userId = () => (window._currentUser || JSON.parse(sessionStorage.getItem('vp_user') || 'null'))?.id;
  const S = { createModels: false, onlyValid: false, filter: 'todas', preview: null, result: null, busy: false, message: '' };
  const BADGE = { ok: ['Listo', 'g'], warning: ['Aviso', 'a'], error: ['Error', 'r'] };

  function previewHtml() {
    const p = S.preview; const c = p.counts; const hasErrors = c.error > 0;
    const rows = p.rows.filter(r => S.filter === 'todas' || r.status === S.filter).slice(0, 300);
    const importable = hasErrors && S.onlyValid ? c.ok + c.warning : (hasErrors ? 0 : c.total);
    return `<div class="modal-title">Importar equipos</div><div class="modal-sub">${esc(p.file)} · ${c.total} fila(s)</div>
      <div class="flex" style="gap:10px;margin:10px 0;flex-wrap:wrap"><span class="badge g">Listas: ${c.ok}</span><span class="badge a">Con aviso: ${c.warning}</span><span class="badge r">Con error: ${c.error}</span>${c.newModels ? `<span class="badge n">Modelos nuevos: ${c.newModels}</span>` : ''}</div>
      ${p.columns.notes.map(n => `<div class="alrt b" style="margin:6px 0"><div class="alrt-dot b"></div><div class="alrt-sub">${esc(n)}</div></div>`).join('')}
      ${p.columns.unknown.length ? `<div class="ts">Columnas no reconocidas (se ignoran): ${p.columns.unknown.map(esc).join(', ')}</div>` : ''}
      <div class="flex" style="gap:8px;align-items:center;margin:8px 0"><label class="lbl" for="ui-filter" style="margin:0">Ver</label><select class="inp" id="ui-filter" style="width:auto">${[['todas', 'Todas'], ['error', 'Con error'], ['warning', 'Con aviso'], ['ok', 'Listas']].map(([k, l]) => `<option value="${k}" ${S.filter === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div style="max-height:36vh;overflow:auto;border:1px solid var(--line);border-radius:10px"><table style="width:100%;border-collapse:collapse;font-size:12px"><thead style="position:sticky;top:0;background:var(--surface2)"><tr><th style="padding:6px;text-align:left">Fila</th><th style="padding:6px;text-align:left">Equipo</th><th style="padding:6px;text-align:left">Estado</th><th style="padding:6px;text-align:left">Detalle</th></tr></thead>
        <tbody>${rows.map(r => `<tr style="border-top:0.5px solid var(--line2)"><td style="padding:6px">${esc(r.line)}</td><td style="padding:6px">${esc(r.marca)} ${esc(r.modelo)}<div class="ts" style="font-family:var(--mono)">${esc(r.imei || r.serial)}</div></td>
          <td style="padding:6px"><span class="badge ${BADGE[r.status][1]}">${BADGE[r.status][0]}</span>${r.newModel ? ' <span class="badge n">Modelo nuevo</span>' : ''}</td><td style="padding:6px">${[...r.errors, ...r.warnings].map(esc).join('<br>') || '—'}</td></tr>`).join('') || '<tr><td colspan="4" class="ts" style="padding:12px;text-align:center">Nada que mostrar con este filtro.</td></tr>'}</tbody></table></div>
      ${p.rows.length > 300 ? '<div class="ts">Se muestran las primeras 300 filas del filtro.</div>' : ''}
      ${hasErrors ? `<label style="display:flex;gap:6px;align-items:center;margin-top:10px"><input type="checkbox" id="ui-only" ${S.onlyValid ? 'checked' : ''}> Importar solo las ${c.ok + c.warning} fila(s) válidas y omitir las ${c.error} con error</label>` : ''}
      <div class="ts" style="margin-top:8px">Nada se guarda hasta confirmar. Los equipos entran como «Disponible» (o «Pendiente de inspección» si así lo indica el archivo) y los modelos existentes no se modifican.</div>
      <div id="ui-msg" class="ts" style="min-height:18px;${S.message ? 'color:var(--red)' : ''}">${esc(S.message)}</div>
      <div class="modal-foot"><button class="btn btn-out" id="ui-back">Elegir otro archivo</button><button class="btn btn-dark" id="ui-go" ${importable && !S.busy ? '' : 'disabled'}>${importable ? `Importar ${importable} equipo(s)` : 'Corrige los errores para importar'}</button></div>`;
  }

  function startHtml() {
    return `<div class="modal-title">Importar equipos</div><div class="modal-sub">Desde Excel (.xlsx) o CSV. Primero se revisa todo y se muestra qué pasará; nada se guarda hasta confirmar.</div>
      <div style="margin:12px 0"><button class="btn btn-out btn-sm" id="ui-template">Descargar plantilla de Excel</button></div>
      <label style="display:flex;gap:6px;align-items:flex-start;margin:10px 0"><input type="checkbox" id="ui-models" ${S.createModels ? 'checked' : ''}><span>Crear modelos nuevos si no existen<br><span class="ts">Solo se crean con el precio de venta del archivo. Los modelos que ya existen nunca se modifican.</span></span></label>
      <div class="ts">Reglas: IMEI de 15 dígitos válidos o un serial; un IMEI o serial repetido o ya registrado se rechaza; hasta 2,000 filas y 5 MB.</div>
      <div id="ui-msg" class="ts" style="min-height:18px;${S.message ? 'color:var(--red)' : ''}">${esc(S.message)}</div>
      <div class="modal-foot"><button class="btn btn-out" onclick="closeModal()">Cerrar</button><button class="btn btn-dark" id="ui-pick" ${S.busy ? 'disabled' : ''}>Elegir archivo…</button></div>`;
  }

  function resultHtml() {
    const r = S.result;
    return `<div class="modal-title">Importación terminada</div>
      <div class="alrt g" style="margin:12px 0"><div class="alrt-dot g"></div><div class="alrt-sub"><strong>${r.created} equipo(s)</strong> importado(s)${r.modelsCreated ? `, ${r.modelsCreated} modelo(s) nuevo(s)` : ''}${r.skipped ? ` · ${r.skipped} fila(s) omitida(s) por errores` : ''}. La importación quedó en la auditoría.</div></div>
      <div class="modal-foot"><button class="btn btn-dark" onclick="closeModal()">Cerrar</button></div>`;
  }

  function paint() {
    openModal(S.result ? resultHtml() : S.preview ? previewHtml() : startHtml(), 'inv-mobile-modal');
    document.getElementById('ui-template')?.addEventListener('click', async () => {
      const res = await window.api.unitImport.template({ requestUserId: userId() }).catch(e => ({ ok: false, error: e.message }));
      if (res?.canceled) return; if (typeof toast === 'function') toast(res?.ok ? 'Plantilla guardada' : (res?.error || 'No se pudo guardar la plantilla'), res?.ok ? 'ok' : 'err');
    });
    document.getElementById('ui-models')?.addEventListener('change', e => { S.createModels = e.target.checked; });
    document.getElementById('ui-pick')?.addEventListener('click', async () => {
      S.busy = true; S.message = ''; document.getElementById('ui-pick').disabled = true;
      const res = await window.api.unitImport.preview({ requestUserId: userId(), createModels: S.createModels }).catch(e => ({ ok: false, error: e.message }));
      S.busy = false; if (res?.canceled) { paint(); return; }
      if (!res?.ok) { S.message = res?.error || 'No se pudo leer el archivo'; paint(); return; }
      S.preview = res.data; S.filter = res.data.counts.error ? 'error' : 'todas'; S.onlyValid = false; paint();
    });
    document.getElementById('ui-filter')?.addEventListener('change', e => { S.filter = e.target.value; paint(); });
    document.getElementById('ui-only')?.addEventListener('change', e => { S.onlyValid = e.target.checked; paint(); });
    document.getElementById('ui-back')?.addEventListener('click', () => { S.preview = null; S.message = ''; paint(); });
    document.getElementById('ui-go')?.addEventListener('click', async () => {
      S.busy = true; S.message = ''; document.getElementById('ui-go').disabled = true; document.getElementById('ui-msg').textContent = 'Importando…';
      const res = await window.api.unitImport.confirm({ requestUserId: userId(), token: S.preview.token, onlyValid: S.onlyValid }).catch(e => ({ ok: false, error: e.message }));
      S.busy = false;
      if (!res?.ok) { S.message = res?.error || 'No se pudo importar. No se guardó nada.'; paint(); return; }
      S.result = res.data; if (typeof reloadProducts === 'function') await reloadProducts(); paint();
    });
  }

  window.openUnitImport = function openUnitImport() { Object.assign(S, { preview: null, result: null, busy: false, message: '', filter: 'todas', onlyValid: false }); paint(); };
})();
