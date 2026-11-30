(() => {
  'use strict';

  const byId = id => document.getElementById(id);
  const channelLabels = { wholesale: 'Mayorista', direct: 'Venta directa' };
  const pesos = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS' });
  const today = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
  const dateLabel = date => date.split('-').reverse().join('/');
  let range, summary, summaryRequest = 0, entriesRequest = 0;

  async function json(url, method = 'GET', body) {
    const response = await fetch(url, {
      method,
      ...(body && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || data === null) {
      const error = new Error(data?.error || (response.status === 429
        ? 'Esperá unos minutos para volver a intentar.'
        : 'No se pudo completar la consulta. Probá de nuevo.'));
      error.status = response.status;
      throw error;
    }
    return data;
  }

  const query = () => new URLSearchParams(range).toString();
  const rangeLabel = () => range.from === range.to ? dateLabel(range.from)
    : `${dateLabel(range.from)} al ${dateLabel(range.to)}`;
  const notify = () => document.dispatchEvent(new Event('dashboard:manualsaleschange'));

  async function refreshSummary() {
    const request = ++summaryRequest;
    try {
      const result = await json('/api/manual-sales/summary?' + query());
      if (request === summaryRequest) summary = result.channels;
    } catch {
      if (request === summaryRequest) summary = null;
    }
    if (request === summaryRequest) notify();
  }

  window.ManualSales = {
    setRange(from, to) {
      range = { from, to };
      summary = null;
      notify();
      refreshSummary();
      if (byId('manualSalesDialog').open && !byId('salesWorkspace').hidden) refreshEntries();
    },
    getSummary: () => summary,
    today
  };

  const dialog = byId('manualSalesDialog');
  const workspace = byId('salesWorkspace');
  const login = byId('salesLogin');
  const form = byId('salesEntry');
  const itemRows = byId('salesItemRows');
  const history = byId('salesHistoryEntries');
  const maximumItems = 30;
  let editing, draftId, saving = false;
  let channelScope = '';

  function status(text, error = false) {
    const target = byId('manualSalesStatus');
    target.textContent = text;
    target.classList.toggle('sales-error', error);
  }

  function updateItemControls() {
    byId('salesAddItem').disabled = itemRows.children.length >= maximumItems;
    itemRows.querySelectorAll('button').forEach(button => {
      button.disabled = itemRows.children.length === 1;
    });
  }

  function addItem(item = {}) {
    if (itemRows.children.length >= maximumItems) return;
    const row = byId('salesItemTemplate').content.firstElementChild.cloneNode(true);
    row.querySelector('[name=product]').value = item.product ?? '';
    row.querySelector('[name=units]').value = item.units ?? '';
    row.querySelector('button').addEventListener('click', () => {
      row.remove();
      updateItemControls();
      byId('salesAddItem').focus();
    });
    itemRows.append(row);
    updateItemControls();
    return row;
  }

  function fillForm(sale = null) {
    editing = sale;
    if (!sale) draftId = crypto.randomUUID();
    form.reset();
    form.elements.date.max = today();
    form.elements.date.value = sale?.date ?? today();
    form.elements.channel.value = sale?.channel ?? (channelScope || 'wholesale');
    form.elements.customer.value = sale?.customer ?? '';
    form.elements.revenue.value = sale ? sale.revenue_cents / 100 : '';
    form.elements.cost.value = sale?.cost_cents == null ? '' : sale.cost_cents / 100;
    form.elements.voided.checked = sale?.active === false;
    byId('salesVoidLabel').hidden = !sale;
    byId('salesCancelEdit').hidden = !sale;
    byId('salesEntryTitle').textContent = sale ? 'Editar venta' : 'Registrar venta';
    byId('salesSave').textContent = sale ? 'Guardar cambios' : 'Guardar venta';
    itemRows.replaceChildren();
    (sale?.items ?? [{}]).forEach(addItem);
  }

  function requestLogin() {
    workspace.hidden = true;
    history.replaceChildren();
    login.hidden = false;
    login.elements.password.focus();
  }

  function renderEntries(entries) {
    history.replaceChildren();
    if (!entries.length) {
      history.textContent = channelScope
        ? 'Todavía no hay ventas mayoristas en este período.'
        : 'Todavía no hay ventas manuales en este período.';
      return;
    }
    for (const sale of entries) {
      const row = document.createElement('article');
      row.className = 'sales-history-row';
      const details = document.createElement('div');
      const customer = document.createElement('strong');
      customer.textContent = sale.customer;
      const description = document.createElement('p');
      description.textContent = [
        dateLabel(sale.date), channelLabels[sale.channel], pesos.format(sale.revenue_cents / 100),
        ...(sale.active ? [] : ['Anulada'])
      ].join(' · ');
      const products = document.createElement('p');
      products.textContent = sale.items.map(item => `${item.units} × ${item.product}`).join(' · ');
      details.append(customer, description, products);
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'sales-secondary';
      edit.textContent = 'Editar';
      edit.setAttribute('aria-label', `Editar venta de ${sale.customer}`);
      edit.addEventListener('click', () => {
        if (saving) return;
        fillForm(sale);
        status('');
        focusForm();
      });
      row.append(details, edit);
      history.append(row);
    }
  }

  function focusForm() {
    (channelScope ? form.elements.customer : form.elements.channel).focus();
  }

  async function refreshEntries() {
    const request = ++entriesRequest;
    byId('salesHistoryRange').textContent = rangeLabel();
    history.textContent = 'Cargando historial…';
    try {
      const entries = await json('/api/manual-sales/entries?' + query());
      if (request !== entriesRequest || !dialog.open) return;
      const opening = workspace.hidden;
      login.hidden = true;
      workspace.hidden = false;
      renderEntries(channelScope ? entries.filter(sale => sale.channel === channelScope) : entries);
      if (opening) focusForm();
    } catch (error) {
      if (request !== entriesRequest || !dialog.open) return;
      if (error.status === 401) window.location.assign('/acceso');
      else if (error.status === 403) requestLogin();
      else {
        history.textContent = '';
        status(error.message, true);
      }
    }
  }

  document.querySelectorAll('[data-manual-sales-open]').forEach(button => {
    button.addEventListener('click', () => {
      if (!range) range = { from: today(), to: today() };
      channelScope = button.dataset.manualSalesOpen === 'wholesale' ? 'wholesale' : '';
      byId('manualSalesTitle').textContent = channelScope ? 'Ventas mayoristas' : 'Ventas manuales';
      byId('salesHistoryTitle').textContent = channelScope ? 'Historial mayorista' : 'Historial del período';
      byId('salesChannelField').hidden = Boolean(channelScope);
      fillForm();
      status('Conectando…');
      dialog.showModal();
      refreshEntries().then(() => {
        if (byId('manualSalesStatus').textContent === 'Conectando…') status('');
      });
    });
  });

  dialog.addEventListener('cancel', event => {
    if (saving) event.preventDefault();
  });
  dialog.addEventListener('close', () => {
    entriesRequest++;
    login.reset();
    fillForm();
    workspace.hidden = true;
    login.hidden = true;
    history.replaceChildren();
  });

  login.addEventListener('submit', async event => {
    event.preventDefault();
    const button = login.querySelector('button');
    button.disabled = true;
    status('Ingresando…');
    try {
      await json('/login', 'POST', { password: login.elements.password.value });
      login.reset();
      if (!dialog.open) return;
      status('');
      await refreshEntries();
    } catch (error) {
      if (dialog.open) status(error.message, true);
    } finally {
      button.disabled = false;
    }
  });

  byId('salesAddItem').addEventListener('click', () => addItem()?.querySelector('input').focus());
  byId('salesCancelEdit').addEventListener('click', () => {
    fillForm();
    status('');
    focusForm();
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (saving) return;
    const fields = form.elements;
    const items = [...itemRows.children].map(row => ({
      product: row.querySelector('[name=product]').value,
      units: row.querySelector('[name=units]').valueAsNumber
    }));
    const sale = {
      id: editing?.id ?? draftId, version: editing?.version,
      channel: fields.channel.value, date: fields.date.value, customer: fields.customer.value,
      revenue: fields.revenue.valueAsNumber,
      cost: fields.cost.value === '' ? null : fields.cost.valueAsNumber,
      active: !fields.voided.checked, items
    };
    saving = true;
    const save = byId('salesSave');
    const close = dialog.querySelector('[aria-label="Cerrar ventas manuales"]');
    const cancel = byId('salesCancelEdit');
    save.disabled = close.disabled = cancel.disabled = true;
    status('Guardando…');
    try {
      await json('/api/manual-sales/entries' + (editing ? '/' + sale.id : ''), editing ? 'PUT' : 'POST', sale);
      fillForm();
      if (sale.date < range.from || sale.date > range.to) {
        status(`Venta guardada el ${dateLabel(sale.date)}. Elegí ese período para verla en el resumen.`);
      } else status(sale.active ? 'Venta guardada.' : 'Venta anulada.');
      await Promise.all([refreshSummary(), refreshEntries()]);
    } catch (error) {
      if (error.status === 401) window.location.assign('/acceso');
      else if (error.status === 403) requestLogin();
      status(error.message, true);
      if (error.status === 409) refreshEntries();
    } finally {
      saving = false;
      save.disabled = close.disabled = cancel.disabled = false;
      byId('manualSalesStatus').scrollIntoView({ block: 'nearest' });
    }
  });
})();
