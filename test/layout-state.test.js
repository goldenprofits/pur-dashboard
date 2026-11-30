const {test}=require('node:test');
const assert=require('node:assert/strict');
const layout=require('../public/dashboard-layout-state');

test('a fresh dashboard hides Tienda Nube and invalid saved data cannot break the view',()=>{
  for(const raw of [null,'','{broken','[]','{"version":2,"tnVisible":true}'])assert.deepEqual(layout.read(raw),layout.defaults());
  assert.equal(layout.defaults().tnVisible,false);
});
test('layout preferences round-trip without storing sales or changing source numbers',()=>{
 const state=layout.normalize({version:1,tnVisible:true,hidden:{'card:profGain':true},positions:{'card:profGain':'pinned-cards'},order:{'pinned-cards':['card:profGain']},revenue:999});
 assert.deepEqual(layout.read(JSON.stringify(state)),state);assert(!('revenue'in state));assert.equal(state.tnVisible,true);
});
test('hiding and restoring cards keeps their placement and leaves the previous state intact',()=>{
 const original=layout.place(layout.defaults(),'card:gain','pinned-cards',[]);
 const hidden=layout.hide(original,'card:gain',true),restored=layout.hide(hidden,'card:gain',false);
 assert.equal(hidden.hidden['card:gain'],true);assert.equal(original.hidden['card:gain'],undefined);
 assert.deepEqual(restored.positions,original.positions);assert.equal(restored.hidden['card:gain'],undefined);
});
test('moving across grids removes stale order entries and records the destination once',()=>{
 const original=layout.normalize({version:1,order:{old:['card:a','card:b'],new:['card:c']}});
 const moved=layout.place(original,'card:a','new',['card:c'],'card:c');
 assert.deepEqual(moved.order.old,['card:b']);assert.deepEqual(moved.order.new,['card:a','card:c']);assert.equal(moved.positions['card:a'],'new');
 assert.deepEqual(original.order.old,['card:a','card:b']);
});
test('restoring the default distribution preserves the user’s Tienda Nube switch',()=>{
 const reset=layout.reset({version:1,tnVisible:true,hidden:{'card:a':true},positions:{'card:a':'pinned-cards'}});
 assert.equal(reset.tnVisible,true);assert.deepEqual(reset.hidden,{});assert.deepEqual(reset.positions,{});
});
test('malformed saved IDs and duplicate order entries are ignored safely',()=>{
 const value=JSON.parse('{"version":1,"hidden":{"__proto__":true,"card:ok":true},"positions":{"bad<script>":"pinned-cards","card:ok":"pinned-cards"},"order":{"pinned-cards":["card:ok","card:ok",null,"<script>"]}}');
 const safe=layout.normalize(value);assert.deepEqual(safe.hidden,{'card:ok':true});assert.deepEqual(safe.positions,{'card:ok':'pinned-cards'});assert.deepEqual(safe.order['pinned-cards'],['card:ok']);
});
