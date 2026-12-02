'use strict';
// Atributos opcionales de «registro avanzado» de un equipo: IMEI secundario y datos de SIM, región, operador,
// ubicación física y estado de pantalla, carcasa y cámaras. Todo es opcional y nunca se inventa: lo que no se
// captura queda vacío. El IMEI secundario es una columna propia (para buscar y evitar duplicados); el resto va
// en un JSON validado con claves y valores permitidos.
const SIM_TYPES = { nano_sim: 'Nano SIM', dual_sim: 'Dual SIM', nano_esim: 'Nano SIM + eSIM', esim_only: 'Solo eSIM' };
const ESIM = { si: 'Compatible con eSIM', no: 'Sin eSIM' };
const COMPONENT = { bueno: 'Bueno', regular: 'Regular', danado: 'Dañado' };
const FIELDS = ['sim_type', 'esim', 'region', 'carrier', 'location', 'screen_state', 'body_state', 'camera_state'];
const LABELS = { sim_type: 'Tipo de SIM', esim: 'eSIM', region: 'Región o país de origen', carrier: 'Operador o desbloqueo', location: 'Ubicación física', screen_state: 'Estado de pantalla', body_state: 'Estado de carcasa', camera_state: 'Estado de cámaras' };

function ensureSchema(db) {
  const has = name => db.prepare("SELECT 1 FROM pragma_table_info('product_units') WHERE name=?").get(name);
  if (!has('imei2')) db.exec('ALTER TABLE product_units ADD COLUMN imei2 TEXT');
  if (!has('extra_json')) db.exec('ALTER TABLE product_units ADD COLUMN extra_json TEXT');
  db.exec('CREATE INDEX IF NOT EXISTS idx_product_units_imei2 ON product_units(imei2) WHERE imei2 IS NOT NULL');
}
const hasColumns = db => !!db.prepare("SELECT 1 FROM pragma_table_info('product_units') WHERE name='imei2'").get();

const luhn = d => { let s = 0; for (let i = 0; i < d.length; i++) { let n = Number(d[d.length - 1 - i]); if (i % 2) { n *= 2; if (n > 9) n -= 9; } s += n; } return s % 10 === 0; };
const text = (v, max, label) => { const t = String(v ?? '').replace(/[\u0000-\u001F]/g, ' ').trim(); if (t.length > max) throw new Error(`${label}: máximo ${max} caracteres`); return t; };
const oneOf = (v, table, label) => { const t = String(v ?? '').trim(); if (!t) return ''; if (!(t in table)) throw new Error(`${label} no válido`); return t; };

// Acepta un objeto plano (como llega del asistente o de la importación) y devuelve { imei2, attrs } o lanza un error en español.
function normalize(input = {}, { imei = '' } = {}) {
  const imei2 = String(input.imei2 ?? '').replace(/[\s-]/g, '');
  if (imei2) {
    if (!/^\d{15}$/.test(imei2) || !luhn(imei2)) throw new Error('IMEI secundario no válido (15 dígitos con dígito verificador correcto)');
    if (imei2 === String(imei || '').replace(/[\s-]/g, '')) throw new Error('El IMEI secundario no puede ser igual al principal');
  }
  const attrs = {};
  const put = (k, v) => { if (v !== '') attrs[k] = v; };
  put('sim_type', oneOf(input.sim_type, SIM_TYPES, LABELS.sim_type)); put('esim', oneOf(input.esim, ESIM, LABELS.esim));
  put('region', text(input.region, 40, LABELS.region)); put('carrier', text(input.carrier, 40, LABELS.carrier)); put('location', text(input.location, 60, LABELS.location));
  put('screen_state', oneOf(input.screen_state, COMPONENT, LABELS.screen_state)); put('body_state', oneOf(input.body_state, COMPONENT, LABELS.body_state)); put('camera_state', oneOf(input.camera_state, COMPONENT, LABELS.camera_state));
  return { imei2: imei2 || null, attrs };
}

const hasAny = input => FIELDS.some(k => String(input?.[k] ?? '').trim() !== '') || String(input?.imei2 ?? '').trim() !== '';
function parse(json) { try { const o = JSON.parse(json || '{}'); return o && typeof o === 'object' && !Array.isArray(o) ? Object.fromEntries(FIELDS.filter(k => k in o).map(k => [k, String(o[k])])) : {}; } catch { return {}; } }
// Valores legibles para la ficha (solo los capturados).
function describe(attrs) {
  const names = { sim_type: SIM_TYPES, esim: ESIM, screen_state: COMPONENT, body_state: COMPONENT, camera_state: COMPONENT };
  return FIELDS.filter(k => attrs[k]).map(k => ({ key: k, label: LABELS[k], value: names[k] ? (names[k][attrs[k]] || attrs[k]) : attrs[k] }));
}

module.exports = { ensureSchema, hasColumns, SIM_TYPES, ESIM, COMPONENT, FIELDS, LABELS, normalize, hasAny, parse, describe, luhn };
