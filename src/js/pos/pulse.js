// Velo Experience (F9, mismo contrato que apps/web/src/ves/pulse.ts de Cloud):
// «destello» de confirmación cuando cambia algo visible del carrito (una línea,
// el TOTAL, el cliente). Solo decoración: la cifra ya se muestra completa y
// exacta; el destello es un <span> aparte con la animación de ves.css. Nada
// espera por él y con movimiento reducido no se ve.
//
// Al abrir el POS o cambiar de factura no destella nada: los valores se
// aprenden durante ARM_DELAY_MS (tickets restaurados, datos que llegan) y al
// cambiar de factura (eso no es «un cambio» del usuario).
window.VeloPOSPulse = (() => {
  const ARM_DELAY_MS = 700;
  // Igual a --ves-dur-emphasis: si el carrito se vuelve a dibujar mientras un
  // destello sigue en curso, se repone con animation-delay negativo y continúa.
  const HOLD_MS = 700;

  // Lo aprendido se guarda por factura (ámbito). Una factura solo destella cuando
  // su carrito ya se dibujó una vez: al cambiar de factura, el cliente y el
  // carrito se aprenden juntos aunque lleguen en llamadas distintas.
  function createTracker(now = () => Date.now()) {
    const scopes = new Map();
    let armAt = 0;

    function scopeState(scope) {
      let state = scopes.get(scope);
      if (!state) { state = { values: new Map(), firedAt: new Map(), complete: false }; scopes.set(scope, state); }
      return state;
    }

    // allowNew: una línea que aparece es un cambio (se agregó); un valor que se
    // actualiza aparte (cliente) solo destella cuando cambia, no al aparecer.
    function record(state, key, value, t, allowNew) {
      const armed = t >= armAt && state.complete;
      const known = state.values.has(key);
      if (armed && (known ? state.values.get(key) !== value : allowNew)) state.firedAt.set(key, t);
      state.values.set(key, value);
      const at = state.firedAt.get(key);
      return at != null && t - at < HOLD_MS ? t - at : null;
    }

    return {
      // Abrir el POS: empieza a aprender de nuevo.
      reset(t = now()) { scopes.clear(); armAt = t + ARM_DELAY_MS; },
      // Todo lo que está a la vista: lo que no aparece se olvida (si vuelve, es nuevo).
      // Devuelve, por clave, los ms que lleva su destello (solo si está en curso).
      update(values, scope, t = now()) {
        const state = scopeState(scope);
        const result = {};
        for (const [key, value] of Object.entries(values)) {
          const elapsed = record(state, key, value, t, true);
          if (elapsed != null) result[key] = elapsed;
        }
        for (const key of [...state.values.keys()]) {
          if (!(key in values) && !key.startsWith('keep:')) { state.values.delete(key); state.firedAt.delete(key); }
        }
        state.complete = true;
        return result;
      },
      // Un solo valor que se actualiza aparte (TOTAL al escribir el descuento, cliente).
      touch(key, value, scope, t = now()) {
        return record(scopeState(scope), key, value, t, false);
      },
    };
  }

  function span(className, elapsed) {
    if (elapsed == null) return '';
    const delay = elapsed > 0 ? ` style="animation-delay:-${Math.round(elapsed)}ms"` : '';
    return `<span class="${className}" aria-hidden="true"${delay}></span>`;
  }

  // Estado del carrito del POS: un rastreador por cada vez que se abre la pantalla.
  const cart = { wrap: null, tracker: createTracker() };

  function cartScope(inv) { return `inv:${inv?.id ?? ''}`; }

  // Claves estables por línea: el producto y su orden entre líneas del mismo producto.
  function lineKeys(items) {
    const seen = new Map();
    return items.map(item => {
      const n = seen.get(item.pid) || 0;
      seen.set(item.pid, n + 1);
      return `line:${item.pid}:${n}`;
    });
  }

  function forCart(wrap, inv, totalText) {
    if (cart.wrap !== wrap) { cart.wrap = wrap; cart.tracker.reset(); }
    const items = inv?.cart || [];
    const keys = lineKeys(items);
    const values = {};
    items.forEach((item, idx) => { values[keys[idx]] = `${item.qty}|${item.price}|${Number(item.offer_is_gift) === 1 ? 1 : 0}`; });
    if (totalText != null) values['keep:total'] = totalText;
    const fired = cart.tracker.update(values, cartScope(inv));
    return {
      line: idx => span('ves-pulse', fired[keys[idx]]),
      total: () => span('ves-pulse', fired['keep:total']),
    };
  }

  // Es decoración: si algo del DOM no está como se espera, no destella y el
  // POS sigue igual. Nunca debe romper una venta.
  function safely(run, fallback) {
    try { return run(); } catch { return fallback; }
  }

  // El carrito de esta pantalla, solo si es el mismo que aprendió los valores.
  function currentCartWrap() {
    const wrap = document.getElementById?.('cart-wrap');
    return wrap && wrap === cart.wrap ? wrap : null;
  }

  // TOTAL cambiado sin volver a dibujar el carrito (descuento escrito).
  function refreshTotal(inv, totalText) {
    safely(() => {
      const row = currentCartWrap()?.querySelector?.('.tr.grand');
      if (!row) return;
      if (cart.tracker.touch('keep:total', totalText, cartScope(inv)) !== 0) return;
      row.querySelector(':scope > .ves-pulse')?.remove();
      row.insertAdjacentHTML('afterbegin', span('ves-pulse', 0));
    });
  }

  // Cliente elegido: aro sobre el campo (no tapa el texto).
  function customer(inv) {
    safely(() => {
      if (!currentCartWrap()) return;
      const field = document.getElementById('pos-customer-search')?.closest?.('.inp-ic');
      if (!field) return;
      const value = `${inv?.cliId ?? ''}|${inv?.cliContactId ?? ''}|${inv?.cliBranchName ?? ''}`;
      if (cart.tracker.touch('keep:customer', value, cartScope(inv)) !== 0) return;
      field.querySelector(':scope > .ves-pulse-ring')?.remove();
      field.insertAdjacentHTML('afterbegin', span('ves-pulse-ring', 0));
    });
  }

  const noPulse = { line: () => '', total: () => '' };
  return {
    ARM_DELAY_MS, HOLD_MS, createTracker, span, lineKeys,
    forCart: (wrap, inv, totalText) => safely(() => forCart(wrap, inv, totalText), noPulse),
    refreshTotal, customer,
  };
})();
