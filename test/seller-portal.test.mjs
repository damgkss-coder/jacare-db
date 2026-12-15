import test from 'node:test';
import assert from 'node:assert/strict';
import {sellerPortal} from '../src/seller-portal.mjs';
import {MemoryStore} from '../src/store.mjs';
import {makeServer} from '../src/server.mjs';

const sample=(at)=>[
 {id:'raw-provider-id',name:'Mayorista Secreto',url:'https://example.org/',browserCatalog:{status:'success',checkedAt:at,rows:[
   {variant:'Netflix Perfil 30 días Mayorista Secreto',seller:'Agente Mayorista',price:'1.15',priceSymbol:'USD',stock:4,availability:'available',lastSeenAt:at},
   {variant:'Disney Cuenta completa 1 mes $5.00',seller:'Agente Mayorista',price:'5.00',priceSymbol:'USD',stock:0,availability:'out_of_stock',lastSeenAt:at},
   {variant:'Prime Video',seller:'Agente Mayorista',price:'8.00',priceSymbol:'USD',stock:8,availability:'available',lastSeenAt:at,stale:true},
   {variant:'Solo manual',seller:'Agente Mayorista',price:'7.00',priceSymbol:'USD',stock:null,availability:'on_request',lastSeenAt:at}
 ]}},
 {id:'otro',name:'El segundo',browserCatalog:{status:'success',checkedAt:at,rows:[
   {variant:'Netflix Perfil 30 días',seller:'El segundo',price:'2.15',priceSymbol:'USD',stock:12,availability:'available',lastSeenAt:at},
   {variant:'Spotify Cuenta completa',seller:'El segundo',price:'2.15',priceSymbol:'USD',stock:3,availability:'available',lastSeenAt:at}
 ]}},
 {id:'archive',archived:true,name:'Viejo',browserCatalog:{status:'success',checkedAt:at,rows:[
   {variant:'No debe ser visible',seller:'Viejo',price:'1.00',priceSymbol:'USD',stock:9,availability:'available',lastSeenAt:at}
 ]}}
];

test('selecciona productos de catálogo sin costos mayoristas, proveedores ni stock anterior',()=>{
 const clock=Date.now(),at=new Date(clock).toISOString(), providers=sample(at);
 const {rows,updatedAt}=sellerPortal(providers,{}, {},clock);
 assert.equal(updatedAt,at);assert.equal(rows.length,5);
 const by=Object.fromEntries(rows.map(x=>[x.product,x]));
 assert.deepEqual(by['Netflix Perfil 30 días'],{product:'Netflix Perfil 30 días',type:'Perfil',price:null,status:'available',quantity:null});
 assert.equal(by['Disney Cuenta completa 1 mes'].status,'out_of_stock');
 assert.equal(by['Prime Video'].status,'unknown');
 assert.equal(by['Solo manual'].status,'unknown');
 assert.equal(by['Spotify Cuenta completa'].quantity,3);
 assert.doesNotMatch(JSON.stringify(rows),/Mayorista|segundo|https:|USD|1\.15/);
 assert.ok(sellerPortal(providers,{}, {},clock+61*60000).rows.every(r=>r.status==='unknown'&&r.quantity===null));
});

test('portal autenticado: vendedor lee la misma fuente que Central sin permisos de administración',async()=>{
 const store=new MemoryStore(), now=new Date().toISOString();
 await store.change('portal:fixture',null,s=>{s.providers.push(...sample(now));});
 const origin='http://localhost',password='password-temporal-de-prueba-largo';
 const server=makeServer(store,{origin,password,secret:'seller-portal-local-test-secret-only-32x'});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 try{
   const url='http://127.0.0.1:'+server.address().port+'/api/';
   const call=(path,body,cookie='')=>fetch(url+path,{method:body?'POST':'GET',
    headers:{origin,'content-type':'application/json','x-jacare-request':'1',cookie},body:body?JSON.stringify(body):undefined});
   assert.equal((await call('service-portal')).status,401);
   const admin=(await call('login',{username:'admin',password})).headers.get('set-cookie').split(';')[0];
   assert.equal((await call('users/save',{username:'patrick',name:'Patrick',password:'patrick-demo-secreto'},admin)).status,200);
   const seller=(await call('login',{username:'patrick',password:'patrick-demo-secreto'})).headers.get('set-cookie').split(';')[0];
   const result=await call('service-portal',null,seller);assert.equal(result.status,200);
   const list=await result.json();const main=await (await call('catalog-review',null,admin)).json();
   assert.equal(main.latest,list.updatedAt);assert.ok(main.providers.some(p=>p.name==='Mayorista Secreto'));
   assert.equal((await call('catalog-review',null,seller)).status,403);
   assert.equal((await call('catalog-review/run',{},seller)).status,403);
   assert.ok(list.rows.every(row=>row.price===null));
   await store.change('portal:update',null,s=>{s.providers.find(p=>p.id==='otro').browserCatalog.rows[1].stock=9;});
   assert.equal((await (await call('service-portal',null,seller)).json()).rows.find(x=>x.product==='Spotify Cuenta completa').quantity,9);
 }finally{await new Promise(r=>server.close(r));}
});
