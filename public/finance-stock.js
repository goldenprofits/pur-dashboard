(() => {
  const titles = { in:'Ingresar stock', out:'Registrar salida', transfer:'Transferir', sale:'Registrar venta', count:'Conteo de inventario',
    collection:'Registrar cobranza', receipt:'Remito interno', product:'Nuevo producto', location:'Nueva ubicación', contact:'Nuevo contacto' };
  const reasons = { in:['Stock inicial','Compra','Recepción','Ajuste positivo','Devolución recibida'],
    out:['Entrega a vendedor','Consignación','Reserva','En tránsito','Muestra comercial','Devolución a proveedor','Merma / pérdida','Ajuste negativo'],
    transfer:['Transferencia','Entrega a vendedor','Consignación','Reserva','En tránsito','Recepción'] };
  let ui, data, stock, tab = 'summary';

  const nameOf = (group,id) => stock[group].find(row => row.id === id)?.name || '—';
  const money = value => value == null ? '—' : ui.exactArs.format(value);
  const headers = (...labels) => labels.map(name => [name]);
  const qty = value => ui.number.format(value);
  const optionNames = rows => rows.map(row => [row.id,row.name]);

  function tableCard(title, labels, rows, action, empty) {
    const container = ui.element('article', '', 'control-card control-section');
    const header = ui.element('div', '', 'control-heading');
    header.append(ui.element('h2',title));
    if (action) header.append(ui.button(titles[action],() => openForm(action),'control-primary'));
    const table = ui.element('div');
    ui.table(table,headers(...labels),rows,empty);
    container.append(header,table);
    return container;
  }

  function stockMargin(sale) {
    if (sale.items.some(item => item.cost == null)) return null;
    return sale.total - sale.commission - sale.commercial - sale.items.reduce((sum,item) => sum + item.units * item.cost,0);
  }

  function printReceipt(row) {
    const printed = ui.el('financePrintable');
    const parent = [...stock.movements,...stock.sales].find(item => item.id === row.parent);
    const target = ui.element('div');
    ui.table(target,headers('Producto','Lote','Unidades'),
      (parent?.items || []).map(item => [nameOf('products',item.product),item.lot || '—',qty(item.units)]));
    printed.replaceChildren(ui.element('h1','PÜR · Remito interno'),
      ui.element('p','Remito ' + row.id.slice(0,8).toUpperCase() + ' · ' + ui.date(row.date)),
      ui.element('p','Remitente · ' + row.sender), ui.element('p','Destinatario · ' + row.recipient), target,
      ui.element('p','Recibió · ' + (row.receivedBy || '____________________')),
      ui.element('p','Fecha de recepción · ' + (row.receivedDate ? ui.date(row.receivedDate) : '____________________')),
      ui.element('p',row.note));
    printed.hidden = false;
    document.body.dataset.printingStock = 'true';
    window.addEventListener('afterprint', () => {
      printed.hidden = true;
      delete document.body.dataset.printingStock;
      printed.replaceChildren();
    }, { once:true });
    window.print();
  }

  function summary() {
    const result = ui.element('div');
    const grid = ui.element('div','','control-kpis control-stock-metrics');
    const total = stock.balances.reduce((sum,row) => sum + row.units,0);
    const boxes = stock.balances.reduce((sum,row) => {
      const pack = stock.products.find(p => p.id === row.product)?.pack;
      return sum + (pack ? Math.floor(row.units / pack) : 0);
    },0);
    const loose = stock.balances.reduce((sum,row) => {
      const pack = stock.products.find(p => p.id === row.product)?.pack;
      return sum + (pack ? row.units % pack : row.units);
    },0);
    const inStatus = status => stock.balances.reduce((sum,row) =>
      sum + ((stock.locations.find(item => item.id === row.location)?.status || 'available') === status ? row.units : 0),0);
    const inventoryValue = field => {
      let value = 0, partial = false;
      for (const row of stock.balances) {
        const product = stock.products.find(item => item.id === row.product);
        if (product?.[field] == null) partial = true;
        else value += row.units * product[field];
      }
      return money(value) + (partial ? ' *' : '');
    };
    const unitsByProduct = id => stock.balances.reduce((sum,row) => sum + (row.product === id ? row.units : 0),0);
    const monthSales = stock.sales.reduce((sum,row) => sum + (row.date.slice(0,7) === data.today.slice(0,7) ? row.total : 0),0);
    const pending = stock.sales.reduce((sum,row) => sum + row.pending,0);
    const paid = stock.sales.reduce((sum,row) => sum + row.paid,0);
    for (const [label,value] of [
      ['Stock disponible',qty(inStatus('available'))],['Stock propiedad PÜR',qty(total)],
      ['Cajas completas',qty(boxes)],['Unidades sueltas',qty(loose)],['Inventario al costo',inventoryValue('cost')],
      ['Venta potencial',inventoryValue('price')],['Entregado por cobrar',money(pending)],['En consignación',qty(inStatus('consigned'))],
      ['Reservado',qty(inStatus('reserved'))],['En tránsito',qty(inStatus('transit'))],
      ['Ventas de este mes',money(monthSales)],['Dinero cobrado',money(paid)],['Pendiente de cobro',money(pending)],
      ['Stock bajo',qty(stock.products.filter(row => row.minimum > 0 && unitsByProduct(row.id) < row.minimum).length)]
    ]) grid.append(ui.metric(label,value,'','accent'));
    const charts = ui.element('div','','control-chart-grid control-stock-charts');
    const stockTrend = ui.element('div'), flowChart = ui.element('div'), productChart = ui.element('div');
    [['Evolución del stock',stockTrend],['Entradas y salidas',flowChart],['Ventas por producto',productChart]].forEach(([title,chart]) => {
      const card = ui.element('article','','control-card');
      card.append(ui.element('h2',title),chart);
      charts.append(card);
    });
    const byDay = new Map();
    const byProduct = new Map();
    for (const item of [...stock.movements,...stock.sales]) {
      const row = byDay.get(item.date) || { date:item.date, income:0,expense:0 };
      const units = item.items.reduce((sum,line) => sum + line.units,0);
      if (item.to && !item.from) row.income += units;
      if (item.from && !item.to) row.expense += units;
      byDay.set(item.date,row);
      if (item.kind === 'sale') for (const line of item.items) {
        byProduct.set(line.product,(byProduct.get(line.product) || 0) + line.units * line.price);
      }
    }
    const progress = [...byDay.values()].sort((a,b) => a.date.localeCompare(b.date));
    let balance = total - progress.reduce((sum,row) => sum + row.income - row.expense,0);
    ui.chart.timeSeries(stockTrend,progress.map(row => {
      balance += row.income - row.expense;
      return { date:row.date,balance };
    }),'stock','Evolución del stock en unidades');
    ui.chart.timeSeries(flowChart,progress,'stock-flows','Entradas y salidas por día en unidades');
    ui.chart.channels(productChart,[...byProduct].map(([id,amount]) => ({ name:nameOf('products',id),amount })));
    result.append(grid,charts,history(true));
    return result;
  }

  function history(recent = false) {
    let entries = [...stock.history].reverse();
    if (recent) entries = entries.slice(0,12);
    return tableCard(recent ? 'Últimos movimientos' : 'Historial de operaciones',
      ['Fecha','Operación','Detalle','Origen','Destino','Observaciones'],entries.map(row =>
        [ui.date(row.date),titles[row.kind] || row.kind,
          row.items?.map(item => qty(item.units) + ' × ' + nameOf('products',item.product)).join(' · ') ||
            (row.amount ? money(row.amount) : row.recipient || '—'),
          nameOf('locations',row.from),nameOf('locations',row.to),row.note || '—']),null,'Sin registros todavía.');
  }

  function receiptFilePath(id, slot) {
    return '/api/finance/stock/receipts/' + encodeURIComponent(id) + '/' + slot;
  }

  function fileField(label, slot) {
    return field(label,slot,{ type:'file',required:false,attributes:{accept:'.pdf,.jpg,.jpeg,.png,.webp'} });
  }

  async function uploadReceiptFiles(id, files) {
    for (const [slot,file] of files) {
      const response = await fetch(receiptFilePath(id,slot),{ method:'POST', headers:{ 'Content-Type':file.type }, body:file });
      if (!response.ok) {
        if (response.status === 413) throw new Error('El archivo supera 3 MB.');
        const payload = await response.json().catch(() => ({}));
        throw new Error(payload.error || 'Probá con un PDF o una imagen JPG, PNG o WebP.');
      }
    }
  }

  function receiptActions(row) {
    const node = ui.element('div','','control-receipt-actions');
    node.append(ui.button('Imprimir',() => printReceipt(row)));
    if (!data.permissions?.receipt_files) return node;
    node.append(ui.button('Adjuntar',() => openForm('attachments',row)));
    for (const [slot,label] of [['attachment','Descargar adjunto'],['signature','Descargar comprobante']]) {
      if (!row.files?.[slot]) continue;
      const link = ui.element('a',label,'control-button');
      link.href = receiptFilePath(row.id,slot);
      node.append(link);
    }
    return node;
  }

  function render(report = data) {
    data = report;
    stock = report.logistics;
    const target = ui.el('financeStockDetails');
    for (const button of document.querySelectorAll('[data-stock-action]')) button.hidden = !stock;
    ui.el('financeStockActions').hidden = !stock;
    ui.el('financeStockTabs').hidden = !stock;
    if (!stock) {
      target.replaceChildren(tableCard('Existencias por producto',['Producto','Unidades'],
        (report.stock || []).map(row => [[row.name,row.variant].filter(Boolean).join(' · '),qty(row.units)]),
        null,'Sin existencias para mostrar. Activá tu navegador para gestionar Stock y Logística.'));
      return;
    }
    for (const button of document.querySelectorAll('[data-stock-tab]')) button.setAttribute('aria-pressed', String(button.dataset.stockTab === tab));
    if (tab === 'summary') return target.replaceChildren(summary());
    const sections = {
      products: () => tableCard('Productos',['Nombre','Unidades por caja','Costo unitario ARS','Precio de lista ARS','Stock mínimo','Acciones'],
        stock.products.map(row => [row.name,row.pack ? qty(row.pack) : '—',money(row.cost),money(row.price),qty(row.minimum),
          ui.button('Editar',() => openForm('product',row))]),'product'),
      balance: () => tableCard('Existencias',['Producto','Ubicación','Lote','Unidades'],stock.balances.map(row =>
        [nameOf('products',row.product),nameOf('locations',row.location),row.lot || '—',qty(row.units)])),
      locations: () => tableCard('Ubicaciones',['Nombre','Unidades'],stock.locations.map(row =>
        [row.name + (row.archived_at ? ' · Retirado' : ''),qty(stock.balances.reduce((sum,item) => sum + (item.location === row.id ? item.units : 0),0))]),'location'),
      contacts: () => tableCard('Contactos',['Nombre','Tipo','Contacto'],stock.contacts.map(row =>
        [row.name,row.role,row.info || '—']),'contact'),
      sales: () => tableCard('Ventas',['Fecha','Cliente','Vendedor','Total ARS','Cobrado ARS','Pendiente ARS'],[...stock.sales].reverse().map(row =>
        [ui.date(row.date),nameOf('contacts',row.customer),nameOf('contacts',row.seller),money(row.total),money(row.paid),money(row.pending)]),'sale'),
      payments: () => tableCard('Cuentas por cobrar',['Cliente','Vencimiento','Total ARS','Cobrado ARS','Pendiente ARS'],stock.sales.filter(row => row.pending > 0)
        .sort((a,b) => a.due.localeCompare(b.due)).map(row =>
        [nameOf('contacts',row.customer),ui.date(row.due),money(row.total),money(row.paid),money(row.pending)]),'collection'),
      receipts: () => tableCard('Remitos',['Fecha','Remitente','Destinatario','Recibió','Acción'],stock.receipts.map(row =>
        [ui.date(row.date),row.sender,row.recipient,row.receivedBy || '—',receiptActions(row)]),'receipt'),
      history,
      margin: () => tableCard('Rentabilidad de las ventas',['Fecha','Cliente','Ventas ARS','Comisiones ARS','Costos comerciales ARS','Margen ARS'],
        stock.sales.map(row => [ui.date(row.date),nameOf('contacts',row.customer),money(row.total),money(row.commission),money(row.commercial),money(stockMargin(row))]))
    };
    target.replaceChildren(sections[tab]());
  }

  function field(text, name, { type = 'text', value = '', options, required = true, attributes = {} } = {}) {
    const label = ui.element('label',text);
    const input = ui.element(options ? 'select' : type === 'textarea' ? 'textarea' : 'input');
    input.name = name;
    if (options) input.append(new Option('Seleccionar…',''), ...options.map(item =>
      typeof item === 'string' ? new Option(item,item) : new Option(item[1],item[0])));
    else if (type !== 'textarea') input.type = type;
    input.required = required;
    for (const [key, val] of Object.entries(attributes)) input.setAttribute(key,val);
    input.value = value;
    label.append(input);
    return label;
  }

  const nField = (label,name,value='0',required=true,step='.01') =>
    field(label,name,{ type:'number',value,required,attributes:{min:'0',step} });
  const dated = (label,name,value = data.today,required = true,max = data.today) =>
    field(label,name,{type:'date',value,required,attributes:max ? {max} : {}});
  const notes = () => {
    const label = field('Observaciones','note',{ type:'textarea',required:false,attributes:{maxlength:'600',rows:'2'} });
    label.className = 'control-span';
    return label;
  };

  function addItem(target, sale, canRemove) {
    const row = ui.element('div','','control-stock-item' + (sale ? '' : ' control-stock-stock-item'));
    const product = field('Producto','product',{options:optionNames(stock.products)});
    row.append(product,field('Lote','lot',{required:false,attributes:{maxlength:'80'}}),
      nField('Cajas','boxes','0',true,'1'), nField('Unidades','loose','0',true,'1'));
    if (sale) {
      const price = nField('Precio unitario','price','');
      product.querySelector('select').addEventListener('change',event => {
        const priceArs = stock.products.find(item => item.id === event.target.value)?.price;
        const currency = target.closest('form')?.elements.currency.value || 'ars';
        price.querySelector('input').value = priceArs == null ? '' : currency === 'usd' ? (priceArs / data.settings.exchange_rate).toFixed(2) : priceArs;
      });
      row.append(price);
    }
    if (canRemove) row.append(ui.button('Quitar',() => row.remove()));
    target.append(row);
  }

  function openForm(kind, record = null) {
    if (!stock) return;
    const dialog = ui.el('financeStockDialog');
    const body = ui.el('financeStockForm');
    const product = kind === 'product' ? record : null;
    ui.el('financeStockTitle').textContent = product ? 'Editar producto' : kind === 'attachments' ? 'Adjuntar comprobantes' : titles[kind];
    const form = ui.element('form','','control-stock-form');
    let items;
    let blocked = '';
    if (kind === 'product') {
      form.append(field('Nombre','name',{value:product?.name || '',attributes:{maxlength:'120'}}),
        nField('Unidades por caja','pack',product?.pack ?? '1',true,'1'),nField('Costo unitario ARS','cost',product?.cost ?? '',false),
        nField('Precio de lista ARS','price',product?.price ?? '',false),nField('Stock mínimo','minimum',product?.minimum ?? '0',true,'1'));
    } else if (kind === 'location') {
      form.append(field('Nombre','name',{attributes:{maxlength:'120'}}),
        field('Tipo de ubicación','status',{options:[['available','Disponible'],['consigned','Consignación'],['reserved','Reserva'],['transit','En tránsito']],value:'available'}));
    } else if (kind === 'contact') {
      form.append(field('Nombre','name',{attributes:{maxlength:'120'}}),
        field('Tipo','role',{options:[['cliente','Cliente'],['vendedor','Vendedor'],['distribuidor','Distribuidor']]}),
        field('Contacto','info',{required:false,attributes:{maxlength:'600'}}));
    } else if (kind === 'receipt') {
      const parents = [...stock.movements,...stock.sales].map(row => [row.id,ui.date(row.date) + ' · ' + titles[row.kind] + ' · ' + row.id.slice(0,8)]);
      if (!parents.length) blocked = 'Registrá un movimiento de stock o una venta primero.';
      form.append(field('Movimiento o venta asociada','parent',{options:parents}),dated('Fecha','date'),
        field('Remitente','sender',{value:'PÜR Nootropics Co.'}),field('Destinatario','recipient'),
        field('Recibió','receivedBy',{required:false}),dated('Fecha de recepción','receivedDate','',false));
      if (data.permissions?.receipt_files) {
        form.append(fileField('Adjunto','attachment'),fileField('Firma o comprobante de recepción','signature'));
      }
      form.append(notes());
    } else if (kind === 'attachments') {
      form.append(fileField('Adjunto','attachment'),fileField('Firma o comprobante de recepción','signature'));
    } else if (kind === 'collection') {
      const pending = stock.sales.filter(row => row.pending > 0);
      if (!pending.length) blocked = 'Todavía no hay ventas con saldo pendiente.';
      form.append(field('Venta','sale',{options:pending.map(row => [row.id,nameOf('contacts',row.customer) + ' · ' + ui.date(row.date) + ' · ' + money(row.pending)])}),
        dated('Fecha de cobro','date'),nField('Importe cobrado ARS','amount',''),
        field('Medio de pago','method',{options:['Transferencia bancaria','Efectivo','Mercado Pago'],value:'Transferencia bancaria'}),
        field('Caja o cuenta receptora','account',{required:false}),
        field('Canal de ingresos','category',{ options:data.settings.categories.filter(row => row.type === 'income' && row.active).map(row => row.name),required:false }),notes());
    } else {
      const sale = kind === 'sale';
      const locationOptions = optionNames(stock.locations.filter(location => !location.archived_at));
      if (!stock.products.length) blocked = 'Creá un producto en la pestaña Productos antes de registrar stock.';
      const clients = stock.contacts.filter(row => row.role !== 'vendedor');
      if (sale && !clients.length) blocked = 'Creá un cliente en Vendedores & Distribuidores para registrar una venta.';
      form.append(dated(sale ? 'Fecha de venta' : 'Fecha','date'));
      if (!sale) form.append(field('Motivo','reason',{options:reasons[kind],value:reasons[kind][0]}));
      if (kind !== 'in') form.append(field('Ubicación de origen','from',{options:locationOptions,value:'origen'}));
      if (['in','transfer'].includes(kind)) form.append(field('Ubicación de destino','to',{options:locationOptions,value:kind === 'in' ? 'origen' : ''}));
      if (sale) {
        form.append(field('Cliente','customer',{options:optionNames(clients)}),
          field('Vendedor responsable','seller',{options:optionNames(stock.contacts.filter(row => row.role !== 'cliente')),required:false}),
          field('Condición de pago','terms',{options:[[0,'Contado'],[7,'Crédito 7 días'],[15,'Crédito 15 días'],[30,'Crédito 30 días'],[45,'Crédito 45 días'],[60,'Crédito 60 días'],['custom','Vencimiento personalizado']],value:'0'}),
          dated('Vencimiento','due',data.today,true,null),
          field('Moneda de los precios','currency',{options:[['ars','ARS'],['usd','USD']],value:'ars'}),
          nField('Descuento ARS','discount'),nField('Comisión ARS','commission'),
          nField('Costos comerciales ARS','commercial'));
        const setDue = () => {
          if (form.elements.terms.value === 'custom' || !form.elements.date.value) return;
          const value = Date.parse(form.elements.date.value + 'T00:00:00Z');
          form.elements.due.value = new Date(value + Number(form.elements.terms.value) * 86400000).toISOString().slice(0,10);
        };
        form.elements.terms.addEventListener('change',setDue);
        form.elements.date.addEventListener('change',setDue);
      }
      items = ui.element('div','','control-stock-items control-span');
      addItem(items,sale,false);
      form.append(items);
      const add = ui.button('Agregar otro producto',() => addItem(items,sale,true));
      add.classList.add('control-span');
      form.append(add,notes());
    }
    const error = ui.element('p',blocked,'control-error control-span');
    error.setAttribute('role','alert');
    error.hidden = !blocked;
    const actions = ui.element('div','','control-form-actions control-span');
    const submit = ui.element('button','Confirmar','control-primary');
    submit.type = 'submit';
    submit.disabled = Boolean(blocked);
    actions.append(ui.button('Cancelar',() => dialog.close()),submit);
    form.append(error,actions);
    const id = record?.id && kind === 'attachments' ? record.id : crypto.randomUUID();
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (submit.disabled) return;
      submit.disabled = true;
      error.hidden = true;
      const fields = new FormData(form);
      const files = ['attachment','signature'].map(slot => [slot,fields.get(slot)])
        .filter(([,file]) => file?.size);
      fields.delete('attachment');
      fields.delete('signature');
      const values = Object.fromEntries(fields);
      for (const key of ['cost','price','pack','minimum','amount','discount','commission','commercial']) {
        if (key in values) values[key] = values[key] === '' ? null : Number(values[key]);
      }
      if (items) values.items = [...items.children].map(row => Object.fromEntries(
        [...row.querySelectorAll('input,select')].map(input => [input.name,input.type === 'number' ? input.valueAsNumber : input.value])));
      try {
        if (files.some(([,file]) => file.size > 3 * 1024 * 1024)) throw new Error('Cada archivo admite hasta 3 MB.');
        if (kind === 'attachments' && !files.length) throw new Error('Seleccioná al menos un archivo.');
        if (kind !== 'attachments') await ui.editApi('stock','POST',{id,kind,...values,productId:product?.id});
        if (kind === 'receipt' || kind === 'attachments') {
          try { await uploadReceiptFiles(id,files); }
          catch (failure) { await ui.load(); throw failure; }
        }
        dialog.close();
        ui.toast('Operación guardada.');
        await ui.load();
      } catch (failure) {
        error.textContent = failure.message;
        error.hidden = false;
      } finally { submit.disabled = false; }
    });
    body.replaceChildren(form);
    dialog.showModal();
  }

  function mount(helpers) {
    ui = helpers;
    ui.el('financeStockClose').addEventListener('click', () => ui.el('financeStockDialog').close());
    for (const node of document.querySelectorAll('[data-stock-action]')) node.addEventListener('click', () => openForm(node.dataset.stockAction));
    for (const node of document.querySelectorAll('[data-stock-tab]')) node.addEventListener('click', () => {
      tab = node.dataset.stockTab;
      if (data) render();
    });
  }
  window.PurFinanceStock = { mount, render };
})();
