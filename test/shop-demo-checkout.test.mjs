import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {MemoryStore, today} from '../src/store.mjs';
import {makeServer} from '../src/server.mjs';
import {createDemoCheckout} from '../src/shop-demo-checkout.mjs';

function fixtures(){
  const store=new MemoryStore();
  store.state.shop={listings:[
    {id:'producto-local',name:'Producto ficticio',price:'39.00',currency:'BOB',mode:'stock',published:true,inventoryIds:['lote-demo']},
    {id:'bajo-pedido',name:'Próximamente',price:'49.00',currency:'BOB',mode:'on_request',published:true}
  ]};
  store.state.inventory=[{id:'lote-demo',purchasedAt:today(),expiresAt:today(),slots:[{saleId:null}]}];
  return store;
}
async function start(t,store,demo){
  const cfg={origin:'http://127.0.0.1',password:'fixture-only-password-12345',
    secret:'fixture-only-secret-long-enough-1234567890',shopEnabled:true,demo,
    shopDemoCheckout:createDemoCheckout(store)};
  const server=makeServer(store,cfg);
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  cfg.origin+=':'+server.address().port;
  const request=(route,body)=>fetch(cfg.origin+route,body===undefined?{}:{
    method:'POST',body:JSON.stringify(body),headers:{Origin:cfg.origin,'Content-Type':'application/json','X-Jacare-Request':'1'}
  });
  return request;
}

test('HTTP: pedido de demo, pago simulado, entrega, venta ficticia y actualización del catálogo',async t=>{
  const store=fixtures(),request=await start(t,store,true);
  const getCatalog=async()=>(await request('/api/shop/catalog')).json();
  const pending=async requestId=>(await request('/api/shop/demo/order',{requestId,productId:'producto-local',price:'0.01'})).json();
  const pay=async orderId=>(await request('/api/shop/demo/pay',{orderId})).json();
  const startCatalog=await getCatalog();assert.equal(startCatalog.demoCheckout,true);
  assert.equal(startCatalog.listings[0].availability,'available');
  const rid=randomUUID(),a=await pending(rid),b=await pending(randomUUID());
  assert.deepEqual(await pending(rid),a);
  assert.equal(a.status,'pending_payment');assert.equal(a.price,'39.00','usa el precio del servidor');
  assert.equal((await request('/api/shop/demo/order',{requestId:randomUUID(),productId:'bajo-pedido'})).status,400);
  const [paidA,paidB]=await Promise.all([pay(a.id),pay(b.id)]);
  const winners=[paidA,paidB].filter(x=>x.status==='delivered');
  assert.equal(winners.length,1);assert.ok([paidA,paidB].some(x=>x.status==='stock_unavailable'));
  const done=winners[0];assert.match(done.delivery,/^DEMO-[0-9A-F]{8}$/);assert.equal(done.registered,true);
  assert.deepEqual(await pay(done.id),done);
  assert.equal((await getCatalog()).listings[0].availability,'unavailable');
  assert.equal(store.state.shop.demo.sales.length,1);assert.equal(store.state.inventory[0].slots[0].saleId,done.id);
  assert.equal((await store.allOperations()).length,0,'no entra en la contabilidad real');
});

test('las rutas de pago ficticio permanecen cerradas fuera de la demo',async t=>{
  const request=await start(t,fixtures(),false);
  const catalog=await (await request('/api/shop/catalog')).json();assert.equal(catalog.demoCheckout,undefined);
  assert.equal((await request('/api/shop/demo/order',{requestId:randomUUID(),productId:'producto-local'})).status,404);
  assert.equal((await request('/api/shop/demo/pay',{orderId:randomUUID()})).status,404);
});
