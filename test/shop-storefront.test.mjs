import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {parseHTML} from 'linkedom';
import {makeServer} from '../src/server.mjs';
import {MemoryStore} from '../src/store.mjs';
import {shopShowcase,quoteLines,sanitizePromo} from '../src/shop-showcase.mjs';

const plan=(type,tier,value,unit,extra={})=>({type,tier,value,unit,warranty:'unknown',renewal:'unknown',...extra});
const catalog={mode:'showcase',zones:[{id:'video',name:'Streaming',tag:'',code:'01'},{id:'music',name:'Música y audio',tag:'',code:'02'},{id:'creative',name:'Diseño y edición',tag:'',code:'05'}],
 promo:{text:'Precios en bolivianos, sin cargos ocultos.',label:'Escríbenos',href:'https://wa.me/59178335782'},
 services:[
  {id:'netflix',name:'Netflix',zone:'video',tone:'red',mark:'N',plans:[
   plan('Perfil',null,1,'m',{priceBob:45,availability:'available',delivery:'manual',units:2,warranty:'yes',coverage:'activation',devices:1}),
   plan('Perfil',null,15,'d'),
   plan('Cuenta completa',null,null,null,{priceBob:200,availability:'unavailable'})]},
  {id:'disney',name:'Disney+',zone:'video',tone:'blue',mark:'D+',plans:[
   plan('Acceso','Estándar',1,'m',{priceBob:25,availability:'available',delivery:'manual',units:1,warranty:'yes',coverage:'full'}),
   plan('Acceso','Premium',1,'m',{priceBob:40})]},
  {id:'spotify',name:'Spotify',zone:'music',tone:'green',mark:'S',plans:[plan('Perfil',null,1,'m',{priceBob:60})]},
  {id:'chatgpt',name:'ChatGPT',zone:'ai',tone:'green',mark:'GPT',plans:[plan('Activación en tu correo',null,1,'m',{priceBob:30,availability:'available',units:1}),plan('Invitación',null,1,'m'),plan('Licencia',null,1,'m')]},
  {id:'canva',name:'Canva',zone:'creative',tone:'purple',mark:'CV',plans:[plan('Acceso',null,12,'m')]}
 ]};
catalog.zones.push({id:'ai',name:'Inteligencia artificial',tag:'',code:'03'});

test('Tienda: buscar → variante → carrito → confirmar, filtros que sobreviven, sin stock y sin precio',async()=>{
 const {document,Event}=parseHTML(await readFile(new URL('../public/shop/showcase/index.html',import.meta.url),'utf8'));
 const get=id=>document.getElementById(id), fire=(e,type='click')=>e.dispatchEvent(new Event(type));
 let stack=[{url:'http://shop.test/shop',state:null}],idx=0,pop=()=>{},quoteBodies=[];
 const abs=u=>new URL(u,'http://shop.test').href;
 const saved={};for(const k of ['document','location','history','fetch','addEventListener','scrollTo','sessionStorage','scrollY'])saved[k]=Object.getOwnPropertyDescriptor(globalThis,k);
 const set=(k,v)=>Object.defineProperty(globalThis,k,{value:v,configurable:true,writable:true});
 const mem=new Map();
 set('document',document);set('sessionStorage',{getItem:k=>mem.get(k)??null,setItem:(k,v)=>mem.set(k,v)});set('scrollTo',()=>{});set('scrollY',120);
 set('addEventListener',(type,fn)=>{if(type==='popstate')pop=fn;});
 set('location',{get href(){return stack[idx].url;},get hash(){return new URL(stack[idx].url).hash;}});
 set('history',{get state(){return stack[idx].state;},get length(){return stack.length;},
  pushState(s,_,u){stack=stack.slice(0,idx+1);stack.push({url:abs(u),state:s});idx++;},replaceState(s,_,u){stack[idx]={url:abs(u),state:s};},back(){idx--;pop();}});
 set('fetch',async(url,o)=>{
  if(url==='/api/shop/catalog'){assert.deepEqual(o,{credentials:'omit'});return new Response(JSON.stringify(catalog));}
  assert.equal(url,'/api/shop/quote');quoteBodies.push(JSON.parse(o.body));return new Response(JSON.stringify(quoteLines(catalog,JSON.parse(o.body).lines)));
 });
 const text=sel=>document.querySelector(sel)?.textContent||'';
 const cards=()=>[...document.querySelectorAll('.card')].map(c=>c.querySelector('h3').textContent);
 const pressed=label=>[...document.querySelectorAll('[aria-pressed]')].find(b=>b.textContent.startsWith(label));
 try{
  await import('../public/shop/showcase/shop.js?storefront');
  // Catálogo inicial: banner editable, categorías y tarjetas simples
  assert.equal(get('promo').hidden,false);assert.match(get('promo').textContent,/sin cargos ocultos/);assert.equal(get('promo').querySelector('a').rel,'noopener noreferrer');
  assert.deepEqual(cards(),['Netflix','Disney+','Spotify','ChatGPT','Canva']);
  assert.match(get('status').textContent,/5 servicios/);
  const canva=[...document.querySelectorAll('.card')].find(c=>c.querySelector('h3').textContent==='Canva');
  assert.equal(canva.querySelector('.price').textContent,'Consultar');          // sin precio: «Consultar»
  assert.match(canva.textContent,/Disponibilidad por confirmar/);                  // sin inventar stock
  assert.match([...document.querySelectorAll('.card')][0].textContent,/Desde Bs 45|Bs 45/);
  assert.ok(![...document.querySelectorAll('.card')].some(c=>/%|reseña|descuento|oferta/i.test(c.textContent)));
  // Búsqueda por plan/variante y filtros reflejados en la dirección
  get('search').value='perfil';fire(get('search'),'input');await new Promise(r=>setTimeout(r,160));
  assert.deepEqual(cards(),['Netflix','Spotify']);assert.match(location.href,/q=perfil/);
  get('search').value='';fire(get('search'),'input');await new Promise(r=>setTimeout(r,160));
  get('in-stock').checked=true;fire(get('in-stock'),'change');
  assert.deepEqual(cards(),['Netflix','Disney+','ChatGPT']);assert.match(location.href,/s=1/);
  fire(pressed('Streaming'));assert.deepEqual(cards(),['Netflix','Disney+']);assert.match(location.href,/z=video/);
  Object.defineProperty(get('delivery'),'value',{value:'instant',configurable:true});fire(get('delivery'),'change');
  assert.equal(cards().length,0);assert.match(get('cards').textContent,/No hay opciones que cumplan/);
  Object.defineProperty(get('delivery'),'value',{value:'manual',configurable:true});fire(get('delivery'),'change');
  assert.deepEqual(cards(),['Netflix','Disney+']);
  // Ficha: tipo de acceso primero, solo combinaciones reales
  fire(document.querySelector('[data-service="netflix"]'));
  assert.equal(location.hash,'#/s/netflix');assert.equal(get('product-view').hidden,false);assert.equal(get('catalog-view').hidden,true);
  assert.deepEqual([...document.querySelectorAll('.step')[0].querySelectorAll('.opt')].map(b=>b.textContent),['Perfil','Cuenta completa']);
  assert.match(get('product-view').textContent,/Bs 45/);assert.match(get('product-view').textContent,/Disponible ahora/);
  assert.match(get('product-view').textContent,/solo de activación; no cubre todo el plazo/);       // garantía solo de activación
  assert.match(get('product-view').textContent,/1 dispositivo/);
  fire(pressed('Cuenta completa'));
  assert.match(get('product-view').textContent,/Bs 200/);assert.match(get('product-view').textContent,/Agotado temporalmente/);
  assert.equal(document.querySelector('.buy .primary').disabled,true);                              // sin stock: no se puede comprar
  fire(pressed('Perfil'));
  fire(pressed('15 días'));assert.match(get('product-view').textContent,/Consultar precio/);
  assert.equal(document.querySelector('.buy .primary').disabled,true);assert.match(text('.buy .reason'),/no tiene precio publicado/);
  fire(pressed('1 mes'));
  const plus=[...document.querySelectorAll('.qty button')][1];fire(plus);assert.equal(text('.qty output'),'2');assert.equal(plus.disabled,true); // tope = stock propio
  fire(document.querySelector('.buy .primary'));
  assert.equal(get('cart-count').textContent,'2');
  // Disney+: Estándar y Premium separados
  history.pushState({},'',abs('/shop?s=1&z=video&d=manual'));history.pushState({},'',abs('/shop?s=1&z=video&d=manual#/s/disney'));pop();
  assert.deepEqual([...document.querySelectorAll('.step')[1].querySelectorAll('.opt')].map(b=>b.textContent),['Estándar','Premium']);
  assert.match(get('product-view').textContent,/garantía durante todo el plazo/i);
  fire(pressed('Premium'));assert.match(get('product-view').textContent,/Bs 40/);assert.equal(document.querySelector('.buy .primary').disabled,true);
  assert.match(text('.buy .reason'),/Sin stock confirmado de Jacare/);  // el proveedor no cuenta como stock propio
  // Volver conserva filtros
  history.back();
  assert.equal(get('catalog-view').hidden,false);assert.equal(get('in-stock').checked,true);assert.equal(get('delivery').value,'manual');
  assert.equal(pressed('Streaming').getAttribute('aria-pressed'),'true');
  // Carrito: cantidades, confirmación servidor y total
  fire(get('cart-open'));assert.match(get('cart-lines').textContent,/Netflix/);assert.equal(text('.line output'),'2');
  fire([...document.querySelectorAll('.line .qty button')][0]);assert.equal(get('cart-count').textContent,'1');
  await (async()=>{fire(get('quote-btn'));await new Promise(r=>setTimeout(r,30));})();
  assert.equal(quoteBodies.length,1);assert.deepEqual(Object.keys(quoteBodies[0].lines[0]).sort(),['id','qty','tier','type','unit','value']); // el cliente nunca envía precios
  assert.match(get('quote-result').textContent,/Total confirmado: Bs 45/);assert.match(get('quote-result').textContent,/pagos en línea aún no están habilitados/);
  assert.match(get('quote-result').querySelector('a').href,/^https:\/\/wa\.me\/59178335782\?text=/);
  fire(document.querySelector('.line .ghost'));assert.equal(get('cart-count').textContent,'0');assert.match(get('cart-lines').textContent,/vacío/);
  assert.equal(get('quote-btn').disabled,true);
 }finally{for(const [k,d] of Object.entries(saved))d?Object.defineProperty(globalThis,k,d):delete globalThis[k];}
});

test('Datos: alcance de la garantía, dispositivos y activación en tu correo solo cuando constan',()=>{
 const offer=(product,extra={})=>({providerId:'p',product,...extra}),providers=[{id:'p'}];
 const out=shopShowcase({providers,offers:[
  offer('Netflix Perfil 30 días',{guarantee:'Solo garantía de activación'}),
  offer('Netflix Cuenta completa 3 meses',{guarantee:'Full warranty'}),
  offer('Netflix Perfil 2 meses',{guarantee:'30 días'}),
  offer('Disney+ Premium activación en tu correo 1 mes'),
  offer('Max Perfil 4 dispositivos 1 mes')]},{showRetail:false});
 const pick=id=>out.services.find(s=>s.id===id).plans;
 assert.deepEqual(pick('netflix').map(p=>[p.type,p.coverage]),[['Perfil','activation'],['Perfil',undefined],['Cuenta completa','full']]);
 assert.equal(pick('disney')[0].type,'Activación en tu correo');
 assert.equal(pick('max')[0].devices,4);
 assert.equal(pick('netflix').find(p=>p.value===2).coverage,undefined);   // garantía sin alcance declarado: no se asume
});

test('Servidor: la cotización revisa precio y stock propio, ignora lo que mande el cliente y no cobra',async t=>{
 const store=new MemoryStore();
 store.state.shop={listings:[{id:'n',name:'Netflix Perfil',service:'Netflix',variant:'Perfil',durationText:'30 días',published:true,mode:'stock',inventoryIds:['lot'],currency:'BOB',price:'45'}]};
 store.state.inventory=[{id:'lot',purchasedAt:'2020-01-01',expiresAt:'2099-01-01',slots:[{credential:'SECRETO'},{credential:'SECRETO'},{reserved:true}]}];
 const cfg={origin:'http://127.0.0.1',secret:'storefront-test-secret-1234567890-abc',password:'storefront-test-password-123',shopPreview:true,shopShowcase:true,
  shopPayments:[{id:'qr',label:'QR bancario',verified:true},{id:'x',label:'Sin verificar',verified:false}]};
 const server=makeServer(store,cfg);await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
 const url=cfg.origin+':'+server.address().port,post=(lines,headers={},raw)=>fetch(url+'/api/shop/quote',{method:'POST',headers:{'Content-Type':'application/json',...headers},body:raw??JSON.stringify({lines})});
 const cat=await (await fetch(url+'/api/shop/catalog')).json();
 assert.equal(cat.services.find(s=>s.id==='netflix').plans[0].units,2);                 // solo libres: la reservada no cuenta
 assert.deepEqual(cat.payments,[{id:'qr',label:'QR bancario'}]);                         // solo métodos verificados
 assert.doesNotMatch(JSON.stringify(cat),/SECRETO|inventoryIds|"cost|PRIVATE/);
 const line=(over={})=>({id:'netflix',type:'Perfil',tier:null,value:1,unit:'m',qty:1,...over});
 const ok=await (await post([line({qty:2,priceBob:1})])).json();                          // un precio enviado por el cliente se ignora
 assert.equal(ok.ok,true);assert.equal(ok.totalBob,90);assert.equal(ok.lines[0].priceBob,45);assert.equal(ok.lines[0].maxQty,2);assert.deepEqual(ok.payments,[{id:'qr',label:'QR bancario'}]);
 const reasons=async lines=>(await (await post(lines)).json()).lines.map(l=>l.reason);
 assert.deepEqual(await reasons([line({qty:3}),line({type:'Cuenta completa',value:null,unit:null}),line({value:15,unit:'d'}),line({id:'nada'}),line({qty:0})]),
  ['quantity_exceeds_stock','not_available','no_price','not_found','bad_quantity']);
 assert.equal((await (await post([])).json()).ok,false);
 assert.equal((await fetch(url+'/api/shop/quote')).status,405);
 assert.equal((await post([line()],{'Sec-Fetch-Site':'cross-site'})).status,403);
 assert.equal((await post(null,{'Content-Type':'text/plain'},'x')).status,415);
 assert.equal((await post(null,{},'{no es json')).status,400);
 assert.equal((await post(null,{},JSON.stringify({lines:[{id:'x'.repeat(9000)}]}))).status,413);
 // límite por IP en el catálogo público
 let last=200;for(let i=0;i<125&&last!==429;i++)last=(await fetch(url+'/api/shop/catalog')).status;
 assert.equal(last,429);
});

test('Banner editable y fuera de la vitrina de producción la cotización no existe',async t=>{
 assert.deepEqual(sanitizePromo({active:true,text:' Envíos hoy ',label:'Ver',href:'#catalogo'}),{text:'Envíos hoy',label:'Ver',href:'#catalogo'});
 assert.deepEqual(sanitizePromo({active:true,text:'Hola',label:'Clic',href:'javascript:alert(1)'}),{text:'Hola'});
 assert.deepEqual(sanitizePromo({active:true,text:'Hola',label:'Clic',href:'https://evil.example/x'}),{text:'Hola'});
 assert.equal(sanitizePromo({active:false,text:'Hola'}),null);assert.equal(sanitizePromo(null),null);
 const server=makeServer(new MemoryStore(),{origin:'http://127.0.0.1',secret:'storefront-test-secret-1234567890-abc',password:'storefront-test-password-123'});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
 assert.equal((await fetch('http://127.0.0.1:'+server.address().port+'/api/shop/quote',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})).status,404);
});

test('Móvil: estilos sin anchos fijos, con foco visible y controles táctiles',async()=>{
 const css=await readFile(new URL('../public/shop/showcase/shop.css',import.meta.url),'utf8'),html=await readFile(new URL('../public/shop/showcase/index.html',import.meta.url),'utf8');
 assert.match(html,/name="viewport" content="width=device-width,initial-scale=1"/);assert.match(html,/<html lang="es">/);
 assert.match(css,/:focus-visible\{outline:3px solid/);assert.match(css,/\.chips\{[^}]*overflow-x:auto/);
 assert.match(css,/\.cards\{display:grid;grid-template-columns:minmax\(0,1fr\)/);                       // 1 columna a 360 px
 assert.doesNotMatch(css,/(?<!max-|min\(|min-)width:\s*\d{3,}px/);                                        // sin anchos fijos grandes
 assert.match(css,/min-height:4[4-8]px/);assert.match(css,/prefers-reduced-motion/);
 assert.doesNotMatch(css+html,/https?:\/\/(?!wa\.me|t\.me)/);                                               // sin recursos externos
});
