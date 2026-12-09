import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {setTimeout as sleep} from 'node:timers/promises';
import {parseHTML} from 'linkedom';

test('cliente: un plan, precio final y seguimiento hasta la entrega simulada',async()=>{
  const {document}=parseHTML(await readFile(new URL('../public/shop/demo/index.html',import.meta.url),'utf8'));
  const product={id:'prueba',name:'Estudio Creativo',category:'Herramientas',variant:'Cuenta individual · 1 mes',price:'69.00',currency:'BOB',mode:'on_request',availability:'confirmation_required'};
  const before={document:globalThis.document,fetch:globalThis.fetch};
  let phase=0;
  globalThis.document=document;
  globalThis.fetch=async (url,opts)=>{
    if(url==='/api/shop/catalog')return Response.json({listings:[{...product,availability:phase===2?'unavailable':product.availability}],demoCheckout:true});
    if(url==='/api/shop/demo/order'){
      assert.equal(JSON.parse(opts.body).productId,product.id);
      phase=1;return Response.json({id:'order-fixture',name:product.name,price:product.price,currency:'BOB',status:'pending_payment'});
    }
    assert.equal(url,'/api/shop/demo/pay');assert.equal(JSON.parse(opts.body).orderId,'order-fixture');
    phase=2;return Response.json({id:'order-fixture',name:product.name,price:product.price,currency:'BOB',status:'delivered',delivery:'DEMO-TEST'});
  };
  function click(label){
    const b=[...document.querySelectorAll('button')].find(el=>el.textContent===label);
    assert.ok(b,label);b.click();
  }
  const state=()=>document.querySelector('#order-progress [aria-current="step"]')?.textContent;
  const status=()=>document.getElementById('demo-checkout-status').textContent;
  async function waitOn(condition){for(let i=0;i<100;i++){if(condition())return;await sleep(10);}assert.fail('No se actualizó el progreso');}
  try{
    await import('../public/shop/demo/shop.js');
    assert.equal(state(),'Elegí tu plan');
    click('Elegir este plan');assert.match(status(),/1 mes.*Total Bs 69/);
    click('Continuar al pago de prueba');await waitOn(()=>state()==='Pago de prueba');
    assert.match(status(),/Esperando el pago simulado/);
    assert.equal([...document.querySelectorAll('button')].find(x=>x.textContent==='Quitar')?.disabled,true);
    click('Confirmar pago simulado');await waitOn(()=>state()==='Entrega');
    assert.match(status(),/DEMO-TEST/);
    assert.doesNotMatch(document.body.textContent,/wallet|margen|mayorista/i);
  }finally{Object.assign(globalThis,before);}
});
