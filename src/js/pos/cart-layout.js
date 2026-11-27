const POS_CART_WIDTH_STORAGE_KEY = 'velo.pos.cartWidthPx';

function _posCartWidthBounds(wrap) {
  const available = Number(wrap?.clientWidth || window.innerWidth || 0);
  const min = 300;
  // Conserva espacio suficiente para buscar y seleccionar productos.
  const max = Math.max(min, Math.min(720, available - 360));
  return { min, max };
}

function _posStoredCartWidth() {
  try {
    const value = Number(window.localStorage?.getItem(POS_CART_WIDTH_STORAGE_KEY));
    return Number.isFinite(value) && value > 0 ? value : 382;
  } catch { return 382; }
}

function _posApplyCartWidth(wrap, side, requestedWidth) {
  const { min, max } = _posCartWidthBounds(wrap);
  const width = Math.max(min, Math.min(max, Number(requestedWidth) || 382));
  side.style.width = `${Math.round(width)}px`;
  side.style.minWidth = `${Math.round(width)}px`;
  return width;
}

function _posSetupCartResize(wrap, side, handle) {
  if (!wrap || !side || !handle) return;
  let preferredWidth = _posStoredCartWidth();
  _posApplyCartWidth(wrap, side, preferredWidth);

  const save = () => {
    try { window.localStorage?.setItem(POS_CART_WIDTH_STORAGE_KEY, String(Math.round(preferredWidth))); }
    catch { /* la preferencia visual nunca bloquea el POS */ }
  };
  const setFromPointer = event => {
    preferredWidth = wrap.getBoundingClientRect().right - event.clientX;
    _posApplyCartWidth(wrap, side, preferredWidth);
  };
  handle.addEventListener('pointerdown', event => {
    event.preventDefault();
    handle.classList.add('dragging');
    handle.setPointerCapture?.(event.pointerId);
    setFromPointer(event);
  });
  handle.addEventListener('pointermove', event => {
    if (!handle.classList.contains('dragging')) return;
    setFromPointer(event);
  });
  const finish = event => {
    if (!handle.classList.contains('dragging')) return;
    handle.classList.remove('dragging');
    handle.releasePointerCapture?.(event.pointerId);
    save();
  };
  handle.addEventListener('pointerup', finish);
  handle.addEventListener('pointercancel', finish);
  handle.addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight', 'Home'].includes(event.key)) return;
    event.preventDefault();
    const { min } = _posCartWidthBounds(wrap);
    preferredWidth = event.key === 'Home'
      ? 382
      : preferredWidth + (event.key === 'ArrowLeft' ? 20 : -20);
    preferredWidth = Math.max(min, preferredWidth);
    _posApplyCartWidth(wrap, side, preferredWidth);
    save();
  });

  window._posCartResizeObserver?.disconnect?.();
  if (typeof ResizeObserver !== 'undefined') {
    window._posCartResizeObserver = new ResizeObserver(() => {
      _posApplyCartWidth(wrap, side, preferredWidth);
    });
    window._posCartResizeObserver.observe(wrap);
  }
}

