import assert from 'node:assert/strict';
import test from 'node:test';
import http from 'node:http';
import {comboCents,comboTotals} from '../public/combo-plan.js';
import {persistComboPlan,validateRestoredComboPlans} from '../src/combo-plan.mjs';
import {MemoryStore} from '../src/store.mjs';
import {makeServer} from '../src/server.mjs';
import {randomUUID} from 'node:crypto';

const items=[
  {name:'TV de ejemplo',cost:'25,00',standalone:'35'},
  {name:'Deportes de ejemplo',cost:'30',standalone:'40'},
  {name:'Cine de ejemplo',cost:'17.68',standalone:'30'}
];
const plan=()=>({id:randomUUID(),version:0,name:'Combo ficticio',duration:'1 mes',items,finalPrice:'90',targetProfit:'20'});
test('Calculadora: decimal exacto, precios por separado y redondeo hacia abajo a Bs 5',()=>{
  assert.equal(comboCents('17,68'),1768);
  for(const x of ['',null,12,'12.001','2e3','-1','1.2.3'])assert.equal(comboCents(x),null);
  assert.deepEqual(comboTotals(items,'90','20'),{cost:7268,standalone:10500,final:9000,suggested:9000,margin:1732,standaloneMargin:3232,discount:1500});
  assert.equal(comboTotals(items,'60','20').margin,-1268);
  assert.equal(comboTotals([{cost:'',standalone:'10'}],'20','20').suggested,null);
});
test('Edición, repetición sin duplicar, conflicto de pestañas y respaldo de la plantilla',()=>{
  const state={wallets:[{balance:50}],operations:[],accounts:[]},data=plan();
  const saved=persistComboPlan(state,data);
  assert.equal(saved.plan.version,1);
  const reverseFields=o=>Object.fromEntries(Object.entries(o).reverse());
  state.comboPlans=state.comboPlans.map(p=>reverseFields({...p,items:p.items.map(reverseFields)})); // orden JSONB
  assert.equal(persistComboPlan(state,data).duplicate,true);
  assert.equal(state.comboPlans.length,1);
  const revised={...saved.plan,finalPrice:'95'};
  assert.equal(persistComboPlan(state,revised).plan.version,2);
  assert.throws(()=>persistComboPlan(state,{...revised,finalPrice:'94'}),/cambió en otra pestaña/);
  assert.throws(()=>persistComboPlan(state,{...plan(),items:[items[0],{...items[1],privateNote:'se rechaza'}]}),/solo admite/);
  assert.doesNotThrow(()=>validateRestoredComboPlans(state.comboPlans));
  assert.throws(()=>validateRestoredComboPlans([state.comboPlans[0],state.comboPlans[0]]),/repetida/);
  assert.deepEqual({wallets:state.wallets,operations:state.operations,accounts:state.accounts},{wallets:[{balance:50}],operations:[],accounts:[]});
});
test('Ruta Central de plantillas autenticada: solo administrador y sin asientos ni fichas',async()=>{
  const store=new MemoryStore(),password='admin-demo-no-es-una-clave-real',reserve=http.createServer();
  await new Promise(resolve=>reserve.listen(0,'127.0.0.1',resolve));
  const {port}=reserve.address(),origin='http://127.0.0.1:'+port;
  const app=makeServer(store,{origin,password,secret:'combo-demo-32-caracteres-y-sin-produccion',hqWorker:false});
  await new Promise(resolve=>reserve.close(resolve));
  await new Promise((resolve,reject)=>{app.once('error',reject);app.listen(port,'127.0.0.1',resolve);});
  const base=origin;
  async function call(path,data,cookie=''){
    const r=await fetch(base+path,{method:data===undefined?'GET':'POST',
      headers:{Cookie:cookie,Origin:origin,'X-Jacare-Request':'1','Content-Type':'application/json'},
      ...(data===undefined?{}:{body:JSON.stringify(data)})});
    return {status:r.status,data:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};
  }
  try{
    assert.equal((await call('/api/combo-plans')).status,401);
    const admin=await call('/api/login',{username:'admin',password});assert.equal(admin.status,200);
    const sellerPassword='vendedor-demo-no-es-clave-real';
    assert.equal((await call('/api/users/save',{username:'revendedor',password:sellerPassword,name:'Demo'},admin.cookie)).status,200);
    const seller=await call('/api/login',{username:'revendedor',password:sellerPassword});assert.equal(seller.status,200);
    const data=plan(),before=await store.read();
    assert.equal((await call('/api/combo-plans',undefined,seller.cookie)).status,403);
    assert.equal((await call('/api/combo-plans',data,seller.cookie)).status,403);
    assert.equal((await call('/api/combo-plans',data,admin.cookie)).status,200);
    const recent=await call('/api/combo-plans',undefined,admin.cookie);
    assert.equal(recent.data.plans[0].id,data.id);
    for(const role of [admin,seller])assert.equal(Object.hasOwn((await call('/api/state',undefined,role.cookie)).data,'comboPlans'),false);
    const after=await store.read();
    for(const key of ['operations','wallets','accounts','inventory','clients'])assert.deepEqual(after[key],before[key]);
    const main=await (await fetch(base+'/')).text();
    assert.match(main,/generador-combos-1/);
    assert.equal((await fetch(base+'/combo-plan.js')).status,200);
  }finally{await new Promise(resolve=>app.close(resolve));}
});

test('Conserva datos por servicio y sigue admitiendo plantillas antiguas',()=>{
  const state={providers:[{id:'proveedor-prueba'},{id:'archivado',archived:true}]},old=plan();
  const basic=persistComboPlan(state,old).plan;
  assert.equal(basic.items[0].providerId,undefined);
  const enriched={...basic,items:[{...basic.items[0],providerId:'proveedor-prueba',duration:'30 días',accountType:'Perfil'},...basic.items.slice(1)]};
  const result=persistComboPlan(state,enriched).plan;
  assert.deepEqual(result.items[0],{name:items[0].name,cost:'25.00',standalone:'35.00',providerId:'proveedor-prueba',duration:'30 días',accountType:'Perfil'});
  assert.equal(persistComboPlan(state,enriched).duplicate,true);
  const invalid={...result,items:[{...result.items[0],providerId:'archivado'},...result.items.slice(1)]};
  assert.throws(()=>persistComboPlan(state,invalid),/no está disponible/);
  assert.doesNotThrow(()=>validateRestoredComboPlans([result]));
});
