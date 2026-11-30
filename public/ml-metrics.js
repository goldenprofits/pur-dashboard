(() => {
  const valid = n => typeof n === 'number' && Number.isFinite(n);
  const escape = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
  const paths = {
    market:'<path d="M3 8h18l-2-5H5L3 8Z"/><path d="M4 8v12h16V8M9 20v-7h6v7M3 8c0 4 4 4 4 0 0 4 5 4 5 0 0 4 5 4 5 0 0 4 4 4 4 0"/>',
    ads:'<path d="m3 10 15-6v16L3 14v-4ZM7 16l1 5h4l-2-4M21 9v6"/>',
    layers:'<path d="m12 3 10 5-10 5L2 8l10-5ZM2 12l10 5 10-5M2 16l10 5 10-5"/>',
    conversion:'<path d="M4 5h16l-6 7v7l-4 2v-9L4 5Z"/>',
    margin:'<path d="M4 20V4M4 20h17M8 15l4-5 4 3 5-7M17 6h4v4"/>',
    arrow:'<path d="M4 12h16m-6-6 6 6-6 6"/>',
    plus:'<path d="M12 5v14M5 12h14"/>',
    chevron:'<path d="m8 5 7 7-7 7"/>'
  };
  const icon = name => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || paths.ads}</svg>`;
  const width = (n, total) => valid(n) && valid(total) && total > 0 ? Math.max(0,Math.min(100,n/total*100)) : 0;

  window.renderMLMetricsState = (host, error) => {
    if (!host) return;
    window.DashboardLayout?.prepare(host,error||'Actualizando el período seleccionado…');
    host.setAttribute('aria-busy', error ? 'false' : 'true');
    host.innerHTML = `<div class="ml-metrics-heading"><span class="ml-market-icon">${icon('market')}</span><div><h2>Mercado Libre · métricas y publicidad</h2><p role="status">${escape(error || 'Consultando el período seleccionado…')}</p></div></div>${error ? '' : '<div class="ml-vitals-grid ml-skeleton" aria-hidden="true">' + '<div><i></i><b></b><i></i></div>'.repeat(4) + '</div>'}`;
    window.DashboardLayout?.refresh();
  };

  window.renderMLMetrics = (host, data, options = {}) => {
    if (!host) return;
    window.DashboardLayout?.prepare(host);
    const p = data?.performance;
    if (!p) return window.renderMLMetricsState(host, 'Las métricas de este período todavía no están disponibles.');
    const a = p.advertising || {}, s = data.summary || {}, campaigns = p.campaigns || [];
    const opened = new Set([...host.querySelectorAll('details[open][data-ml-detail]')].map(d => d.dataset.mlDetail));
    const open = key => opened.has(key) ? ' open' : '';
    const money = options.money || (n => new Intl.NumberFormat('es-AR', { style:'currency', currency:'ARS', maximumFractionDigits:2 }).format(n));
    const format = (value, type = 'number') => !valid(value) ? 'Pendiente'
      : type === 'money' ? money(value)
      : type === 'percent' ? value.toLocaleString('es-AR', { maximumFractionDigits:2 }) + '%'
      : type === 'ratio' ? value.toLocaleString('es-AR', { maximumFractionDigits:2 }) + 'x'
      : value.toLocaleString('es-AR', { maximumFractionDigits:2 });
    const card = ([label,value,type,note]) => `<article class="ml-metric"><div><p>${escape(label)}</p><small>${escape(note || '')}</small></div><strong${valid(value) && value < 0 ? ' class="ml-metric-negative"' : ''}>${escape(format(value,type))}</strong></article>`;
    const group = (title,cards) => `<section class="ml-metric-group"><h3>${escape(title)}</h3><div class="ml-metric-grid">${cards.map(card).join('')}</div></section>`;
    const start = data.date_from || data.from, end = data.date_to || data.to;
    const localDate = value => value ? value.slice(0,10).split('-').reverse().join('/') : '—';
    const fetched = new Date(data.fetched_at);
    const time = Number.isFinite(fetched.getTime()) ? fetched.toLocaleTimeString('es-AR', { hour:'2-digit', minute:'2-digit', hour12:false, timeZone:'America/Argentina/Cordoba' }) : 'Pendiente';
    const active = campaigns.filter(c => c.status === 'active');
    const target = active.length && active.every(c => valid(c.roas_target) && c.roas_target > 0 && c.roas_target === active[0].roas_target) ? active[0].roas_target : null;
    const vital = (label,value,type,note,glyph,tone,meter) => `<article class="ml-vital ml-tone-${tone}"><div class="ml-vital-label"><span class="ml-vital-icon">${icon(glyph)}</span><p>${escape(label)}</p></div><strong class="${valid(value) && value < 0 ? 'ml-metric-negative' : ''}">${escape(format(value,type))}</strong><small>${escape(note)}</small>${meter ? `<div class="ml-mini-track" aria-hidden="true"><span style="width:${width(value,meter)}%"></span></div>` : ''}</article>`;
    const costValue = (value, percentage) => valid(value) ? value : valid(percentage) && valid(p.revenue) ? p.revenue*percentage/100 : null;
    const costs = [
      {label:'Publicidad',value:a.spend,color:'var(--ml-purple)'},
      {label:'Comisiones',value:costValue(s.fees ?? s.comisiones_ml,p.fees_pct),color:'var(--ml-blue)'},
      {label:'Mercadería',value:costValue(s.cogs ?? s.cogs_calculado,p.cogs_pct),color:'var(--ml-market)'},
      {label:'Envíos',value:costValue(s.shipping ?? s.shipping_cost,p.shipping_pct),color:'var(--ml-teal)'},
      {label:'Otros gastos',value:costValue(s.extra,p.extra_pct),color:'var(--ml-muted)'}
    ];
    const costsKnown = valid(p.costs) && costs.every(c => valid(c.value) && c.value >= 0);
    const circumference = 2*Math.PI*48;
    let offset = 0;
    const arcs = costsKnown && p.costs > 0 ? costs.map(c => {
      const length = c.value/p.costs*circumference;
      const arc = `<circle class="ml-donut-arc" cx="64" cy="64" r="48" stroke="${c.color}" stroke-dasharray="${length} ${circumference}" stroke-dashoffset="${-offset}"/>`;
      offset += length; return arc;
    }).join('') : '';
    const costChart = `<svg viewBox="0 0 128 128" class="ml-donut" role="img" aria-label="${escape(costsKnown ? `Costos totales ${format(p.costs,'money')}. ${costs.map(c => `${c.label}: ${format(c.value,'money')}`).join('. ')}` : 'Distribución de costos pendiente por datos faltantes')}"><circle class="ml-donut-base" cx="64" cy="64" r="48"/>${arcs}<text x="64" y="59" class="ml-donut-label">Costos totales</text><text x="64" y="76" class="ml-donut-value">${escape(format(costsKnown ? p.costs : null,'money'))}</text></svg>`;
    const stage = (label,value) => `<div class="ml-flow-stage"><strong>${escape(format(value))}</strong><span>${escape(label)}</span></div>`;
    const connector = (value,label) => `<div class="ml-flow-connector">${icon('arrow')}<small>${escape(format(value,'percent'))}</small>${label ? `<span>${escape(label)}</span>` : ''}</div>`;
    const activity = c => c.status === 'active' || [c.performance?.spend,c.performance?.revenue,c.performance?.clicks,c.performance?.impressions].some(v => v !== 0);
    const visibleCampaigns = campaigns.filter(activity), otherCampaigns = campaigns.filter(c => !activity(c));
    const maxCampaignValue = Math.max(1,...campaigns.flatMap(c => [c.performance?.spend,c.performance?.revenue]).filter(valid));
    const bar = (label,value,tone) => `<div class="ml-campaign-bar"><div><span>${escape(label)}</span><strong>${escape(format(value,'money'))}</strong></div><div class="ml-bar-track" aria-hidden="true"><span class="ml-bar-${tone}" style="width:${width(value,maxCampaignValue)}%"></span></div></div>`;
    const campaignCard = c => {
      const m = c.performance || {};
      const hasGoal = valid(c.roas_target) && c.roas_target > 0 && valid(m.roas);
      const status = c.status === 'active' ? 'Activa' : c.status === 'paused' ? 'Pausada' : c.status || 'Estado pendiente';
      return `<article class="ml-campaign-card" data-layout-key="campaign-${escape(c.id)}"><div class="ml-campaign-heading"><h4>${escape(c.name)}</h4><span class="ml-status ${c.status === 'active' ? 'ml-status-active' : ''}">${escape(status)}</span></div><div class="ml-campaign-roas"><div><span>ROAS publicitario</span><strong>${escape(format(m.roas,'ratio'))}</strong></div><p>Objetivo <b>${escape(format(c.roas_target,'ratio'))}</b></p></div><div class="ml-goal-track" aria-hidden="true"><span style="width:${hasGoal ? width(m.roas,c.roas_target) : 0}%"></span></div>${bar('Gasto en Ads',m.spend,'spend')}${bar('Ingresos atribuidos',m.revenue,'revenue')}<div class="ml-campaign-stats"><div><strong>${escape(format(m.clicks))}</strong><span>Clics</span></div><div><strong>${escape(format(m.sales))}</strong><span>Ventas Ads</span></div><div><strong>${escape(format(m.cvr,'percent'))}</strong><span>Conversión Ads</span></div></div><p class="ml-campaign-budget">Promedio configurado <strong>${escape(format(c.daily_budget,'money'))} / día</strong></p></article>`;
    };
    const tableRows = campaigns.map(c => {
      const m = c.performance || {};
      const cells = [[c.daily_budget,'money'],[c.roas_target,'ratio'],[m.spend,'money'],[m.revenue,'money'],[m.roas,'ratio'],[m.acos,'percent'],[m.clicks,'number'],[m.ctr,'percent'],[m.cvr,'percent'],[m.cpc,'money'],[m.cpa,'money'],[c.top_impression_share,'percent'],[c.lost_impression_share_by_ad_rank,'percent'],[c.lost_impression_share_by_budget,'percent']];
      return `<tr><th scope="row">${escape(c.name)}<small>${escape(c.status === 'active' ? 'Activa' : c.status === 'paused' ? 'Pausada' : c.status)}</small></th>${cells.map(([v,t]) => `<td>${escape(format(v,t))}</td>`).join('')}</tr>`;
    }).join('');
    host.innerHTML = `<div class="ml-metrics-heading"><span class="ml-market-icon">${icon('market')}</span><div><h2>Mercado Libre · métricas y publicidad</h2><p>${escape(localDate(start))} al ${escape(localDate(end))} · actualizado ${escape(time)} UTC−03${data.includes_today ? ' · hoy parcial' : ''}</p></div><a href="/mercadolibre">Ver detalle ${icon('arrow')}</a></div>
      <div class="ml-vitals-grid">
        ${vital('ROAS de publicidad',a.roas,'ratio',target ? `Objetivo configurado ${format(target,'ratio')}` : 'Ingresos atribuidos / gasto Ads','ads','purple',target)}
        ${vital('ROAS total ML',p.roas_total,'ratio','Incluye las ventas orgánicas del canal','layers','blue')}
        ${vital('Conversión de visitas estimada',p.visit_conversion,'percent','Órdenes pagadas / visitas a publicaciones','conversion','teal',100)}
        ${vital('Margen después de Ads',p.margin,'percent','Margen operativo · antes de impuestos','margin','market',100)}
      </div>
      ${!data.traffic?.available ? `<p class="ml-metric-notice">Visitas y conversión pendientes: ${escape(data.traffic?.error || 'Mercado Libre todavía no informó estos datos.')}</p>` : ''}
      ${(s.missing || []).length ? `<p class="ml-metric-notice">${s.missing.map(escape).join(' ')}</p>` : ''}
      <div class="ml-visual-grid">
        <section class="ml-visual-card"><div class="ml-visual-heading"><span class="ml-vital-icon ml-tone-market">${icon('margin')}</span><div><h3>Ventas, costos y resultado</h3><p>Lo que queda después de la publicidad</p></div></div><div class="ml-sales-total"><span>Ventas totales</span><strong>${escape(format(p.revenue,'money'))}</strong></div><div class="ml-cost-layout">${costChart}<ul class="ml-cost-legend">${costs.map(c => `<li><span><i style="background:${c.color}"></i>${escape(c.label)}</span><strong>${escape(format(c.value,'money'))}</strong></li>`).join('')}</ul></div><div class="ml-result-strip ${!valid(p.profit) ? 'is-pending' : p.profit < 0 ? 'is-negative' : ''}"><div><span>Resultado después de Ads</span><strong>${escape(format(p.profit,'money'))}</strong></div><span class="ml-result-margin">${escape(format(p.margin,'percent'))}<small>de margen</small></span></div><p class="ml-chart-footnote">Costos sobre ventas: ${escape(format(p.costs_pct,'percent'))}. Antes de impuestos, Full y gastos no cargados.</p></section>
        <section class="ml-visual-card"><div class="ml-visual-heading"><span class="ml-vital-icon ml-tone-teal">${icon('conversion')}</span><div><h3>Cómo convierte Mercado Libre</h3><p>Visitas y publicidad, con sus propias métricas</p></div></div><div class="ml-flow-label">Visitas a tus publicaciones</div><div class="ml-flow ml-flow-visits">${stage('Visitas',p.visits)}${connector(p.visit_conversion,'estimada')}${stage('Órdenes pagadas',p.orders)}</div><div class="ml-flow-label">Recorrido de los anuncios</div><div class="ml-flow ml-flow-ads">${stage('Impresiones',a.impressions)}${connector(a.ctr,'CTR')}${stage('Clics',a.clicks)}${connector(a.cvr,'conversión')}${stage('Ventas Ads',a.sales)}</div><div class="ml-efficiency-metrics">${[['Costo por clic',a.cpc,'money'],['Costo por venta Ads',a.cpa,'money'],['ACOS',a.acos,'percent'],['TACOS',p.tacos,'percent']].map(([label,value,type]) => `<div><span>${escape(label)}</span><strong>${escape(format(value,type))}</strong></div>`).join('')}</div><p class="ml-chart-footnote">Visitas no únicas. Las ventas Ads son productos atribuidos; no equivalen necesariamente a órdenes.</p></section>
      </div>
      <section class="ml-campaign-section"><div class="ml-section-heading"><div><h3>Resultados por campaña</h3><p>Ingresos atribuidos ya incluidos en las ventas totales.</p></div><span class="ml-section-tag">${escape(format(p.active_campaigns))} ${p.active_campaigns === 1 ? 'activa' : 'activas'}</span></div><div class="ml-campaign-grid">${visibleCampaigns.map(campaignCard).join('') || '<p class="ml-empty">Sin campañas con actividad en este período.</p>'}</div>${otherCampaigns.length ? `<details class="ml-metrics-disclosure" data-ml-detail="inactive"${open('inactive')}><summary>Otras campañas sin actividad <span>${otherCampaigns.length}</span>${icon('chevron')}</summary><div class="ml-campaign-grid">${otherCampaigns.map(campaignCard).join('')}</div></details>` : ''}</section>
      <details class="ml-metrics-disclosure" data-ml-detail="metrics"${open('metrics')}><summary>Ver todas las métricas <span>Ventas, publicidad y rentabilidad</span>${icon('chevron')}</summary><div class="ml-all-metrics">
      ${group('Ventas y visitas',[
        ['Ventas totales',p.revenue,'money','Órdenes pagadas, descontando devoluciones'],
        ['Visitas a publicaciones',p.visits,'number','Visitas; no personas únicas'],
        ['Órdenes pagadas',p.orders,'number','Canceladas excluidas'],
        ['Unidades vendidas',p.units,'number','Puede haber varias unidades por orden'],
        ['Ticket promedio',p.avg_ticket,'money','Ventas / órdenes pagadas'],
        ['Unidades por orden',p.units_per_order,'number','Unidades / órdenes pagadas'],
        ['Visitas por orden',p.visits_per_order,'number','Visitas / órdenes pagadas'],
        ['Ingreso por visita',p.revenue_per_visit,'money','Ventas / visitas']
      ])}
      ${group('Publicidad y conversión',[
        ['Gasto en publicidad',a.spend,'money','Gasto efectivo del período'],
        ['Ingresos por Ads',a.revenue,'money','Ya incluidos en ventas totales'],
        ['Impresiones',a.impressions,'number','Veces que se mostraron los anuncios'],
        ['Clics',a.clicks,'number','Entradas desde anuncios; no personas únicas'],
        ['CTR',a.ctr,'percent','Clics / impresiones'],
        ['Costo por clic',a.cpc,'money','Gasto Ads / clics'],
        ['Costo por mil impresiones',a.cpm,'money','Gasto Ads / impresiones × 1.000'],
        ['Conversión de clics Ads',a.cvr,'percent','Ventas atribuidas / clics; puede actualizarse con demora'],
        ['Costo por venta Ads',a.cpa,'money','Gasto Ads / ventas atribuidas'],
        ['ACOS',a.acos,'percent','Gasto Ads / ingresos atribuidos'],
        ['TACOS',p.tacos,'percent','Gasto Ads / todas las ventas ML'],
        ['Ads por orden del canal',p.ad_spend_per_order,'money','Gasto Ads / todas las órdenes pagadas'],
        ['Ventas atribuidas',a.sales,'number','Productos distintos vendidos según atribución Ads'],
        ['Unidades atribuidas',a.units,'number','Unidades directas + indirectas atribuidas']
      ])}
      ${group('Ganancia, margen y costos',[
        ['Resultado operativo',p.profit,'money','Después de Ads y costos cargados'],
        ['Ganancia por orden',p.profit_per_order,'money','Resultado operativo / órdenes pagadas'],
        ['Ganancia por unidad',p.profit_per_unit,'money','Resultado operativo / unidades'],
        ['Ganancia por visita',p.profit_per_visit,'money','Resultado operativo / visitas'],
        ['Resultado antes de Ads',p.before_ads,'money','Resultado operativo + gasto Ads'],
        ['Margen antes de Ads',p.before_ads_margin,'percent','Resultado antes de Ads / ventas'],
        ['ROI operativo',p.roi,'percent','Resultado operativo / costos descontados'],
        ['ROAS de equilibrio estimado',p.break_even_roas,'ratio','Según el margen del mix vendido; no es un objetivo automático'],
        ['Comisiones / ventas',p.fees_pct,'percent','Comisiones reales sobre ingresos'],
        ['Mercadería / ventas',p.cogs_pct,'percent','Costo de productos sobre ingresos'],
        ['Envíos / ventas',p.shipping_pct,'percent','Envío a cargo del vendedor sobre ingresos'],
        ['Otros gastos / ventas',p.extra_pct,'percent','Solo gastos cargados para este período'],
        ['Costo total / ventas',p.costs_pct,'percent','Incluye publicidad y costos descontados'],
        ['Tasa de cancelación',p.cancellation_rate,'percent','Órdenes canceladas / total de órdenes'],
        ['Importe devuelto / ventas',p.refunds_pct,'percent','Devoluciones registradas / ventas brutas'],
        ['Presupuesto diario activo',p.daily_budget,'money','Promedio configurado actual; no es gasto histórico']
      ])}

      </div></details>
      <details class="ml-metrics-disclosure" data-ml-detail="campaigns"${open('campaigns')}><summary>Comparar métricas de campañas <span>Costos, conversión y competitividad</span>${icon('chevron')}</summary><p class="ml-metrics-caption">Estado y presupuesto actuales; resultados del período seleccionado. El presupuesto es un promedio configurado, no dinero gastado.</p><div class="ml-metrics-table" tabindex="0" role="region" aria-label="Comparativo completo de campañas"><table><thead><tr><th scope="col">Campaña / estado</th><th scope="col">Presupuesto diario</th><th scope="col">ROAS objetivo</th><th scope="col">Gasto</th><th scope="col">Ingresos Ads</th><th scope="col">ROAS</th><th scope="col">ACOS</th><th scope="col">Clics</th><th scope="col">CTR</th><th scope="col">Conversión Ads</th><th scope="col">CPC</th><th scope="col">Costo por venta</th><th scope="col">Imp. ganadas</th><th scope="col">Perdidas por ranking</th><th scope="col">Perdidas por presupuesto</th></tr></thead><tbody>${tableRows || '<tr><td colspan="15">Sin campañas disponibles.</td></tr>'}</tbody></table></div></details>
      <details class="ml-metrics-disclosure" data-ml-detail="notes"${open('notes')}><summary>Cómo leer estos datos ${icon('chevron')}</summary><div class="ml-metrics-notes"><p>${escape(p.scope)}</p><p>${escape(p.traffic_note)}</p><p>${escape(p.attribution_note)} El ROAS total ML incluye ventas orgánicas: no demuestra que todas las ventas sean causadas por los anuncios. ROAS y ROI son métricas distintas.</p><p>“Pendiente” indica que falta un dato o que el denominador es cero. Los costos vigentes de mercadería se aplican al período consultado.</p></div></details>`;
    host.setAttribute('aria-busy','false');
    window.DashboardLayout?.refresh(host);
  };
})();
