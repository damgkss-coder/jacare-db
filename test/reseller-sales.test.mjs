import assert from 'node:assert/strict';
import http from 'node:http';
import {randomUUID} from 'node:crypto';
import test from 'node:test';
import {PGlite} from '@electric-sql/pglite';
import {makeServer} from '../src/server.mjs';
import {MemoryStore,Store} from '../src/store.mjs';
import {makeResellerSale,resellerSaleInput} from '../src/reseller-sales.mjs';
import {validateBackup} from '../src/validation.mjs';

const path='/api/reseller-sales',adminPassword='administrador-de-pruebas-12345',password='revendedor-de-pruebas-12345';
async function boot(store){
  const reserve=http.createServer();
  await new Promise(resolve=>reserve.listen(0,'127.0.0.1',resolve));
  const {port}=reserve.address(),origin='http://127.0.0.1:'+port;
  const app=makeServer(store,{origin,password:adminPassword,secret:'reseller-sales-test-secret-longer-than-32-characters',hqWorker:false});
  await new Promise(resolve=>reserve.close(resolve));
  await new Promise((resolve,reject)=>{app.once('error',reject);app.listen(port,'127.0.0.1',resolve);});
  return {
    async close(){await new Promise(resolve=>app.close(resolve));},
    async session(username,password){
      let cookie='';
      async function call(url,{method='GET',body,headers={}}={}){
        const r=await fetch(origin+url,{method,headers:{Cookie:cookie,Origin:origin,'X-Jacare-Request':'1','Content-Type':'application/json',...headers},body:body===undefined?undefined:JSON.stringify(body)});
        return {status:r.status,data:await r.json(),cookie:r.headers.get('set-cookie'),cache:r.headers.get('cache-control')};
      }
      if(username){
        const r=await call('/api/login',{method:'POST',body:{username,password}});
        assert.equal(r.status,200);cookie=r.cookie.split(';')[0];
      }
      return call;
    },
  };
}
const post=(call,url,body)=>call(url,{method:'POST',body});
const patch=(call,id,body)=>call(path+'/'+id,{method:'PATCH',body});
const makeSale=(modify={})=>({id:randomUUID(),product:'Spotify 1 mes (ejemplo)',date:'2026-12-16',wholesaleBs:30,...modify});
const clean=(sale)=>{
  for(const key of ['supplierCostBs','supplierAmount','supplierCurrency','supplierRate','supplierSettlement','supplierSettlementSuggested','centralSaleBs','adminMarginBs','supplierCostCents','original','confirmedBy'])assert.equal(Object.hasOwn(sale,key),false,key);
};

async function fixture(app){
  const admin=await app.session('admin',adminPassword);
  const sellers=[];
  for(const username of ['patrick','otro']){
    const r=await post(admin,'/api/users/save',{name:username,username,password});
    assert.equal(r.status,200);sellers.push({id:r.data.id,username});
  }
  const me=await app.session('patrick',password),other=await app.session('otro',password);
  return {admin,me,other,pat:sellers[0],oth:sellers[1]};
}

const adminActor={id:'admin',role:'admin',name:'Administrador'};
const sellerActor=({id,username})=>({id,username,name:username,role:'seller',active:true});
async function seedLegacy(store,body,actor){
  const input=resellerSaleInput(body,actor),seller=await store.getUser(input.resellerId);
  return store.createResellerSale(makeResellerSale(input,seller,actor,new Date().toISOString()));
}

test('Registro compartido por HTTP: Central asigna, Patrick reporta y solo Central confirma',async()=>{
  const store=new MemoryStore(), app=await boot(store);
  try{
    const {admin,me,other,pat}=await fixture(app);
    const an=await app.session(), anon=await an(path);
    assert.equal(anon.status,401);
    const before=await store.read();
    const input=makeSale({resellerId:pat.id,supplierCostBs:28});
    assert.equal((await post(admin,path,input)).status,400,'no se permite crear una nueva venta sin ficha');
    await seedLegacy(store,input,adminActor);
    const pending=await post(admin,path,input);
    assert.equal(pending.status,200);assert.equal(pending.data.sale.status,'assigned');
    assert.equal(pending.data.sale.adminMarginBs,2);assert.equal(pending.data.sale.retailBs,null);
    assert.equal((await patch(admin,input.id,{status:'confirmed'})).status,409,'no cobro antes de que la venta se informe');
    const got=await me(path);assert.equal(got.cache,'no-store');assert.deepEqual(Object.keys(got.data),['sales']);
    assert.equal(got.data.sales[0].id,input.id);clean(got.data.sales[0]);
    assert.equal((await other(path)).data.sales.length,0);
    assert.equal((await patch(other,input.id,{retailBs:40})).status,404);
    assert.equal((await me(path+'/'+input.id,{method:'PATCH',headers:{'X-Jacare-Request':'0'},body:{retailBs:40}})).status,403);
    assert.equal((await me(path+'/'+input.id,{method:'PATCH',headers:{Origin:'https://otro.example'},body:{retailBs:40}})).status,403);
    assert.equal((await me('/api/operation',{method:'PATCH',body:{}})).status,405);
    const retail={retailBs:'40.00',date:'2026-12-17'};
    const updated=await patch(me,input.id,retail);
    assert.equal(updated.status,200);assert.equal(updated.data.sale.status,'reported');
    assert.equal(updated.data.sale.date,'2026-12-17');
    assert.equal(updated.data.sale.resellerMarginBs,10);clean(updated.data.sale);
    assert.deepEqual((await patch(me,input.id,retail)).data,updated.data,'retry report');
    assert.equal((await patch(me,input.id,{retailBs:41})).status,409,'original retail is immutable');
    assert.equal((await patch(me,input.id,{status:'confirmed'})).status,403);
    const [p1,p2]=await Promise.all([patch(admin,input.id,{status:'confirmed'}),patch(admin,input.id,{status:'confirmed'})]);
    assert.equal(p1.status,200);assert.deepEqual(p1.data,p2.data);
    assert.equal(p1.data.sale.adminMarginBs,2);
    assert.equal(p1.data.sale.status,'confirmed');assert.ok(p1.data.sale.confirmedAt);
    assert.equal((await me(path)).data.sales[0].status,'confirmed');
    assert.deepEqual((await post(admin,path,input)).data,p1.data,'retry create after subsequent update');
    assert.equal((await post(admin,path,{...input,wholesaleBs:29})).status,409,'ID cannot be reused for another sale');
    assert.equal((await patch(admin,input.id,{status:'confirmed',supplierCostBs:29})).status,409);
    assert.deepEqual(await store.read(),before,'cash, operations, accounts and stock were not touched');
  }finally{await app.close();}
});

test('Reporte directo, privacidad de administracion y validacion de importes centavo a centavo',async()=>{
  const store=new MemoryStore(), app=await boot(store);
  try{
    const {admin,me,other,pat,oth}=await fixture(app);
    const sale=makeSale({wholesaleBs:'30,10',retailBs:30});
    assert.equal((await post(me,path,sale)).status,403,'no se permite crear reportes sin ficha');
    await seedLegacy(store,sale,sellerActor(pat));
    const results=await Promise.all([post(me,path,sale),post(me,path,sale)]);
    for(const r of results){assert.equal(r.status,200);assert.equal(r.data.sale.resellerMarginBs,-0.10);clean(r.data.sale);}
    assert.deepEqual(results[0].data,results[1].data);
    assert.equal((await me(path)).data.sales.length,1);
    assert.equal((await other(path)).data.sales.length,0);
    assert.equal((await post(other,path,sale)).status,409);
    assert.equal((await post(me,path,makeSale({resellerId:oth.id,retailBs:40}))).status,403);
    assert.equal((await post(me,path,makeSale({supplierCostBs:null,retailBs:40}))).status,403);
    assert.equal((await post(me,path,makeSale())).status,400,'el reporte directo necesita precio real');
    assert.equal((await post(me,path,makeSale({retailBs:40.001}))).status,400);
    assert.equal((await post(me,path,makeSale({retailBs:40,date:'2026-02-29'}))).status,400);
    assert.equal((await post(me,path,makeSale({id:'invalid',retailBs:40}))).status,400);
    const saved=(await admin(path)).data;
    assert.deepEqual(saved.resellers.map(u=>u.displayName).sort(),['otro','patrick']);
    assert.equal(saved.sales[0].resellerId,pat.id);
    assert.equal(saved.sales[0].supplierCostBs,null);assert.equal(saved.sales[0].adminMarginBs,null);
    const confirmed=await patch(admin,sale.id,{status:'confirmed',supplierCostBs:'29.09'});
    assert.equal(confirmed.status,200);assert.equal(confirmed.data.sale.adminMarginBs,1.01);
    clean((await me(path)).data.sales[0]);
    await post(admin,'/api/users/active',{id:oth.id,active:false});
    assert.equal((await other(path)).status,401);
    assert.equal((await post(admin,path,makeSale({resellerId:oth.id}))).status,400);
  }finally{await app.close();}
});

test('PostgreSQL: persiste tras reiniciar el servidor, audita una vez y no mueve caja',async()=>{
  const db=new PGlite();await db.waitReady;
  const query=async(sql,args)=>!args&&sql.includes('CREATE TABLE')?{rows:await db.exec(sql)}:db.query(sql,args);
  const pool={query,connect:async()=>({query,release(){}})};
  const store=new Store(pool);await store.init();
  let app=await boot(store);
  try{
    const {admin,me,pat}=await fixture(app),input=makeSale({resellerId:pat.id,retailBs:40});
    await seedLegacy(store,input,adminActor);
    assert.equal((await post(admin,path,input)).status,200);
    const confirmed=await patch(admin,input.id,{status:'confirmed',supplierCostBs:28});
    assert.equal(confirmed.status,200);
    assert.deepEqual((await patch(admin,input.id,{status:'confirmed'})).data,confirmed.data);
    assert.equal((await me(path)).data.sales[0].status,'confirmed');
    await app.close();app=await boot(new Store(pool));
    const adminAgain=await app.session('admin',adminPassword);
    assert.deepEqual((await adminAgain(path)).data.sales,[confirmed.data.sale]);
    assert.equal((await query('SELECT count(*)::int AS n FROM reseller_sales')).rows[0].n,1);
    const audited=await query("SELECT action FROM audit WHERE action LIKE 'reseller-sale:%' ORDER BY id");
    assert.deepEqual(audited.rows.map(r=>r.action),['reseller-sale:reported','reseller-sale:confirmed']);
    assert.equal((await query('SELECT count(*)::int AS n FROM operations')).rows[0].n,0);
  }finally{await app.close();await db.close();}
});

const sourceAccount=(id,fields={})=>({
  id,product:'Spotify Premium 1 mes',code:'P-A1B2C3D4',accountType:'1 mes',expiresAt:'2099-12-31',
  cost:'99',currency:'BOB',rate:'13',costBOB:'28.004999',
  username:'private-user@example.test',client:{name:'Private Customer',phone:'+11234567890'},
  sealed:{data:'private-password'},...fields,
});
const assignment=(accountId,resellerId)=>({id:randomUUID(),accountId,resellerId,date:'2026-12-16',wholesaleBs:30});

test('Una ficha existente se asigna una sola vez, deriva el costo privado y conserva cuenta, caja y propietario',async()=>{
  const store=new MemoryStore(),app=await boot(store);
  try{
    const {admin,me,other,pat,oth}=await fixture(app);
    const accounts=[
      sourceAccount('spotify-one'),sourceAccount('inactive',{archived:true}),sourceAccount('cancelled',{cancelled:true}),
      sourceAccount('expired',{expiresAt:'2000-01-01'}),sourceAccount('other-owned',{ownerId:oth.id}),
      sourceAccount('native-usdt',{costBOB:null,currency:'USDT',cost:'2.225'}),
      sourceAccount('native-bob',{costBOB:null,cost:'24.25'}),
      sourceAccount('unknown',{costBOB:null,currency:'CREDIT'}),
    ];
    await store.change('fixture',null,s=>{s.accounts=accounts;});
    const candidate=(await admin(path)).data.eligibleAccounts;
    assert.deepEqual(Object.fromEntries(candidate.map(a=>[a.id,a.supplierCostBs])),
      {'spotify-one':28,'native-usdt':28.93,'native-bob':24.25,unknown:null});
    assert.deepEqual(Object.keys(candidate[0]).sort(),['id','label','product','supplierCostBs']);
    assert.doesNotMatch(JSON.stringify(candidate),/private-user|Private Customer|private-password|1234567890/);
    assert.equal(Object.hasOwn((await me(path)).data,'eligibleAccounts'),false);
    for(const id of ['inactive','cancelled','expired','other-owned','unknown-id'])
      assert.equal((await post(admin,path,assignment(id,pat.id))).status,400,id);
    const input=assignment('spotify-one',pat.id);
    assert.equal((await post(me,path,input)).status,403);
    assert.equal((await post(admin,path,{...input,product:'Forged'})).status,400);
    assert.equal((await post(admin,path,{...input,supplierCostBs:1})).status,400);
    const before=await store.read();
    const otherInput=assignment('spotify-one',oth.id);
    const [a,b]=await Promise.all([post(admin,path,input),post(admin,path,otherInput)]);
    // La exclusión es lo importante; no se puede garantizar qué solicitud llega primero.
    assert.deepEqual([a.status,b.status].sort((x,y)=>x-y),[200,409]);
    const [winner,winningInput,winnerSession,loserSession]=a.status===200?[a,input,me,other]:[b,otherInput,other,me];
    assert.equal(winner.data.sale.accountId,'spotify-one');assert.match(winner.data.sale.accountLabel,/P-A1B2C3D4/);
    assert.equal(winner.data.sale.product,'Spotify Premium 1 mes');assert.equal(winner.data.sale.supplierCostBs,28);
    assert.deepEqual((await post(admin,path,winningInput)).data,winner.data,'retry same assignment');
    assert.equal((await admin(path)).data.eligibleAccounts.some(x=>x.id==='spotify-one'),false);
    assert.equal((await loserSession(path)).data.sales.length,0);
    const sellerView=(await winnerSession(path)).data.sales[0];clean(sellerView);
    assert.equal(Object.hasOwn(sellerView,'accountId'),false);assert.equal(Object.hasOwn(sellerView,'accountLabel'),false);
    assert.equal((await patch(winnerSession,winningInput.id,{retailBs:40})).data.sale.resellerMarginBs,10);
    assert.equal((await patch(admin,winningInput.id,{status:'confirmed',supplierCostBs:27})).status,400);
    const receipt=await patch(admin,winningInput.id,{status:'confirmed'});
    assert.equal(receipt.status,200);assert.equal(receipt.data.sale.adminMarginBs,2);
    assert.equal(receipt.data.sale.status,'confirmed');
    assert.equal((await winnerSession(path)).data.sales[0].status,'confirmed');
    assert.deepEqual(await store.read(),before,'no se reescribe la ficha, sus credenciales ni los saldos');

    const unknown=assignment('unknown',pat.id);
    assert.equal((await post(admin,path,unknown)).data.sale.supplierCostBs,null);
    await patch(me,unknown.id,{retailBs:40});
    assert.equal((await patch(admin,unknown.id,{status:'confirmed',supplierCostBs:28})).data.sale.adminMarginBs,2);
    const legacy=makeSale({retailBs:40});
    await seedLegacy(store,legacy,sellerActor(pat));
    assert.equal((await post(me,path,legacy)).status,200,'se conserva el registro histórico sin enlace');
  }finally{await app.close();}
});

test('PostgreSQL: enlaza la ficha persistida, excluye el vínculo del selector y aplica unicidad en la base',async()=>{
  const db=new PGlite();await db.waitReady;
  const query=async(sql,args)=>!args&&sql.includes('CREATE TABLE')?{rows:await db.exec(sql)}:db.query(sql,args);
  const pool={query,connect:async()=>({query,release(){}})},store=new Store(pool);await store.init();
  let app=await boot(store);
  try{
    const {admin,me,pat,oth}=await fixture(app),input=assignment('sku-one',pat.id);
    await store.change('fixture',null,s=>{s.accounts=[sourceAccount('sku-one'),sourceAccount('sku-two')];});
    assert.equal((await admin(path)).data.eligibleAccounts.length,2);
    const created=await post(admin,path,input);
    assert.equal(created.status,200);assert.equal(created.data.sale.supplierCostBs,28);
    assert.equal((await post(admin,path,assignment('sku-one',oth.id))).status,409);
    const saved=await query('SELECT account_id FROM reseller_sales WHERE id=$1',[input.id]);assert.equal(saved.rows[0].account_id,input.accountId);
    const legacy=makeSale({retailBs:40});
    await seedLegacy(store,legacy,sellerActor(pat));
    assert.equal((await post(me,path,legacy)).status,200);
    await assert.rejects(query('UPDATE reseller_sales SET account_id=$1 WHERE id=$2',[input.accountId,legacy.id]),e=>e.code==='23505');
    await store.change('fixture-archive',null,s=>{Object.assign(s.accounts[0],{archived:true,costBOB:'29.00'});});
    assert.deepEqual((await post(admin,path,input)).data,created.data,'reintentar usa el snapshot previo');
    await app.close();app=await boot(new Store(pool));
    const nextAdmin=await app.session('admin',adminPassword),nextMe=await app.session('patrick',password);
    assert.deepEqual((await nextAdmin(path)).data.eligibleAccounts.map(a=>a.id),['sku-two']);
    assert.equal((await patch(nextMe,input.id,{retailBs:40})).status,200);
    const confirmed=await patch(nextAdmin,input.id,{status:'confirmed'});
    assert.equal(confirmed.status,200);assert.equal(confirmed.data.sale.adminMarginBs,2);
    assert.equal((await query("SELECT count(*)::int n FROM audit WHERE action='reseller-sale:assigned'")).rows[0].n,1);
  }finally{await app.close();await db.close();}
});

const manualSale=(overrides={})=>({
  id:randomUUID(),product:'Spotify Premium',date:'2026-12-16',serviceType:'Perfil individual',
  clientName:'Cliente de prueba',clientPhone:'+59170000001',
  wholesaleBs:'30.00',retailBs:'40.00',durationDays:'30',
  accountEmail:'cuenta@example.test',accountPassword:'test-password-only-not-production',
  ...overrides,
});
const reveal=(call,id,headers)=>call(path+'/'+id+'/secret',{method:'POST',body:{},headers});

test('Venta manual: registro una sola vez, márgenes separados, vencimiento y contraseña privada',async()=>{
  const store=new MemoryStore(),app=await boot(store);
  try{
    const {admin,me,other,pat}=await fixture(app),input=manualSale();
    const before=await store.read();
    const [one,two]=await Promise.all([post(me,path,input),post(me,path,input)]);
    assert.equal(one.status,200);assert.deepEqual(one.data,two.data);
    const s=one.data.sale;
    assert.equal(s.manual,true);assert.equal(s.status,'reported');
    assert.equal(s.resellerId,pat.id);assert.equal(s.resellerMarginBs,10);
    assert.equal(s.durationDays,30);assert.equal(s.expiresAt,'','la duración no registra el vencimiento sin confirmación del vendedor');assert.equal(s.hasPassword,true);
    assert.equal(s.clientName,input.clientName);assert.equal(s.accountEmail,input.accountEmail);
    assert.equal(s.clientPhone,input.clientPhone);assert.equal(s.serviceType,input.serviceType);
    clean(s);assert.ok(!JSON.stringify(s).includes(input.accountPassword));
    const persisted=await store.getResellerSale(input.id);
    assert.deepEqual(Object.keys(persisted.original),['fingerprint']);
    assert.ok(persisted.sealed.data);assert.ok(!JSON.stringify(persisted).includes(input.accountPassword));
    assert.equal((await post(me,path,{...input,accountPassword:'changed'})).status,409);
    assert.equal((await me(path)).data.sales[0].hasPassword,true);
    assert.equal((await other(path)).data.sales.length,0);
    assert.equal((await reveal(other,input.id)).status,404);
    const anon=await app.session();assert.equal((await reveal(anon,input.id)).status,401);
    assert.equal((await me(path+'/'+input.id+'/secret')).status,405);
    assert.equal((await reveal(me,input.id,{Origin:'https://otro.example'})).status,403);
    assert.equal((await reveal(me,input.id,{'X-Jacare-Request':'0'})).status,403);
    for(const account of [admin,me]){
      const r=await reveal(account,input.id);assert.equal(r.status,200);assert.equal(r.cache,'no-store');assert.deepEqual(r.data,{password:input.accountPassword});
    }
    assert.equal((await patch(me,input.id,{supplierCostBs:28})).status,403);
    assert.equal((await patch(other,input.id,{supplierCostBs:28})).status,404);
    assert.equal((await admin(path)).data.sales[0].adminMarginBs,null);
    const cost=await patch(admin,input.id,{supplierCostBs:28});
    assert.equal(cost.status,200);assert.equal(cost.data.sale.status,'reported');assert.equal(cost.data.sale.adminMarginBs,2);
    assert.equal(cost.data.sale.confirmedAt,null);
    clean((await me(path)).data.sales[0]);
    assert.equal((await patch(admin,input.id,{status:'confirmed'})).data.sale.adminMarginBs,2);
    assert.equal((await admin(path)).data.sales.length,1);
    assert.deepEqual(await store.read(),before,'no modifica operaciones, saldos, inventario ni clientes de Central');
  }finally{await app.close();}
});

test('Venta manual: reutiliza clientes propios y valida campos de cobro, celular y vigencia',async()=>{
  const store=new MemoryStore(),app=await boot(store);
  try{
    const {admin,me,other}=await fixture(app);
    assert.equal((await post(me,'/api/config',{type:'client',data:{name:'Contacto existente',phone:'+59170001000'}})).status,200);
    const kept=(await me('/api/state')).data.clients.find(c=>c.name==='Contacto existente');
    assert.ok(kept?.id);
    const input=manualSale({clientId:kept.id,clientName:'ignored by snapshot',clientPhone:'',wholesaleBs:0,
      expiresAt:'2026-12-20',accountPassword:'',accountEmail:''});
    assert.equal((await post(other,path,input)).status,400);
    const saved=await post(me,path,input);
    assert.equal(saved.status,200);assert.equal(saved.data.sale.clientName,'Contacto existente');
    assert.equal(saved.data.sale.clientPhone,'+59170001000');assert.equal(saved.data.sale.wholesaleBs,0);
    assert.equal(saved.data.sale.expiresAt,'2026-12-20');assert.equal(saved.data.sale.durationDays,30);
    assert.equal(saved.data.sale.hasPassword,false);assert.equal((await reveal(me,input.id)).status,404);
    assert.equal((await post(me,path,manualSale({clientPhone:'',durationDays:'',accountPassword:'',accountEmail:''}))).status,200);
    assert.equal((await post(admin,path,manualSale())).status,403);
    for(const invalid of [
      {accountEmail:'not-email'},{durationDays:'3.5'},{durationDays:9999},{wholesaleBs:'3.333'},
      {retailBs:0},{clientPhone:'76789887'},{clientName:' '},{serviceType:''},{expiresAt:'2026-12-15'},
      {status:'confirmed'},{supplierCostBs:28},{walletId:'any'},{providerId:'any'},
    ])assert.equal((await post(me,path,manualSale(invalid))).status,400,JSON.stringify(invalid));
  }finally{await app.close();}
});

test('PostgreSQL: conserva credenciales cifradas y el costo administrativo no confirma ni mueve una venta',async()=>{
  const db=new PGlite();await db.waitReady;
  const query=async(sql,args)=>!args&&sql.includes('CREATE TABLE')?{rows:await db.exec(sql)}:db.query(sql,args);
  const pool={query,connect:async()=>({query,release(){}})},store=new Store(pool);await store.init();
  let app=await boot(store);
  try{
    const {me,admin,pat}=await fixture(app);
    await post(me,'/api/config',{type:'client',data:{name:'Contacto existente',phone:'+59170001000'}});
    const client=(await me('/api/state')).data.clients.find(c=>c.name==='Contacto existente');
    const input=manualSale({clientId:client.id});
    const created=await post(me,path,input);assert.equal(created.status,200);assert.equal(created.data.sale.clientName,'Contacto existente');
    const cost=await patch(admin,input.id,{supplierCostBs:'28,25'});
    assert.equal(cost.status,200);assert.equal(cost.data.sale.status,'reported');assert.equal(cost.data.sale.adminMarginBs,1.75);
    assert.equal((await admin(path)).data.sales[0].confirmedAt,null);
    const stored=(await query('SELECT data FROM reseller_sales WHERE id=$1',[input.id])).rows[0].data;
    assert.ok(!JSON.stringify(stored).includes(input.accountPassword));assert.ok(stored.sealed.iv);
    assert.ok(!Object.hasOwn((await store.listResellerSales(pat.id))[0],'sealed'));
    const audits=(await query("SELECT action,details FROM audit WHERE action LIKE 'reseller-sale:%' ORDER BY id")).rows;
    assert.deepEqual(audits.map(r=>r.action),['reseller-sale:reported','reseller-sale:cost']);
    assert.ok(!JSON.stringify(audits).includes(input.accountPassword));
    assert.equal((await query('SELECT count(*)::int n FROM operations')).rows[0].n,0);
    await app.close();app=await boot(new Store(pool));
    const nextMe=await app.session('patrick',password);
    assert.equal((await nextMe(path)).data.sales[0].hasPassword,true);
    assert.deepEqual((await reveal(nextMe,input.id)).data,{password:input.accountPassword});
  }finally{await app.close();await db.close();}
});

test('El estado de un revendedor omite distribuidores, inventario, saldos y referencias indirectas',async()=>{
  const store=new MemoryStore(),app=await boot(store);
  try{
    const {admin,me,pat,oth}=await fixture(app);
    await store.change('test-private-metadata',null,s=>{
      s.providers.push({id:'private-vendor',name:'Private Vendor',walletId:'private-wallet',paymentMode:'prepago'});
      s.wallets.push({id:'private-wallet',name:'Private Balance',currency:'BOB',balance:'9999.99'});
      s.offers.push({id:'private-offer',providerId:'private-vendor',product:'Inventory Product',price:'11.11'});
      s.inventory=[{id:'private-inventory',providerId:'private-vendor'}];
      s.clients=[
        {id:'own-client',ownerId:pat.id,name:'Cliente',phone:''},
        {id:'old-exact',name:'Cliente sin propietario',phone:'+59170000001'},
        {id:'old-same-name',name:'Cliente',phone:'+59170000002'},
        {id:'other-owner-exact',ownerId:oth.id,name:'Cliente',phone:'+59170000001'},
      ];
      s.accounts=[{...sourceAccount('seller-owned',{ownerId:pat.id,saleId:'legacy-owned',providerName:'Private Vendor',providerId:'private-vendor',inventoryId:'private-inventory'})}];
      s.operations.push({
        id:'legacy-owned',type:'sale',userId:pat.id,product:'Servicio histórico',client:{name:'Cliente',phone:'+59170000001'},
        providerId:'private-vendor',inventoryId:'private-inventory',entries:[{walletId:'private-wallet',delta:'9999.99'}],
        fingerprint:'private-fingerprint',idempotencyKey:'private-key',
        comboItems:[{number:1,product:'Componente histórico',providerId:'private-vendor',inventoryId:'private-inventory'}],
        profitBOB:'2.000000',
      });
    });
    const view=(await me('/api/state')).data;
    assert.deepEqual(view.providers,[]);assert.deepEqual(view.offers,[]);assert.deepEqual(view.inventory,[]);
    assert.deepEqual(view.wallets,[]);
    assert.deepEqual(view.clients.map(c=>c.id),['own-client','old-exact']);
    assert.equal(view.accounts[0].product,'Spotify Premium 1 mes');
    assert.equal(view.operations[0].profitBOB,'2.000000');
    assert.equal(view.operations[0].comboItems[0].product,'Componente histórico');
    assert.doesNotMatch(JSON.stringify(view),/private-vendor|Private Vendor|private-wallet|Private Balance|private-offer|private-inventory|9999\.99|private-fingerprint|private-key/);
    assert.match(JSON.stringify((await admin('/api/state')).data),/Private Vendor/);
  }finally{await app.close();}
});

test('Central puede fijar, cambiar y quitar un distribuidor sin informar al revendedor ni confirmar un pago',async()=>{
  const store=new MemoryStore(),app=await boot(store);
  try{
    const {admin,me,other}=await fixture(app);
    await store.change('provider-fixture',null,s=>s.providers.push(
      {id:'auth-supplier-a',name:'Proveedor Privado A',url:'https://private.example',credentials:'secret-A',walletId:'supplier-wallet'},
      {id:'auth-supplier-b',name:'Proveedor Privado B'},
      {id:'auth-retired',name:'Proveedor Retirado',archived:true},
    ));
    const input=manualSale();
    const rep=await post(me,path,input);assert.equal(rep.status,200);
    for(const name of ['providerId','providerName'])assert.equal(Object.hasOwn(rep.data.sale,name),false);
    const adminView=(await admin(path)).data;
    assert.deepEqual(adminView.providers.find(p=>p.id==='auth-supplier-a'),{id:'auth-supplier-a',name:'Proveedor Privado A',walletCurrency:null});
    assert.ok(!adminView.providers.some(p=>p.id==='auth-retired'));
    assert.doesNotMatch(JSON.stringify(adminView.providers),/private\.example|secret-A|supplier-wallet/);
    assert.equal(adminView.sales[0].providerId,'');assert.equal(adminView.sales[0].providerName,'');
    assert.equal((await patch(me,input.id,{providerId:'auth-supplier-a'})).status,403);
    assert.equal((await patch(other,input.id,{providerId:'auth-supplier-a'})).status,404);
    assert.equal((await post(me,path,{...input,providerId:'auth-supplier-a'})).status,400);
    assert.equal((await patch(admin,input.id,{providerId:'auth-retired'})).status,400);
    assert.equal((await patch(admin,input.id,{providerId:'missing-provider'})).status,400);
    const snapshot=await store.read();
    const got=await patch(admin,input.id,{providerId:'auth-supplier-a',supplierCostBs:'28,00'});
    assert.equal(got.status,200);assert.equal(got.data.sale.providerId,'auth-supplier-a');
    assert.equal(got.data.sale.providerName,'Proveedor Privado A');assert.equal(got.data.sale.adminMarginBs,2);
    assert.equal(got.data.sale.status,'reported');assert.equal(got.data.sale.confirmedAt,null);
    const seller=(await me(path)).data;
    assert.equal(Object.hasOwn(seller,'providers'),false);
    assert.doesNotMatch(JSON.stringify(seller),/providerId|providerName|auth-supplier|Proveedor Privado|supplierCostBs|adminMarginBs/);
    const edited=await patch(admin,input.id,{providerId:'auth-supplier-b'});
    assert.equal(edited.data.sale.providerName,'Proveedor Privado B');assert.equal(edited.data.sale.supplierCostBs,28);
    const cleared=await patch(admin,input.id,{providerId:''});
    assert.equal(cleared.data.sale.providerId,'');assert.equal(cleared.data.sale.providerName,'');
    assert.equal((await admin(path)).data.sales[0].adminMarginBs,2);
    assert.deepEqual(await store.read(),snapshot,'ningún cambio de saldos, ficha, catálogo ni inventario');
  }finally{await app.close();}
});

test('PostgreSQL: origen histórico se lee de la ficha sin mostrar credenciales y la atribución persiste',async()=>{
  const db=new PGlite();await db.waitReady;
  const query=async(sql,args)=>!args&&sql.includes('CREATE TABLE')?{rows:await db.exec(sql)}:db.query(sql,args);
  const pool={query,connect:async()=>({query,release(){}})},store=new Store(pool);await store.init();
  let app=await boot(store);
  try{
    const {admin,me,pat}=await fixture(app);
    await store.change('provider-fixture',null,s=>{
      s.providers.push({id:'linked-source-vendor',name:'Origen privado'});
      s.accounts=[sourceAccount('linked-source',{providerId:'linked-source-vendor',providerName:'Origen privado'})];
    });
    const input=assignment('linked-source',pat.id);
    const created=await post(admin,path,input);
    assert.equal(created.status,200);assert.equal(created.data.sale.providerName,'Origen privado');
    // Simula una fila de la versión previa, antes de persistir un origen en la liquidación.
    await query("UPDATE reseller_sales SET data=data-'providerId'-'providerName' WHERE id=$1",[input.id]);
    const old=(await admin(path)).data.sales[0];
    assert.equal(old.providerId,'linked-source-vendor');assert.equal(old.providerName,'Origen privado');
    assert.doesNotMatch(JSON.stringify(old),/private-user|private-password|Private Customer/);
    assert.doesNotMatch(JSON.stringify((await me(path)).data),/linked-source-vendor|Origen privado/);
    assert.equal((await patch(admin,input.id,{providerId:'',supplierCostBs:28})).status,200);
    assert.equal((await admin(path)).data.sales[0].providerName,'','quitar marca conserva vacío aunque la ficha tenga origen');
    assert.equal((await patch(admin,input.id,{providerId:'linked-source-vendor',supplierCostBs:15})).status,400);
    const changed=await patch(admin,input.id,{providerId:'linked-source-vendor'});
    assert.equal(changed.status,200);assert.equal(changed.data.sale.supplierCostBs,28);
    await store.change('provider-archive',null,s=>{s.providers.find(x=>x.id==='linked-source-vendor').archived=true;});
    await app.close();app=await boot(new Store(pool));
    const reentered=await app.session('admin',adminPassword),stored=(await reentered(path)).data;
    assert.equal(stored.sales[0].providerName,'Origen privado');assert.equal(stored.sales[0].status,'assigned');
    assert.equal(stored.providers.some(x=>x.id==='linked-source-vendor'),false);
    assert.equal((await query("SELECT count(*)::int n FROM audit WHERE action='reseller-sale:provider'")).rows[0].n,2);
  }finally{await app.close();await db.close();}
});

test('Cobro real de Central es independiente del costo declarado por el revendedor y del precio público',async()=>{
  const store=new MemoryStore(),app=await boot(store);
  try{
    const {admin,me,other}=await fixture(app);
    await store.change('provider-fixture',null,s=>s.providers.push({id:'auth-private-price',name:'Proveedor interno'}));
    const input=manualSale({wholesaleBs:27,retailBs:40});
    assert.equal((await post(me,path,input)).data.sale.resellerMarginBs,13);
    assert.equal((await admin(path)).data.sales[0].centralSaleBs,null);
    assert.equal((await patch(me,input.id,{centralSaleBs:29})).status,403);
    assert.equal((await patch(other,input.id,{centralSaleBs:29})).status,404);
    assert.equal((await patch(admin,input.id,{centralSaleBs:29.001})).status,400);
    const before=await store.read();
    const change={providerId:'auth-private-price',supplierCostBs:25,centralSaleBs:'29.00'};
    const set=await patch(admin,input.id,change);
    assert.equal(set.status,200);assert.equal(set.data.sale.centralSaleBs,29);assert.equal(set.data.sale.adminMarginBs,4);
    assert.equal(set.data.sale.wholesaleBs,27);assert.equal(set.data.sale.status,'reported');
    assert.equal((await admin(path)).data.sales[0].centralSaleBs,29);
    const sale=(await me(path)).data.sales[0];
    clean(sale);assert.equal(sale.resellerMarginBs,13);assert.equal(sale.wholesaleBs,27);
    assert.deepEqual((await patch(admin,input.id,change)).data,set.data);
    assert.equal((await patch(admin,input.id,{centralSaleBs:0})).data.sale.adminMarginBs,-25);
    const cleared=await patch(admin,input.id,{centralSaleBs:null});
    assert.equal(cleared.data.sale.centralSaleBs,null);assert.equal(cleared.data.sale.adminMarginBs,2);
    assert.equal((await patch(admin,input.id,{centralSaleBs:''})).data.sale.centralSaleBs,null);
    assert.deepEqual(await store.read(),before,'no toca saldos, inventario, Shop ni precios públicos');
  }finally{await app.close();}
});

test('Central convierte USD o USDT en la venta con la tasa guardada; el revendedor no ve el costo',async()=>{
  const store=new MemoryStore(),app=await boot(store);
  try{
    const {admin,me,pat}=await fixture(app);
    const report=manualSale({wholesaleBs:27,retailBs:40});
    assert.equal((await post(me,path,report)).status,200);
    const initial=(await admin(path)).data.sales[0];
    assert.equal(initial.supplierCurrency,null);assert.equal(initial.supplierAmount,null);assert.equal(initial.supplierRate,null);
    const dollars={supplierAmount:'2,20',supplierCurrency:'USD',supplierRate:'13',centralSaleBs:'32'};
    assert.equal((await patch(me,report.id,dollars)).status,403);
    assert.equal((await post(me,path,{...manualSale(),supplierAmount:2.2,supplierCurrency:'USD',supplierRate:13})).status,400);
    const snapshot=await store.read();
    const res=await patch(admin,report.id,dollars);
    assert.equal(res.status,200);
    const sale=res.data.sale;
    assert.equal(sale.supplierAmount,2.2);assert.equal(sale.supplierRate,13);assert.equal(sale.supplierCurrency,'USD');
    assert.equal(sale.supplierCostBs,28.6);assert.equal(sale.centralSaleBs,32);assert.equal(sale.adminMarginBs,3.4);
    assert.equal(sale.resellerMarginBs,13);assert.equal(sale.status,'reported');
    assert.deepEqual(await store.read(),snapshot,'editar el origen no mueve saldos ni inventario');
    assert.equal((await store.getResellerSale(report.id)).supplierCostCents,2860);
    const reseller=(await me(path)).data.sales[0];clean(reseller);
    assert.equal(reseller.resellerMarginBs,13);assert.ok(!Object.hasOwn(reseller,'supplierQuote'));

    await store.change('test-global-rate',null,s=>{s.settings.rate='8.000000';});
    assert.deepEqual((await admin(path)).data.sales[0],sale,'una tasa global posterior no cambia la compra histórica');
    const state=await store.read();
    for(const invalid of [
      {supplierAmount:'2.20',supplierCurrency:'USD'},
      {supplierAmount:'2.20',supplierCurrency:'USDT',supplierRate:'0'},
      {supplierAmount:'2.20',supplierCurrency:'USDT',supplierRate:'-1'},
      {supplierAmount:'2.2000001',supplierCurrency:'USD',supplierRate:'13'},
      {supplierAmount:1,supplierCurrency:'EUR',supplierRate:13},
      {supplierAmount:1,supplierCurrency:'BOB',supplierRate:13},
      {supplierAmount:1,supplierCurrency:'BOB',supplierCostBs:1},
    ])assert.equal((await patch(admin,report.id,invalid)).status,400,JSON.stringify(invalid));
    const roundedDown=await patch(admin,report.id,{supplierAmount:'0.004999',supplierCurrency:'USDT',supplierRate:'1.000190'});
    assert.equal(roundedDown.data.sale.supplierCostBs,0,'no redondear a micro-Bs antes de calcular centavos');
    const roundedHalf=await patch(admin,report.id,{supplierAmount:'0.001000',supplierCurrency:'USDT',supplierRate:'5'});
    assert.equal(roundedHalf.data.sale.supplierCostBs,0.01);
    const local=await patch(admin,report.id,{supplierAmount:'28.605',supplierCurrency:'BOB',supplierRate:null});
    assert.equal(local.data.sale.supplierCostBs,28.61);assert.equal(local.data.sale.supplierRate,null);
    const legacySame=await patch(admin,report.id,{supplierCostBs:'28.61'});
    assert.equal(legacySame.data.sale.supplierCurrency,'BOB','el formulario antiguo no borra una cotización idéntica');
    const legacy=await patch(admin,report.id,{supplierCostBs:30});
    assert.equal(legacy.data.sale.supplierCurrency,null);assert.equal(legacy.data.sale.supplierCostBs,30);
    assert.equal((await patch(admin,report.id,{supplierCostBs:null})).data.sale.supplierCostBs,null);
    assert.deepEqual(await store.read(),state);

    await store.change('test-linked',null,s=>{s.accounts=[sourceAccount('fx-locked')];});
    const link=await post(admin,path,assignment('fx-locked',pat.id));
    assert.equal(link.status,200);
    const attempted=await patch(admin,link.data.sale.id,{supplierAmount:2,supplierCurrency:'USD',supplierRate:14});
    assert.equal(attempted.status,400,'no se cambia el origen de un costo vinculado, aunque los Bs coincidan');
    assert.equal((await admin(path)).data.sales.find(s=>s.id===link.data.sale.id).supplierCostBs,28);
  }finally{await app.close();}
});

test('PostgreSQL: guarda el costo convertido y la tasa fija de cada venta al reiniciar Central',async()=>{
  const db=new PGlite();await db.waitReady;
  const query=async(sql,args)=>!args&&sql.includes('CREATE TABLE')?{rows:await db.exec(sql)}:db.query(sql,args);
  const pool={query,connect:async()=>({query,release(){}})},store=new Store(pool);await store.init();
  let app=await boot(store);
  try{
    const {admin,me}=await fixture(app),sale=manualSale();
    assert.equal((await post(me,path,sale)).status,200);
    const set=await patch(admin,sale.id,{supplierAmount:'2.20',supplierCurrency:'USDT',supplierRate:13,centralSaleBs:35});
    assert.equal(set.status,200);
    const row=(await query('SELECT data FROM reseller_sales WHERE id=$1',[sale.id])).rows[0].data;
    assert.equal(row.supplierCostCents,2860);
    assert.deepEqual(row.supplierQuote,{amountMicros:2200000,currency:'USDT',rateMicros:13000000});
    assert.equal((await query('SELECT count(*)::int n FROM operations')).rows[0].n,0);
    await app.close();app=await boot(new Store(pool));
    const central=await app.session('admin',adminPassword),seller=await app.session('patrick',password);
    assert.deepEqual((await central(path)).data.sales[0],set.data.sale);
    clean((await seller(path)).data.sales[0]);
  }finally{await app.close();await db.close();}
});

async function settlementWalletFixture(store){
  await store.change('fixture:prepaid-provider',null,s=>{
    s.providers.push(
      {id:'debit-usdt',name:'Billetera USDT propia',paymentMode:'prepago',walletId:'settlement-usdt',commissionPct:'0'},
      {id:'debit-bob',name:'Billetera BOB propia',paymentMode:'prepago',walletId:'settlement-bob',commissionPct:'0'},
      {id:'debit-direct',name:'Pago directo',paymentMode:'directo_binance',walletId:'binance',commissionPct:'0'},
      {id:'other-wallet',name:'No es su billetera',paymentMode:'prepago',walletId:'settlement-usdt',commissionPct:'0'},
      {id:'debit-credit',name:'Créditos antiguos',paymentMode:'prepago',walletId:'settlement-credit',commissionPct:'0'},
    );
    s.wallets.push(
      {id:'settlement-usdt',name:'Saldo USDT',currency:'USDT',providerId:'debit-usdt',balance:'0.000000',archived:false},
      {id:'settlement-bob',name:'Saldo BOB',currency:'BOB',providerId:'debit-bob',balance:'0.000000',archived:false},
      {id:'settlement-credit',name:'Crédito legado',currency:'CREDIT',providerId:'debit-credit',balance:'0.000000',basisUSDT:'0.000000',archived:false},
    );
  });
  const deposit=(walletId,amount,key)=>store.operation({type:'deposit',walletId,amount,rate:'13',note:'Fondo ficticio'},key,adminActor);
  await deposit('settlement-usdt','10','deposit-settlement-usdt');
  await deposit('settlement-bob','100','deposit-settlement-bob');
}
const walletBalance=async(store,id)=>(await store.read()).wallets.find(w=>w.id===id).balance;

test('Carga interna de proveedor: atomicidad, conversión explícita, privacidad y reintento exacto',async()=>{
  const store=new MemoryStore(),app=await boot(store);
  try{
    const {admin,me,pat}=await fixture(app);
    await settlementWalletFixture(store);
    const input=manualSale();
    const submitted=await post(me,path,input);
    assert.equal(submitted.status,200);clean(submitted.data.sale);
    const intro=(await admin(path)).data;
    assert.equal(intro.sales[0].supplierSettlementSuggested,true);
    assert.equal(intro.sales[0].supplierSettlement,null);
    const providers=Object.fromEntries(intro.providers.map(p=>[p.id,p.walletCurrency]));
    assert.equal(providers['debit-usdt'],'USDT');assert.equal(providers['debit-bob'],'BOB');
    assert.equal(providers['debit-direct'],null);assert.equal(providers['other-wallet'],null);assert.equal(providers['debit-credit'],null);
    const quote={supplierAmount:'2.20',supplierCurrency:'USD',supplierRate:'13',centralSaleBs:30,settlementAction:'debit'};
    assert.equal((await patch(me,input.id,{...quote,providerId:'debit-usdt',walletAmount:'2.17'})).status,403);
    assert.equal((await patch(admin,input.id,{...quote,providerId:'debit-usdt'})).status,400,'USD y USDT no se asumen equivalentes');
    assert.equal((await patch(admin,input.id,{...quote,providerId:'debit-usdt',walletAmount:'11.00'})).status,409);
    assert.equal((await patch(admin,input.id,{...quote,providerId:'other-wallet',walletAmount:'1.00'})).status,400);
    assert.equal((await patch(admin,input.id,{...quote,providerId:'debit-direct',walletAmount:'1.00'})).status,400);
    assert.equal((await patch(admin,input.id,{...quote,providerId:'debit-credit',walletAmount:'1.00'})).status,400);
    assert.equal(await walletBalance(store,'settlement-usdt'),'10.000000');
    const untouched=(await admin(path)).data.sales[0];
    assert.equal(untouched.providerId,'');assert.equal(untouched.supplierCostBs,null);assert.equal(untouched.supplierSettlement,null);

    const action={...quote,providerId:'debit-usdt',walletAmount:'2.17'};
    const result=await Promise.all([patch(admin,input.id,action),patch(admin,input.id,action)]);
    for(const r of result)assert.equal(r.status,200);
    assert.deepEqual(result[0].data,result[1].data);
    const registered=result[0].data.sale;
    assert.equal(registered.supplierCostBs,28.60);assert.equal(registered.adminMarginBs,1.4);
    assert.equal(registered.status,'reported');assert.equal(registered.confirmedAt,null);
    assert.deepEqual(registered.supplierSettlement,{mode:'debit',amount:2.17,currency:'USDT',walletId:'settlement-usdt',postedAt:registered.supplierSettlement.postedAt});
    assert.ok(registered.supplierSettlement.postedAt);
    assert.equal(await walletBalance(store,'settlement-usdt'),'7.830000');
    const postings=(await store.allOperations()).filter(o=>o.type==='supplier_payment');
    assert.equal(postings.length,1);
    assert.equal(postings[0].resellerSaleId,input.id);
    assert.deepEqual(postings[0].entries,[{walletId:'settlement-usdt',currency:'USDT',delta:'-2.170000',valueUSDT:'-2.170000'}]);
    assert.equal(postings[0].profitUSDT,'0.000000');
    const reversal=await post(admin,'/api/operation',{key:'not-allowed-ordinary-reversal',command:{type:'reversal',targetId:postings[0].id,note:'Intento de anulación',rate:'13'}});
    assert.equal(reversal.status,400,'la reversión genérica no rompe el vínculo durable');
    clean((await me(path)).data.sales[0]);
    assert.equal((await patch(admin,input.id,{supplierAmount:'3',supplierCurrency:'USD',supplierRate:13})).status,409);
    assert.equal((await patch(admin,input.id,{providerId:'debit-bob'})).status,409);
    assert.equal((await patch(admin,input.id,{...action,walletAmount:'2.18'})).status,409);
    assert.equal((await patch(admin,input.id,{settlementAction:'already_reflected'})).status,409);
    const edited=await patch(admin,input.id,{centralSaleBs:'35'});
    assert.equal(edited.status,200);assert.equal(edited.data.sale.adminMarginBs,6.4);
    assert.equal(await walletBalance(store,'settlement-usdt'),'7.830000');
    assert.equal((await store.allOperations()).filter(o=>o.type==='supplier_payment').length,1);

    const old=makeSale({id:randomUUID(),retailBs:33});
    await seedLegacy(store,old,sellerActor(pat));
    const legacyRows=(await admin(path)).data.sales;
    assert.equal(legacyRows.find(s=>s.id===old.id).supplierSettlementSuggested,false);
    const reflected=await patch(admin,old.id,{providerId:'debit-direct',supplierCostBs:25,settlementAction:'already_reflected'});
    assert.equal(reflected.status,200);
    assert.deepEqual(reflected.data.sale.supplierSettlement,{mode:'already_reflected',amount:25,currency:'BOB',walletId:null,postedAt:reflected.data.sale.supplierSettlement.postedAt});
    assert.equal((await store.allOperations()).filter(o=>o.type==='supplier_payment').length,1);
  }finally{await app.close();}
});

test('PostgreSQL: débito exacto de moneda nativa, respaldo legible y protección tras reset de Capital',async()=>{
  const db=new PGlite();await db.waitReady;
  const query=async(sql,args)=>!args&&sql.includes('CREATE TABLE')?{rows:await db.exec(sql)}:db.query(sql,args);
  const pool={query,connect:async()=>({query,release(){}})},store=new Store(pool);await store.init();
  let app=await boot(store);
  try{
    const {admin,me}=await fixture(app);
    // Quita solo este proveedor inválido de la maqueta; el validador de respaldos rechaza
    // correctamente una billetera que no pertenece al proveedor.
    await settlementWalletFixture(store);
    await store.change('repair-fixture-only',null,s=>{s.providers=s.providers.filter(p=>p.id!=='other-wallet');});
    const input=manualSale();
    assert.equal((await post(me,path,input)).status,200);
    const payload={providerId:'debit-bob',supplierAmount:'14.35',supplierCurrency:'BOB',settlementAction:'debit'};
    assert.equal((await patch(admin,input.id,{...payload,walletAmount:'14.36'})).status,400);
    const saved=await patch(admin,input.id,payload);
    assert.equal(saved.status,200);assert.equal(saved.data.sale.supplierSettlement.amount,14.35);
    assert.equal(await walletBalance(store,'settlement-bob'),'85.650000');
    validateBackup(await store.backup());
    assert.equal((await query("SELECT count(*)::int n FROM operations WHERE data->>'type'='supplier_payment'")).rows[0].n,1);
    assert.equal((await query("SELECT count(*)::int n FROM audit WHERE action='reseller-sale:settlement:debit'")).rows[0].n,1);
    await app.close();app=await boot(new Store(pool));
    const reentered=await app.session('admin',adminPassword);
    assert.deepEqual((await patch(reentered,input.id,payload)).data,saved.data,'reintento tras reinicio');
    await store.resetCapital(adminActor);
    assert.equal((await query("SELECT count(*)::int n FROM operations_archive WHERE data->>'type'='supplier_payment'")).rows[0].n,1);
    await store.operation({type:'deposit',walletId:'settlement-bob',amount:'50',rate:'13',note:'Fondo ficticio tras reset'},'post-reset-fixture',adminActor);
    assert.deepEqual((await patch(reentered,input.id,payload)).data,saved.data,'el marcador de la venta sobrevive al borrado del capital activo');
    assert.equal(await walletBalance(store,'settlement-bob'),'50.000000');
    assert.equal((await query("SELECT count(*)::int n FROM operations WHERE data->>'type'='supplier_payment'")).rows[0].n,0);
    assert.equal((await query("SELECT count(*)::int n FROM audit WHERE action='reseller-sale:settlement:debit'")).rows[0].n,1);
  }finally{await app.close();await db.close();}
});

test('Cuentas de revendedor: renovación validada y archivo de vencidas reversible solo por Central',async()=>{
 const store=new MemoryStore(),app=await boot(store);
 try{
  const {admin,me,other}=await fixture(app);
  const old=makeSale({date:'2019-12-01',expiresAt:'2020-01-01',clientName:'Cliente demo',serviceType:'Perfil',retailBs:40,renewability:'no'});
  const invalid={...old,id:randomUUID(),renewability:'equivocado'};
  assert.equal((await post(me,path,invalid)).status,400);
  const before=(await store.read()).wallets;
  const registered=await post(me,path,old);
  assert.equal(registered.status,200);
  assert.equal(registered.data.sale.renewability,'no');
  assert.equal((await patch(me,old.id,{accountArchived:true})).status,403);
  assert.equal((await patch(other,old.id,{accountArchived:true})).status,404);
  assert.equal((await patch(admin,old.id,{accountArchived:true})).data.sale.accountArchived,true);
  assert.equal((await patch(admin,old.id,{accountArchived:true})).data.sale.accountArchived,true);
  assert.equal((await me(path)).data.sales[0].accountArchived,undefined);
  assert.equal((await me(path)).data.sales[0].status,'reported');
  assert.equal((await patch(admin,old.id,{accountArchived:false})).data.sale.accountArchived,undefined);
  assert.deepEqual((await store.read()).wallets,before);
 }finally{await app.close();}
});

test('Usuarios agrega ventas manuales por revendedor en Bs, sin mezclar la ganancia de Central',async()=>{
  const db=new PGlite();await db.waitReady;
  const query=async(sql,args)=>!args&&sql.includes('CREATE TABLE')?{rows:await db.exec(sql)}:db.query(sql,args);
  const store=new Store({query,connect:async()=>({query,release(){}})});await store.init();
  const app=await boot(store);
  try{
    const {admin,me:seller,other,pat}=await fixture(app);
    const first=manualSale({date:'2026-12-18',wholesaleBs:'27.00',retailBs:'40.00'});
    assert.equal((await post(seller,path,first)).status,200);
    assert.equal((await post(seller,path,first)).status,200); // mismo envío no duplica
    assert.equal((await patch(admin,first.id,{supplierCostBs:'25',centralSaleBs:'29'})).status,200);
    assert.equal((await post(other,path,manualSale({date:'2026-11-28',wholesaleBs:'12',retailBs:'10'}))).status,200);
    const assigned={id:randomUUID(),resellerId:pat.id,resellerName:'patrick',product:'Asignada',date:'2026-12-19',
      status:'assigned',retailCents:null,wholesaleCents:9000,createdAt:'2026-12-19T15:00:00.000Z'};
    await query('INSERT INTO reseller_sales(id,reseller_id,created_at,data) VALUES($1,$2,$3,$4)',[assigned.id,assigned.resellerId,assigned.createdAt,assigned]);
    const r=await admin('/api/users');
    const grouped=Object.fromEntries(r.data.users.map(u=>[u.username,u.stats]));
    assert.deepEqual([grouped.patrick.sales,grouped.patrick.incomeBOB,grouped.patrick.profitBOB,grouped.patrick.lastSaleAt],[1,'40.000000','13.000000','2026-12-18']);
    assert.deepEqual([grouped.otro.sales,grouped.otro.incomeBOB,grouped.otro.profitBOB],[1,'10.000000','-2.000000']);
    assert.equal((await admin('/api/users?month=2026-12')).data.users.find(u=>u.username==='otro').stats.sales,0);
    assert.equal((await admin('/api/users?month=2026-11')).data.users.find(u=>u.username==='patrick').stats.sales,0);
    assert.equal((await seller('/api/users')).status,403);
    assert.doesNotMatch(JSON.stringify(r.data),/cuenta@example.test|Cliente de prueba|test-password/);
    assert.equal((await store.allOperations()).length,0);
  }finally{await app.close();await db.close();}
});

test('Revendedor corrige sus datos manuales, conserva identidad y huella, y nunca modifica Capital',async()=>{
  const store=new MemoryStore(),app=await boot(store);
  try{
    const {admin,me,other}=await fixture(app);
    await settlementWalletFixture(store);
    const input=manualSale(),id=input.id;
    assert.equal((await post(me,path,input)).status,200);
    const payment={providerId:'debit-usdt',supplierAmount:'2.20',supplierCurrency:'USD',supplierRate:13,centralSaleBs:30,settlementAction:'debit',walletAmount:'2.17'};
    assert.equal((await patch(admin,id,payment)).status,200);
    const capital=await store.read(),original=await store.getResellerSale(id);
    const edit={edit:true,expectedEditVersion:0,product:'Netflix de prueba',date:'2026-12-17',serviceType:'Otro',
      clientName:'Cliente corregido',clientPhone:'+59170000002',wholesaleBs:'27.50',retailBs:'45.00',durationDays:7,expiresAt:'2026-12-24',
      accountEmail:'corregido@example.test',renewability:'yes',accountPassword:''};
    assert.equal((await patch(other,id,edit)).status,404);
    assert.equal((await patch(admin,id,edit)).status,403);
    assert.equal((await patch(me,id,{...edit,providerId:'debit-bob'})).status,400);
    assert.equal((await patch(me,id,{...edit,expiresAt:'2026-12-16'})).status,400);
    const changed=await patch(me,id,edit);
    assert.equal(changed.status,200,JSON.stringify(changed.data));
    const sale=changed.data.sale;
    assert.equal(sale.id,id);assert.equal(sale.editVersion,1);assert.equal(sale.product,edit.product);
    assert.equal(sale.clientName,edit.clientName);assert.equal(sale.clientPhone,edit.clientPhone);
    assert.equal(sale.serviceType,edit.serviceType);assert.equal(sale.date,edit.date);assert.equal(sale.durationDays,7);
    assert.equal(sale.expiresAt,edit.expiresAt);assert.equal(sale.accountEmail,edit.accountEmail);assert.equal(sale.renewability,'yes');
    assert.equal(sale.retailBs,45);assert.equal(sale.wholesaleBs,27.50);assert.equal(sale.resellerMarginBs,17.50);
    clean(sale);assert.equal(Object.hasOwn(sale,'sellerReviewRequired'),false);assert.equal(sale.hasPassword,true);
    assert.deepEqual((await reveal(me,id)).data,{password:input.accountPassword});
    assert.deepEqual((await patch(me,id,edit)).data,changed.data,'reintento no vuelve a registrar');
    assert.equal((await patch(me,id,{...edit,retailBs:46})).status,409,'otra edición requiere nueva versión');
    const internal=(await admin(path)).data.sales[0];
    assert.equal(internal.providerId,'debit-usdt');assert.equal(internal.centralSaleBs,30);assert.equal(internal.supplierCostBs,28.60);
    assert.equal(internal.sellerReviewRequired,true);assert.equal(internal.adminMarginBs,1.40);
    assert.equal((await admin('/api/resellers/reconcile?id='+id)).data.canRecognize,false);
    assert.match((await admin('/api/resellers/reconcile?id='+id)).data.blockedReason,/corrigió/);
    assert.equal((await patch(me,id,{acknowledgeSellerEdit:1})).status,403);
    assert.equal((await patch(admin,id,{acknowledgeSellerEdit:0})).status,409);
    assert.equal((await patch(admin,id,{acknowledgeSellerEdit:1})).data.sale.sellerReviewRequired,false);
    const stored=await store.getResellerSale(id);
    assert.deepEqual(stored.original,original.original);assert.deepEqual(stored.sealed,original.sealed);
    assert.deepEqual(stored.supplierSettlement,original.supplierSettlement);
    assert.deepEqual((await post(me,path,input)).data.sale,sale,'reintento del alta no deshace la edición');
    const replacement={edit:true,expectedEditVersion:1,accountPassword:'fake-new-password-only'};
    assert.equal((await patch(me,id,replacement)).status,200);
    assert.equal((await patch(me,id,replacement)).data.sale.editVersion,2);
    assert.deepEqual((await reveal(admin,id)).data,{password:'fake-new-password-only'});
    assert.doesNotMatch(JSON.stringify(await store.getResellerSale(id)),/fake-new-password-only/);
    const cleared=await patch(me,id,{edit:true,expectedEditVersion:2,clearPassword:true,accountEmail:'',durationDays:null,expiresAt:'',clientPhone:''});
    assert.equal(cleared.status,200,JSON.stringify(cleared.data));assert.equal(cleared.data.sale.hasPassword,false);
    assert.equal(cleared.data.sale.accountEmail,'');assert.equal(cleared.data.sale.durationDays,null);assert.equal(cleared.data.sale.expiresAt,'');
    assert.equal((await reveal(me,id)).status,404);
    assert.equal((await patch(me,id,{edit:true,expectedEditVersion:3,clearPassword:true,accountPassword:'x'})).status,400);
    assert.equal((await patch(admin,id,payment)).status,200,'el reintento de liquidación no vuelve a debitar');
    assert.deepEqual(await store.read(),capital);
    assert.equal((await me(path)).data.sales.length,1);
    const stats=(await admin('/api/users')).data.users.find(u=>u.username==='patrick').stats;
    assert.equal(stats.sales,1);assert.equal(stats.incomeBOB,'45.000000');assert.equal(stats.profitBOB,'17.500000');
  }finally{await app.close();}
});

test('PostgreSQL: la edición auditada conserva cuenta contabilizada y se persiste al reinicio',async()=>{
 const db=new PGlite();await db.waitReady;
 const query=async(sql,args)=>!args&&sql.includes('CREATE TABLE')?{rows:await db.exec(sql)}:db.query(sql,args);
 const pool={query,connect:async()=>({query,release(){}})},store=new Store(pool);await store.init();
 let app=await boot(store);
 try{
   const {admin,me}=await fixture(app),input=manualSale({product:'Netflix prueba contable'});
   assert.equal((await post(me,path,input)).status,200);
   assert.equal((await patch(admin,input.id,{providerId:'gudfy',supplierCostBs:25,centralSaleBs:29})).status,200);
   const recognition=await post(admin,'/api/resellers/reconcile',{id:input.id,mode:'recognize',expectedCentralSaleCents:2900,expectedSupplierCostCents:2500,confirmReceived:true,confirmNotPreviouslyRecorded:true});
   assert.equal(recognition.status,200,JSON.stringify(recognition.data));
   const capital=await store.read(),before=await admin('/api/finance-budget');
   const edit={edit:true,expectedEditVersion:0,wholesaleBs:22,retailBs:41,accountPassword:'paso-ficticio'};
   assert.equal((await patch(me,input.id,edit)).status,200);
   assert.equal((await patch(me,input.id,edit)).status,200);
   assert.equal((await query("SELECT count(*)::int n FROM audit WHERE action='reseller-sale:edited'")).rows[0].n,1);
   assert.doesNotMatch(JSON.stringify((await query("SELECT details FROM audit WHERE action='reseller-sale:edited'")).rows),/paso-ficticio/);
   await app.close();app=await boot(new Store(pool));
   const a=await app.session('admin',adminPassword),s=await app.session('patrick',password);
   const sale=(await a(path)).data.sales[0];
   assert.equal(sale.sellerReviewRequired,true);assert.equal(sale.adminMarginBs,4);assert.equal(sale.resellerMarginBs,19);
   assert.equal(sale.id,input.id);assert.equal(sale.editVersion,1);
   assert.deepEqual((await reveal(s,input.id)).data,{password:'paso-ficticio'});
   assert.deepEqual(await store.read(),capital);assert.deepEqual((await a('/api/finance-budget')).data.budget,before.data.budget);
   assert.equal((await a('/api/resellers/reconcile?id='+input.id)).data.status,'recognized');
   assert.equal((await patch(a,input.id,{acknowledgeSellerEdit:1})).status,200);
   assert.equal((await query("SELECT count(*)::int n FROM audit WHERE action='reseller-sale:edit-reviewed'")).rows[0].n,1);
 }finally{await app.close();await db.close();}
});
