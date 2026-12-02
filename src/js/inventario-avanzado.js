'use strict';

// Campos de «registro avanzado» de un equipo (IMEI secundario, SIM, eSIM, región, operador, ubicación y estado
// de pantalla, carcasa y cámaras). Todos son opcionales: no se piden para registrar un equipo. Los usa el asistente
// de ingreso y la edición de detalles; el servidor vuelve a validar todo.
(function () {
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const SIM = [['', 'Sin indicar'], ['nano_sim', 'Nano SIM'], ['dual_sim', 'Dual SIM'], ['nano_esim', 'Nano SIM + eSIM'], ['esim_only', 'Solo eSIM']];
  const ESIM = [['', 'Sin indicar'], ['si', 'Compatible con eSIM'], ['no', 'Sin eSIM']];
  const COMPONENT = [['', 'Sin evaluar'], ['bueno', 'Bueno'], ['regular', 'Regular'], ['danado', 'Dañado']];
  const KEYS = ['imei2', 'sim_type', 'esim', 'region', 'carrier', 'location', 'screen_state', 'body_state', 'camera_state'];

  // Valores actuales de un equipo (columna imei2 + JSON de atributos).
  window.unitAdvancedValues = function unitAdvancedValues(unit) {
    let extra = {}; try { extra = JSON.parse(unit?.extra_json || '{}') || {}; } catch { extra = {}; }
    return { imei2: unit?.imei2 || '', ...Object.fromEntries(KEYS.slice(1).map(k => [k, extra[k] || ''])) };
  };

  // opts: { prefix, onChange, inspect }  → ids «<prefix>-<campo>».
  window.unitAdvancedHtml = function unitAdvancedHtml(values = {}, opts = {}) {
    const p = opts.prefix || 'adv'; const change = opts.onChange ? `oninput="${opts.onChange}" onchange="${opts.onChange}"` : '';
    const text = (key, label, extra = '') => `<div class="fg"><label class="lbl" for="${p}-${key}">${label}</label><input class="inp" id="${p}-${key}" value="${esc(values[key] || '')}" autocomplete="off" ${extra} ${change}></div>`;
    const select = (key, label, options) => `<div class="fg"><label class="lbl" for="${p}-${key}">${label}</label><select class="inp" id="${p}-${key}" ${change}>${options.map(([v, l]) => `<option value="${v}" ${values[key] === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>`;
    const open = KEYS.some(k => values[k]) || values.inspect;
    return `<details id="${p}-box" style="margin-top:12px" ${open ? 'open' : ''}><summary style="cursor:pointer">Registro avanzado (opcional)</summary>
      <div class="ts" style="margin:8px 0">Nada de esto es obligatorio. Lo que dejes vacío queda sin registrar; no se inventa ningún dato.</div>
      <div class="g2">${text('imei2', 'IMEI secundario', 'data-uppercase="off" maxlength="17" inputmode="numeric"')}${select('sim_type', 'Tipo de SIM', SIM)}${select('esim', 'eSIM', ESIM)}${text('region', 'Región o país de origen', 'maxlength="40"')}
        ${text('carrier', 'Operador o desbloqueo', 'maxlength="40" placeholder="Ej.: Desbloqueado, Claro"')}${text('location', 'Ubicación física (vitrina, caja…)', 'maxlength="60"')}
        ${select('screen_state', 'Estado de pantalla', COMPONENT)}${select('body_state', 'Estado de carcasa', COMPONENT)}${select('camera_state', 'Estado de cámaras', COMPONENT)}</div>
      ${opts.inspect ? `<label style="display:flex;gap:8px;align-items:flex-start;margin-top:10px"><input type="checkbox" id="${p}-inspect" ${values.inspect ? 'checked' : ''} ${change}><span>Requiere inspección antes de vender<br><span class="ts">El equipo queda como «Pendiente de inspección» y no se puede vender hasta cambiar su estado.</span></span></label>` : ''}</details>`;
  };

  // Lee los campos de la pantalla (cadenas crudas; vacío = sin dato).
  window.unitAdvancedRead = function unitAdvancedRead(prefix = 'adv') {
    const v = {}; for (const k of KEYS) v[k] = String(document.getElementById(`${prefix}-${k}`)?.value ?? '').trim();
    v.inspect = !!document.getElementById(`${prefix}-inspect`)?.checked; return v;
  };

  // Para ingresar un equipo: solo lo que tenga valor, más el estado inicial si se pidió inspección.
  window.unitAdvancedPayload = function unitAdvancedPayload(values = {}) {
    const out = {}; for (const k of KEYS) if (String(values[k] ?? '').trim() !== '') out[k] = String(values[k]).trim();
    if (values.inspect) out.initial_state = 'pendiente_inspeccion'; return out;
  };

  // Para editar: se mandan todos los campos (vacío = quitar el dato).
  window.unitAdvancedEdit = function unitAdvancedEdit(prefix = 'adv') { const v = window.unitAdvancedRead(prefix); delete v.inspect; return v; };
})();
