import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {MemoryStore} from '../src/store.mjs';
import {runWebCatalogPilot} from '../src/web-catalog-pilot.mjs';

const [file,supplier,...ids]=process.argv.slice(2);
if(!file||!supplier||ids.length!==5||new Set(ids).size!==5)throw Error('Uso: node scripts/check-web-catalog-pilot.mjs <archivo privado JSON> <proveedor> <cinco IDs>');
const data=JSON.parse(await readFile(file,'utf8'));
const selected=new Map(ids.map(id=>{
  const rows=data.offers.filter(r=>r.supplier===supplier&&r.sourceId===id);
  assert.equal(rows.length,1,'Cada identificador debe vincular una única fila histórica');
  return [id,rows[0]];
}));
const e=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function archivedCard(id){
  const r=selected.get(id);
  return `<article data-pilot-offer="${e(id)}" data-duration="${e(r.duration)}" data-unit="${e(r.unit)}" data-currency="${e(r.currency)}">
    <h2 data-field="product">${e(r.product)}</h2><span data-field="variant">${e(r.variant)}</span><span data-field="price">${e(r.price)}</span></article>`;
}
const store=new MemoryStore();
const providerId='web-pilot-local';
await store.change('pilot:seed',null,s=>{s.providers.push({id:providerId,name:'Fuente histórica de prueba'});});
const config={providerId,ids,readCard:archivedCard,now:new Date('2026-12-12T09:07:00Z')};
const before=await store.read();
const first=await runWebCatalogPilot(store,config);
assert.equal(first.created,5);
const rows=(await store.read()).webCatalogPilot[providerId];
for(const [id,r] of selected)assert.deepEqual(rows[id].observation,{
  id,product:r.product,variant:r.variant,price:String(r.price),currency:r.currency,duration:r.duration,unit:r.unit,stock:null,availability:'unknown'
});
const second=await runWebCatalogPilot(store,{...config,now:new Date('2026-12-12T09:37:00Z')});
assert.equal(second.unchanged,5);
const third=await runWebCatalogPilot(store,{...config,now:new Date('2026-12-12T10:07:00Z'),readCard:id=>{if(id===ids[0])throw Error('Caída simulada');return archivedCard(id);}});
assert.equal(third.stale,1);assert.equal(third.unchanged,4);
const after=await store.read(),all=after.webCatalogPilot[providerId];
assert.equal(Object.keys(all).length,5);
assert.deepEqual(all[ids[0]].observation,rows[ids[0]].observation);
assert.equal(all[ids[0]].lastSuccessfulReadAt,'2026-12-12T09:37:00.000Z');
for(const k of ['providers','offers','inventory','shop','wallets','operations','accounts'])assert.deepEqual(after[k],before[k]);
console.log(JSON.stringify({archiveRowsCompared:5,first,second,third,duplicateRows:0,liveProviderReads:0,publicChanges:0}));
