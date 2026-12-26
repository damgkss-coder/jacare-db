import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {parseHTML} from 'linkedom';
import {saveAccount,savePersonalAccounts,unseal,validateAccounts,toggleAccountArchive} from '../src/accounts.mjs';
import {scopeState,canSeeAccount} from '../src/scope.mjs';
import {isAssignableAccount} from '../src/reseller-sales.mjs';
import {PGlite} from '@electric-sql/pglite';
import {MemoryStore,Store} from '../src/store.mjs';
import {makeServer} from '../src/server.mjs';
import {report} from '../src/analytics.mjs';
const secret='fictitious-encryption-test-secret-at-least-32';
const admin={id:'admin',role:'admin'};
const seller={id:'seller-id',role:'seller'};
const base={product:'Demo Video',providerName:'Proveedor de prueba',clientName:'Persona de prueba',
 username:'demo@example.test',password:'fake-test-password',accountType:'Perfil 1',
 purchasedAt:'2026-12-25',expiresAt:'2027-01-24',renewability:'yes',cost:'8.54',
 currency:'BOB',rate:'13',notes:'Regalo de prueba'};

test('Personal account creation, atomic batch, duplicate protection, editing, archival and encryption',()=>{
 const state={accounts:[],providers:[],wallets:[{id:'bank',balance:'12'}],operations:[]};
 const before=structuredClone({wallets:state.wallets,operations:state.operations});
 const {ids}=savePersonalAccounts(state,[base,{...base,clientName:'Otra persona',accountType:'Perfil 2'}],secret,admin);
 assert.equal(ids.length,2);assert.equal(state.accounts.length,2);
 assert.equal(state.accounts[0].costBOB,'8.540000');
 assert.equal(state.accounts[0].personal,true);
 assert.equal(state.accounts[0].saleId,'');
 assert.equal(state.accounts[0].notes,'Regalo de prueba');
 assert.equal(state.accounts[0].client.phone,'');
 assert.equal(unseal(state.accounts[0],secret).password,base.password);
 assert.doesNotMatch(JSON.stringify(state),/fake-test-password/);
 assert.deepEqual({wallets:state.wallets,operations:state.operations},before);
 assert.throws(()=>savePersonalAccounts(state,[{...base,accountType:'Perfil 3'},{...base,username:'DEMO@example.test',accountType:' PERFIL 1 '}],secret,admin),/Ya existe/);
 assert.equal(state.accounts.length,2);
 assert.throws(()=>saveAccount(state,{...base,personal:true},secret,seller),/Cuenta no disponible/);
 assert.throws(()=>savePersonalAccounts(state,[base],secret,seller),/Cuenta no disponible/);
 assert.throws(()=>saveAccount(state,{...base,id:ids[0]},secret,seller),/Cuenta no disponible/);
 const saved=saveAccount(state,{...base,id:ids[0],personal:false,password:'',phone:'+59170000000',notes:'Nota actualizada'},secret,admin);
 const a=state.accounts.find(a=>a.id===saved.id);
 assert.equal(a.personal,true);assert.equal(a.client.phone,'+59170000000');
 assert.equal(a.notes,'Nota actualizada');assert.equal(unseal(a,secret).password,base.password);
 validateAccounts(state);
 assert.equal(canSeeAccount(seller,a),false);assert.equal(canSeeAccount(admin,a),true);
 assert.equal(isAssignableAccount(a,'2026-12-25'),false);
 assert.deepEqual(scopeState(seller,{...state,clients:[],settings:{}}).accounts,[]);
 toggleAccountArchive(state,ids[0]);
 saveAccount(state,{...base,personal:true},secret,admin);
 assert.throws(()=>toggleAccountArchive(state,ids[0]),/Ya existe/);
 const commercial=saveAccount(state,{...base,accountType:'Otro'},secret,admin);
 assert.throws(()=>saveAccount(state,{...base,id:commercial.id,personal:true},secret,admin),/No se puede convertir/);
});

test('HTTP admin may register and edit but seller has neither data, credentials nor assignment access; sales/balances intact',async()=>{
 const store=new MemoryStore();
 const config={origin:'http://127.0.0.1',secret,password:'fake-admin-test-password',shopPreview:true,shopShowcase:true};
 const server=makeServer(store,config);
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{
  const url='http://127.0.0.1:'+server.address().port;config.origin=url;
  const browser=()=>{let cookie='';return async(path,body)=>{
   const r=await fetch(url+'/api/'+path,{method:body===undefined?'GET':'POST',headers:{Origin:url,'Content-Type':'application/json','X-Jacare-Request':'1',Cookie:cookie},...(body===undefined?{}:{body:JSON.stringify(body)})});
   if(r.headers.has('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0];
   return {status:r.status,data:await r.json()};
  }};
  const own=browser(),sales=browser();
  assert.equal((await own('login',{password:config.password})).status,200);
  const before=(await own('state')).data;
  const create=await own('accounts/personal/bulk',{revision:before.revision,rows:[base,{...base,accountType:'Perfil 2'}]});
  assert.equal(create.status,200,JSON.stringify(create.data));assert.equal(create.data.count,2);
  const id=create.data.ids[0],after=(await own('state')).data;
  assert.deepEqual(after.wallets,before.wallets);assert.deepEqual(after.operations,before.operations);
  assert.equal(after.accounts.find(a=>a.id===id).personal,true);
  assert.doesNotMatch(JSON.stringify(after.accounts),/fake-test-password|"sealed":/);
  assert.equal((await own('accounts/secret',{id})).data.password,base.password);
  assert.equal((await store.listAssignableResellerAccounts()).some(a=>a.id===id),false);
  assert.equal((await own('accounts/save',{revision:after.revision,data:{...base,id,personal:true,password:'',phone:'+59170000000'}})).status,200);
  const u=await own('users/save',{username:'sellerdemo',name:'Seller Demo',password:'fake-seller-test-password'});
  assert.equal(u.status,200);
  assert.equal((await sales('login',{username:'sellerdemo',password:'fake-seller-test-password'})).status,200);
  assert.equal((await sales('state')).data.accounts.some(a=>a.id===id),false);
  assert.notEqual((await sales('accounts/secret',{id})).status,200);
  assert.notEqual((await sales('accounts/save',{data:{...base,id}})).status,200);
  assert.equal((await sales('accounts/personal/bulk',{revision:0,rows:[base]})).status,403);
  assert.equal((await sales('accounts/save',{data:{...base,personal:true}})).status,403);
  const catalog=await fetch(url+'/api/shop/catalog');
  assert.doesNotMatch(await catalog.text(),/demo@example.test|Persona de prueba/);
 }finally{await new Promise(resolve=>server.close(resolve));}
});

test('Cuentas personal scope is separate, editable and has bulk registration controls; seller never sees it',async()=>{
 const {window,document}=parseHTML(fs.readFileSync(new URL('../public/index.html',import.meta.url),'utf8'));
 const store=new MemoryStore();
 saveAccount(store.state,{...base,personal:true},secret,admin);
 saveAccount(store.state,{...base,clientName:'Cliente comercial'},secret,admin);
 const state=await store.read(),summary=report(state,[]);
 const dialog=document.querySelector('#modal');dialog.showModal=()=>dialog.open=true;dialog.close=()=>dialog.open=false;
 const context=vm.createContext({document,window,console,Intl,Date,URL,AbortSignal,crypto:globalThis.crypto,FormData:globalThis.FormData,setTimeout,clearTimeout,setInterval:()=>0,sessionStorage:{getItem:()=>null},fetch:async url=>({ok:true,json:async()=>url.includes('/report')?summary:state})});
 vm.runInContext(fs.readFileSync(new URL('../public/app.js',import.meta.url),'utf8').replace(/^import[^\n]+\n/gm,'')+';globalThis.ready=reload();',context);
 await context.ready;
 vm.runInContext('state.me={id:"admin",role:"admin",name:"Admin"};page="accounts";render()',context);
 assert.ok(document.querySelector('#account-scope-personal'));
 assert.match(document.querySelector('main').textContent,/Cliente comercial/);
 assert.doesNotMatch(document.querySelector('main').textContent,/Persona de prueba/);
 vm.runInContext('accountViewScope="personal";render()',context);
 assert.match(document.querySelector('main').textContent,/Persona de prueba/);
 assert.doesNotMatch(document.querySelector('main').textContent,/Cliente comercial/);
 assert.match(document.querySelector('main').textContent,/Regalo de prueba/);
 assert.ok(document.querySelector('[data-action="personal-bulk"]'));
 assert.ok(document.querySelector('[data-action="account-edit"]'));
 vm.runInContext('personalBulkForm()',context);
 assert.ok(document.querySelector('#personal-bulk-form textarea[name=lines]'));
 assert.equal(document.querySelector('#personal-bulk-form [name=currency] option[selected]').value,'BOB');
 vm.runInContext('modal.close();accountForm(state.accounts.find(a=>a.personal).id)',context);
 assert.equal(document.querySelector('#account-form').dataset.personal,'true');
 assert.ok(document.querySelector('#account-form [name=phone]'));
 assert.equal(document.querySelector('#account-form [name=notes]').textContent,'Regalo de prueba');
 assert.equal(document.querySelector('#account-form [name=password]').value,'');
 vm.runInContext('modal.close();state.me={id:"seller",role:"seller",name:"Otro"};render()',context);
 assert.equal(document.querySelector('#account-scope-personal'),null);
 assert.doesNotMatch(document.querySelector('main').textContent,/Persona de prueba/);
});

test('PostgreSQL: personal fichas persist encrypted and never enter assignment selection',async()=>{
 const db=new PGlite();await db.waitReady;
 const query=async(sql,args)=>!args&&sql.includes('CREATE TABLE')?{rows:await db.exec(sql)}:db.query(sql,args);
 const pool={query,connect:async()=>({query,release(){}})};
 try{
  const store=new Store(pool);await store.init();
  const before=await store.read();
  const result=await store.change('accounts:personal-bulk',before.revision,s=>savePersonalAccounts(s,[{...base,expiresAt:'2099-01-01'}],secret,admin),admin);
  const reopened=new Store(pool);const after=await reopened.read();
  const a=after.accounts.find(a=>a.id===result.ids[0]);
  assert.equal(a.personal,true);
  assert.equal(unseal(a,secret).password,base.password);
  assert.deepEqual(after.wallets,before.wallets);assert.deepEqual(after.operations,before.operations);
  assert.equal((await reopened.listAssignableResellerAccounts()).some(a=>a.id===result.ids[0]),false);
 }finally{await db.close();}
});
