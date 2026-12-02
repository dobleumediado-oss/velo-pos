'use strict';
// Importación de equipos (IMEI/serial) desde CSV o Excel: lectura, validación por fila SIN escribir nada,
// vista previa y ejecución atómica. Nunca sobrescribe productos existentes (el precio del archivo solo se
// usa al crear un modelo nuevo, y solo si el usuario lo autoriza). Los costos solo se leen si el usuario
// puede verlos. Los duplicados (en el archivo o ya registrados) se marcan como error por fila.
const norm = v => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const MAX_ROWS = 2000; const MAX_BYTES = 5 * 1024 * 1024;
const CONDITIONS = ['nuevo', 'usado', 'reacondicionado', 'consignacion', 'especial'];
const GRADES = ['A+', 'A', 'B', 'C'];
const COLUMNS = [
  { key: 'marca', label: 'Marca', required: true, aliases: ['marca', 'brand'], example: 'Apple' },
  { key: 'modelo', label: 'Modelo', required: true, aliases: ['modelo', 'model'], example: 'iPhone 14 Pro' },
  { key: 'imei', label: 'IMEI', aliases: ['imei', 'imei principal'], example: '490154203237518' },
  { key: 'serial', label: 'Serial', aliases: ['serial', 'numero de serie', 'no. de serie', 'n/s'], example: '' },
  { key: 'capacidad', label: 'Capacidad', aliases: ['capacidad', 'almacenamiento', 'capacity'], example: '256 GB' },
  { key: 'color', label: 'Color', aliases: ['color'], example: 'Morado' },
  { key: 'condicion', label: 'Condición', aliases: ['condicion', 'condition'], example: 'usado' },
  { key: 'grado', label: 'Grado', aliases: ['grado', 'grade'], example: 'A' },
  { key: 'bateria', label: 'Batería %', aliases: ['bateria', 'salud de bateria', 'bateria %', 'battery'], example: '91' },
  { key: 'costo', label: 'Costo', costs: true, aliases: ['costo', 'cost', 'costo de adquisicion'], example: '600' },
  { key: 'precio', label: 'Precio de venta (solo modelos nuevos)', aliases: ['precio', 'price', 'precio de venta'], example: '1180' },
  { key: 'garantia_hasta', label: 'Garantía del proveedor hasta', aliases: ['garantia hasta', 'garantia', 'garantia del proveedor hasta', 'warranty until'], example: '2027-06-30' },
  { key: 'proveedor', label: 'Proveedor', aliases: ['proveedor', 'supplier'], example: '' },
  { key: 'estado_inicial', label: 'Estado inicial', aliases: ['estado inicial', 'estado', 'status'], example: 'disponible' },
  { key: 'notas', label: 'Notas', aliases: ['notas', 'observaciones', 'notes'], example: '' },
];

// CSV con comillas, BOM, CRLF y separador coma o punto y coma.
function parseCsv(text) {
  const src = String(text || '').replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const first = src.split(/\r?\n/, 1)[0] || ''; const delim = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : ',';
  const rows = []; let row = [], field = '', quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) { if (ch === '"') { if (src[i + 1] === '"') { field += '"'; i++; } else quoted = false; } else field += ch; }
    else if (ch === '"') quoted = true;
    else if (ch === delim) { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && src[i + 1] === '\n') i++; row.push(field); rows.push(row); row = []; field = ''; }
    else field += ch;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows.filter(r => r.some(c => String(c).trim() !== ''));
}

async function readTable(buffer, ext) {
  if (!buffer || buffer.length === 0) throw new Error('El archivo está vacío');
  if (buffer.length > MAX_BYTES) throw new Error('El archivo supera 5 MB');
  let table;
  if (String(ext).toLowerCase() === '.csv') table = parseCsv(buffer.toString('utf8'));
  else if (String(ext).toLowerCase() === '.xlsx') {
    const ExcelJS = require('exceljs'); const wb = new ExcelJS.Workbook(); await wb.xlsx.load(buffer);
    const sheet = wb.worksheets.find(s => s.rowCount > 0); if (!sheet) throw new Error('El libro no tiene hojas con datos');
    table = []; sheet.eachRow({ includeEmpty: false }, row => { const cells = []; for (let c = 1; c <= row.cellCount; c++) { let v = row.getCell(c).value; if (v && typeof v === 'object') v = v.text ?? v.result ?? (v instanceof Date ? v.toISOString().slice(0, 10) : ''); cells.push(v == null ? '' : String(v)); } table.push(cells); });
  } else throw new Error('Usa un archivo .csv o .xlsx');
  // La fila de encabezados es la primera que contiene «marca» (la plantilla trae título y notas arriba).
  const at = table.findIndex(r => r.some(c => norm(c) === 'marca' || norm(c) === 'brand'));
  if (at < 0) throw new Error('No se encontró la fila de encabezados (debe incluir «Marca»)');
  return { headers: table[at], rows: table.slice(at + 1) };
}

function mapColumns(headers, canViewCosts) {
  const index = {}; const unknown = []; const notes = [];
  headers.forEach((h, i) => { const n = norm(h); if (!n) return; const col = COLUMNS.find(c => c.aliases.includes(n) || norm(c.label) === n);
    if (!col) unknown.push(String(h)); else if (col.costs && !canViewCosts) notes.push('La columna de costo se ignoró: tu usuario no puede ver ni registrar costos.'); else if (!(col.key in index)) index[col.key] = i; });
  const missing = COLUMNS.filter(c => c.required && !(c.key in index)).map(c => c.label);
  return { index, unknown, notes, missing };
}

// «RD$ 1,200.50» → «1200.50»; lo que no sea un número se conserva tal cual para marcarlo como error.
const money = v => String(v).replace(/RD\$|US\$|\$|\s/gi, '').replace(/,(\d{3})/g, '$1').replace(',', '.');
const luhn = d => { let s = 0; for (let i = 0; i < d.length; i++) { let n = Number(d[d.length - 1 - i]); if (i % 2) { n *= 2; if (n > 9) n -= 9; } s += n; } return s % 10 === 0; };
function parseDate(v) {
  const t = String(v || '').trim(); if (!t) return { value: null };
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t); if (!m) { const d = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t); if (d) m = [t, d[3], d[2].padStart(2, '0'), d[1].padStart(2, '0')]; }
  if (!m) return { error: 'Fecha no válida (usa AAAA-MM-DD o DD/MM/AAAA)' };
  const date = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])); return date.getUTCFullYear() === +m[1] && date.getUTCMonth() === +m[2] - 1 && date.getUTCDate() === +m[3] ? { value: `${m[1]}-${m[2]}-${m[3]}` } : { error: 'Esa fecha no existe' };
}

// Valida todas las filas sin escribir. `repos` = { findUnit(identifier) } y los datos del negocio se consultan en db.
function validate(db, table, { createModels = false, canViewCosts = false, findUnit }) {
  const map = mapColumns(table.headers, canViewCosts);
  if (map.missing.length) throw new Error(`Faltan columnas obligatorias: ${map.missing.join(', ')}`);
  if (table.rows.length === 0) throw new Error('El archivo no tiene filas de datos');
  if (table.rows.length > MAX_ROWS) throw new Error(`El archivo supera ${MAX_ROWS} filas; divídelo en partes`);
  const products = db.prepare("SELECT id,name,brand,model FROM products WHERE active=1 AND COALESCE(serialized,0)=1").all();
  const suppliers = db.prepare('SELECT id,name FROM suppliers').all();
  const get = (r, k) => (k in map.index ? String(r[map.index[k]] ?? '').trim() : '');
  const seen = new Map(); const out = [];
  table.rows.forEach((r, n) => {
    const line = n + 2; const errors = [], warnings = [];
    const d = { marca: get(r, 'marca'), modelo: get(r, 'modelo'), imei: get(r, 'imei').replace(/[\s-]/g, ''), serial: get(r, 'serial'), capacidad: get(r, 'capacidad'), color: get(r, 'color'), condicion: norm(get(r, 'condicion')) || 'nuevo',
      grado: get(r, 'grado').toUpperCase(), bateria: get(r, 'bateria').replace('%', '').trim(), costo: money(get(r, 'costo')), precio: money(get(r, 'precio')),
      garantia: get(r, 'garantia_hasta'), proveedor: get(r, 'proveedor'), estado: norm(get(r, 'estado_inicial')) || 'disponible', notas: get(r, 'notas') };
    if (!r.some(c => String(c).trim() !== '')) return;
    if (!d.marca) errors.push('Falta la marca'); if (!d.modelo) errors.push('Falta el modelo');
    if (!d.imei && !d.serial) errors.push('Cada equipo necesita IMEI o serial');
    if (d.imei && (!/^\d{15}$/.test(d.imei) || !luhn(d.imei))) errors.push('IMEI no válido (15 dígitos con dígito verificador correcto)');
    if (d.serial && !/^[A-Za-z0-9._\-\/]{4,40}$/.test(d.serial)) errors.push('Serial no válido (4 a 40 letras, números o . _ - /)');
    if (!CONDITIONS.includes(d.condicion)) errors.push(`Condición no válida (${CONDITIONS.join(', ')})`);
    if (d.grado && !GRADES.includes(d.grado)) errors.push('Grado no válido (A+, A, B o C)');
    if (d.bateria !== '' && !(Number.isFinite(Number(d.bateria)) && Number(d.bateria) >= 0 && Number(d.bateria) <= 100)) errors.push('La batería debe estar entre 0 y 100');
    if (!['disponible', 'recibido', 'pendiente_inspeccion'].includes(d.estado) && !['pendiente de inspeccion', 'pendiente inspeccion'].includes(d.estado)) errors.push('Estado inicial no válido (disponible, recibido o pendiente_inspeccion)');
    if (d.estado.startsWith('pendiente')) d.estado = 'pendiente_inspeccion';
    if (canViewCosts && 'costo' in map.index && d.costo !== '' && !(Number.isFinite(Number(d.costo)) && Number(d.costo) >= 0)) errors.push('Costo no válido');
    if (d.precio !== '' && !(Number.isFinite(Number(d.precio)) && Number(d.precio) >= 0)) errors.push('Precio no válido');
    const warranty = parseDate(d.garantia); if (warranty.error) errors.push(warranty.error);
    let supplierId = null; if (d.proveedor) { const s = suppliers.find(x => norm(x.name) === norm(d.proveedor)); if (s) supplierId = s.id; else warnings.push(`El proveedor «${d.proveedor}» no existe; se importa sin proveedor`); }
    for (const id of [d.imei, d.serial].filter(Boolean)) {
      const key = id.toUpperCase();
      if (seen.has(key)) errors.push(`«${id}» está repetido en el archivo (fila ${seen.get(key)})`); else seen.set(key, line);
      if (findUnit && findUnit(id)) errors.push(`«${id}» ya está registrado`);
    }
    // Producto: se une al modelo existente; uno nuevo solo si se autoriza y trae precio.
    const matches = products.filter(p => norm(p.brand) === norm(d.marca) && norm(p.model) === norm(d.modelo));
    let product = null;
    if (matches.length === 1) { product = { id: matches[0].id, name: matches[0].name, isNew: false }; if (d.precio) warnings.push('El precio del archivo se ignora: el modelo ya existe y no se modifica'); }
    else if (matches.length > 1) errors.push('Hay más de un modelo con esa marca y modelo; corrígelo en el catálogo');
    else if (!createModels) errors.push('El modelo no existe (activa «Crear modelos nuevos» o créalo antes)');
    else if (!(Number(d.precio) > 0)) errors.push('El modelo no existe y falta un precio de venta mayor que cero');
    else product = { id: null, name: `${d.marca} · ${d.modelo}`, isNew: true, price: Number(d.precio) };
    if (product?.isNew && !errors.length) { const key = norm(d.marca) + '|' + norm(d.modelo); const prior = out.find(x => x.product?.isNew && x.key === key); if (prior && prior.product.price !== product.price) warnings.push(`Se usa el precio de la primera fila de este modelo (${prior.product.price})`); }
    out.push({ line, key: norm(d.marca) + '|' + norm(d.modelo), data: { ...d, supplierId, garantiaDate: warranty.value || null }, product, status: errors.length ? 'error' : warnings.length ? 'warning' : 'ok', errors, warnings });
  });
  const count = s => out.filter(r => r.status === s).length;
  return { columns: { recognized: Object.keys(map.index), unknown: map.unknown, notes: [...new Set(map.notes)] }, rows: out,
    counts: { total: out.length, ok: count('ok'), warning: count('warning'), error: count('error'), newModels: new Set(out.filter(r => r.status !== 'error' && r.product?.isNew).map(r => r.key)).size } };
}

// Crea los equipos en UNA transacción. `onErrors`: 'cancelar' (nada si hay errores) u 'omitir' (solo las válidas).
function execute(db, preview, { repos, userId, onErrors = 'cancelar', branchOptions = {}, canViewCosts = false, defaultTax = 18 }) {
  const bad = preview.rows.filter(r => r.status === 'error');
  if (bad.length && onErrors !== 'omitir') throw new Error(`Hay ${bad.length} fila(s) con errores; corrígelas o elige importar solo las válidas`);
  const good = preview.rows.filter(r => r.status !== 'error');
  if (!good.length) throw new Error('No hay filas válidas para importar');
  return db.transaction(() => {
    const created = []; const models = new Map(); let modelsCreated = 0;
    const barcodeMax = () => Math.max(200000000000, ...db.prepare("SELECT barcode FROM products WHERE barcode GLOB '[0-9]*'").all().map(r => /^\d{6,13}$/.test(r.barcode) ? Number(r.barcode) : 0));
    let nextBarcode = barcodeMax();
    for (const row of good) {
      let productId = row.product.id;
      if (row.product.isNew) {
        const key = row.key;
        if (!models.has(key)) {
          // Revalida: otro usuario pudo crear el modelo entre la vista previa y la confirmación.
          const exists = db.prepare("SELECT id FROM products WHERE active=1 AND COALESCE(serialized,0)=1 AND LOWER(brand)=LOWER(?) AND LOWER(model)=LOWER(?)").get(row.data.marca, row.data.modelo);
          if (exists) models.set(key, exists.id);
          else {
            const base = row.product.name.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'EQUIPO';
            let code = base, i = 2; while (db.prepare('SELECT 1 FROM products WHERE code=?').get(code)) code = `${base}-${i++}`;
            const id = Number(repos.productsRepo.create({ name: row.product.name, brand: row.data.marca, model: row.data.modelo, code, barcode: String(++nextBarcode), category: 'Celulares', unit: 'und', description: '', condition: row.data.condicion,
              cost: 0, price: row.product.price, wholesale: row.product.price, taxable: 1, tax_pct: defaultTax, stock: 0, stock_min: 0, serialized: 1 }));
            repos.productUnitsRepo.setSerialized(id, true); models.set(key, id); modelsCreated++;
          }
        }
        productId = models.get(key);
      }
      const d = row.data;
      const unitId = Number(repos.productUnitsRepo.create({ product_id: productId, imei: d.imei || null, serial: d.serial || null, condition: d.condicion, status: 'en_stock', unit_cost: canViewCosts ? Number(d.costo) || 0 : 0,
        color: d.color, capacity: d.capacidad, grade: d.grado, battery_health: d.bateria === '' ? null : Number(d.bateria), supplier_warranty_until: d.garantiaDate, supplier_id: d.supplierId || null,
        notes: d.notas ? `Importado: ${d.notas}` : 'Importado desde archivo', initial_state: d.estado === 'disponible' ? null : d.estado, created_by: userId }, branchOptions));
      created.push(unitId);
    }
    return { created: created.length, modelsCreated, skipped: bad.length, unitIds: created };
  })();
}

// Plantilla descargable (hoja de datos + hoja de instrucciones), en el formato del generador de Excel.
function templateSheets({ canViewCosts = false } = {}) {
  const cols = COLUMNS.filter(c => canViewCosts || !c.costs);
  return [
    { name: 'Equipos', title: 'Plantilla de importación de equipos', subtitle: 'Una fila por equipo. Borra la fila de ejemplo antes de importar.', columns: cols.map(c => ({ header: c.label, width: 18 })), rows: [cols.map(c => c.example)] },
    { name: 'Instrucciones', title: 'Cómo llenar la plantilla', columns: [{ header: 'Columna', width: 28 }, { header: 'Reglas', width: 90 }], rows: [
      ['Marca y Modelo', 'Obligatorios. Se une al modelo existente con esa marca y modelo; si no existe, solo se crea cuando marcas «Crear modelos nuevos» y pones un precio de venta.'],
      ['IMEI / Serial', 'Cada equipo necesita al menos uno. IMEI: 15 dígitos válidos. Serial: 4 a 40 caracteres. Un IMEI o serial ya registrado, o repetido en el archivo, se rechaza.'],
      ['Condición', CONDITIONS.join(', ') + '. Grado: A+, A, B o C.'], ['Batería %', 'Número de 0 a 100.'],
      ...(canViewCosts ? [['Costo', 'Costo de adquisición de ese equipo (número).']] : []), ['Precio de venta', 'Solo se usa al crear un modelo nuevo. Nunca cambia el precio de un modelo existente.'],
      ['Garantía del proveedor hasta', 'AAAA-MM-DD o DD/MM/AAAA. No inicia garantía de venta.'], ['Proveedor', 'Debe existir en Proveedores; si no, se importa sin proveedor.'],
      ['Estado inicial', 'disponible (por defecto), recibido o pendiente_inspeccion (no se puede vender hasta inspeccionarlo).'], ['Límites', `Hasta ${MAX_ROWS} filas y 5 MB. Formatos .xlsx y .csv.`] ] },
  ];
}

module.exports = { COLUMNS, MAX_ROWS, MAX_BYTES, parseCsv, readTable, mapColumns, validate, execute, templateSheets, norm };
