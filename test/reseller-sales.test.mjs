import assert from 'node:assert/strict';
import http from 'node:http';
import {randomUUID} from 'node:crypto';
import test from 'node:test';
import {PGlite} from '@electric-sql/pglite';
import {makeServer} from '../src/server.mjs';
import {MemoryStore,Store} from '../src/store.mjs';
import {makeResellerSale,resellerSaleInput} from '../src/reseller-sales.mjs';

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
  for(const key of ['supplierCostBs','adminMarginBs','supplierCostCents','original','confirmedBy'])assert.equal(Object.hasOwn(sale,key),false,key);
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
    const [a,b]=await Promise.all([post(admin,path,input),post(admin,path,assignment('spotify-one',oth.id))]);
    assert.deepEqual([a.status,b.status],[200,409]);
    assert.equal(a.data.sale.accountId,'spotify-one');assert.match(a.data.sale.accountLabel,/P-A1B2C3D4/);
    assert.equal(a.data.sale.product,'Spotify Premium 1 mes');assert.equal(a.data.sale.supplierCostBs,28);
    assert.deepEqual((await post(admin,path,input)).data,a.data,'retry same assignment');
    assert.equal((await admin(path)).data.eligibleAccounts.some(x=>x.id==='spotify-one'),false);
    assert.equal((await other(path)).data.sales.length,0);
    const sellerView=(await me(path)).data.sales[0];clean(sellerView);
    assert.equal(Object.hasOwn(sellerView,'accountId'),false);assert.equal(Object.hasOwn(sellerView,'accountLabel'),false);
    assert.equal((await patch(me,input.id,{retailBs:40})).data.sale.resellerMarginBs,10);
    assert.equal((await patch(admin,input.id,{status:'confirmed',supplierCostBs:27})).status,400);
    const receipt=await patch(admin,input.id,{status:'confirmed'});
    assert.equal(receipt.status,200);assert.equal(receipt.data.sale.adminMarginBs,2);
    assert.equal(receipt.data.sale.status,'confirmed');
    assert.equal((await me(path)).data.sales[0].status,'confirmed');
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
