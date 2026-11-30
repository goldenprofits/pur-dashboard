(() => {
  'use strict';
  const el = id => document.getElementById(id);
  const button = el('fullStockRefresh');
  if (!button) return;
  const number = new Intl.NumberFormat('es-AR');
  const time = new Intl.DateTimeFormat('es-AR', {
    hour: '2-digit', minute: '2-digit', timeZone: 'America/Argentina/Cordoba'
  });
  const format = value => Number.isSafeInteger(value) ? number.format(value) : 'Pendiente';
  let pending = false;

  function render(stock) {
    el('fullTotal').textContent = format(stock.available);
    el('fullPasta').textContent = format(stock.pasta);
    el('fullStockStatus').textContent = stock.error || (stock.updated_at
      ? `Actualizado ${time.format(new Date(stock.updated_at))}${stock.pending ? ' · Consulta parcial' : ''}`
      : 'Stock pendiente');
    el('fullStockAlert').hidden = !stock.alert;
    if (stock.alert) {
      const units = stock.pasta === 1 ? '1 pasta disponible' : `${format(stock.pasta)} pastas disponibles`;
      el('fullStockAlertText').textContent = `Quedan ${units}. Prepará un envío a Full.`;
    }
    const products = stock.products || [];
    el('fullStockDetail').hidden = !products.length;
    el('fullStockRows').replaceChildren(...products.map(product => {
      const row = document.createElement('tr');
      for (const value of [product.title, format(product.available), format(product.unavailable)]) {
        const cell = document.createElement('td');
        cell.textContent = value;
        row.append(cell);
      }
      return row;
    }));
  }

  async function load() {
    if (pending) return;
    pending = true;
    button.disabled = true;
    try {
      const response = await fetch('/api/full-stock');
      if (!response.ok) throw new Error();
      render(await response.json());
    } catch {
      render({ error: 'No se pudo consultar el inventario Full. Reintentá actualizar.' });
    } finally {
      pending = false;
      button.disabled = false;
    }
  }

  button.addEventListener('click', load);
  document.getElementById('refreshBtn')?.addEventListener('click', load);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
  window.setInterval(() => { if (!document.hidden) load(); }, 120000);
  load();
})();
