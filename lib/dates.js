// ══════════════════════════════════════════════
// lib/dates.js — Helpers de fecha/hora (proceso main)
// Funciones PURAS usadas por database.js (vencimiento de crédito, sesiones
// de caja, fechas de documentos). Compartido con los tests.
//
// La fecha de negocio vive en America/Santo_Domingo (src/js/business-dates.js),
// la misma que usa el renderer. Antes todayStr() devolvía UTC: de 20:00 a
// medianoche en RD, una venta o una caja quedaba fechada al día siguiente y la
// compuerta del release fallaba (test:desktop-ecf, test:control-report).
// ══════════════════════════════════════════════
'use strict';

const {
  BUSINESS_TIME_ZONE,
  localDateStr,
  localMonthStr,
  localTimeStr,
  addDaysStr,
  daysBetween,
} = require('../src/js/business-dates');

// Fecha de hoy de negocio en formato 'YYYY-MM-DD'.
// Se conserva el nombre histórico para no romper llamadas existentes.
function todayStr() {
  return localDateStr();
}

// Hora de negocio HH:MM:SS (24 h). No usar toLocaleTimeString(): algunas
// plataformas devuelven “a. m./p. m.” y rompen date()/time() en consultas.
function nowStr() {
  return localTimeStr();
}

module.exports = {
  BUSINESS_TIME_ZONE,
  todayStr,
  nowStr,
  addDaysStr,
  daysBetween,
  localDateStr,
  localMonthStr,
  localTimeStr,
};
