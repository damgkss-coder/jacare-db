import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {parseHTML} from 'linkedom';

const page = await readFile(new URL('../public/shop/index.html',import.meta.url),'utf8');
const css = await readFile(new URL('../public/shop/shop.css',import.meta.url),'utf8');
const plans=[
  {id:'video-profile',service:'Video Plus',name:'Plan perfil',category:'Streaming',variant:'Perfil',description:'Texto <b>plano</b>',price:'35.50',currency:'BOB',mode:'stock',availability:'available',durationText:'30 días',guarantee:'7 días'},
  {id:'video-full',service:'Video Plus',name:'Plan completo',category:'Streaming',variant:'Completo',price:'20.00',currency:'USDT',mode:'on_request',availability:'confirmation_required'},
  {id:'audio-full',service:'Audio Pro',name:'Audio',category:'Audio',variant:'Completo',price:'10.00',currency:'USD',mode:'stock',availability:'unavailable'}
];

async function start(document, data, suffix) {
  const original={fetch:globalThis.fetch,document:globalThis.document,matchMedia:globalThis.matchMedia};
  let count=0;
  globalThis.document=document;
  globalThis.matchMedia=()=>({matches:true});
  globalThis.fetch=async(url,options)=>{
    count++;assert.equal(url,'/api/shop/catalog');assert.deepEqual(options,{credentials:'omit'});
    return new Response(JSON.stringify(data));
  };
  try{
    await import('../public/shop/shop.js?'+suffix);
    return {calls:()=>count,restore:()=>Object.assign(globalThis,original)};
  }catch(e){Object.assign(globalThis,original);throw e;}
}

test('JACARE SHOP público agrupa las variantes sin habilitar pedidos ni pagos',async()=>{
  const {document,Event}=parseHTML(page);
  const get=id=>document.getElementById(id), click=e=>e.dispatchEvent(new Event('click'));
  let opened=false;get('details').showModal=()=>{opened=true;};
  const app=await start(document,{listings:plans},'live-fixture');
  try {
    assert.match(get('status').textContent,/2 servicios · 3 planes/);
    const cards=get('catalog').querySelectorAll('article');
    assert.equal(cards.length,2);assert.equal(cards[1].querySelector('button.add'),null);
    const variants=cards[0].querySelectorAll('.variant');assert.equal(variants.length,2);
    assert.equal(variants[0].getAttribute('aria-pressed'),'true');
    click(cards[0].querySelector('button.secondary'));
    assert.equal(opened,true);assert.equal(get('details-title').textContent,'Plan perfil');
    assert.match(get('detail-body').textContent,/30 días/);assert.match(get('detail-body').textContent,/7 días/);
    assert.equal(get('detail-body').querySelector('b'),null);assert.equal(get('detail-body').querySelectorAll('.detail-compare-list li').length,2);
    click(variants[1]);
    assert.equal(get('catalog').querySelectorAll('.variant')[1].getAttribute('aria-pressed'),'true');
    assert.match(get('catalog').querySelector('article').textContent,/Bajo pedido · por confirmar/);
    assert.equal(get('mobile-order').hidden,true);
    click(get('catalog').querySelector('button.add'));
    assert.equal(get('mobile-order').hidden,false);assert.equal(get('badge').textContent,'1');
    assert.equal(get('mobile-plan').textContent,'Video Plus · Completo');assert.match(get('mobile-total').textContent,/USDT/);
    assert.match(get('cart').textContent,/Disponibilidad por confirmar/);
    click(get('cart').querySelector('button'));assert.equal(get('mobile-order').hidden,true);
    const search=get('search');search.value='audio';search.dispatchEvent(new Event('input'));
    assert.equal(get('catalog').querySelectorAll('article').length,1);
    assert.equal(app.calls(),1);
    assert.doesNotMatch(page,/pago simulado|modo de prueba|demo\.mjs/i);
    assert.match(css,/\.mobile-order\{position:fixed/);
  }finally{app.restore();}
});

test('sin datos publicados no aparecen precios ni productos de ejemplo',async()=>{
  const {document}=parseHTML(page);
  const app=await start(document,{listings:[]},'empty-catalog');
  try{
    assert.match(document.getElementById('status').textContent,/Todavía no hay productos publicados/);
    assert.equal(document.querySelectorAll('article').length,0);
  }finally{app.restore();}
});

test('checkout de prueba reproduce un pedido y seguimiento sin solicitar datos o enviar pagos',async()=>{
  const {document,Event}=parseHTML(page);
  const get=id=>document.getElementById(id),click=e=>e.dispatchEvent(new Event('click'));
  const dialog=get('preview-checkout');dialog.showModal=()=>{dialog.open=true;};dialog.close=()=>{dialog.open=false;};
  const app=await start(document,{mode:'preview',examples:true,listings:plans},'preview-checkout');
  try{
    assert.match(get('shop-notice').textContent,/ficticios/);
    assert.equal(get('preview-order').hidden,false);
    assert.equal(get('preview-checkout-open').disabled,true);
    click(get('catalog').querySelector('button.add'));
    click(get('preview-checkout-open'));
    assert.equal(dialog.open,true);
    assert.match(get('preview-total').textContent,/Bs 35,50/);
    assert.equal(dialog.querySelectorAll('input').length,0);
    click(get('preview-create'));
    assert.equal(dialog.open,false);
    assert.match(get('preview-tracking').textContent,/DEMO-[0-9A-F]{8} · Pedido de prueba creado/);
    assert.equal(get('badge').textContent,'0');
    click(get('preview-advance'));assert.match(get('preview-tracking').textContent,/Confirmación simulada/);
    click(get('preview-advance'));assert.match(get('preview-tracking').textContent,/Entrega simulada/);
    assert.equal(get('preview-advance').hidden,true);
    assert.equal(app.calls(),1);
  }finally{app.restore();}
});
