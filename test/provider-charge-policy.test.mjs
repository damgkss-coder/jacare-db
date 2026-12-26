import assert from 'node:assert/strict';
import http from 'node:http';
import {randomUUID} from 'node:crypto';
import test from 'node:test';
import {providerChargePolicies,isDirectPurchaseProvider} from '../src/provider-charge-policy.mjs';
import {makeServer} from '../src/server.mjs';
import {MemoryStore,today} from '../src/store.mjs';

const adminPassword='ficticio-admin-de-pruebas-de-recarga',sellerPassword='ficticio-vendedor-recarga-de-pruebas';
const adminActor={id:'admin',role:'admin',name:'Admin de prueba'};
async function boot(store){
  const reserve=http.createServer();
  await new Promise(resolve=>reserve.listen(0,'127.0.0.1',resolve));
  const {port}=reserve.address(),origin='http://127.0.0.1:'+port;
  const app=makeServer(store,{origin,password:adminPassword,secret:'solo-prueba-de-transferencia-con-secreto-ficticio',hqWorker:false});
  await new Promise(resolve=>reserve.close(resolve));
  await new Promise((resolve,reject)=>{app.once('error',reject);app.listen(port,'127.0.0.1',resolve);});
  return {
    async close(){await new Promise(resolve=>app.close(resolve));},
    async login(username,password){
      let cookie='';
      async function call(url,{method='GET',body}={}){
        const r=await fetch(origin+url,{method,headers:{Origin:origin,'Content-Type':'application/json','X-Jacare-Request':'1',Cookie:cookie},
          ...(body===undefined?{}:{body:JSON.stringify(body)})});
        return {status:r.status,data:await r.json(),cookie:r.headers.get('set-cookie')};
      }
      const response=await call('/api/login',{method:'POST',body:{username,password}});
      assert.equal(response.status,200);cookie=response.cookie.split(';')[0];
      return call;
    },
  };
}
const get=(call,url)=>call('/api/'+url);
const post=(call,url,body)=>call('/api/'+url,{method:'POST',body});
const patch=(call,url,body)=>call('/api/'+url,{method:'PATCH',body});
const transfer=(call,key,values)=>post(call,'operation',{key,command:{type:'transfer',rate:'13',...values}});
const recharge=(values={})=>({intent:'provider_recharge',sourceId:'binance',destinationId:'tecno',sent:'30',received:'28.50',...values});
const buyUSDT=(values={})=>({intent:'buy_usdt',sourceId:'bank',destinationId:'binance',sent:'390',received:'30',...values});
const balance=async(store,id)=>(await store.read()).wallets.find(w=>w.id===id).balance;

test('Alias exactos aprobados, duplicados en espera y 1Bolivias directo sin inferir Tive ni Lofi',()=>{
  const names=[
    ['discount-x','Discount Star','discountzar'],['tecno-x','Tecno Streaming','tecno'],
    ['prime-x','Optimus Prime Shop','optimus-prime'],['tod-x','TOD GIFTS','tod-gifts'],
    ['mega-x','Mega Stream RD','mega-stream'],['luffy-x','Luffy Store','luffy'],
    ['dodi-x','Dodi Store','dodi'],['sonic-x','SonicApp','sonicapp'],
    ['sky-x','Sky Streaming','sky-streaming'],['bv','1Bolivias','1bolivias'],
  ];
  const source=names.map(([id,name])=>({id,name}));
  const map=providerChargePolicies([...source,{id:'lofi',name:'Lofi Store'},{id:'tive',name:'Tive Streaming (OGT)'},
    {id:'sonicacube',name:'SonicApp'},{id:'bolivia-streams',name:'Bolivia Streams'},{id:'dodi-old',name:'Dodi Store',archived:true}]);
  for(const [id,,key] of names)assert.deepEqual(map.get(id),
    {key,mode:key==='1bolivias'?'direct':'prepaid',currency:key==='1bolivias'?'BOB':'USDT'});
  for(const id of ['lofi','tive','sonicacube','bolivia-streams','dodi-old'])assert.equal(map.has(id),false,id);
  assert.equal(providerChargePolicies([...source,{id:'ambiguous',name:'Dodi'}]).has('dodi-x'),false);
  assert.equal(providerChargePolicies([{id:'luffy',name:'Loffy Store'}]).size,0);
  assert.equal(providerChargePolicies([{id:'bolivias1',name:'1Bolivias'},{id:'duplicate-direct',name:'1Bolivias'}]).size,0);
  assert.equal(isDirectPurchaseProvider({id:'bolivias1',name:'1Bolivias'}),true);
});

test('Políticas visibles solo en Central: no cambian fondos, y 1Bolivias no acepta débito automático',async()=>{
  const store=new MemoryStore(),app=await boot(store);
  try{
    const admin=await app.login('admin',adminPassword);
    const created=await post(admin,'users/save',{username:'patrick',name:'Patrick',password:sellerPassword});
    assert.equal(created.status,200);
    const seller=await app.login('patrick',sellerPassword);
    await store.change('proveedores-simulados',null,s=>{
      s.providers.push({id:'bolivias1',name:'1Bolivias',paymentMode:'prepago',walletId:'legacy-bolivias1',commissionPct:'0'},
        {id:'tive-x',name:'Tive Streaming',paymentMode:'sin_configurar',walletId:'',commissionPct:'0'});
      s.wallets.push({id:'legacy-bolivias1',name:'Cuenta histórica',currency:'BOB',balance:'100.000000',providerId:'bolivias1'});
    });
    const before=await store.read();
    const adm=(await get(admin,'state')).data,p=adm.providers.find(x=>x.id==='bolivias1');
    assert.deepEqual(p.chargePolicy,{key:'1bolivias',mode:'direct',currency:'BOB'});
    assert.equal(p.paymentMode,'prepago','preserva el modo histórico, no lo migra de forma destructiva');
    assert.equal(adm.providers.find(x=>x.id==='tive-x').chargePolicy,null);
    assert.equal(adm.providers.find(x=>x.id==='discount').chargePolicy.currency,'USDT');
    assert.deepEqual((await get(seller,'state')).data.providers,[]);
    assert.equal((await get(admin,'reseller-sales')).data.providers.find(x=>x.id==='bolivias1').walletCurrency,null);
    assert.deepEqual(await store.read(),before);
    const manual=await post(seller,'reseller-sales',{id:randomUUID(),product:'Servicio ficticio',clientName:'Prueba',
      serviceType:'Perfil',date:today(),wholesaleBs:12,retailBs:20});
    assert.equal(manual.status,200);
    const id=manual.data.sale.id;
    assert.equal((await patch(admin,'reseller-sales/'+id,{providerId:'bolivias1',supplierCostBs:10,settlementAction:'debit'})).status,400);
    const historical=await patch(admin,'reseller-sales/'+id,{providerId:'bolivias1',supplierCostBs:10,settlementAction:'already_reflected'});
    assert.equal(historical.status,200);
    assert.equal(historical.data.sale.supplierSettlement.walletId,null);
    assert.equal(await balance(store,'legacy-bolivias1'),'100.000000');
    assert.equal((await store.allOperations()).length,0);
  }finally{await app.close();}
});

test('Nueva recarga solo sale de Binance, wallet nativa y exacta; la comisión incluida se debita una vez',async()=>{
  const store=new MemoryStore(),app=await boot(store);
  try{
    const admin=await app.login('admin',adminPassword);
    await store.change('proveedor-monedas-históricas',null,s=>{
      s.providers.push(
        {id:'bolivias1',name:'1Bolivias',paymentMode:'prepago',walletId:'legacy-bolivias1',commissionPct:'0'},
        {id:'unverified',name:'Tive Streaming',paymentMode:'prepago',walletId:'private-unverified',commissionPct:'0'},
        {id:'dodi-legacy',name:'Dodi Store',paymentMode:'prepago',walletId:'legacy-dodi',commissionPct:'0'},
        {id:'opt-counter',name:'Optimus Prime',paymentMode:'prepago',walletId:'wrong-owner',commissionPct:'0'},
      );
      s.wallets.push(
        {id:'legacy-bolivias1',name:'Histórica 1Bolivias',currency:'BOB',balance:'0',providerId:'bolivias1'},
        {id:'private-unverified',name:'Prepaga sin verificar',currency:'USDT',balance:'0',providerId:'unverified'},
        {id:'legacy-dodi',name:'Créditos Dodi',currency:'CREDIT',balance:'0',basisUSDT:'0',providerId:'dodi-legacy'},
        {id:'wrong-owner',name:'Billetera de otro dueño',currency:'USDT',balance:'0',providerId:'dodi-legacy'},
        {id:'extra-binance',name:'Binance personal (homónimo)',currency:'USDT',balance:'0'},
      );
    });
    await store.operation({type:'deposit',walletId:'binance',amount:'100',rate:'13',note:'Fondo ficticio'},'test-binance',adminActor);
    const initial=await store.read();
    for(const req of [
      recharge({sourceId:'bank'}),recharge({sourceId:'extra-binance'}),recharge({destinationId:'legacy-dodi'}),
      recharge({destinationId:'private-unverified'}),recharge({destinationId:'wrong-owner'}),
      recharge({destinationId:'legacy-bolivias1'}),recharge({received:31}),recharge({fee:2}),
    ])assert.equal((await transfer(admin,randomUUID(),req)).status,400,JSON.stringify(req));
    assert.deepEqual(await store.read(),initial);
    const first=await transfer(admin,'recharge-once',recharge({fee:'1.50'}));
    assert.equal(first.status,200);
    const repeated=await transfer(admin,'recharge-once',{received:28.5,fee:1.5,sent:30,destinationId:'tecno',intent:'provider_recharge',sourceId:'binance'});
    assert.equal(repeated.status,200);assert.equal(repeated.data.duplicate,true);
    assert.equal(await balance(store,'binance'),'70.000000');
    assert.equal(await balance(store,'tecno'),'28.500000');
    const journal=(await store.allOperations()).filter(o=>o.type==='transfer');
    assert.equal(journal.length,1);
    assert.equal(journal[0].feeUSDT,'1.500000');assert.equal(journal[0].profitUSDT,'-1.500000');
    assert.equal(journal[0].entries[0].delta,'-30.000000');assert.equal(journal[0].entries[1].delta,'28.500000');

    // El flujo anterior conserva su significado de comisión adicional si viene sin un intent nuevo.
    const generic=await transfer(admin,'legacy-still-works',{sourceId:'binance',destinationId:'tecno',sent:'10',received:'9',fee:'1'});
    assert.equal(generic.status,200);assert.equal(await balance(store,'binance'),'59.000000');
    assert.equal(await balance(store,'tecno'),'37.500000');
  }finally{await app.close();}
});

test('Compra USDT privada, de Banca Móvil a Binance, con tasa efectiva y sin segundo débito',async()=>{
  const store=new MemoryStore(),app=await boot(store);
  try{
    const admin=await app.login('admin',adminPassword);
    await store.change('homónimo',null,s=>{
      s.wallets.push({id:'wrong-bank',name:'Banca Móvil',currency:'BOB',balance:'0'});
    });
    await store.operation({type:'deposit',walletId:'bank',amount:'1000',rate:'13',note:'Fondo ficticio'},'test-bank',adminActor);
    const before=await store.read();
    assert.equal((await transfer(admin,'wrong-origin',buyUSDT({sourceId:'wrong-bank'}))).status,400);
    assert.equal((await transfer(admin,'wrong-destination',buyUSDT({destinationId:'tecno'}))).status,400);
    assert.equal((await transfer(admin,'fee-impossible',buyUSDT({fee:'390'}))).status,400);
    assert.deepEqual(await store.read(),before);
    assert.equal((await transfer(admin,'buy-admin',buyUSDT({fee:'10'}))).status,200);
    const replay=await transfer(admin,'buy-admin',buyUSDT({fee:'10.00'}));
    assert.equal(replay.status,200);assert.equal(replay.data.duplicate,true);
    assert.equal(await balance(store,'bank'),'610.000000');
    assert.equal(await balance(store,'binance'),'30.000000');
    const journal=(await store.allOperations()).filter(o=>o.type==='transfer');
    assert.equal(journal.length,1);
    assert.equal(journal[0].transferRate,'13.000000');assert.equal(journal[0].fee,'10.000000');
    assert.equal(journal[0].feeCurrency,'BOB');assert.equal(journal[0].profitUSDT,'0.000000');
    assert.equal(journal[0].entries[0].delta,'-390.000000');
  }finally{await app.close();}
});

test('1Bolivias directo: ventas, compras de inventario y combos nuevos pasan por Banca Móvil únicamente al confirmarlo',async()=>{
  const store=new MemoryStore(),app=await boot(store);
  try{
    const admin=await app.login('admin',adminPassword);
    await store.change('1bolivias historial ficticio',null,s=>{
      s.providers.push({id:'bolivias1',name:'1Bolivias',paymentMode:'prepago',walletId:'legacy-one',commissionPct:'0'});
      s.wallets.push({id:'legacy-one',name:'Saldo histórico 1Bolivias',currency:'BOB',balance:'20.000000',providerId:'bolivias1'});
    });
    await store.operation({type:'deposit',walletId:'bank',amount:'100',rate:'13',note:'Fondo ficticio'},'direct-bank-seed',adminActor);
    const current={type:'sale',providerId:'bolivias1',destinationId:'bank',product:'Prueba 1Bolivias',client:{name:'Ficticio',phone:''},
      cost:'10',costCurrency:'BOB',received:'15',rate:'13'};
    assert.equal((await post(admin,'operation',{key:'direct-without-flag',command:current})).status,400);
    assert.equal((await post(admin,'operation',{key:'direct-wrong-native',command:{...current,directProviderPayment:true,costCurrency:'USDT'}})).status,400);
    assert.equal(await balance(store,'bank'),'100.000000');
    const sale=await post(admin,'operation',{key:'direct-confirmed',command:{...current,directProviderPayment:true}});
    assert.equal(sale.status,200);
    const op=(await store.allOperations()).find(o=>o.id===sale.data.id);
    assert.equal(op.providerPaymentMode,'direct_bob');
    assert.deepEqual(op.entries.map(({walletId,delta})=>[walletId,delta]),[['bank','-10.000000'],['bank','15.000000']]);
    assert.equal(await balance(store,'legacy-one'),'20.000000');
    const old=await post(admin,'operation',{key:'direct-historical-no-debit',command:{...current,historical:true,saleDate:today()}});
    assert.equal(old.status,200);assert.deepEqual((await store.allOperations()).find(o=>o.id===old.data.id).entries,[]);
    assert.equal(await balance(store,'bank'),'105.000000');
    const inventory={type:'inventory_purchase',providerId:'bolivias1',walletId:'bank',currency:'BOB',rate:'13',
      product:'Cuenta completa de prueba',cost:'10',totalSlots:2,reservedSlots:0,purchasedAt:today(),expiresAt:'2099-12-01'};
    assert.equal((await post(admin,'operation',{key:'direct-inventory-unsafe',command:{...inventory,walletId:'legacy-one'}})).status,400);
    assert.equal((await post(admin,'operation',{key:'direct-inventory-safe',command:{...inventory,directProviderPayment:true}})).status,200);
    assert.equal(await balance(store,'bank'),'95.000000');
    const combo={type:'sale',destinationId:'bank',received:'50',rate:'13',product:'Combo ficticio',
      client:{name:'Ficticio 2',phone:''},items:[
        {product:'Cuenta directa',providerId:'bolivias1',cost:'10',costCurrency:'BOB',alreadyPaid:false,expiresAt:''},
        {product:'Cuenta previamente pagada',providerId:'tecno',cost:'15',costCurrency:'BOB',alreadyPaid:true,expiresAt:''},
      ]};
    assert.equal((await post(admin,'operation',{key:'direct-combo-unsafe',command:combo})).status,400);
    combo.items[0].directProviderPayment=true;
    const comboSaved=await post(admin,'operation',{key:'direct-combo-safe',command:combo});
    assert.equal(comboSaved.status,200);
    const comboOp=(await store.allOperations()).find(o=>o.id===comboSaved.data.id);
    assert.equal(comboOp.comboItems[0].providerPaymentMode,'direct_bob');
    assert.deepEqual(comboOp.entries.map(({walletId,delta})=>[walletId,delta]),[['bank','-10.000000'],['bank','50.000000']]);
    assert.equal(await balance(store,'bank'),'135.000000');
    assert.equal(await balance(store,'legacy-one'),'20.000000');
  }finally{await app.close();}
});

test('Streaming Club y un proveedor directo configurado cobran en Bs sin saldo prepago ni Binance',async()=>{
  const store=new MemoryStore(),app=await boot(store);
  try{
    const admin=await app.login('admin',adminPassword);
    await store.change('club-simulado',null,s=>{
      s.providers.push({id:'club',name:'Streaming Club',paymentMode:'sin_configurar',walletId:'',commissionPct:'0'});
    });
    const before=await store.read();
    const club=(await get(admin,'state')).data.providers.find(p=>p.id==='club');
    assert.deepEqual(club.chargePolicy,{key:'streaming-club',mode:'direct',currency:'BOB'});
    assert.equal(before.wallets.some(w=>w.providerId==='club'),false);
    const config=await post(admin,'config',{type:'provider',revision:before.revision,data:{name:'Proveedor amigo ficticio',paymentMode:'directo_bob',commissionPct:'0',loginRequired:false}});
    assert.equal(config.status,200);
    const current=(await get(admin,'state')).data;
    const custom=current.providers.find(p=>p.name==='Proveedor amigo ficticio');
    assert.equal(custom.chargePolicy.currency,'BOB');
    assert.equal(custom.chargePolicy.mode,'direct');
    assert.equal(custom.walletId,'');
    assert.equal(current.wallets.some(w=>w.providerId===custom.id),false);
    await store.operation({type:'deposit',walletId:'bank',amount:'100',rate:'13',note:'Fondo ficticio'},'club-bank-seed',adminActor);
    const binance=await balance(store,'binance');
    const sale={type:'sale',providerId:'club',destinationId:'bank',product:'Netflix ficticio',client:{name:'Prueba Club',phone:''},cost:'35',costCurrency:'BOB',received:'45',rate:'13',directProviderPayment:true};
    const saved=await post(admin,'operation',{key:'club-sale',command:sale});
    assert.equal(saved.status,200);
    const op=(await store.allOperations()).find(o=>o.id===saved.data.id);
    assert.equal(op.profitBOB,'10.000000');
    assert.deepEqual(op.entries.map(({walletId,delta})=>[walletId,delta]),[['bank','-35.000000'],['bank','45.000000']]);
    assert.equal(await balance(store,'bank'),'110.000000');
    assert.equal(await balance(store,'binance'),binance);
    assert.equal((await post(admin,'operation',{key:'club-wrong-currency',command:{...sale,costCurrency:'USDT'}})).status,400);
    const manual=await post(admin,'operation',{key:'friend-sale',command:{...sale,providerId:custom.id}});
    assert.equal(manual.status,200);
    assert.equal(await balance(store,'bank'),'120.000000');
    assert.equal(await balance(store,'binance'),binance);
  }finally{await app.close();}
});
