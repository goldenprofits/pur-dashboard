/* Personal dashboard preferences. No financial data is stored here. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PurLayoutState = api;
})(typeof window === 'object' ? window : this, function () {
  const keyOK = key => typeof key === 'string' && key.length < 180 && /^[a-zA-Z0-9_.:-]+$/.test(key) && !['__proto__','constructor','prototype'].includes(key);
  const defaults = () => ({version:1,tnVisible:false,hidden:{},positions:{},order:{}});
  function normalize(value) {
    const out=defaults();
    if (!value || typeof value !== 'object' || value.version !== 1) return out;
    out.tnVisible=value.tnVisible===true;
    for(const [key,v] of Object.entries(value.hidden || {}).slice(0,1000)) if(keyOK(key) && v===true) out.hidden[key]=true;
    for(const [key,v] of Object.entries(value.positions || {}).slice(0,1000)) if(keyOK(key) && keyOK(v)) out.positions[key]=v;
    for(const [key,v] of Object.entries(value.order || {}).slice(0,200)) if(keyOK(key) && Array.isArray(v)) out.order[key]=[...new Set(v.filter(keyOK))].slice(0,1000);
    return out;
  }
  function read(text) {try{return normalize(JSON.parse(text));}catch{return defaults();}}
  function hide(state,id,hidden) {const next=normalize(state);if(keyOK(id)){if(hidden)next.hidden[id]=true;else delete next.hidden[id];}return next;}
  function place(state,id,group,ids,before=null) {
    const next=normalize(state);
    if(!keyOK(id)||!keyOK(group))return next;
    for(const key of Object.keys(next.order)) next.order[key]=next.order[key].filter(x=>x!==id);
    const order=[...new Set((ids||[]).filter(keyOK))].filter(x=>x!==id);
    const at=before===null?-1:order.indexOf(before);order.splice(at<0?order.length:at,0,id);
    next.positions[id]=group;next.order[group]=order;return next;
  }
  function reset(state) {return {...defaults(),tnVisible:normalize(state).tnVisible};}
  return {defaults,normalize,read,hide,place,reset};
});
