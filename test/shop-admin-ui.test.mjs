import test from 'node:test';
import assert from 'node:assert/strict';
import {parseHTML} from 'linkedom';
import {createShopAdmin} from '../public/shop-admin.js';

function setup(data){
  const {document,window}=parseHTML('<html><body><dialog><div id="body"></div></dialog></body></html>');
  Object.defineProperty(window.HTMLSelectElement.prototype,'value',{configurable:true,
    get(){return [...this.options].find(o=>o.hasAttribute('selected'))?.getAttribute('value')??this.options[0]?.getAttribute('value')??'';},
    set(value){for(const o of this.options){if(o.getAttribute('value')===String(value))o.setAttribute('selected','');else o.removeAttribute('selected');}}
  });
  const modal=document.querySelector('dialog'),body=document.querySelector('#body'),requests=[],messages=[];
  let reloads=0;
  const ui=createShopAdmin({modal,openModal(_title,html){body.innerHTML=html;modal.open=true;},
    async api(path,payload){requests.push({path,payload});if(path==='shop/admin')return data;data.revision++;return {created:2,skipped:1};},
    toast(message){messages.push(message);},async reload(){reloads++;}});
  const click=text=>{
    const b=[...body.querySelectorAll('button')].find(el=>el.textContent===text);assert.ok(b,'missing button '+text);
    if(!b.disabled)b.dispatchEvent(new window.Event('click',{bubbles:true,cancelable:true}));
  };
  const submit=()=>body.querySelector('form').dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));
  const flushed=()=>new Promise(resolve=>setImmediate(resolve));
  return {ui,body,window,document,requests,messages,click,submit,flushed,reloads:()=>reloads};
}

test('admin muestra ofertas y conectores sin ejecutar HTML ni publicar borradores de proveedor',async()=>{
  const f=setup({revision:14,enabled:false,listings:[],providers:[
    {id:'p1',name:'<img src=x>',offers:3,observationCount:5,apiStatus:'connected'},
    {id:'p2',name:'Otro proveedor',offers:0,observationCount:0}],
    inventory:[],configuredIntegrations:[{id:'a1',name:'<svg>API demo'}]});
  await f.ui.open();
  assert.match(f.body.textContent,/Tienda pública deshabilitada/);
  assert.match(f.body.textContent,/3 ofertas importadas · 5 observaciones · API comprobada/);
  assert.match(f.body.textContent,/Sin API vinculada/);
  assert.equal(f.body.querySelector('img,svg'),null);
  assert.equal([...f.body.querySelectorAll('button')].filter(x=>x.textContent==='Crear borradores')[1].disabled,true);
  f.click('Crear borradores');await f.flushed();
  assert.deepEqual(f.requests[1],{path:'shop/admin/drafts',payload:{revision:14,providerId:'p1'}});
  assert.match(f.messages[0],/2 borradores creados/);
  assert.equal(f.reloads(),1);
});

test('ficha nueva guarda borrador por defecto y publicar inventario exige precio y al menos un lote',async()=>{
  const f=setup({revision:7,enabled:true,listings:[],providers:[],inventory:[{id:'lote-7',product:'Servicio',expiresAt:'2026-12-31'}]});
  let outside=0;f.document.addEventListener('submit',()=>outside++);
  await f.ui.open();f.click('＋ Nueva ficha');
  assert.equal(!!f.body.querySelector('[name="published"]').checked,false);
  f.body.querySelector('[name="name"]').value='Perfil de prueba';
  f.submit();await f.flushed();
  assert.equal(outside,0);
  assert.equal(f.requests[1].path,'shop/admin/listing');
  assert.deepEqual({published:f.requests[1].payload.listing.published,mode:f.requests[1].payload.listing.mode,price:f.requests[1].payload.listing.price,ids:f.requests[1].payload.listing.inventoryIds},{published:false,mode:'on_request',price:'',ids:[]});
  f.click('＋ Nueva ficha');
  f.body.querySelector('[name="name"]').value='Perfil propio';
  f.body.querySelector('[name="mode"]').value='stock';
  f.body.querySelector('[name="published"]').checked=true;
  f.body.querySelector('[name="price"]').value='55,25';
  f.submit();await f.flushed();
  assert.match(f.body.textContent,/vincula al menos un lote/);
  assert.equal(f.requests.filter(r=>r.path==='shop/admin/listing').length,1);
  f.body.querySelector('[name="inventoryId"]').checked=true;
  f.submit();await f.flushed();
  const payload=f.requests.filter(r=>r.path==='shop/admin/listing')[1].payload;
  assert.equal(payload.revision,8);
  assert.deepEqual({published:payload.listing.published,mode:payload.listing.mode,price:payload.listing.price,ids:payload.listing.inventoryIds},{published:true,mode:'stock',price:'55.25',ids:['lote-7']});
});

test('editar conserva el vínculo a la oferta y permite volver a borrador',async()=>{
  const f=setup({revision:4,enabled:true,providers:[],inventory:[],listings:[
    {id:'listing-1',offerId:'offer-7',name:'Servicio',mode:'on_request',published:true,price:'20',currency:'USD'}]});
  await f.ui.open();f.click('Editar');
  assert.equal(f.body.querySelector('[name="published"]').checked,true);
  f.body.querySelector('[name="published"]').checked=false;
  f.submit();await f.flushed();
  assert.equal(f.requests[1].payload.listing.id,'listing-1');
  assert.equal(f.requests[1].payload.listing.offerId,'offer-7');
  assert.equal(f.requests[1].payload.listing.published,false);
});

test('nueva ficha bajo pedido se puede vincular a una oferta importada, sin publicarla',async()=>{
  const f=setup({revision:10,enabled:true,listings:[],providers:[],inventory:[],offerOptions:[{id:'importada',label:'Proveedor · <img src=x>'}]});
  await f.ui.open();f.click('＋ Nueva ficha');
  f.body.querySelector('[name="name"]').value='Servicio bajo pedido';
  f.body.querySelector('[name="offerId"]').value='importada';
  f.submit();await f.flushed();
  assert.equal(f.requests[1].payload.listing.offerId,'importada');
  assert.equal(f.requests[1].payload.listing.published,false);
  assert.equal(f.body.querySelector('img'),null);
});
