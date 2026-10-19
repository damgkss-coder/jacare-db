import test from 'node:test';import assert from 'node:assert/strict';
import { Store,MemoryStore,seed } from '../src/store.mjs';
import { makeServer } from '../src/server.mjs';
import { configure } from '../src/config.mjs';
import { report } from '../src/analytics.mjs';
import { validateBackup } from '../src/validation.mjs';
import { scanProvider,extractProducts,extractSiteCards } from '../src/providers.mjs';
import { PGlite } from '@electric-sql/pglite';
const deposit={type:'deposit',walletId:'binance',amount:'20',rate:'13',note:'Capital inicial'};
const sale={type:'sale',providerId:'tecno',destinationId:'bank',cost:'1',received:'26',rate:'13',product:'Netflix',client:{name:'Cliente de prueba',phone:'+59170000000'}};
test('PostgreSQL: migración, venta atómica, rollback, idempotencia, backup y cuota',async()=>{
  const db=new PGlite();await db.waitReady;
  const query=async(sql,args)=>!args&&sql.includes('CREATE TABLE')?{rows:await db.exec(sql)}:db.query(sql,args);
  const pool={query,connect:async()=>({query,release(){}})},store=new Store(pool);
  try{
    await store.init();await store.init();assert.equal((await store.read()).offers.length,177);
    await store.operation(deposit,'deposit');
    await store.operation({type:'transfer',sourceId:'binance',destinationId:'tecno',sent:'10',received:'9.09',fee:'0',rate:'13',commissionNote:'Diferencia incluida por proveedor'},'recarga');
    const before=await store.read();assert.equal(before.wallets.find(w=>w.id==='tecno').basisUSDT,'10.000000');
    await store.operation(sale,'venta');await store.operation(sale,'venta');
    const after=await store.read();assert.equal(after.operationCount,3);assert.equal(after.wallets.find(w=>w.id==='bank').balance,'26.000000');
    assert.equal(after.wallets.find(w=>w.id==='tecno').balance,'8.090000');
    const backup=await store.backup();assert.doesNotThrow(()=>validateBackup(backup));
    const r=report(backup.state,backup.operations);assert.equal(r.incomeUSDT,'2.000000');assert.equal(r.costUSDT,'1.100110');assert.equal(r.profitUSDT,'0.899890');
    await assert.rejects(store.operation({...sale,cost:'999'},'bad-sale'),/insuficiente/);
    const unchanged=await store.read();assert.equal(unchanged.operationCount,3);assert.deepEqual(unchanged.wallets,after.wallets);
    await assert.rejects(store.change('invalid',after.revision,s=>{s.wallets[0].balance='999';throw Error('rechazar');}),/rechazar/);
    assert.deepEqual((await store.read()).wallets,after.wallets);
    assert.equal(await store.reserveAI(1),true);assert.equal(await store.reserveAI(1),false);
    backup.state.wallets[0].balance='999';assert.throws(()=>validateBackup(backup),/coinciden/);
    const saleRow=after.operations.find(o=>o.type==='sale');
    await store.operation({type:'reversal',targetId:saleRow.id,note:'Registro de prueba equivocado',rate:'15'},'undo');
    const restored=await store.read();assert.equal(restored.wallets.find(w=>w.id==='tecno').balance,'9.090000');
    const finalBackup=await store.backup();assert.doesNotThrow(()=>validateBackup(finalBackup));
    assert.equal(report(finalBackup.state,finalBackup.operations).profitUSDT,'0.000000');
    await assert.rejects(store.operation({type:'reversal',targetId:saleRow.id,note:'Repetida',rate:'13'},'undo-again'),/ya fue anulado/);
  }finally{await db.close();}
});
test('Escrituras simultáneas no permiten gastar dos veces el mismo saldo',async()=>{
  const store=new MemoryStore();await store.operation({...deposit,amount:'3'},'fund');
  const command={...sale,providerId:'gudfy',cost:'3'};
  const results=await Promise.allSettled([store.operation(command,'a'),store.operation(command,'b')]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  assert.equal((await store.read()).wallets.find(w=>w.id==='binance').balance,'0.000000');
});
test('Comisiones configurables no alteran movimientos previos ni asignan paridad',()=>{
  const s=structuredClone(seed);configure(s,'provider',{id:'tecno',name:'TecnoStream',url:'https://streamingtecno.com/',paymentMode:'prepago',commissionPct:'9.1',commissionKnown:true,loginRequired:true});
  assert.equal(s.providers.find(p=>p.id==='tecno').commissionPct,'9.100000');
  assert.equal(s.wallets.find(w=>w.id==='tecno').balance,'0');
  configure(s,'provider',{id:'tecno',name:'TecnoStream',url:'https://streamingtecno.com/',paymentMode:'prepago',commissionPct:'0',commissionKnown:true,loginRequired:true});
  assert.equal(s.providers.find(p=>p.id==='tecno').commissionPct,'0.000000');
});
test('Conectores: sin credenciales, sin SSRF, sin inventar precios o garantías',async()=>{
  let called=false;const fetcher=()=>{called=true;throw Error('no debe llamar');};
  assert.equal((await scanProvider({loginRequired:true,url:'https://streamingtecno.com/'},fetcher)).status,'manual');
  assert.equal((await scanProvider({url:'https://127.0.0.1/'},fetcher)).status,'manual');assert.equal(called,false);
  const html='<script type="application/ld+json">{"@type":"Product","name":"Netflix","offers":{"price":"1.5","priceCurrency":"USD"}}</script>';
  const products=extractProducts(html,'https://gudfy.com');assert.equal(products[0].currency,'USD');assert.equal(products[0].guarantee,'Por confirmar');assert.equal(products[0].stock,null);
});
test('Extractores públicos separan descuentos, garantía y duración del servicio',()=>{
  const gudfy='<article class="mp-card"><a class="mp-card-primary-link" href="/marketplace/p/netflix-1"></a><h3 class="mp-card-hero-name">Netflix</h3><div class="mp-price-main">Desde USD 2.20</div><span class="mp-offer-type">PERFIL</span><span class="mp-mod-warranty">30d</span><span class="mp-public-offer-chip" title="Premium · 1 mes"></span><span class="mp-public-offer-chip" title="Desde 2 unidades: USD 2,20 c/u"></span><a class="mp-card-seller-link">Vendedor</a></article>';
  const a=extractSiteCards(gudfy,'https://gudfy.com/cuentas/netflix')[0];assert.equal(a.price,null);assert.equal(a.duration,1);assert.equal(a.unit,'meses');assert.equal(a.guarantee,'30d');assert.match(a.notes,/2 unidades/);
  const premium='<div class="card"><div class="fs-15"><span class="text-primary">34,00Bs</span></div><h3><a href="/product/capcut">CAPCUT PRO 40 DIAS GARANTIA 30 DIAS</a></h3></div>';
  const b=extractSiteCards(premium,'https://premium-latam-31.marketflixmedia.com/search?page=1')[0];assert.equal(b.price,'34.00');assert.equal(b.duration,40);assert.equal(b.guarantee,'30 DIAS');assert.equal(b.currency,'BOB');
});
test('HTTP: autenticación, CSRF, secretos, venta y Gemini desactivado',async()=>{
  const store=new MemoryStore();const server=makeServer(store,{origin:'http://127.0.0.1:32187',password:'contrasena-de-prueba-larga',secret:'secreto-de-prueba-con-mas-de-32-caracteres',aiEnabled:false});
  await new Promise(resolve=>server.listen(32187,'127.0.0.1',resolve));
  const base='http://127.0.0.1:32187';let cookie='';
  const post=(path,b,origin=base)=>fetch(base+'/api/'+path,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','X-Jacare-Request':'1',Cookie:cookie},body:JSON.stringify(b)});
  try{
    assert.equal((await fetch(base+'/api/state')).status,401);
    assert.equal((await fetch(base+'/.env')).status,404);
    assert.equal((await post('login',{password:'contrasena-de-prueba-larga'},'https://otro.example')).status,403);
    const login=await post('login',{password:'contrasena-de-prueba-larga'});assert.equal(login.status,200);cookie=login.headers.get('set-cookie').split(';')[0];
    const state=await fetch(base+'/api/state',{headers:{Cookie:cookie}});assert.equal(state.status,200);assert.equal((await state.json()).offers.length,177);
    assert.equal((await post('operation',{key:'fund',command:deposit})).status,200);
    assert.equal((await post('chat',{question:'Saldo'})).status,503);
    const page=await fetch(base+'/');assert.equal(page.status,200);assert.match(page.headers.get('content-security-policy'),/frame-ancestors 'none'/);
  }finally{await new Promise(resolve=>server.close(resolve));}
});
