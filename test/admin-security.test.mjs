import test from 'node:test';
import assert from 'node:assert/strict';
import {makeServer} from '../src/server.mjs';
import {MemoryStore,Store} from '../src/store.mjs';
import {base32Encode,base32Decode,totpAt,beginEnrollment,finishEnrollment,consumeSecondFactor} from '../src/admin-security.mjs';
import {PGlite} from '@electric-sql/pglite';
import {quoteLines} from '../src/shop-showcase.mjs';
import {publicShopCatalog} from '../src/shop.mjs';
const password='fictitious-admin-pass-only-12345',secret='fictitious-admin-security-session-key-00001';
const origin='https://central-test.example';
const currentStep=()=>Math.floor(Date.now()/30000);
async function boot(store,extra={}){
 const server=makeServer(store,{origin,password,secret,hqWorker:false,trustProxy:true,...extra});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 const call=async(path,body,cookie='',ip='192.0.2.1',scoped=false)=>fetch(base+path,{method:body===undefined?'GET':'POST',
  headers:{Origin:origin,'X-Jacare-Request':'1','Content-Type':'application/json','X-Forwarded-For':ip,Cookie:cookie,...(scoped?{'X-Jacare-Session':path==='/api/login'?'login':'admin'}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 return {call,close:()=>new Promise(r=>server.close(r))};
}
const cookie=r=>r.headers.get('set-cookie')?.split(';')[0]||'';
test('RFC6238 SHA1 vector, Base32 and one-time recovery codes',()=>{
 const bytes=Buffer.from('12345678901234567890'),seed=base32Encode(bytes);
 assert.deepEqual(base32Decode(seed),bytes);assert.equal(totpAt(seed,1,8),'94287082');
 const state={enabled:false,version:''},now=1700000000000;
 const e=beginEnrollment(state,secret,now);
 assert.equal(e.recoveryCodes.length,8);assert.ok(!JSON.stringify(state).includes(e.setupKey));assert.ok(!JSON.stringify(state).includes(e.recoveryCodes[0]));
 assert.throws(()=>finishEnrollment(state,{id:e.id,code:totpAt(e.setupKey,Math.floor(now/30000)),saved:false},secret,now),/Guarda/);
 finishEnrollment(state,{id:e.id,code:totpAt(e.setupKey,Math.floor(now/30000)),saved:true},secret,now);
 assert.equal(consumeSecondFactor(state,totpAt(e.setupKey,Math.floor(now/30000)),secret,now),false);
 assert.equal(consumeSecondFactor(state,e.recoveryCodes[0],secret,now),true);
 assert.equal(consumeSecondFactor(state,e.recoveryCodes[0],secret,now),false);
});
test('End-to-end admin MFA enrollment, scoped/legacy cookie revocation, replay and recovery; private config not exported',async()=>{
 const store=new MemoryStore(),a=await boot(store);
 try{
  assert.match((await a.call('/health')).headers.get('strict-transport-security'),/max-age=31536000/);
  assert.equal((await a.call('/api/security/admin-mfa')).status,401);
  const login=await a.call('/api/login',{username:'admin',password}),old=cookie(login);assert.equal(login.status,200);assert.match(login.headers.get('set-cookie'),/HttpOnly.*SameSite=Strict.*Secure/);
  const oldScoped=cookie(await a.call('/api/login',{username:'admin',password},'','192.0.2.2',true));
  await a.call('/api/users/save',{name:'Persona prueba',username:'fixture-seller',password:'fixture-seller-password'},old);
  const sellerCookie=cookie(await a.call('/api/login',{username:'fixture-seller',password:'fixture-seller-password'}));
  assert.equal((await a.call('/api/security/admin-mfa',undefined,sellerCookie)).status,403);
  assert.equal((await a.call('/api/security/admin-mfa',{action:'begin',password},sellerCookie)).status,403);

  const b=await a.call('/api/security/admin-mfa',{action:'begin',password:'wrong'},old);assert.equal(b.status,400);
  const e=await (await a.call('/api/security/admin-mfa',{action:'begin',password},old)).json();
  assert.equal(e.recoveryCodes.length,8);
  assert.equal((await (await a.call('/api/security/admin-mfa',undefined,old)).json()).enabled,false);
  const activationStep=currentStep(),code=totpAt(e.setupKey,activationStep);
  const enable=await a.call('/api/security/admin-mfa',{action:'enable',password,id:e.id,code,saved:true},old);
  assert.equal(enable.status,200);
  assert.equal((await a.call('/api/state',undefined,old)).status,401);
  assert.equal((await a.call('/api/state',undefined,oldScoped,'192.0.2.2',true)).status,401);
  assert.equal((await a.call('/api/login',{username:'admin',password})).status,401);
  assert.equal((await a.call('/api/login',{username:'admin',password,secondFactor:code})).status,401);
  const otp=totpAt(e.setupKey,activationStep+1),good=await a.call('/api/login',{username:'admin',password,secondFactor:otp});
  assert.equal(good.status,200);const logged=cookie(good);
  // Competing replays cannot mint another session.
  assert.equal((await a.call('/api/login',{username:'admin',password,secondFactor:otp},'','192.0.2.3')).status,401);
  for(const endpoint of ['/api/state','/api/backup']){
   const text=await (await a.call(endpoint,undefined,logged)).text();
   assert.ok(!text.includes(e.setupKey));assert.ok(!text.includes(e.recoveryCodes[0]));assert.doesNotMatch(text,/"lastStep"|"adminSecurity"|"recoveryRemaining"/);
  }
  const rec=e.recoveryCodes[0],responses=await Promise.all([a.call('/api/login',{username:'admin',password,secondFactor:rec},'','192.0.2.4'),a.call('/api/login',{username:'admin',password,secondFactor:rec},'','192.0.2.5')]);
  assert.deepEqual(responses.map(r=>r.status).sort(),[200,401]);
  const validCookie=cookie(responses.find(r=>r.status===200));
  const status=await (await a.call('/api/security/admin-mfa',undefined,validCookie)).json();assert.equal(status.recoveryRemaining,7);
  const disable=await a.call('/api/security/admin-mfa',{action:'disable',password,code:e.recoveryCodes[1]},validCookie);assert.equal(disable.status,200);
  assert.equal((await a.call('/api/state',undefined,logged)).status,401);
  assert.equal((await a.call('/api/login',{username:'admin',password})).status,200);
 }finally{await a.close();}
});
test('Durable throttling survives server restart and blocks distributed account guesses',async()=>{
 const store=new MemoryStore();let a=await boot(store);
 try{
  const fail=async(ip)=>a.call('/api/login',{username:'admin',password:'incorrect'},'',ip);
  for(let i=0;i<10;i++)assert.equal((await fail('192.0.2.10')).status,401);
  await a.close();a=await boot(store);
  assert.equal((await a.call('/api/login',{username:'admin',password},'','192.0.2.10')).status,401);
  for(let i=0;i<25;i++)await fail('198.51.100.'+(i+1));
  const blocked=await a.call('/api/login',{username:'admin',password},'','203.0.113.9');assert.equal(blocked.status,401);
  assert.match((await blocked.json()).error,/15 minutos/);
 }finally{await a.close();}
});
test('PostgreSQL persistence, atomic recovery and throttling counters, no write to workspace',async()=>{
 const db=new PGlite();await db.waitReady;const query=async(sql,args)=>!args&&sql.includes('CREATE TABLE')?{rows:await db.exec(sql)}:db.query(sql,args);
 const store=new Store({query,connect:async()=>({query,release(){}})});
 try{
  await store.init();const before=await store.read();
  const now=1700000000000;
  const e=await store.changeAdminSecurity(s=>beginEnrollment(s,secret,now));
  await store.changeAdminSecurity(s=>finishEnrollment(s,{id:e.id,code:totpAt(e.setupKey,Math.floor(now/30000)),saved:true},secret,now));
  const second=new Store({query,connect:async()=>({query,release(){}})});
  assert.equal((await second.readAdminSecurity()).enabled,true);
  assert.equal(await second.changeAdminSecurity(s=>consumeSecondFactor(s,e.recoveryCodes[0],secret,now)),true);
  assert.equal(await store.changeAdminSecurity(s=>consumeSecondFactor(s,e.recoveryCodes[0],secret,now)),false);
  const key='test-bucket';for(let i=0;i<3;i++)assert.equal(await store.reserveLoginAttempt(key,3,now),true);
  assert.equal(await second.reserveLoginAttempt(key,3,now+2),false);
  assert.equal(await second.reserveLoginAttempt(key,3,now+900001),true);
  assert.deepEqual(await store.read(),before);
 }finally{await db.close();}
});
test('Quote aggregates same plan quantity server-side; no silent truncation',()=>{
 const catalog={services:[{id:'demo',plans:[{type:'Perfil',tier:'Demo',value:1,unit:'m',priceBob:40,availability:'available',units:2}]}]};
 const line={id:'demo',type:'Perfil',tier:'Demo',value:1,unit:'m',qty:1,priceBob:1};
 assert.equal(quoteLines(catalog,[line,line]).ok,true);assert.equal(quoteLines(catalog,[line,line]).totalBob,80);
 assert.equal(quoteLines(catalog,[line,line,line]).ok,false);
 assert.equal(quoteLines(catalog,Array.from({length:21},()=>line)).ok,false);
});

test('Un lote heredado publicado en dos variantes no se anuncia dos veces',()=>{
 const listing={id:'demo-a',published:true,mode:'stock',name:'Demo',currency:'BOB',price:'40',inventoryIds:['lot']};
 const inventory=[{id:'lot',purchasedAt:'2026-12-01',expiresAt:'2027-01-31',slots:[{}]}];
 const rows=publicShopCatalog({listings:[listing,{...listing,id:'demo-b'}],inventory},'2026-12-30').listings;
 assert.deepEqual(rows.map(x=>[x.availability,x.units]),[['unavailable',0],['unavailable',0]]);
 assert.equal(quoteLines({services:[]},Array.from({length:21},()=>({}))).reason,'too_many_lines');
});
