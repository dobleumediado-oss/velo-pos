'use strict';

// Notas electrónicas E33 (débito) y E34 (crédito) sobre un e-CF aceptado.
// Mismas reglas y mismo documento que Cloud (apps/api/src/lib/mseller-ecf.ts y
// services/electronic-invoicing.ts), para que una anulación o devolución emita el
// mismo comprobante en Desktop y en Cloud. Todo lo de este archivo es puro, salvo
// ensureSchema, que crea la tabla de notas.

const { round2 } = require('./money');
const { dgiiOrdered, dateFiscal, notePattern } = require('./desktop-ecf');

const ACCEPTED = new Set(['Aceptado', 'Aceptado Condicional']);
// Una nota rechazada o con error no ocupa saldo: ya no cuenta frente a la DGII.
const DEAD = new Set(['Rechazado', 'Error', 'Anulado']);
const digits = value => String(value ?? '').replace(/\D/g, '');
const cents = value => Math.round(Number(value || 0) * 100);

function ensureSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS ecf_notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sale_id INTEGER NOT NULL REFERENCES sales(id),
      source_sale_id INTEGER REFERENCES sales(id),
      source_kind TEXT NOT NULL CHECK(source_kind IN ('void','return','debit','manual')),
      document_type TEXT NOT NULL CHECK(document_type IN ('E33','E34')),
      sequence_id INTEGER NOT NULL REFERENCES ecf_sequences(id),
      encf TEXT NOT NULL UNIQUE,
      modification_code INTEGER NOT NULL CHECK(modification_code IN (1,2,3)),
      amount REAL NOT NULL DEFAULT 0,
      net REAL NOT NULL DEFAULT 0,
      tax REAL NOT NULL DEFAULT 0,
      reason TEXT NOT NULL DEFAULT '',
      payload TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Reservado',
      qr_url TEXT NOT NULL DEFAULT '',
      security_code TEXT NOT NULL DEFAULT '',
      signed_date TEXT NOT NULL DEFAULT '',
      error_message TEXT NOT NULL DEFAULT '',
      created_by INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
    CREATE INDEX IF NOT EXISTS idx_ecf_notes_sale ON ecf_notes(sale_id);
    -- Una anulación o una devolución produce una sola nota, aunque se pulse dos veces.
    CREATE UNIQUE INDEX IF NOT EXISTS ux_ecf_notes_source
      ON ecf_notes(source_kind, COALESCE(source_sale_id, sale_id))
      WHERE source_kind IN ('void','return','debit');
  `);
}

function daysBetween(from, to) {
  return (Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000;
}

// Calcula montos y reparto del ITBIS de una nota. Todo en centavos enteros.
//   type: '33' | '34'   code: 1 anulación total, 2 corrige texto, 3 corrige montos
//   total/tax: de la factura original (pesos)   credited/debited: ya emitido sin rechazar (pesos)
function planNote({ type, code, amount, total, tax, credited = 0, debited = 0, issuedOn, today }) {
  if (!['33', '34'].includes(type)) throw new Error('Tipo de nota no válido.');
  if (![1, 2, 3].includes(code)) throw new Error('El código de modificación debe ser 1, 2 o 3.');
  if (type === '33' && code !== 3) throw new Error('La nota de débito solo admite corrección de montos (código 3).');
  const totalC = cents(total);
  const balanceC = totalC - cents(credited);
  let amountC;
  if (code === 2) amountC = 0;
  else if (code === 1) {
    amountC = balanceC;
    if (amountC <= 0) throw new Error('La factura ya fue acreditada por completo.');
  } else {
    amountC = cents(amount);
    if (amountC <= 0) throw new Error('Indica el monto de la nota.');
    if (type === '34' && amountC > balanceC) {
      throw new Error(`El monto supera el saldo disponible de la factura (${(balanceC / 100).toFixed(2)}).`);
    }
  }
  if (type === '33' && amountC + cents(debited) > totalC) throw new Error('La nota de débito supera el total de la factura.');
  // Reparto proporcional al ITBIS de la factura para que el total cuadre al centavo.
  const netTotalC = totalC - cents(tax);
  const within30Days = daysBetween(issuedOn, today) <= 30;
  const netC = amountC === 0 ? 0 : Math.round(netTotalC * amountC / totalC);
  let taxC = amountC - netC;
  if (type === '34' && !within30Days) taxC = 0;
  const effectivePct = cents(tax) > 0 && netTotalC > 0 ? Math.round(cents(tax) / netTotalC * 100) : 0;
  const taxPct = [18, 16].includes(effectivePct) ? effectivePct : (cents(tax) > 0 ? 18 : 0);
  return { amount: amountC / 100, net: netC / 100, tax: taxC / 100, taxPct, within30Days };
}

// Documento de la nota. date y modifiedDate: AAAA-MM-DD.
function buildNoteDocument({ ncf, expiry, date, modifiedNcf, modifiedDate, code, reason, buyer, issuer,
  amount, net, tax, taxPct, within30Days }) {
  if (!notePattern.test(ncf)) throw new Error('La nota requiere un e-NCF E33 o E34 válido.');
  const type = ncf.slice(1, 3);
  if (!/^E(?:31|32|44|45)\d{10}$/.test(modifiedNcf)) throw new Error('El comprobante modificado debe ser un e-NCF E31, E32, E44 o E45.');
  if (type === '33' && code !== 3) throw new Error('La nota de débito solo admite corrección de montos (código 3).');
  if (type === '33' && !expiry) throw new Error('La nota de débito necesita la fecha de vencimiento de su secuencia E33.');
  if (!/^0[1-6]$/.test(issuer.incomeType || '')) throw new Error('Completa el tipo de ingresos del emisor.');
  if (!/^\d{9}$/.test(digits(issuer.rnc)) || !issuer.name || !issuer.address) {
    throw new Error('Completa el RNC, nombre y dirección del emisor.');
  }
  const buyerDoc = digits(buyer?.rnc);
  if (buyerDoc && (!/^\d{9}(?:\d{2})?$/.test(buyerDoc) || !buyer.name)) {
    throw new Error('La nota va al mismo comprador de la factura original.');
  }
  const textOnly = code === 2;
  const netValue = textOnly ? 0 : (type === '34' && !within30Days ? amount : net);
  const taxValue = textOnly ? 0 : (type === '34' && !within30Days ? 0 : tax);
  const gross = textOnly ? 0 : amount;
  const line = {
    NumeroLinea: 1,
    IndicadorFacturacion: taxPct > 0 ? 1 : 4,
    NombreItem: String(reason || (type === '34' ? 'Nota de crédito' : 'Nota de débito')).trim().slice(0, 80),
    IndicadorBienoServicio: 2,
    CantidadItem: 1,
    PrecioUnitarioItem: netValue,
    MontoItem: netValue,
  };
  const totals = { MontoTotal: gross };
  if (!textOnly) {
    if (taxPct > 0) {
      totals.MontoGravadoTotal = netValue;
      totals.MontoGravadoI1 = netValue;
      totals.ITBIS1 = taxPct;
      totals.TotalITBIS = taxValue;
      totals.TotalITBIS1 = taxValue;
    } else {
      totals.MontoExento = netValue;
    }
  }
  const IdDoc = { TipoeCF: Number(type), eNCF: ncf, IndicadorMontoGravado: 0, TipoIngresos: issuer.incomeType, TipoPago: 1 };
  if (type === '34') IdDoc.IndicadorNotaCredito = within30Days ? 0 : 1;
  if (type === '33') IdDoc.FechaVencimientoSecuencia = dateFiscal(expiry);
  const Encabezado = {
    Version: '1.0',
    IdDoc,
    Emisor: {
      RNCEmisor: digits(issuer.rnc),
      RazonSocialEmisor: issuer.name.slice(0, 150),
      DireccionEmisor: issuer.address.slice(0, 100),
      FechaEmision: dateFiscal(date),
    },
    Totales: totals,
  };
  if (buyerDoc) Encabezado.Comprador = { RNCComprador: buyerDoc, RazonSocialComprador: buyer.name.slice(0, 150) };
  return dgiiOrdered({ ECF: {
    Encabezado,
    DetallesItems: { Item: [line] },
    InformacionReferencia: {
      NCFModificado: modifiedNcf,
      FechaNCFModificado: dateFiscal(modifiedDate),
      CodigoModificacion: code,
      RazonModificacion: String(reason || '').slice(0, 90),
    },
  } });
}

module.exports = { ACCEPTED, DEAD, ensureSchema, planNote, buildNoteDocument };
