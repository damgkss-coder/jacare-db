import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {parseHTML} from 'linkedom';
import {makeServer} from '../src/server.mjs';
import {MemoryStore,Store} from '../src/store.mjs';
import {PGlite} from '@electric-sql/pglite';
import {shopShowcase} from '../src/shop-showcase.mjs';

const offer=(product, details={})=>({providerId:'PRIVATE-PROVIDER',product,price:'42.674',currency:'BOB',notes:'PRIVATE-NOTES',url:'https://example.org/private',sourceId:'PRIVATE-SKU', ...details});
const fixture={providers:[{id:'PRIVATE-PROVIDER',apiConnection:{secret:'TEST-SECRET'}}],offers:[
 offer('Netflix Perfil · 30 días · con garantía · no renovable'),
 offer('Netflix Perfil · 30 días · con garantía · no renovable'),
 offer('Netflix Cuenta completa 3 meses sin garantía'),offer('Netflix Cuenta completa', {unit:'meses',duration:'2',guarantee:'Con garantía',variant:'Renovable'}),
 offer('Netflix Premium'),offer('Netflix cookies 30 días'),
 offer('ChatGPT Plus 30D - 7D Warranty'),offer('ChatGPT Plus 7D Warranty'),
 offer('Canva Pro 1 year'),offer('Spotify Individual 1 Month'),offer('YouTube Music Familiar 3 meses'),offer('YouTube Premium 1 Month'),
 offer('Combo Netflix + Disney+ perfil 1 mes'),
 offer('Roblox recarga 800 Robux'),offer('Windows 11 Pro licencia'),
 offer('Notion 1 month',{archived:true}),offer('Steam 1 month',{providerId:'unknown'}),
 offer('Claude 6 months API token'),offer('Grok Plus 3 months - 24H warranty'),
 offer('Unknown Service https://example.org/private 30 days'),
 offer('CapCut Pro 20-30 Days'),offer('CapCut Pro 20 meses nonrenewable')
 ]};
test('canonicaliza por servicio y expone solo combinaciones acotadas, sin datos internos',()=>{
 const out=shopShowcase(fixture,{showRetail:false}), pick=id=>out.services.find(s=>s.id===id);
 assert.deepEqual(pick('netflix').plans,[
   {type:'Perfil',tier:null,value:30,unit:'d',warranty:'yes',renewal:'no'},
   {type:'Cuenta completa',tier:null,value:2,unit:'m',warranty:'yes',renewal:'yes'},
   {type:'Cuenta completa',tier:null,value:3,unit:'m',warranty:'no',renewal:'unknown'},
   {type:'Por especificar',tier:'Premium',value:null,unit:null,warranty:'unknown',renewal:'unknown'}
 ]);
 assert.deepEqual(pick('chatgpt').plans.map(p=>[p.value,p.warranty]),[[30,'yes'],[null,'yes']]);
 assert.deepEqual(pick('grok').plans.map(p=>[p.value,p.warranty]),[[3,'yes']]);
 assert.deepEqual(pick('capcut').plans.map(p=>[p.value,p.renewal]),[[20,'no'],[null,'unknown']]);
 assert.equal(pick('canva').plans[0].value,12);assert.equal(pick('yt-music').zone,'music');assert.equal(pick('youtube').name,'YouTube Premium');
 assert.equal(pick('roblox').plans[0].type,'Recarga');assert.equal(pick('windows').plans[0].type,'Licencia');
 assert.ok(pick('combo-disney-netflix'));assert.equal(pick('notion'),undefined);assert.equal(pick('steam'),undefined);assert.equal(pick('claude'),undefined);
 assert.doesNotMatch(JSON.stringify(out),/PRIVATE|BOB|42\.674|TEST-SECRET|example\.org|cookie|\bprice\b/i);
});
test('Precios públicos editoriales, no mayoristas ni APK oficiales',()=>{
 const out=shopShowcase(fixture), pick=id=>out.services.find(s=>s.id===id);
 assert.deepEqual(pick('netflix').plans.map(({type,value,priceBob})=>[type,value,priceBob]),[['Perfil',1,45],['Cuenta completa',null,200],['Perfil',15,undefined],['Modalidad por confirmar',7,undefined]]);
 assert.deepEqual(pick('flujo-tv').plans.map(p=>[p.type,p.value,p.priceBob]),[['Acceso para 3 dispositivos',1,30]]);
 assert.deepEqual(pick('disney').plans.map(p=>p.priceBob),[25,40,140]);
 assert.equal(pick('directv').zone,'sports');
 assert.equal(pick('strava').zone,'wellness');
 assert.equal(pick('canva').plans[0].priceBob,undefined);
 const apk=pick('android-video-apps');
 assert.deepEqual(apk.plans.map(p=>[p.unit,p.priceBob]),[['once',75],['once',95]]);
 assert.match(apk.note,/no es una cuenta de Netflix ni una app oficial/);
 assert.doesNotMatch(JSON.stringify(out),/PRIVATE|42\.674|TEST-SECRET|example\.org/);
});
test('HTTP: la vitrina se activa solo en preview y no crea pedidos ni exfiltra costos',async t=>{
 const store=new MemoryStore();
 Object.assign(store.state,fixture,{shop:{listings:[]}});const untouched=structuredClone(store.state);
 const cfg={origin:'http://127.0.0.1',secret:'synthetic-test-session-secret-123456',password:'synthetic-test-password-1234',shopPreview:true,shopShowcase:true};
 const server=makeServer(store,cfg);await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const url=cfg.origin+':'+server.address().port;
 const page=await fetch(url+'/shop');assert.equal(page.headers.get('x-robots-tag'),'noindex, nofollow');
 assert.match(await page.text(),/Servicios digitales/);
 const catalog=await fetch(url+'/api/shop/catalog');assert.deepEqual(await catalog.json(),shopShowcase(fixture));
 assert.equal((await fetch(url+'/shop/shop.js')).status,200);
 assert.equal((await fetch(url+'/shop/shop.css')).status,200);
 assert.equal((await fetch(url+'/api/shop/catalog',{method:'POST'})).status,405);
 assert.equal((await fetch(url+'/api/shop/catalog',{headers:{'Sec-Fetch-Site':'cross-site'}})).status,403);
 assert.equal((await fetch(url+'/api/shop/demo/order',{method:'POST'})).status,404);
 assert.equal((await fetch(url+'/api/shop/demo/pay',{method:'POST'})).status,404);
 assert.equal((await fetch(url+'/api/state')).status,401);assert.deepEqual(store.state,untouched);
});
test('PostgreSQL: la lectura para vitrina omite costos, credenciales y notas',async()=>{
 const db=new PGlite();
 try{
   await db.exec('CREATE TABLE workspace(id integer, data jsonb)');
   await db.query('INSERT INTO workspace(id,data) VALUES(1,$1)',[{...fixture,shop:{listings:[]}}]);
   const store=new Store(db), data=await store.readShopShowcase();
   assert.deepEqual(shopShowcase(data),shopShowcase(fixture));
   assert.doesNotMatch(JSON.stringify(data),/TEST-SECRET|PRIVATE-SKU|PRIVATE-NOTES|42\.674/);
   assert.doesNotMatch(JSON.stringify(shopShowcase(data)),/example\.org/);
 }finally{await db.close();}
});
