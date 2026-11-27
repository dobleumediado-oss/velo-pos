'use strict';

function createReportsRepo({ getDb, buildDateFilter, hydratePaymentRows, round2, tableExists }) {
  const reportsRepo = {
    summary(range = 'today', dateFrom = null, dateTo = null, filters = {}) {
      // ── Validar inputs para prevenir inyección ──
      // dateFrom y dateTo deben ser YYYY-MM-DD o null
      const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
      const safeFrom = (range === 'custom' && dateFrom && DATE_RE.test(dateFrom)) ? dateFrom : null;
      const safeTo   = (range === 'custom' && dateTo   && DATE_RE.test(dateTo))   ? dateTo   : null;

      // ── Construir filtros con parámetros preparados ──
      // Usamos funciones wrapper para evitar interpolación de strings
      const _buildFilters = () => {
        if (range === 'custom' && safeFrom && safeTo) {
          return {
            withAlias:    { sql: `s.sale_date BETWEEN ? AND ?`,  params: [safeFrom, safeTo] },
            withoutAlias: { sql: `sale_date   BETWEEN ? AND ?`,  params: [safeFrom, safeTo] },
            payments:     { sql: `date(created_at)   BETWEEN ? AND ?`,  params: [safeFrom, safeTo] },
          };
        }
        if (range === 'month') return {
          withAlias:    { sql: `strftime('%Y-%m',s.sale_date) = strftime('%Y-%m','now','localtime')`, params: [] },
          withoutAlias: { sql: `strftime('%Y-%m',sale_date)   = strftime('%Y-%m','now','localtime')`, params: [] },
          payments:     { sql: `strftime('%Y-%m',created_at)   = strftime('%Y-%m','now','localtime')`, params: [] },
        };
        if (range === 'week') return {
          withAlias:    { sql: `s.sale_date >= date('now','-6 days','localtime')`, params: [] },
          withoutAlias: { sql: `sale_date   >= date('now','-6 days','localtime')`, params: [] },
          payments:     { sql: `date(created_at)   >= date('now','-6 days','localtime')`, params: [] },
        };
        if (range === 'all') return {
          withAlias:    { sql: `1=1`, params: [] },
          withoutAlias: { sql: `1=1`, params: [] },
          payments:     { sql: `1=1`, params: [] },
        };
        // today (default)
        return {
          withAlias:    { sql: `s.sale_date = date('now','localtime')`, params: [] },
          withoutAlias: { sql: `sale_date   = date('now','localtime')`, params: [] },
          payments:     { sql: `date(created_at)   = date('now','localtime')`, params: [] },
        };
      };

      const f = _buildFilters();
      const priceMode = ['retail', 'wholesale'].includes(String(filters?.priceMode || ''))
        ? String(filters.priceMode) : 'all';
      const customerType = ['person', 'company'].includes(String(filters?.customerType || ''))
        ? String(filters.customerType) : 'all';
      const segmentOnly = { sql: '1=1', params: [] };
      if (priceMode !== 'all') {
        f.withAlias.sql += ` AND COALESCE(s.price_mode,'retail')=?`;
        f.withAlias.params.push(priceMode);
        f.withoutAlias.sql += ` AND COALESCE(price_mode,'retail')=?`;
        f.withoutAlias.params.push(priceMode);
        segmentOnly.sql += ` AND COALESCE(s.price_mode,'retail')=?`;
        segmentOnly.params.push(priceMode);
      }
      if (customerType !== 'all') {
        f.withAlias.sql += ` AND COALESCE(s.customer_type,'person')=?`;
        f.withAlias.params.push(customerType);
        f.withoutAlias.sql += ` AND COALESCE(customer_type,'person')=?`;
        f.withoutAlias.params.push(customerType);
        segmentOnly.sql += ` AND COALESCE(s.customer_type,'person')=?`;
        segmentOnly.params.push(customerType);
      }

      // Regla contable: filtrar SOLO por fecha real, NUNCA por origen.
      // Una venta cuenta una vez, en su fecha, por su total — sin importar si
      // vino del POS o de una importación histórica. El filtro de fecha (f) ya
      // restringe a la ventana correcta (today/month/week/custom/all), así que
      // una factura importada con fecha del mes actual SÍ debe contar en el mes,
      // y una de 2020 NO aparece en 'month' simplemente porque su fecha no cae.
      // Esto evita ocultar ventas reales recientes y evita doble conteo:
      //   ventas = devengado (por total) · abonos = caja · CxC = saldo acumulado.

      // Ventas por método de pago
      const byMethod = getDb().prepare(`
        SELECT payment_method, COUNT(*) as count,
               SUM(total) as total, SUM(tax_amt) as tax,
               SUM(discount_amt) as discount
        FROM sales
        WHERE status='completed' AND type='factura'
           AND ${f.withoutAlias.sql}
        GROUP BY payment_method
      `).all(...f.withoutAlias.params);

      // Costo total de lo vendido (desde snapshot de sale_items)
      const costData = getDb().prepare(`
        SELECT SUM(si.unit_cost * si.qty) as total_cost,
               SUM(COALESCE(si.net_subtotal, si.unit_price * si.qty)) as total_rev_items,
               COUNT(DISTINCT s.id) as total_sales,
               SUM(si.qty) as total_units
        FROM sale_items si
        JOIN sales s ON si.sale_id = s.id
        WHERE s.status='completed' AND s.type='factura'
           AND ${f.withAlias.sql}
      `).get(...f.withAlias.params);

      // Devoluciones
      const devData = getDb().prepare(`
        SELECT COUNT(*) as count, SUM(total) as total
        FROM sales
        WHERE type='devolucion' 
          AND ${f.withoutAlias.sql}
      `).get(...f.withoutAlias.params);

      // Descuentos totales
      const discData = getDb().prepare(`
        SELECT SUM(discount_amt) as total_discount
        FROM sales
        WHERE status='completed' AND type='factura'
           AND ${f.withoutAlias.sql}
      `).get(...f.withoutAlias.params);

      // ITBIS total
      const taxData = getDb().prepare(`
        SELECT SUM(tax_amt) as total_tax
        FROM sales
        WHERE status='completed' AND type='factura'
           AND ${f.withoutAlias.sql}
      `).get(...f.withoutAlias.params);

      // Productos más vendidos (con ganancia real)
      const topProducts = getDb().prepare(`
        SELECT si.product_name, si.product_code,
               SUM(si.qty) as total_qty,
               SUM(COALESCE(si.net_subtotal, si.unit_price * si.qty)) as total_rev,
               SUM(si.unit_cost  * si.qty) as total_cost,
               SUM(COALESCE(si.net_subtotal, si.unit_price * si.qty) - (si.unit_cost * si.qty)) as total_profit
        FROM sale_items si
        JOIN sales s ON si.sale_id = s.id
        WHERE s.status='completed' AND s.type='factura'
           AND ${f.withAlias.sql}
        GROUP BY si.product_id
        ORDER BY total_rev DESC LIMIT 10
      `).all(...f.withAlias.params);

      // Ventas por día (últimos 30 o en rango)
      const dailySales = getDb().prepare(`
        SELECT s.sale_date as day,
               COUNT(*) as count,
               SUM(s.total) as total,
               SUM(COALESCE((
                 SELECT SUM(si.unit_cost * si.qty)
                 FROM sale_items si
                 WHERE si.sale_id=s.id
               ),0)) as cost
        FROM sales s
        WHERE s.status='completed' AND s.type='factura'
           AND ${f.withAlias.sql}
        GROUP BY day
        ORDER BY day ASC
      `).all(...f.withAlias.params);

      // Abonos recibidos en el período (excluir saldos iniciales importados)
      // Usa hfp: el alcance temporal no cambia si un registro es importado.
      // method='descuento' se excluye: es una rebaja que cierra factura sin que
      // entre efectivo, no un cobro. Sumarlo inflaría la caja.
      let abonosData;
      if (priceMode === 'all' && customerType === 'all') {
        abonosData = getDb().prepare(`
          SELECT COUNT(*) as count, SUM(amount) as total
          FROM payments
          WHERE ${f.payments.sql}
            AND COALESCE(status,'active')='active'
            AND note != 'Saldo inicial importado'
            AND LOWER(COALESCE(method,'efectivo')) != 'descuento' 
        `).get(...f.payments.params);
      } else {
        // Cuando el dueño filtra un segmento, un recibo distribuido puede tocar
        // facturas de segmentos distintos. Solo se atribuye a este reporte la
        // parte realmente aplicada a facturas que cumplen el filtro.
        const candidatePayments = getDb().prepare(`
          SELECT id,sale_id,amount
          FROM payments
          WHERE ${f.payments.sql}
            AND COALESCE(status,'active')='active'
            AND note != 'Saldo inicial importado'
            AND LOWER(COALESCE(method,'efectivo')) != 'descuento' 
        `).all(...f.payments.params);
        let filteredPaymentTotal = 0;
        let filteredPaymentCount = 0;
        for (const payment of candidatePayments) {
          const allocated = getDb().prepare(`
            SELECT COALESCE(SUM(pa.amount),0) AS total
            FROM payment_allocations pa
            JOIN sales s ON s.id=pa.sale_id
            WHERE pa.payment_id=?
              AND s.status!='cancelled'
              AND ${segmentOnly.sql}
          `).get(payment.id, ...segmentOnly.params)?.total || 0;
          const hasAllocations = getDb().prepare(
            'SELECT 1 FROM payment_allocations WHERE payment_id=? LIMIT 1'
          ).get(payment.id);
          let attributable = Number(allocated || 0);
          if (!hasAllocations && payment.sale_id) {
            const directMatch = getDb().prepare(`
              SELECT 1
              FROM sales s
              WHERE s.id=? AND s.status!='cancelled' AND ${segmentOnly.sql}
            `).get(payment.sale_id, ...segmentOnly.params);
            attributable = directMatch ? Number(payment.amount || 0) : 0;
          }
          if (attributable > 0.005) {
            filteredPaymentTotal += attributable;
            filteredPaymentCount += 1;
          }
        }
        abonosData = {
          count: filteredPaymentCount,
          total: round2(filteredPaymentTotal),
        };
      }

      // Desglose contado vs crédito (para cobradoMes)
      const contadoCreditoData = getDb().prepare(`
        SELECT
          SUM(CASE WHEN payment_method != 'credito' THEN total ELSE 0 END) as ventas_contado,
          SUM(CASE WHEN payment_method  = 'credito' THEN total ELSE 0 END) as ventas_credito
        FROM sales
        WHERE status='completed' AND type='factura'
           AND ${f.withoutAlias.sql}
      `).get(...f.withoutAlias.params);

      // Segmentación comercial para el dueño: detalle/mayorista,
      // personas/empresas, clientes principales y facturas auditables.
      const byPriceMode = getDb().prepare(`
        SELECT COALESCE(price_mode,'retail') AS segment,
               COUNT(*) AS count,COALESCE(SUM(total),0) AS total,
               COALESCE(AVG(total),0) AS average_ticket
        FROM sales
        WHERE status='completed' AND type='factura'
          AND ${f.withoutAlias.sql}
        GROUP BY COALESCE(price_mode,'retail')
        ORDER BY total DESC
      `).all(...f.withoutAlias.params);
      const byCustomerType = getDb().prepare(`
        SELECT COALESCE(customer_type,'person') AS segment,
               COUNT(*) AS count,COALESCE(SUM(total),0) AS total,
               COALESCE(AVG(total),0) AS average_ticket
        FROM sales
        WHERE status='completed' AND type='factura'
          AND ${f.withoutAlias.sql}
        GROUP BY COALESCE(customer_type,'person')
        ORDER BY total DESC
      `).all(...f.withoutAlias.params);
      const topCustomers = getDb().prepare(`
        SELECT customer_id,customer_name,customer_rnc,
               COALESCE(customer_type,'person') AS customer_type,
               COUNT(*) AS count,COALESCE(SUM(total),0) AS total,
               COALESCE(AVG(total),0) AS average_ticket
        FROM sales
        WHERE status='completed' AND type='factura'
          AND ${f.withoutAlias.sql}
        GROUP BY customer_id,customer_name,customer_rnc,COALESCE(customer_type,'person')
        ORDER BY total DESC
        LIMIT 15
      `).all(...f.withoutAlias.params);
      // La pantalla muestra las 1,000 más recientes para no ponerse lenta. El
      // Excel y el PDF piden el detalle completo (fullDetail) para que el archivo
      // cubra todo el período elegido; el tope de 50,000 queda por debajo del
      // límite de filas del exportador a Excel. salesDetailTotal permite avisar
      // en el documento si aun así no caben todas.
      const detailLimit = filters.fullDetail === true ? 50000 : 1000;
      const salesDetailTotal = getDb().prepare(`
        SELECT COUNT(*) AS count
        FROM sales
        WHERE status='completed' AND type='factura'
          AND ${f.withoutAlias.sql}
      `).get(...f.withoutAlias.params)?.count || 0;
      const salesDetail = getDb().prepare(`
        SELECT id,sale_date,customer_name,customer_rnc,customer_type,
               price_mode,payment_method,total,tax_amt,discount_amt,
               document_number_fmt,numero_factura,numero_factura_fmt,ncf,
               CASE WHEN COALESCE(import_source,'')<>'' THEN 1 ELSE 0 END AS imported
        FROM sales
        WHERE status='completed' AND type='factura'
          AND ${f.withoutAlias.sql}
        ORDER BY sale_date DESC,id DESC
        LIMIT ?
      `).all(...f.withoutAlias.params, detailLimit);

      const totalRev      = byMethod.reduce((a, m) => a + (m.total || 0), 0);
      const totalCost     = costData?.total_cost   || 0;
      const totalTax      = taxData?.total_tax      || 0;
      const totalDisc     = discData?.total_discount || 0;
      const totalUnits    = costData?.total_units    || 0;
      const totalSales    = costData?.total_sales    || 0;
      const netRev        = totalRev - totalTax;
      // Utilidad bruta REAL = ingreso sin ITBIS − costo. El ITBIS no es ganancia
      // del negocio (se le debe a la DGII), por eso se excluye del cálculo.
      const grossProfit   = round2((netRev - totalCost));
      // Margen sobre el ingreso neto (sin impuesto), criterio contable correcto.
      const margin        = netRev > 0 ? (grossProfit / netRev) * 100 : 0;
      const ventasContado = contadoCreditoData?.ventas_contado || 0;
      const ventasCredito = contadoCreditoData?.ventas_credito || 0;
      // cobradoMes = dinero real recibido: ventas al contado + abonos de CxC
      const cobradoMes    = ventasContado + (abonosData?.total || 0);

      // ── Métricas NETAS de devoluciones (adicionales) ──
      // grossProfit ya excluye ITBIS (utilidad real). Estos campos además
      // descuentan las devoluciones del período para quien quiera el neto final.
      const totalDevol      = devData?.total || 0;
      const totalRevNeto    = round2((totalRev - totalDevol));
      const grossProfitNeto = round2((grossProfit - totalDevol));
      const marginNeto      = totalRevNeto > 0 ? (grossProfitNeto / totalRevNeto) * 100 : 0;
      const priceChangeData = reportsRepo.priceChanges({ range, dateFrom, dateTo, limit: 8 });

      return {
        byMethod,
        totalRev, totalCost, totalTax, totalDisc,
        totalUnits, totalSales,
        grossProfit, netRev, margin,
        // Netos de devoluciones (opcionales para reportes)
        totalRevNeto, grossProfitNeto, marginNeto,
        topProducts,
        dailySales,
        priceChanges: priceChangeData.rows,
        priceChangeSummary: priceChangeData.summary,
        devolucion:   { count: devData?.count || 0, total: totalDevol },
        abonos:       { count: abonosData?.count || 0, total: abonosData?.total || 0 },
        ventasContado, ventasCredito, cobradoMes,
        averageTicket: totalSales > 0 ? round2(totalRev / totalSales) : 0,
        byPriceMode, byCustomerType, topCustomers, salesDetail, salesDetailTotal,
        filters: { priceMode, customerType },
      };
    },

    priceChanges({ range = 'month', dateFrom = null, dateTo = null, limit = 100 } = {}) {
      const safeLimit = Math.max(1, Math.min(500, Number.parseInt(limit, 10) || 100));
      const f = buildDateFilter('h.created_at', { range, dateFrom, dateTo });
      const hasAccountingEntries = tableExists('accounting_entries');
      const accountingSelect = hasAccountingEntries
        ? `,
               ae.number as accounting_entry_number,
               ae.status as accounting_entry_status`
        : `,
               NULL as accounting_entry_number,
               NULL as accounting_entry_status`;
      const accountingJoin = hasAccountingEntries
        ? 'LEFT JOIN accounting_entries ae ON ae.id = h.accounting_entry_id'
        : '';

      const rows = getDb().prepare(`
        SELECT h.*,
               p.category,
               p.stock as current_stock,
               p.cost as current_cost,
               p.price as current_price,
               p.wholesale as current_wholesale,
               u.name as user_name${accountingSelect}
        FROM product_price_history h
        LEFT JOIN products p ON p.id = h.product_id
        LEFT JOIN users u ON u.id = h.user_id
        ${accountingJoin}
        WHERE ${f.sql}
        ORDER BY h.created_at DESC, h.id DESC
        LIMIT ?
      `).all(...f.params, safeLimit);

      const summary = getDb().prepare(`
        SELECT COUNT(*) as count,
               COALESCE(SUM(stock_at_change),0) as affected_units,
               COALESCE(SUM(stock_value_delta),0) as cost_impact,
               COALESCE(SUM(retail_value_delta),0) as retail_impact,
               SUM(CASE WHEN cost_delta > 0 THEN 1 ELSE 0 END) as cost_increases,
               SUM(CASE WHEN cost_delta < 0 THEN 1 ELSE 0 END) as cost_decreases,
               SUM(CASE WHEN price_delta > 0 THEN 1 ELSE 0 END) as price_increases,
               SUM(CASE WHEN price_delta < 0 THEN 1 ELSE 0 END) as price_decreases
        FROM product_price_history h
        WHERE ${f.sql}
      `).get(...f.params);

      return {
        rows,
        summary: {
          count: summary?.count || 0,
          affectedUnits: summary?.affected_units || 0,
          costImpact: round2(summary?.cost_impact || 0),
          retailImpact: round2(summary?.retail_impact || 0),
          costIncreases: summary?.cost_increases || 0,
          costDecreases: summary?.cost_decreases || 0,
          priceIncreases: summary?.price_increases || 0,
          priceDecreases: summary?.price_decreases || 0,
        },
      };
    },

    paymentsHistory({ range = 'month', dateFrom = null, dateTo = null } = {}) {
      const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
      const safeFrom = (range === 'custom' && dateFrom && DATE_RE.test(dateFrom)) ? dateFrom : null;
      const safeTo   = (range === 'custom' && dateTo   && DATE_RE.test(dateTo))   ? dateTo   : null;

      const buildFilter = () => {
        if (range === 'custom' && safeFrom && safeTo) {
          return { sql: `date(p.created_at) BETWEEN ? AND ?`, params: [safeFrom, safeTo] };
        }
        if (range === 'today') {
          return { sql: `date(p.created_at) = date('now','localtime')`, params: [] };
        }
        if (range === 'week') {
          return { sql: `date(p.created_at) >= date('now','-6 days','localtime')`, params: [] };
        }
        if (range === 'all') {
          return { sql: `1=1`, params: [] };
        }
        return {
          sql: `strftime('%Y-%m',p.created_at) = strftime('%Y-%m','now','localtime')`,
          params: [],
        };
      };

      const f = buildFilter();
      const baseWhere = `${f.sql}
        AND COALESCE(p.status,'active')='active'
        AND COALESCE(p.note,'') != 'Saldo inicial importado'`;

      const rows = hydratePaymentRows(getDb().prepare(`
        SELECT p.*,
               c.name AS customer_name,
               c.rnc  AS customer_rnc,
               s.total AS sale_total,
               s.created_at AS sale_created_at,
               s.sale_date AS sale_date,
               s.original_sale_date AS sale_original_date,
               s.fiscal_issued_at AS sale_fiscal_issued_at,
               s.document_number_fmt AS sale_document_number_fmt,
               s.numero_factura     AS sale_numero_factura,
               s.numero_factura_fmt AS sale_numero_factura_fmt,
               s.ncf                AS sale_ncf,
               CASE WHEN COALESCE(p.import_source,'')<>'' OR p.cajero='Importación histórica'
                    OR p.note='Saldo inicial importado' THEN 1 ELSE 0 END AS imported
        FROM payments p
        LEFT JOIN customers c ON c.id = p.customer_id
        LEFT JOIN sales s ON s.id = p.sale_id
        WHERE ${baseWhere}
        ORDER BY p.created_at DESC, p.id DESC
        LIMIT 5000
      `).all(...f.params));

      const byDay = getDb().prepare(`
        SELECT date(p.created_at) AS day,
               COUNT(*) AS count,
               COALESCE(SUM(CASE WHEN LOWER(COALESCE(p.method,'efectivo'))!='descuento' THEN p.amount ELSE 0 END),0) AS total,
               COALESCE(SUM(CASE WHEN LOWER(COALESCE(p.method,'efectivo'))='descuento' THEN p.amount ELSE 0 END),0) AS discount_total,
               SUM(CASE WHEN COALESCE(p.import_source,'')<>'' OR p.cajero='Importación histórica'
                             OR p.note='Saldo inicial importado' THEN p.amount ELSE 0 END) AS imported_total,
               SUM(CASE WHEN COALESCE(p.import_source,'')='' AND p.cajero!='Importación histórica'
                             AND p.note!='Saldo inicial importado' THEN p.amount ELSE 0 END) AS current_total
        FROM payments p
        WHERE ${baseWhere}
        GROUP BY day
        ORDER BY day DESC
        LIMIT 370
      `).all(...f.params);

      const byMonth = getDb().prepare(`
        SELECT strftime('%Y-%m',p.created_at) AS month,
               COUNT(*) AS count,
               COALESCE(SUM(CASE WHEN LOWER(COALESCE(p.method,'efectivo'))!='descuento' THEN p.amount ELSE 0 END),0) AS total,
               COALESCE(SUM(CASE WHEN LOWER(COALESCE(p.method,'efectivo'))='descuento' THEN p.amount ELSE 0 END),0) AS discount_total,
               SUM(CASE WHEN p.cajero='Importación histórica' THEN p.amount ELSE 0 END) AS imported_total,
               SUM(CASE WHEN p.cajero!='Importación histórica' THEN p.amount ELSE 0 END) AS current_total
        FROM payments p
        WHERE ${baseWhere}
        GROUP BY month
        ORDER BY month DESC
        LIMIT 120
      `).all(...f.params);

      const byMethod = getDb().prepare(`
        SELECT COALESCE(p.method,'efectivo') AS method,
               COUNT(*) AS count,
               COALESCE(SUM(p.amount),0) AS total
        FROM payments p
        WHERE ${baseWhere}
        GROUP BY method
        ORDER BY total DESC
      `).all(...f.params);

      const summary = getDb().prepare(`
        SELECT COUNT(*) AS count,
               COALESCE(SUM(CASE WHEN LOWER(COALESCE(p.method,'efectivo'))!='descuento' THEN p.amount ELSE 0 END),0) AS total,
               COALESCE(SUM(CASE WHEN LOWER(COALESCE(p.method,'efectivo'))='descuento' THEN p.amount ELSE 0 END),0) AS discount_total,
               SUM(CASE WHEN COALESCE(p.import_source,'')<>'' OR p.cajero='Importación histórica'
                             OR p.note='Saldo inicial importado' THEN p.amount ELSE 0 END) AS imported_total,
               SUM(CASE WHEN COALESCE(p.import_source,'')='' AND p.cajero!='Importación histórica'
                             AND p.note!='Saldo inicial importado' THEN p.amount ELSE 0 END) AS current_total,
               COUNT(DISTINCT p.customer_id) AS customers
        FROM payments p
        WHERE ${baseWhere}
      `).get(...f.params);

      return {
        summary: {
          count: summary?.count || 0,
          total: summary?.total || 0,
          discountTotal: summary?.discount_total || 0,
          importedTotal: summary?.imported_total || 0,
          currentTotal: summary?.current_total || 0,
          customers: summary?.customers || 0,
        },
        byDay,
        byMonth,
        byMethod,
        rows,
      };
    },

    lowStock() {
      return getDb().prepare(`
        SELECT * FROM products WHERE active=1 AND stock <= stock_min ORDER BY stock ASC
      `).all();
    },

    creditAlerts() {
      return getDb().prepare(`
        SELECT * FROM customers
        WHERE active=1 AND balance > 0 AND id != 1
          AND (credit_due IS NULL OR credit_due <= date('now','+5 days','localtime'))
        ORDER BY credit_due ASC
      `).all();
    },

    dailyTrend({ days = 30, includeHistorical = true } = {}) {
      return getDb().prepare(`
        SELECT s.sale_date as day,
               COUNT(DISTINCT s.id) as count,
               SUM(s.total) as total,
               SUM(s.tax_amt) as tax,
               SUM(si.unit_cost * si.qty) as cost
        FROM sales s
        LEFT JOIN sale_items si ON s.id = si.sale_id
        WHERE s.status='completed' AND s.type='factura'
          AND s.sale_date >= date('now','-'||?||' days','localtime')
          AND (? = 1 OR s.cajero != 'Importación histórica')
        GROUP BY day
        ORDER BY day ASC
      `).all(days, includeHistorical ? 1 : 0);
    },

    monthlyTrend({ months = 12, includeHistorical = true } = {}) {
      return getDb().prepare(`
        SELECT strftime('%Y-%m', s.sale_date) as month,
               COUNT(DISTINCT s.id) as count,
               SUM(s.total) as total,
               SUM(s.tax_amt) as tax
        FROM sales s
        WHERE s.status='completed' AND s.type='factura'
          AND s.sale_date >= date('now','-'||?||' months','localtime')
          AND (? = 1 OR s.cajero != 'Importación histórica')
        GROUP BY month
        ORDER BY month ASC
      `).all(months, includeHistorical ? 1 : 0);
    },
  };
  return reportsRepo;
}

module.exports = { createReportsRepo };
