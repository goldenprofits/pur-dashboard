(() => {
  const ns = 'http://www.w3.org/2000/svg';
  const palette = ['#70c986','#f3d250','#6ccbdc','#cc7777','#aa90dd','#ed9e65','#77b6ee','#c9a97e','#85cebd','#da88ae'];
  const currency = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 });
  const compact = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1 });
  const shortDate = new Intl.DateTimeFormat('es-AR', { day: '2-digit', month: 'short', timeZone: 'UTC' });

  function svg(tag, attrs = {}, text = '') {
    const element = document.createElementNS(ns, tag);
    for (const [name, value] of Object.entries(attrs)) element.setAttribute(name, value);
    if (text) element.textContent = text;
    return element;
  }

  function html(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
  }

  function frame(target, label, width, height) {
    const wrap = html('div', 'control-chart-wrap');
    const chart = svg('svg', { viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': label });
    const tooltip = html('div', 'control-chart-tooltip');
    tooltip.hidden = true;
    wrap.append(chart, tooltip);
    target.replaceChildren(wrap);
    return { wrap, chart, tooltip };
  }

  function empty(target, message = 'Sin datos para este período') {
    target.replaceChildren(html('p', 'control-chart-empty', message));
  }

  function timeSeries(target, rows, mode, label) {
    const width = 560, height = 255, left = 64, right = 552, top = 10, bottom = 230;
    const units = mode === 'stock' || mode === 'stock-flows';
    const bars = ['flows','weekly','stock-flows'].includes(mode);
    const line = !['flows','stock-flows'].includes(mode);
    const balance = mode === 'projection' || mode === 'stock';
    const valueOf = row => balance ? row.balance : row.income - row.expense;
    const formatValue = value => units ? compact.format(value) : currency.format(value);
    const lower = Math.min(0, ...(line ? rows.map(valueOf) : []));
    const upper = Math.max(1, ...(bars ? rows.flatMap(row => [row.income, row.expense]) : []),
      ...(line ? rows.map(valueOf) : []));
    const raw = (upper - lower) / 4;
    const magnitude = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].find(value => value >= raw / magnitude) * magnitude;
    const min = Math.floor(lower / step) * step, max = Math.ceil(upper / step) * step;
    const xStep = (right - left) / Math.max(1, rows.length);
    const x = i => left + (i + .5) * xStep;
    const y = value => bottom - (value - min) * (bottom - top) / (max - min);
    const { wrap, chart, tooltip } = frame(target, label, width, height);

    if (!rows.length) {
      chart.append(svg('rect', { x: left, y: top, width: right - left, height: bottom - top, fill: 'none', class: 'chart-gridline' }));
      wrap.append(html('p', 'control-chart-legend', 'Sin datos para este período'));
      return;
    }
    for (let value = min; value <= max + step / 10; value += step) {
      const pos = y(value);
      chart.append(svg('line', { x1: left, x2: right, y1: pos, y2: pos, class: 'chart-gridline' }));
      const tick = Math.abs(value) >= 1000 ? (units ? '' : '$') + compact.format(value / 1000) + 'k' : formatValue(value);
      chart.append(svg('text', { x: left - 6, y: pos + 4, 'text-anchor': 'end' }, tick));
    }
    chart.append(svg('line', { x1: left, x2: left, y1: top, y2: bottom, class: 'chart-axis' }),
      svg('line', { x1: left, x2: right, y1: bottom, y2: bottom, class: 'chart-axis' }));

    const tickCount = Math.min(rows.length, 7);
    const labelOf = row => row.label || shortDate.format(new Date((row.date.length === 7 ? row.date + '-01' : row.date) + 'T00:00:00Z'));
    for (let tick = 0; tick < tickCount; tick++) {
      const index = tickCount === 1 ? 0 : Math.round(tick * (rows.length - 1) / (tickCount - 1));
      const pos = x(index);
      chart.append(svg('line', { x1: pos, x2: pos, y1: top, y2: bottom, class: 'chart-gridline' }),
        svg('text', { x: Math.min(right - 18, Math.max(left + 15, pos)), y: bottom + 15, 'text-anchor': 'middle' }, labelOf(rows[index])));
    }
    if (bars) {
      const barWidth = Math.min(18, Math.max(.6, xStep * .34));
      rows.forEach((row, index) => {
        for (const [kind, offset] of [['income', -barWidth], ['expense', 0]]) {
          const value = row[kind];
          if (value > 0) chart.append(svg('rect', { x: x(index) + offset, y: y(value), width: barWidth,
            height: y(0) - y(value), rx: Math.min(2, barWidth / 2), class: 'chart-' + kind }));
        }
      });
    }
    if (line) {
      chart.append(svg('polyline', { points: rows.map((row, index) => x(index) + ',' + y(valueOf(row))).join(' '), class: 'chart-line' }));
      if (rows.length < 15) rows.forEach((row, index) =>
        chart.append(svg('circle', { cx: x(index), cy: y(valueOf(row)), r: 3, class: 'chart-dot' })));
    }
    const marker = svg('line', { y1: top, y2: bottom, class: 'chart-marker', visibility: 'hidden' });
    chart.append(marker);
    const hover = svg('rect', { x: left, y: top, width: right - left, height: bottom - top, class: 'chart-hover' });
    const show = index => {
      const row = rows[index];
      const partial = row.missing?.income.ars || row.missing?.expense.ars;
      const values = [labelOf(row),
        ...(bars ? [(units ? 'Entradas  ' : 'Ingresos  ') + formatValue(row.income), (units ? 'Salidas  ' : 'Gastos  ') + formatValue(row.expense)] : []),
        ...(line ? [(mode === 'stock' ? 'Stock  ' : mode === 'projection' ? 'Capital  ' : 'Margen  ') + formatValue(valueOf(row))] : []),
        ...(partial ? ['Importes registrados · parcial'] : [])];
      tooltip.textContent = values.join('\n');
      tooltip.hidden = false;
      marker.setAttribute('x1', x(index));
      marker.setAttribute('x2', x(index));
      marker.setAttribute('visibility','visible');
    };
    const hide = () => { tooltip.hidden = true; marker.setAttribute('visibility','hidden'); };
    hover.addEventListener('pointermove', event => {
      const box = hover.getBoundingClientRect();
      show(Math.max(0, Math.min(rows.length - 1, Math.floor((event.clientX - box.left) / box.width * rows.length))));
    });
    hover.addEventListener('pointerleave', hide);
    chart.append(hover);
    chart.setAttribute('tabindex', '0');
    let index = 0;
    chart.addEventListener('focus', () => show(index));
    chart.addEventListener('blur', hide);
    chart.addEventListener('keydown', event => {
      if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
      event.preventDefault();
      index = Math.min(rows.length - 1, Math.max(0, index + (event.key === 'ArrowRight' ? 1 : -1)));
      show(index);
    });
    const legend = html('p', 'control-chart-legend');
    for (const [text, tone] of [...(bars ? [[units ? 'Entradas' : 'Ingresos','income'],[units ? 'Salidas' : 'Gastos','expense']] : []),
      ...(line ? [[mode === 'stock' ? 'Stock' : mode === 'projection' ? 'Capital proyectado' : 'Margen','accent']] : [])]) {
      const item = html('span', 'tone-' + tone);
      item.append(html('i'), document.createTextNode(text));
      legend.append(item);
    }
    wrap.append(legend);
  }

  function donut(target, items) {
    const rows = items.filter(row => row.amount > 0);
    if (!rows.length) return empty(target);
    const total = rows.reduce((sum,row) => sum + row.amount, 0);
    const wrap = html('div','control-donut');
    const chart = svg('svg', { viewBox: '0 0 220 220', role: 'img', 'aria-label': 'Distribución de gastos en pesos' });
    const list = html('ul','control-donut-list');
    const center = svg('text', { x: 110, y: 112, 'text-anchor': 'middle', 'dominant-baseline': 'middle' }, currency.format(total));
    const radius = 74, circumference = 2 * Math.PI * radius;
    let offset = 0;
    rows.forEach((row, index) => {
      const length = row.amount / total * circumference;
      const color = palette[index % palette.length];
      const ring = svg('circle', { cx: 110, cy: 110, r: radius, fill: 'none', stroke: color, 'stroke-width': 27,
        'stroke-dasharray': `${Math.max(.2, length - (rows.length > 1 ? 1.5 : 0))} ${circumference}`,
        'stroke-dashoffset': -offset, transform: 'rotate(-90 110 110)' });
      ring.append(svg('title', {}, row.name + ' · ' + currency.format(row.amount)));
      offset += length;
      chart.append(ring);
      const item = html('li');
      const key = html('button','', row.name);
      key.type = 'button';
      key.title = currency.format(row.amount) + ' · ' + compact.format(row.amount / total * 100) + '%';
      const colorDot = svg('svg', { width: 10, height: 10, viewBox: '0 0 10 10', 'aria-hidden': 'true' });
      colorDot.append(svg('circle', { cx: 4, cy: 4, r: 4, fill: color }));
      key.prepend(colorDot, ' ');
      const show = () => { center.textContent = currency.format(row.amount); ring.setAttribute('stroke-width', '35'); };
      const reset = () => { center.textContent = currency.format(total); ring.setAttribute('stroke-width', '27'); };
      key.addEventListener('focus', show);
      key.addEventListener('pointerenter', show);
      key.addEventListener('blur', reset);
      key.addEventListener('pointerleave', reset);
      key.addEventListener('click', show);
      ring.addEventListener('pointerenter', show);
      ring.addEventListener('pointerleave', reset);
      item.append(key);
      list.append(item);
    });
    chart.append(center);
    wrap.append(chart, list);
    target.replaceChildren(wrap);
  }

  function channels(target, items) {
    const rows = items.filter(row => row.amount > 0);
    if (!rows.length) return empty(target);
    const left = 124, right = 547, max = Math.max(...rows.map(row => row.amount));
    const rowHeight = 43, top = 12, height = Math.max(250, top + rows.length * rowHeight + 27);
    const { chart, tooltip } = frame(target,'Ingresos por canal en pesos',560,height);
    for (let tick = 0; tick <= 4; tick++) {
      const pos = left + (right - left) * tick / 4;
      chart.append(svg('line', { x1: pos, x2: pos, y1: top, y2: height - 22, class: 'chart-gridline' }));
      chart.append(svg('text', { x: pos, y: height - 5, 'text-anchor': tick === 4 ? 'end' : 'middle' },
        '$' + compact.format(max * tick / 4 / 1000) + 'k'));
    }
    rows.forEach((row, index) => {
      const pos = top + index * rowHeight;
      const text = row.name.length > 19 ? row.name.slice(0,18) + '…' : row.name;
      chart.append(svg('text', { x: left - 7, y: pos + 22, 'text-anchor': 'end' }, text));
      const bar = svg('rect', { x: left, y: pos + 4, width: (right - left) * row.amount / max, height: 28,
        rx: 4, fill: palette[index % palette.length], tabindex: '0', 'aria-label': row.name + ' ' + currency.format(row.amount) });
      const show = () => { tooltip.hidden = false; tooltip.textContent = row.name + ' · ' + currency.format(row.amount); };
      const hide = () => { tooltip.hidden = true; };
      bar.addEventListener('pointerenter', show);
      bar.addEventListener('focus', show);
      bar.addEventListener('pointerleave', hide);
      bar.addEventListener('blur', hide);
      chart.append(bar);
    });
  }

  window.PurFinanceCharts = { timeSeries, donut, channels, empty };
})();
