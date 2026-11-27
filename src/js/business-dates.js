// ════════════════════════════════════════════════════════════════════════════
// business-dates.js — Fecha y hora del negocio (America/Santo_Domingo)
// Compartido por el proceso main y el renderer con el mismo patrón UMD que
// cash-close-policy.js. No consulta DOM, IPC ni base de datos.
//
// Por qué existe: la UI calculaba "hoy" con toISOString() (UTC) mientras SQLite
// usa date('now','localtime'). En República Dominicana (UTC-4), de 20:00 a
// medianoche la venta quedaba fechada al día siguiente. Una sola fuente evita
// que main y renderer vuelvan a discrepar.
// ════════════════════════════════════════════════════════════════════════════

(function businessDatesModule(root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.VeloBusinessDates = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function createBusinessDates() {
  'use strict';

  const BUSINESS_TIME_ZONE = 'America/Santo_Domingo';

  const dateFmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: BUSINESS_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });

  const timeFmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: BUSINESS_TIME_ZONE,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });

  function partsOf(formatter, date) {
    const parts = formatter.formatToParts(date);
    const get = type => parts.find(part => part.type === type)?.value || '';
    return { year: get('year'), month: get('month'), day: get('day'),
      hour: get('hour'), minute: get('minute'), second: get('second') };
  }

  // Fecha de negocio YYYY-MM-DD en la zona del negocio, sin depender de la
  // zona horaria configurada en el sistema operativo de la máquina.
  function localDateStr(date = new Date()) {
    const { year, month, day } = partsOf(dateFmt, date);
    return `${year}-${month}-${day}`;
  }

  // Mes de negocio YYYY-MM.
  function localMonthStr(date = new Date()) {
    return localDateStr(date).slice(0, 7);
  }

  // Hora de negocio HH:MM:SS (24 h). No usar toLocaleTimeString(): algunas
  // plataformas devuelven “a. m./p. m.” y rompen date()/time() en SQLite.
  function localTimeStr(date = new Date()) {
    const { hour, minute, second } = partsOf(timeFmt, date);
    return `${hour}:${minute}:${second}`;
  }

  // Suma n días a una fecha YYYY-MM-DD. Aritmética de calendario pura (UTC):
  // no depende de la zona del proceso ni del horario de verano.
  function addDaysStr(dateStr, n) {
    const match = String(dateStr || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) throw new Error(`Fecha inválida: ${dateStr}`);
    const days = Math.trunc(Number(n) || 0);
    const base = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + days));
    const y = base.getUTCFullYear();
    const m = String(base.getUTCMonth() + 1).padStart(2, '0');
    const d = String(base.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  // Diferencia en días entre dos fechas YYYY-MM-DD (b − a), sin zonas horarias.
  function daysBetween(dateA, dateB) {
    const toDay = value => {
      const match = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (!match) return NaN;
      return Math.floor(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) / 86400000);
    };
    const a = toDay(dateA);
    const b = toDay(dateB);
    return Math.round(b - a);
  }

  return { BUSINESS_TIME_ZONE, localDateStr, localMonthStr, localTimeStr, addDaysStr, daysBetween };
});
