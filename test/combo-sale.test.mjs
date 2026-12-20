import {comboCents} from '../public/combo-plan.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {parseHTML} from 'linkedom';
import {PGlite} from '@electric-sql/pglite';
import {MemoryStore,Store} from '../src/store.mjs';
import {makeServer} from '../src/server.mjs';
import {report} from '../src/analytics.mjs';
import {validateBackup} from '../src/validation.mjs';
import {syncSaleAccounts} from '../src/account-model.mjs';
import {saveAccount} from '../src/accounts.mjs';

const fixture=()=>({
 type:'sale',product:'Combo <Promo>',client:{name:'Clienta ficticia',phone:'+59170000000'},
 destinationId:'bank',rate:'13',received:'79.90',items:[
  {product:'Plataforma A',providerId:'gudfy',cost:'12',costCurrency:'BOB',alreadyPaid:true,expiresAt:'2099-01-01'},
  {product:'Plataforma B',providerId:'tecno',cost:'1.5',costCurrency:'USDT',alreadyPaid:true},
  {product:'Plataforma C',providerId:'gudfy',cost:'10',costCurrency:'BOB',alreadyPaid:true},
 ],
});
const inv={type:'inventory_purchase',providerId:'gudfy',product:'Perfiles del lote',currency:'BOB',cost:'20',totalSlots:2,reservedSlots:0,alreadyIncluded:true,purchasedAt:'2020-01-02',expiresAt:'2099-01-02',rate:'13'};

test('HTTP autenticado: guarda tres fichas, un cobro e idempotencia; la vitrina no revela el combo',async t=>{
 const store=new MemoryStore(),server=makeServer(store,{origin:'http://127.0.0.1',secret:'secreto-combos-solo-prueba-abcdefghijklmnopqrstuvwxyz',password:'clave-test-larga-123',shopPreview:true,shopShowcase:true});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const origin='http://127.0.0.1:'+server.address().port;let cookie='';
 const post=(path,data)=>fetch(origin+'/api/'+path,{method:'POST',headers:{Cookie:cookie,Origin:'http://127.0.0.1','Content-Type':'application/json','X-Jacare-Request':'1'},body:JSON.stringify(data)});
 assert.equal((await post('operation',{command:fixture(),key:'combo-uno'})).status,401);
 const login=await post('login',{password:'clave-test-larga-123'});
 assert.equal(login.status,200);cookie=login.headers.get('set-cookie').split(';')[0];
 const payload={command:fixture(),key:'combo-uno'};
 const response=await post('operation',payload);assert.equal(response.status,200);
 const first=await response.json();
 const repeated=await (await post('operation',payload)).json();assert.equal(repeated.duplicate,true);assert.equal(repeated.id,first.id);
 assert.equal((await post('operation',{...payload,command:{...fixture(),received:'80'}})).status,400);
 const state=await (await fetch(origin+'/api/state',{headers:{Cookie:cookie}})).json();
 assert.equal(state.operations.length,1);assert.equal(state.accounts.length,3);
 assert.equal(state.wallets.find(w=>w.id==='bank').balance,'79.900000');
 assert.equal(state.operations[0].costBOB,'41.500000');assert.equal(state.operations[0].profitBOB,'38.400000');
 assert.deepEqual(state.accounts.map(a=>[a.saleId,a.comboItem,a.providerId]),[[first.id,1,'gudfy'],[first.id,2,'tecno'],[first.id,3,'gudfy']]);
 assert.equal(state.accounts.every(a=>a.sealed===undefined),true);
 const cat=await (await fetch(origin+'/api/shop/catalog')).text();assert.doesNotMatch(cat,/Clienta ficticia|Combo <Promo>|Plataforma [ABC]/);
 validateBackup(await store.backup());
 assert.equal(report(store.state,store.state.operations).saleCount,1);
});
test('Una fila inválida no guarda cuentas, no mueve cobro y libera perfiles; una anulación revierte todo',async()=>{
 const s=new MemoryStore();const {id}=await s.operation(inv,'lote');const before=await s.read();
 const command=fixture();command.items=[{inventoryId:id,slotNumber:1},{inventoryId:id,slotNumber:1},command.items[2]];
 await assert.rejects(s.operation(command,'duplicado'),/Cuenta 2:.*perfil/);assert.deepEqual(await s.read(),before);
 command.items[1]={inventoryId:id,slotNumber:2};
 const sold=await s.operation(command,'válido');
 const state=await s.read();assert.equal(state.inventory[0].slots.every(x=>x.saleId===sold.id),true);
 assert.equal(state.accounts.length,3);assert.equal(state.wallets.find(w=>w.id==='bank').balance,'79.900000');
 const malformed=structuredClone(await s.backup());malformed.operations.find(o=>o.id===sold.id).comboItems[1].slotNumber=1;
 assert.throws(()=>validateBackup(malformed),/duplicado|inconsistente/);
 validateBackup(await s.backup());
 await s.operation({type:'reversal',targetId:sold.id,rate:'13',note:'Prueba: anular todo el combo'},'revertir');
 const after=await s.read();assert.equal(after.inventory[0].slots.every(x=>x.saleId===null),true);
 assert.equal(after.accounts.every(x=>x.cancelled),true);
 assert.deepEqual(after.wallets.map(w=>[w.id,Number(w.balance)]),before.wallets.map(w=>[w.id,Number(w.balance)]));
 assert.equal(report(after,after.operations).saleCount,0);
 validateBackup(await s.backup());
});
test('PostgreSQL: registra la fecha histórica sin tocar saldos y persiste fichas recuperables',async()=>{
 const db=new PGlite();await db.waitReady;
 const query=(sql,args)=>!args&&sql.includes('CREATE TABLE')?db.exec(sql).then(rows=>({rows})):db.query(sql,args);
 const store=new Store({query,connect:async()=>({query,release(){}})});
 try{
  await store.init();const before=await store.read();
  const command={...fixture(),historical:true,saleDate:'2020-04-15'};
  const {id}=await store.operation(command,'histórica');const state=await store.read();
  assert.deepEqual(state.wallets,before.wallets);assert.equal(state.operations[0].entries.length,0);
  assert.equal(state.operations[0].date,'2020-04-15T12:00:00.000Z');
  assert.equal(state.accounts.filter(x=>x.saleId===id&&x.comboDate==='2020-04-15').length,3);
  const backup=await store.backup();validateBackup(backup);
  const cloned=structuredClone(state);cloned.accounts.splice(1,1);
  assert.equal(syncSaleAccounts(cloned,cloned.operations),1);assert.equal(syncSaleAccounts(cloned,cloned.operations),0);
 }finally{await db.close();}
});
test('Cuentas: formulario con tres filas, cliente y cobro únicos; agrupación y búsqueda por combo',async()=>{
 const html=await readFile(new URL('../public/index.html',import.meta.url),'utf8'),code=await readFile(new URL('../public/app.js',import.meta.url),'utf8');
 const {window,document}=parseHTML(html),dialog=document.querySelector('#modal');
 dialog.showModal=()=>dialog.open=true;dialog.close=()=>dialog.open=false;
 Object.defineProperty(window.HTMLSelectElement.prototype,'value',{configurable:true,get(){return [...this.options].find(o=>o.hasAttribute('selected'))?.value??this.options[0]?.value??'';}});
 Object.defineProperty(window.HTMLElement.prototype,'elements',{configurable:true,get(){return this.tagName==='FORM'?new Proxy({}, {get:(_,k)=>this.querySelector('[name="'+k+'"]')}):undefined;}});
 const store=new MemoryStore();await store.operation(fixture(),'combo-fixture');
 const state=await store.read(),data=report(state,state.operations);
 const context=vm.createContext({document,window,comboCents,Intl,Date,URL,AbortSignal,setTimeout,clearTimeout,setInterval:()=>0,fetch:async url=>({ok:true,json:async()=>url.includes('/report')?data:state})});
 vm.runInContext(code.replace(/^import[^\n]+\n/gm,'')+';globalThis.ready=reload();',context);
 await context.ready;
 vm.runInContext("page='accounts';accountSearch='Combo <Promo>';render();",context);
 assert.equal(document.querySelectorAll('.combo-group').length,1);
 assert.match(document.querySelector('.combo-group').textContent,/Combo <Promo>/);
 assert.equal(document.querySelectorAll('.accounts-table tbody tr').length,4);
 assert.ok(document.querySelector('[data-action="combo-new"]'));
 vm.runInContext('comboForm()',context);
 assert.equal(dialog.open,true);assert.equal(document.querySelectorAll('[data-combo-line]').length,3);
 assert.equal(document.querySelectorAll('#combo-form [name="clientName"]').length,1);
 assert.equal(document.querySelectorAll('#combo-form [name="received"]').length,1);
 assert.equal(document.querySelector('[name="alreadyPaid_1"]').value,'true');
 assert.ok(document.querySelector('[name="saleDate"]').disabled);
 const form=document.querySelector('#combo-form');
 for(const option of form.elements.historyMode.options)option.toggleAttribute('selected',option.value==='history-total');
 vm.runInContext('updateComboItems()',context);
 assert.equal(form.elements.saleDate.disabled,false);
 assert.equal(form.elements.sharedTotal.disabled,false);
 assert.equal(form.elements.sharedProvider.required,true);
 assert.equal(form.elements.slot_1.disabled,true);
 assert.equal(form.elements.cost_1.disabled,true);
 assert.equal(form.elements.provider_1.disabled,true);
 assert.match(form.querySelector('button.primary').textContent,/sin mover|venta anterior/);
 globalThis.Object.assign(context,{form,fake:{product:'Combo ficticio',historyMode:'history-total',saleDate:'2020-04-15',
   clientName:'Cliente ficticio',destinationId:'bank',received:'77.30',sharedProvider:'tecno',sharedTotal:'51.27',
   product_1:'A',product_2:'B',product_3:'C',slot_1:'["lote-sin-usar",1]',cost_1:'50'}});
 const grouped=vm.runInContext('JSON.parse(JSON.stringify(comboCommand(form,fake)))',context);
 assert.equal(grouped.historical,true);assert.equal(grouped.sharedPurchase.totalBOB,'51.27');
 assert.deepEqual(Object.keys(grouped.items[0]).sort(),['expiresAt','product']);
 const plan={id:'plantilla-prueba',name:'Plantilla \"demo\"',duration:'1 mes',finalPrice:'92.00',items:[
   {name:'Canal de prueba',cost:'25.00',providerId:'gudfy',duration:'15 días',accountType:'Perfil'},
   {name:'Cine de prueba',cost:'17.50',providerId:'no-existe',accountType:'Cuenta completa'}
 ]};
 context.plan=plan;
 vm.runInContext("comboSalePlans.set(form,[plan])",context);
 form.elements.saleTemplate.innerHTML='<option selected value="plantilla-prueba">Plantilla</option>';
 form.elements.sharedTotal.value='44.99';
 form.elements.clientName.value='Se conserva';
 form.elements.saleDate.value='2020-04-15';
 vm.runInContext("applyComboSaleTemplate()",context);
 assert.equal(form.elements.sharedTotal.value,'44.99','no reemplaza el importe real del combo histórico');
 assert.equal(form.elements.clientName.value,'Se conserva');
 assert.equal(form.elements.saleDate.value,'2020-04-15');
 assert.equal(form.elements.cost_1.value,'','no reparte el costo en modo histórico total');
 assert.equal(form.elements.type_1.value,'Perfil · 15 días');
 assert.equal(form.elements.type_2.value,'Cuenta completa · 1 mes');
 assert.equal(form.elements.received.value,'92.00');
 assert.equal(form.elements.expiry_1.value,'','la plantilla no inventa vencimiento');
 assert.throws(()=>vm.runInContext('comboCommand(form,fake)',context),/confirma los importes reales/);
 for(const option of form.elements.historyMode.options)option.toggleAttribute('selected',option.value==='current');
 vm.runInContext("updateComboItems();applyComboSaleTemplate()",context);
 assert.equal(form.elements.cost_1.value,'25.00');
 assert.equal(form.elements.provider_1.value,'gudfy');
 assert.equal(form.elements.provider_2.value,'');
 assert.equal(form.elements.alreadyPaid_1.value,'true');
 assert.equal(document.querySelectorAll('[data-combo-line]').length,2);
 assert.equal(state.operations.length,1,'cargar solo prepara el formulario');
});


test('Venta anterior con costo único: dos cuentas externas, costo desconocido por fila y ganancia exacta',async()=>{
 const db=new PGlite();await db.waitReady;
 const query=(sql,args)=>!args&&sql.includes('CREATE TABLE')?db.exec(sql).then(rows=>({rows})):db.query(sql,args);
 const pool={query,connect:async()=>({query,release(){}})},store=new Store(pool);
 try{
  await store.init();const base=await store.read();
  const command={type:'sale',product:'Combo ficticio conjunto',client:{name:'Cliente ficticio',phone:''},
   destinationId:'bank',historical:true,saleDate:'2020-04-15',received:'77.30',fee:'0',rate:'13',
   sharedPurchase:{providerId:'tecno',totalBOB:'51.27'},
   items:[{product:'Plataforma de ejemplo A',serviceType:'Perfil',expiresAt:'2020-05-15'},
          {product:'Plataforma de ejemplo B',serviceType:'Perfil',expiresAt:''}]};
  for(const invalid of [
    {...command,historical:false},{...command,destinationId:'binance'},{...command,sharedPurchase:{providerId:'no-existe',totalBOB:'51.27'}},
    {...command,sharedPurchase:{providerId:'tecno',totalBOB:'51.272'}},
    {...command,items:[{...command.items[0],cost:'25.63'},command.items[1]]},
    {...command,items:[{...command.items[0],inventoryId:'inventario-ficticio'},command.items[1]]},
    {...command,items:[{...command.items[0],providerId:'gudfy'},command.items[1]]},
  ])await assert.rejects(store.operation(invalid,'compra-conjunta-invalida'));
  assert.deepEqual(await store.read(),base);
  const created=await store.operation(command,'compra-conjunta');
  assert.equal((await store.operation(command,'compra-conjunta')).duplicate,true);
  const reopened=new Store(pool),state=await reopened.read(),op=state.operations[0];
  assert.deepEqual(state.wallets,base.wallets);
  assert.equal(state.operations.length,1);assert.deepEqual(op.entries,[]);
  assert.equal(op.costBOB,'51.270000');assert.equal(op.profitBOB,'26.030000');assert.equal(op.unitCost,null);
  assert.deepEqual(op.comboItems.map(i=>[i.cost,i.costBOB,i.costUSDT,i.providerId]),[[null,null,null,'tecno'],[null,null,null,'tecno']]);
  assert.deepEqual(state.accounts.map(a=>[a.saleId,a.comboItem,a.providerId,a.cost,a.costBOB,a.comboCostBasis]),
    [[created.id,1,'tecno',null,null,'total_bob'],[created.id,2,'tecno',null,null,'total_bob']]);
  assert.equal(state.accounts[1].expiresAt,'');
  const update={id:state.accounts[0].id,product:state.accounts[0].product,username:'demo@example.test',
    clientName:'Cliente ficticio',phone:'',purchasedAt:'2020-04-15',expiresAt:'2020-05-15',accountType:'Perfil'};
  await reopened.change('update',null,s=>saveAccount(s,update,'secreto-de-prueba-no-real'));
  await assert.rejects(reopened.change('update',null,s=>saveAccount(s,{...update,cost:'0'},'secreto-de-prueba-no-real')),/sin desglose/);
  const backup=await reopened.backup();validateBackup(backup);
  const altered=structuredClone(backup);altered.operations[0].comboItems[0].cost='25.00';
  assert.throws(()=>validateBackup(altered),/no admite desglose/);
  const changedProfit=structuredClone(backup);changedProfit.operations[0].profitBOB='0.000000';
  assert.throws(()=>validateBackup(changedProfit),/ganancia no coincide/);
  await reopened.operation({type:'reversal',targetId:created.id,rate:'13',note:'Anulación ficticia'},'compra-conjunta-reversal');
  const after=await reopened.read();assert.deepEqual(after.wallets,base.wallets);assert.equal(after.accounts.every(a=>a.cancelled),true);
  assert.equal(report(after,after.operations).saleCount,0);
  validateBackup(await reopened.backup());
 }finally{await db.close();}
});
