// Consultas de catálogo sin DOM, almacenamiento ni estado global del POS.
window.VeloPOSCatalogQuery = function createCatalogQuery({ normalize, match }) {
  function filter(products, query, category = '') {
    const normalized = normalize(query);
    return products.filter(product => (!category || product.category === category) &&
      (!normalized || match(product.name, normalized) || match(product.code, normalized) ||
        match(product.brand, normalized) || match(product.model, normalized) || match(product.barcode, normalized)) &&
      product.active !== 0);
  }
  function resolve(products, raw) {
    const query = String(raw == null ? '' : raw).trim();
    if (!query) return { query, exact: false, product: undefined };
    const code = query.toLowerCase();
    const unpadded = code.replace(/^0+/, '');
    const exact = products.find(product => product.active !== 0 && (
      product.code?.toLowerCase() === code || product.code?.toLowerCase() === unpadded ||
      product.barcode?.toLowerCase() === code || product.barcode?.toLowerCase() === unpadded
    ));
    if (exact) return { query, exact: true, product: exact };
    // Enter no busca por marca ni limita por categoría: contrato distinto al grid.
    const normalized = normalize(query);
    const matches = products.filter(product => product.active !== 0 && (
      match(product.name, normalized) || match(product.code, normalized) ||
      match(product.barcode, normalized) || match(product.model, normalized)
    ));
    return { query, exact: false, product: matches.length === 1 ? matches[0] : undefined };
  }
  return { filter, resolve };
};
