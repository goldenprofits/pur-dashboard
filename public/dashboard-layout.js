(() => {
  'use strict';
  const Model=window.PurLayoutState, STORAGE='pur.dashboard.layout.v1';
  if(!Model)return;
  const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const slug=s=>String(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
  const icons={grip:'<circle cx="8" cy="5" r="1"/><circle cx="16" cy="5" r="1"/><circle cx="8" cy="12" r="1"/><circle cx="16" cy="12" r="1"/><circle cx="8" cy="19" r="1"/><circle cx="16" cy="19" r="1"/>',up:'<path d="m6 14 6-6 6 6"/>',down:'<path d="m6 10 6 6 6-6"/>',hide:'<path d="m3 3 18 18M10 10a3 3 0 0 0 4 4M9 5c5-1 9 2 13 7a24 24 0 0 1-5 5M6 6a24 24 0 0 0-4 6c4 6 8 8 13 7"/>',pin:'<path d="m9 3 12 12-5 1-4 5-2-7-7-2 5-4 1-5ZM10 14l-7 7"/>',close:'<path d="m6 6 12 12M6 18 18 6"/>'};
  const icon=name=>`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]||icons.grip}</svg>`;
  let state;try{state=Model.read(localStorage.getItem(STORAGE));}catch{state=Model.defaults();}
  const items=new Map(),groups=new Map(),sortables=new Map(),history=[];
  const busy=new Set();let editing=false,refreshing=false,tab='card',initialized=false;
  const definitions=[
    ['#dashboardContent','main','section','Bloques del panel'],
    ['#pinnedCards','pinned-cards','card','Inicio · tarjetas'],['#pinnedWidgets','pinned-widgets','widget','Inicio · gráficos y tablas'],
    ['#salesKpis','sales-kpis','card','Ventas generales'],
    ['#profitSection .profit-grid--costs','profit-costs','card','Rentabilidad · ingresos y costos'],['#profitSection .profit-grid--results','profit-results','card','Rentabilidad · resultados'],
    ['#rentabilidadCanalSection .canal-grid','channels','widget','Rentabilidad por canal'],['#indicadoresSection .indicadores-grid','indicators','card','Indicadores clave'],['#indicadoresSection .indicadores-chart-row','indicator-charts','widget','Gráficos de indicadores'],
    ['#unitsCompareSection .units-grid','units','card','Unidades por canal'],['#tnDashboardSection','tn-widgets','widget','Tienda Nube'],['#tnDashboardSection .kpi-grid','tn-kpis','card','Tienda Nube · tarjetas'],
    ['#mlContent','ml-widgets','widget','Mercado Libre'],['#mlContent > .kpi-grid','ml-kpis','card','Mercado Libre · tarjetas'],['#metaContent','meta-widgets','widget','Meta Ads'],['#metaContent > .kpi-grid','meta-kpis','card','Meta Ads · tarjetas'],
    ['#mlMetricsOverview .ml-vitals-grid','ml-highlights','card','Mercado Libre · datos clave'],['#mlMetricsOverview .ml-visual-grid','ml-visuals','widget','Mercado Libre · gráficos']
  ];
  const candidate='section,article,.profit-card,.kpi-card,.units-card,.units-chart-card,.chart-card,.table-card,.canal-card,.ml-vital,.ml-metric,.ml-campaign-card,.ml-visual-card';
  function sourceChannel(node) {return node.closest('[data-layout-channel]')?.dataset.layoutChannel||'general';}
  function owner(node) {const root=node.closest('#mlMetricsOverview');return root&&root!==node?'mlMetricsOverview':null;}
  function title(node) {return node.dataset.layoutTitle||node.querySelector('h2,h3,h4,.profit-label,.kpi-label,.units-label,.ml-vital-label p,.ml-metric p')?.textContent.trim()||'Tarjetas del canal';}
  function direct(group) {return [...group.node.children].filter(node=>node.dataset.layoutItem&&items.get(node.dataset.layoutItem)?.node===node);}
  function remember() {history.push(Model.normalize(state));if(history.length>30)history.shift();}
  function status(message) {const el=document.getElementById('layoutSaveStatus');if(el)el.textContent=message;}
  function save() {try{localStorage.setItem(STORAGE,JSON.stringify(state));status('Guardado en este navegador');}catch{status('No se pudo guardar: esta distribución durará solo esta visita.');}}
  function notify(reason='layout') {document.dispatchEvent(new CustomEvent('dashboard:layoutchange',{detail:{reason}}));}
  function registerGroup(node,id,kind,label) {
    if(!node)return;
    const old=groups.get(id);
    if(old&&old.node!==node){sortables.get(id)?.destroy();sortables.delete(id);}
    const group={id,node,kind,label,defaults:old?.defaults||[]};groups.set(id,group);
    node.dataset.layoutGroup=id;node.dataset.layoutGroupKind=kind;
    node.classList.add('layout-zone');node.classList.toggle('layout-zone-cards',kind==='card');
    node.classList.toggle('layout-metric-list',node.classList.contains('ml-metric-grid'));
  }
  function discover(freshRoot) {
    definitions.forEach(([selector,id,kind,label])=>registerGroup(document.querySelector(selector),id,kind,label));
    document.querySelectorAll('#tnDashboardSection .charts-grid,#metaContent .charts-grid').forEach(node=>{
      const key='charts-'+(node.querySelector('canvas[id]')?.id||slug(title(node)));
      registerGroup(node,key,'widget',sourceChannel(node)==='tn'?'Tienda Nube · gráficos':'Meta Ads · gráficos');
    });
    document.querySelectorAll('#mlMetricsOverview .ml-campaign-grid').forEach(node=>{
      const other=!!node.closest('[data-ml-detail="inactive"]');registerGroup(node,other?'ml-campaigns-other':'ml-campaigns','card',other?'Campañas sin actividad':'Campañas de Mercado Libre');
    });
    document.querySelectorAll('#mlMetricsOverview .ml-metric-group').forEach(node=>registerGroup(node.querySelector('.ml-metric-grid'),'ml-detail-'+slug(node.querySelector('h3')?.textContent||''),'card',node.querySelector('h3')?.textContent||'Métricas ML'));
    const fresh=new Set();
    for(const group of groups.values()) {
      if(!group.node.isConnected)continue;
      for(const node of [...group.node.children]) {
        if(!node.matches(candidate)||node.classList.contains('layout-chrome'))continue;
        let kind=group.kind;
        if(kind==='card'&&node.matches('.chart-card,.units-chart-card'))kind='widget';
        const base=node.dataset.layoutKey||node.id;
        const id=node.dataset.layoutItem||(base?`${kind}:${base}`:`${kind}:${group.id}:${node.querySelector('[id]')?.id||slug(title(node))}`);
        if(freshRoot&&freshRoot.contains(node))fresh.add(id);
        let record=items.get(id);
        if(record&&record.node!==node) {
          if(!(freshRoot&&freshRoot.contains(node)))continue;
          record.node.remove();record={...record,node};items.set(id,record);
        }
        if(!record) {
          record={id,node,kind,origin:group.id,channel:sourceChannel(node),owner:owner(node),title:title(node)};items.set(id,record);
          if(!group.defaults.includes(id))group.defaults.push(id);
        }
        record.title=title(node);node.dataset.layoutItem=id;node.dataset.layoutKind=record.kind;node.dataset.layoutChannel=record.channel;node.classList.add('layout-item');
      }
    }
    if(freshRoot?.id)for(const [id,record] of items) {
      if(record.owner===freshRoot.id&&!fresh.has(id)){record.node.remove();items.delete(id);}
    }
  }
  function allowed(record,group) {return !!record&&!!group&&(record.kind===group.kind||record.origin===group.id)&&!record.node.contains(group.node);}
  function blocked(record) {return record.channel==='tn'&&!state.tnVisible;}
  function addChrome(record,groupId) {
    let chrome=[...record.node.children].find(x=>x.classList.contains('layout-chrome'));
    if(!chrome){chrome=document.createElement('div');chrome.className='layout-chrome';record.node.prepend(chrome);}
    chrome.hidden=!editing;
    chrome.innerHTML=`<button type="button" class="layout-handle" data-layout-handle-group="${esc(groupId)}" aria-label="Arrastrar ${esc(record.title)}" title="Arrastrar">${icon('grip')}</button><span class="layout-control-title">${esc(record.title)}</span><button type="button" data-layout-action="up" data-layout-id="${esc(record.id)}" aria-label="Subir ${esc(record.title)}" title="Subir">${icon('up')}</button><button type="button" data-layout-action="down" data-layout-id="${esc(record.id)}" aria-label="Bajar ${esc(record.title)}" title="Bajar">${icon('down')}</button><button type="button" data-layout-action="hide" data-layout-id="${esc(record.id)}" aria-label="Ocultar ${esc(record.title)}" title="Ocultar">${icon('hide')}</button>`;
  }
  function installSortables() {
    for(const [id,sortable] of sortables)if(!editing||!groups.get(id)?.node.isConnected){sortable.destroy();sortables.delete(id);}
    if(!editing||!window.Sortable)return;
    for(const group of groups.values()) {
      if(!group.node.isConnected||sortables.has(group.id))continue;
      const sortable=new window.Sortable(group.node,{
        group:{name:'pur-layout',pull:true,put:(to,from,element)=>allowed(items.get(element.dataset.layoutItem),group)},
        draggable:'>[data-layout-item]',handle:`[data-layout-handle-group="${group.id}"]`,animation:150,swapThreshold:.65,fallbackOnBody:true,
        ghostClass:'layout-ghost',chosenClass:'layout-chosen',dragClass:'layout-dragging',delayOnTouchOnly:true,delay:160,touchStartThreshold:5,
        scroll:true,scrollSensitivity:70,scrollSpeed:12,
        onStart:()=>{remember();document.body.classList.add('layout-drag-active');},
        onMove:event=>allowed(items.get(event.dragged.dataset.layoutItem),groups.get(event.to.dataset.layoutGroup)),
        onEnd:event=>{
          document.body.classList.remove('layout-drag-active');const record=items.get(event.item.dataset.layoutItem);if(!record)return;
          const target=groups.get(event.to.dataset.layoutGroup);if(!allowed(record,target))return refresh();
          state.positions[record.id]=target.id;
          for(const node of [event.from,event.to])state.order[node.dataset.layoutGroup]=[...node.children].filter(n=>n.dataset.layoutItem).map(n=>n.dataset.layoutItem);
          save();apply();notify('move');status(`Moviste ${record.title}. Guardado en este navegador.`);
        }
      });sortables.set(group.id,sortable);
    }
  }
  function apply() {
    document.body.dataset.tnVisible=String(state.tnVisible);
    const toggle=document.getElementById('tnVisibilitySwitch');if(toggle)toggle.checked=state.tnVisible;
    const label=document.getElementById('tnVisibilityStatus');if(label)label.textContent=state.tnVisible?'Visible':'Oculta';
    for(const record of items.values()) {
      const target=groups.get(state.positions[record.id])||groups.get(record.origin);
      const fallback=groups.get(record.origin);
      const group=target?.node.isConnected&&allowed(record,target)?target:fallback;
      if(group?.node.isConnected&&allowed(record,group)&&record.node.parentElement!==group.node)group.node.appendChild(record.node);
      record.node.dataset.layoutHidden=String(state.hidden[record.id]===true);
      record.node.classList.toggle('layout-relocated',record.node.parentElement?.dataset.layoutGroup!==record.origin);
      record.node.classList.toggle('layout-item-loading',busy.has(record.channel));
      addChrome(record,record.node.parentElement?.dataset.layoutGroup||record.origin);
    }
    for(const group of groups.values()) {
      if(!group.node.isConnected)continue;
      const members=direct(group),saved=state.order[group.id]||group.defaults;
      const rank=new Map(saved.map((id,i)=>[id,i]));
      const sorted=[...members].sort((a,b)=>(rank.get(a.dataset.layoutItem)??10000+group.defaults.indexOf(a.dataset.layoutItem))-(rank.get(b.dataset.layoutItem)??10000+group.defaults.indexOf(b.dataset.layoutItem)));
      sorted.forEach((node,i)=>{const current=direct(group);if(current[i]!==node)group.node.insertBefore(node,current[i]||null);});
      group.node.dataset.layoutEmpty=String(!members.some(n=>!state.hidden[n.dataset.layoutItem]&&!blocked(items.get(n.dataset.layoutItem))));
    }
    const favorites=document.getElementById('favoritesSection');
    if(favorites)favorites.dataset.layoutEmpty=String(![...document.querySelectorAll('#pinnedCards > [data-layout-item],#pinnedWidgets > [data-layout-item]')].some(n=>!state.hidden[n.dataset.layoutItem]&&!blocked(items.get(n.dataset.layoutItem))));
    renderCatalog();installSortables();
  }
  function refresh(freshRoot) {if(!initialized||refreshing)return;refreshing=true;try{discover(freshRoot);apply();}finally{refreshing=false;}}
  function prepare(root,message='Actualizando el período seleccionado…') {
    if(!root)return;const parking=document.getElementById('layoutParking');if(!parking)return;
    for(const record of items.values())if(record.node!==root&&record.owner!==root.id&&root.contains(record.node))parking.appendChild(record.node);
    // Relocated cards must never retain another period's figures after a failed refresh.
    for(const record of items.values())if(record.owner===root.id)record.node.innerHTML=`<div class="layout-pending-content"><h4>${esc(record.title)}</h4><strong>Pendiente</strong><p>${esc(message)}</p></div>`;
  }
  function commit(next,reason) {const before=state.tnVisible;state=Model.normalize(next);save();apply();notify(reason);if(before!==state.tnVisible)document.dispatchEvent(new CustomEvent('dashboard:channelschange'));}
  function move(id,direction) {
    const record=items.get(id);if(!record)return;const group=groups.get(record.node.parentElement?.dataset.layoutGroup);if(!group)return;
    const nodes=direct(group),at=nodes.indexOf(record.node),to=at+direction;if(to<0||to>=nodes.length)return;
    remember();const ordered=nodes.map(n=>n.dataset.layoutItem);[ordered[at],ordered[to]]=[ordered[to],ordered[at]];
    state.order[group.id]=ordered;save();apply();notify('move');
  }
  function pin(id) {
    const record=items.get(id);if(!record)return;const target=record.kind==='section'?'main':record.kind==='widget'?'pinned-widgets':'pinned-cards';
    const already=record.node.parentElement?.dataset.layoutGroup===target&&record.kind!=='section';
    const group=groups.get(already?record.origin:target);if(!allowed(record,group))return;
    remember();const ids=direct(group).map(n=>n.dataset.layoutItem);const before=already?null:ids.find(x=>x!==id)||null;
    let next=Model.place(state,id,group.id,ids,before);next=Model.hide(next,id,false);next=Model.hide(next,'section:favoritesSection',false);commit(next,'move');
  }
  function relocate(id,groupId) {
    const record=items.get(id),group=groups.get(groupId);if(!allowed(record,group)||blocked(record))return;
    remember();let next=Model.place(state,id,group.id,direct(group).map(n=>n.dataset.layoutItem));
    next=Model.hide(next,id,false);
    for(let node=group.node;node;node=node.parentElement)if(node.dataset.layoutItem)next=Model.hide(next,node.dataset.layoutItem,false);
    commit(next,'move');
  }
  function visibility(id,visible) {
    const record=items.get(id);if(!record||blocked(record))return;remember();let next=Model.hide(state,id,!visible);
    if(visible)for(let node=record.node.parentElement;node;node=node.parentElement)if(node.dataset.layoutItem)next=Model.hide(next,node.dataset.layoutItem,false);
    commit(next,'visibility');
  }
  function renderCatalog() {
    const list=document.getElementById('layoutCatalog');if(!list||!editing)return;
    const query=(document.getElementById('layoutSearch')?.value||'').toLocaleLowerCase('es');
    const activeElement=document.activeElement,focusId=activeElement?.dataset.layoutId,focusAction=activeElement?.dataset.layoutAction;
    const matching=[...items.values()].filter(r=>(tab==='card'?r.kind==='card':r.kind!=='card')&&r.id!=='section:favoritesSection'&&(!query||(r.title+' '+r.channel).toLocaleLowerCase('es').includes(query)));
    const sections=[['general','Resumen del negocio'],['ml','Mercado Libre'],['tn','Tienda Nube'],['meta','Meta Ads']];
    list.innerHTML=sections.map(([channel,label])=>{
      const records=matching.filter(r=>r.channel===channel);if(!records.length)return '';
      return `<section class="layout-catalog-group"><h3>${label}<span>${records.length}</span></h3>${records.map(r=>{
        const disabled=blocked(r),groupId=r.node.parentElement?.dataset.layoutGroup,pinned=['pinned-cards','pinned-widgets'].includes(groupId);
        const destinations=[...groups.values()].filter(g=>g.node.isConnected&&allowed(r,g));
        return `<article class="layout-catalog-item"><div class="layout-catalog-info"><label><input type="checkbox" data-layout-action="visibility" data-layout-id="${esc(r.id)}"${state.hidden[r.id]?'':' checked'}${disabled?' disabled':''}><span>${esc(r.title)}</span></label><select class="layout-destination" data-layout-action="destination" data-layout-id="${esc(r.id)}" aria-label="Ubicación de ${esc(r.title)}"${disabled?' disabled':''}>${destinations.map(g=>`<option value="${esc(g.id)}"${g.id===groupId?' selected':''}${!state.tnVisible&&sourceChannel(g.node)==='tn'?' disabled':''}>${esc(g.label)}</option>`).join('')}</select>${disabled?'<small>Mostrá Tienda Nube para habilitar</small>':''}</div><div class="layout-catalog-actions"><button type="button" data-layout-action="pin" data-layout-id="${esc(r.id)}"${disabled?' disabled':''} aria-label="${pinned?'Devolver a su sección':'Llevar al inicio'}: ${esc(r.title)}" title="${pinned?'Devolver a su sección':'Llevar al inicio'}">${icon('pin')}</button><button type="button" data-layout-action="up" data-layout-id="${esc(r.id)}"${disabled?' disabled':''} aria-label="Subir ${esc(r.title)}">${icon('up')}</button><button type="button" data-layout-action="down" data-layout-id="${esc(r.id)}"${disabled?' disabled':''} aria-label="Bajar ${esc(r.title)}">${icon('down')}</button></div></article>`;
      }).join('')}</section>`;
    }).join('')||'<p class="layout-catalog-empty">No hay coincidencias.</p>';
    if(focusId&&focusAction)list.querySelector(`[data-layout-id="${CSS.escape(focusId)}"][data-layout-action="${focusAction}"]`)?.focus({preventScroll:true});
    const undo=document.getElementById('layoutUndo');if(undo)undo.disabled=!history.length;
  }
  function setEditing(value) {
    editing=value;document.body.classList.toggle('layout-editing',editing);
    const panel=document.getElementById('layoutEditor');panel.hidden=!editing;
    const button=document.getElementById('editPanelBtn');button.setAttribute('aria-expanded',String(editing));button.querySelector('span').textContent=editing?'Listo, fijar panel':'Editar panel';
    apply();notify('editor');if(!editing){save();button.focus();}
  }
  function setLoading(channel,value) {if(value)busy.add(channel);else busy.delete(channel);for(const r of items.values())if(r.channel===channel)r.node.classList.toggle('layout-item-loading',value);}
  function init() {
    if(!document.getElementById('dashboardContent'))return;
    initialized=true;refresh();
    document.getElementById('editPanelBtn').addEventListener('click',()=>setEditing(!editing));
    document.getElementById('layoutDone').addEventListener('click',()=>setEditing(false));
    document.getElementById('tnVisibilitySwitch').addEventListener('change',event=>{remember();commit({...state,tnVisible:event.target.checked},'channel');});
    document.getElementById('layoutSearch').addEventListener('input',renderCatalog);
    document.querySelectorAll('[data-layout-tab]').forEach(button=>button.addEventListener('click',()=>{tab=button.dataset.layoutTab;document.querySelectorAll('[data-layout-tab]').forEach(b=>b.setAttribute('aria-selected',String(b===button)));renderCatalog();}));
    document.getElementById('layoutUndo').addEventListener('click',()=>{const previous=history.pop();if(previous)commit(previous,'undo');});
    document.getElementById('layoutReset').addEventListener('click',()=>{remember();commit(Model.reset(state),'reset');});
    document.addEventListener('click',event=>{
      const button=event.target.closest('button[data-layout-action]');if(!button||!editing)return;
      const id=button.dataset.layoutId,action=button.dataset.layoutAction;
      if(action==='up')move(id,-1);if(action==='down')move(id,1);if(action==='hide')visibility(id,false);if(action==='pin')pin(id);
    });
    document.addEventListener('change',event=>{
      if(!editing)return;
      if(event.target.matches('input[data-layout-action="visibility"]'))visibility(event.target.dataset.layoutId,event.target.checked);
      if(event.target.matches('select[data-layout-action="destination"]'))relocate(event.target.dataset.layoutId,event.target.value);
    });
    document.addEventListener('keydown',event=>{
      if(editing&&event.key==='Escape'){event.preventDefault();setEditing(false);}
      const handle=event.target.closest('.layout-handle');if(!editing||!handle||!['ArrowUp','ArrowDown'].includes(event.key))return;
      event.preventDefault();move(handle.closest('[data-layout-item]').dataset.layoutItem,event.key==='ArrowUp'?-1:1);
    });
    window.addEventListener('storage',event=>{if(event.key===STORAGE&&!editing){const next=Model.read(event.newValue);commit(next,'storage');}});
  }
  window.DashboardLayout={refresh,prepare,setLoading,tnVisible:()=>state.tnVisible};
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();
